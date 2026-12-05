// Field results (round 7, F6): what partners' businesses actually did,
// measured from what Ascend records, never from what a partner logs. A
// business is activated only by a real completed sale; paying, setup or
// signing up alone is not activation.
//
// Per business: brought (credited), paid Ascend for anything in its window,
// setup accepted, first real sale within its 30 days, and still selling in
// its fourth week (counted once its 30 days have ended). Per partner also
// complaints, refunds and commission.

import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { loadCommission, totalsOf, type CommissionTotals } from "@/lib/partners/commission";

export interface FieldNumbers {
  brought: number;
  paid: number;
  setupAccepted: number;
  firstSale: number;
  /** Businesses whose 30 days have ended: the base for "still selling". */
  ended: number;
  stillSelling: number;
  refunds: number;
  complaints: number;
  upheld: number;
  commission: CommissionTotals;
}

export interface FieldBusinessRow {
  businessId: string;
  name: string;
  partnerId: string;
  recordedAt: string;
  windowEndsAt: string;
  handedOffAt: string | null;
  manager: string | null;
}

export interface FieldResults {
  all: FieldNumbers;
  byPartner: Map<string, FieldNumbers>;
  /** "2026-12" style months, newest first: businesses brought that month. */
  byMonth: Array<{ month: string; numbers: FieldNumbers }>;
  businesses: FieldBusinessRow[];
  /** Window ended, not handed off yet (the relay catches up within minutes). */
  waitingHandoff: number;
}

const empty = (): FieldNumbers => ({
  brought: 0, paid: 0, setupAccepted: 0, firstSale: 0, ended: 0, stillSelling: 0, refunds: 0, complaints: 0, upheld: 0,
  commission: { held: 0, payable: 0, approved: 0, paid: 0, clawedBack: 0 },
});

const WEEK = 7 * 864e5;

