// Commission for outcomes (round 7, F4). Entries are append-only in the
// database (0167): earned when an attributed business pays an eligible
// order inside its window, and when that order is delivered; held 14 days;
// a refund adds a negative entry. "Payable" is a held entry whose hold has
// passed and that no payout has taken yet (F5).

import "server-only";

import { supabaseServer } from "@/lib/supabase";

export interface CommissionRow {
  id: string;
  partnerId: string;
  businessId: string;
  businessName: string;
  orderReference: string;
  offer: string;
  component: "acquisition" | "activation";
  amount: number;
  reversal: boolean;
  /** The entry a reversal takes back. */
  reversalOf: string | null;
  reason: string | null;
  status: "qualified" | "approved" | "paid";
  qualifiedAt: string;
  holdUntil: string;
}

export interface CommissionTotals {
  /** Earned, still inside the 14-day hold. */
  held: number;
  /** Hold passed, waiting for the next payout. Clawbacks come off this. */
  payable: number;
  approved: number;
  paid: number;
  /** Taken back after refunds (shown as a positive figure). */
  clawedBack: number;
}

export interface CommissionRule {
  id: string;
  sku: string;
  offer: string;
  version: number;
  acquisitionKind: "percent" | "fixed" | null;
  acquisitionValue: number | null;
  activationKind: "percent" | "fixed" | null;
  activationValue: number | null;
  cap: number | null;
  activeFrom: string;
  activeTo: string | null;
  note: string | null;
}

const ENTRY_COLUMNS =
  "id, partner_id, business_id, component, amount, reversal_of, reason, status, qualified_at, hold_until, business:business_id(name), order:order_id(reference, description)";

function toRow(r: Record<string, unknown>): CommissionRow {
  const order = r.order as { reference: string; description: string } | null;
  return {
    id: r.id as string,
    partnerId: r.partner_id as string,
    businessId: r.business_id as string,
    businessName: (r.business as { name: string } | null)?.name ?? "A business",
    orderReference: order?.reference ?? "",
    offer: order?.description ?? "",
    component: r.component as CommissionRow["component"],
    amount: Number(r.amount),
    reversal: !!r.reversal_of,
    reversalOf: (r.reversal_of as string | null) ?? null,
    reason: (r.reason as string | null) ?? null,
    status: r.status as CommissionRow["status"],
    qualifiedAt: r.qualified_at as string,
    holdUntil: r.hold_until as string,
  };
}

export function totalsOf(rows: CommissionRow[], now = Date.now()): CommissionTotals {
  const t: CommissionTotals = { held: 0, payable: 0, approved: 0, paid: 0, clawedBack: 0 };
  const byId = new Map(rows.map((e) => [e.id, e]));
  const bucket = (e: CommissionRow): Exclude<keyof CommissionTotals, "clawedBack"> =>
    e.status === "paid" ? "paid" : e.status === "approved" ? "approved" : new Date(e.holdUntil).getTime() > now ? "held" : "payable";
  for (const e of rows) {
    if (!e.reversal) {
      t[bucket(e)] += e.amount;
      continue;
    }
    t.clawedBack += -e.amount;
    // A take-back comes off where its original sits while that is unpaid;
    // once the original was paid (or the reversal itself is), it comes off
    // the next payment.
    const orig = e.reversalOf ? byId.get(e.reversalOf) : undefined;
    if (e.status !== "qualified") t[bucket(e)] += e.amount;
    else if (orig && orig.status !== "paid") t[bucket(orig)] += e.amount;
    else t.payable += e.amount;
  }
  for (const k of Object.keys(t) as Array<keyof CommissionTotals>) t[k] = Math.round(t[k] * 100) / 100;
  return t;
}

/** Entries for some partners (or all), newest first; null before 0167. */
export async function loadCommission(filter: { partnerIds?: string[]; businessIds?: string[] } = {}, limit = 1000): Promise<CommissionRow[] | null> {
  const db = supabaseServer();
  let q = db.from("commission_entry").select(ENTRY_COLUMNS).order("qualified_at", { ascending: false }).limit(limit);
  if (filter.partnerIds) q = q.in("partner_id", filter.partnerIds.length ? filter.partnerIds : ["00000000-0000-0000-0000-000000000000"]);
  if (filter.businessIds) q = q.in("business_id", filter.businessIds.length ? filter.businessIds : ["00000000-0000-0000-0000-000000000000"]);
  const { data, error } = await q;
  if (error) return null;
  return ((data ?? []) as Array<Record<string, unknown>>).map(toRow);
}

/** Every version of every rate, current first; null before 0167. */
export async function loadRules(): Promise<CommissionRule[] | null> {
  const db = supabaseServer();
  const { data, error } = await db
    .from("commission_rule")
    .select("id, sku, version, acquisition_kind, acquisition_value, activation_kind, activation_value, cap, active_from, active_to, note")
    .order("sku")
    .order("version", { ascending: false })
    .limit(500);
  if (error) return null;
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const { data: offers } = await db.from("price_book_entry").select("sku, name").in("sku", Array.from(new Set(rows.map((r) => r.sku as string))));
  const names = new Map(((offers ?? []) as Array<{ sku: string; name: string }>).map((o) => [o.sku, o.name]));
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return rows.map((r) => ({
    id: r.id as string,
    sku: r.sku as string,
    offer: names.get(r.sku as string) ?? (r.sku as string),
    version: r.version as number,
    acquisitionKind: (r.acquisition_kind as CommissionRule["acquisitionKind"]) ?? null,
    acquisitionValue: num(r.acquisition_value),
    activationKind: (r.activation_kind as CommissionRule["activationKind"]) ?? null,
    activationValue: num(r.activation_value),
    cap: num(r.cap),
    activeFrom: r.active_from as string,
    activeTo: (r.active_to as string | null) ?? null,
    note: (r.note as string | null) ?? null,
  }));
}

/** "10%" or "GHS 100", or "nothing". */
export function rateText(kind: "percent" | "fixed" | null, value: number | null): string {
  if (!kind || value === null) return "nothing";
  return kind === "percent" ? `${value}%` : `GHS ${value.toLocaleString("en-GH")}`;
}

/** GHS with pesewas only when there are some: "GHS 30", "GHS 25.50", "-GHS 15". */
export function cedis(n: number): string {
  const abs = Math.abs(n);
  const s = Number.isInteger(abs) ? abs.toLocaleString("en-GB") : abs.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n < 0 ? "-" : ""}GHS ${s}`;
}