/** null before 0165. */
export async function loadFieldResults(): Promise<FieldResults | null> {
  const db = supabaseServer();
  const { data: attr, error } = await db
    .from("business_attribution")
    .select("business_id, partner_id, recorded_at, window_ends_at, handed_off_at, business:business_id(name)")
    .eq("origin", "field")
    .order("recorded_at", { ascending: false })
    .limit(5000);
  if (error) return null;
  const rows = (attr ?? []) as unknown as Array<{
    business_id: string; partner_id: string; recorded_at: string; window_ends_at: string; handed_off_at: string | null;
    business: { name: string } | null;
  }>;
  const ids = rows.map((r) => r.business_id);
  const none = ["00000000-0000-0000-0000-000000000000"];
  const inIds = ids.length ? ids : none;

  const [sales, orders, setups, managers, complaints, entries] = await Promise.all([
    db.from("sale").select("business_id, occurred_at").in("business_id", inIds).eq("status", "completed").order("occurred_at").limit(20000),
    db.from("ascend_order").select("business_id, recorded_at, refunded_at").in("business_id", inIds).eq("status", "paid").eq("kind", "purchase").limit(10000),
    db.from("setup_request").select("business_id").in("business_id", inIds).not("delivered_at", "is", null).limit(10000),
    db.from("account_manager").select("business_id, name").in("business_id", inIds),
    db.from("partner_complaint").select("partner_id, status").limit(10000),
    loadCommission({}, 10000),
  ]);

  const salesBy = new Map<string, number[]>();
  for (const s of (sales.data ?? []) as Array<{ business_id: string; occurred_at: string }>) {
    salesBy.set(s.business_id, [...(salesBy.get(s.business_id) ?? []), new Date(s.occurred_at).getTime()]);
  }
  const ordersBy = new Map<string, Array<{ at: number; refunded: boolean }>>();
  for (const o of (orders.data ?? []) as Array<{ business_id: string; recorded_at: string | null; refunded_at?: string | null }>) {
    ordersBy.set(o.business_id, [...(ordersBy.get(o.business_id) ?? []), { at: new Date(o.recorded_at ?? 0).getTime(), refunded: !!o.refunded_at }]);
  }
  const accepted = new Set(((setups.data ?? []) as Array<{ business_id: string }>).map((x) => x.business_id));
  const manager = new Map(((managers.data ?? []) as Array<{ business_id: string; name: string }>).map((m) => [m.business_id, m.name]));

  const all = empty();
  const byPartner = new Map<string, FieldNumbers>();
  const byMonth = new Map<string, FieldNumbers>();
  const now = Date.now();
  const bump = (k: keyof Omit<FieldNumbers, "commission">, targets: FieldNumbers[]) => targets.forEach((t) => (t[k] += 1));

  for (const r of rows) {
    const p = byPartner.get(r.partner_id) ?? empty();
    byPartner.set(r.partner_id, p);
    const month = r.recorded_at.slice(0, 7);
    const m = byMonth.get(month) ?? empty();
    byMonth.set(month, m);
    const t = [all, p, m];
    const end = new Date(r.window_ends_at).getTime();
    // The window is the business's first 30 days (0165: creation plus 30).
    const start = end - 30 * 864e5;
    const sold = salesBy.get(r.business_id) ?? [];
    const paidOrders = ordersBy.get(r.business_id) ?? [];
    bump("brought", t);
    if (paidOrders.some((o) => o.at >= start && o.at <= end)) bump("paid", t);
    if (accepted.has(r.business_id)) bump("setupAccepted", t);
    if (sold.some((s) => s >= start && s <= end)) bump("firstSale", t);
    if (end < now) {
      bump("ended", t);
      if (sold.some((s) => s > end - WEEK && s <= end)) bump("stillSelling", t);
    }
    const refunded = paidOrders.filter((o) => o.refunded).length;
    t.forEach((x) => (x.refunds += refunded));
  }

  for (const c of (complaints.data ?? []) as Array<{ partner_id: string; status: string }>) {
    const p = byPartner.get(c.partner_id) ?? empty();
    byPartner.set(c.partner_id, p);
    p.complaints += 1;
    all.complaints += 1;
    if (c.status === "upheld") {
      p.upheld += 1;
      all.upheld += 1;
    }
  }

  if (entries) {
    all.commission = totalsOf(entries);
    const per = new Map<string, typeof entries>();
    for (const e of entries) per.set(e.partnerId, [...(per.get(e.partnerId) ?? []), e]);
    per.forEach((list, pid) => {
      const p = byPartner.get(pid) ?? empty();
      byPartner.set(pid, p);
      p.commission = totalsOf(list);
    });
    const monthOf = new Map(rows.map((r) => [r.business_id, r.recorded_at.slice(0, 7)]));
    const perMonth = new Map<string, typeof entries>();
    for (const e of entries) {
      const mo = monthOf.get(e.businessId);
      if (mo) perMonth.set(mo, [...(perMonth.get(mo) ?? []), e]);
    }
    perMonth.forEach((list, mo) => {
      const m = byMonth.get(mo);
      if (m) m.commission = totalsOf(list);
    });
  }

  return {
    all,
    byPartner,
    byMonth: Array.from(byMonth.entries()).sort((a, b) => b[0].localeCompare(a[0])).map(([month, numbers]) => ({ month, numbers })),
    businesses: rows.map((r) => ({
      businessId: r.business_id,
      name: r.business?.name ?? "A business",
      partnerId: r.partner_id,
      recordedAt: r.recorded_at,
      windowEndsAt: r.window_ends_at,
      handedOffAt: r.handed_off_at,
      manager: manager.get(r.business_id) ?? null,
    })),
    waitingHandoff: rows.filter((r) => !r.handed_off_at && new Date(r.window_ends_at).getTime() < now).length,
  };
}

/** "3 of 10 (30%)", or "none yet". */
export function share(part: number, whole: number): string {
  if (whole === 0) return "none yet";
  return `${part} of ${whole} (${Math.round((part / whole) * 100)}%)`;
}
