import "server-only";

// The Sales workspace (Sales, Transaction Management & Commercial Operations
// Experience spec v1.0, wave 1). Reads only: every earned sale from the
// commerce core, whatever sold it, with its payment told honestly.
//
// Nothing here is a second ledger. A row is one commercial_transaction (one
// per origin, 0082), its payment state comes from obligation_balance and the
// payments allocated to it, and the period figures come from
// basic_report_figures (0169), so Sales and Reports can never disagree about
// the same period and place (SAL-64).
//
// Tables and columns read: commercial_transaction, transaction_line,
// obligation_balance (view), payment_obligation, payment_allocation, payment,
// sale, document, customer, device_registration, business_membership,
// person, location, approval_request, till_refund_payout, catalogue_item,
// commerce_adjustment, shop_order, service_booking, pos_shift.

import { supabaseServer } from "@/lib/supabase";
import { orderRef } from "@/lib/shop/tracking";
import { bookingRef } from "@/lib/services/booking-link";
import { periodBounds, type SalesPeriod } from "./period";
import type { Tone } from "@/components/shell/Parts";

type Db = ReturnType<typeof supabaseServer>;

export const PAGE_SIZE = 50;
/** How many records a filtered queue (Needs attention, a search) is read
 *  over before it says it stopped. */
const RESTRICT_CAP = 2000;
const CHUNK = 150;

export const METHOD_LABEL: Record<string, string> = {
  cash: "Cash",
  mobile_money: "MoMo",
  card: "Card",
  bank_transfer: "Bank transfer",
  payment_link: "Pay link",
  credit: "On credit",
  balance: "Ascend Balance",
};

export const CHANNEL_LABEL: Record<string, string> = {
  pos: "Till",
  shop: "Shop",
  services: "Booking",
  documents: "Invoice",
  manual: "Recorded",
};

export type SalesView = "all" | "attention" | "momo" | "collect" | "refunds" | "returned";

export const VIEWS: Array<{ key: SalesView; label: string }> = [
  { key: "all", label: "All sales" },
  { key: "attention", label: "Needs attention" },
  { key: "collect", label: "Still to collect" },
  { key: "momo", label: "MoMo to check" },
  { key: "refunds", label: "Refunds" },
  { key: "returned", label: "Returned or reversed" },
];

export interface SalesFilters {
  q: string;
  view: SalesView;
  channel: string | null;
  method: string | null;
  min: number | null;
  max: number | null;
  /** One till's sales, from its page in Devices (Devices spec 9.3). */
  device: string | null;
}

export function readFilters(sp: Record<string, string | undefined>): SalesFilters {
  const num = (v?: string) => {
    if (!v || !/^\d+(\.\d{1,2})?$/.test(v.trim())) return null;
    return Number(v);
  };
  return {
    q: (sp.q ?? "").trim().slice(0, 80),
    view: (VIEWS.find((v) => v.key === sp.view)?.key ?? "all") as SalesView,
    channel: sp.channel && CHANNEL_LABEL[sp.channel] ? sp.channel : null,
    method: sp.method && METHOD_LABEL[sp.method] ? sp.method : null,
    min: num(sp.min),
    max: num(sp.max),
    device: sp.device && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sp.device) ? sp.device : null,
  };
}

/** How many of the "more filters" are set, for the button's count. */
export function extraFilterCount(f: SalesFilters): number {
  return [f.channel, f.method, f.min, f.max].filter((v) => v !== null).length;
}

// ------------------------------------------------------------ the figures --

export interface SalesSummary {
  gross: number;
  takeback: number;
  net: number;
  count: number;
  takebackCount: number;
}

/** The period's figures by the shared definition, or null if they could not
 *  be read (never a zero standing in for "unknown"). */
export async function loadSummary(businessId: string, period: SalesPeriod, placeId: string | null): Promise<SalesSummary | null> {
  if (!period.from || !period.to) return null;
  const { data, error } = await supabaseServer().rpc("basic_report_figures", {
    p: { business_id: businessId, from: period.from, to: period.to, location_id: placeId },
  });
  if (error || !data) return null;
  const r = data as { gross: number; takeback: number; sale_count: number; refund_count: number };
  const gross = Number(r.gross ?? 0);
  const takeback = Number(r.takeback ?? 0);
  return {
    gross,
    takeback,
    net: Math.round((gross - takeback) * 100) / 100,
    count: Number(r.sale_count ?? 0),
    takebackCount: Number(r.refund_count ?? 0),
  };
}

// ------------------------------------------------------- needs attention --

export interface AttentionItem {
  key: Exclude<SalesView, "all" | "attention" | "returned"> | "refund_unpaid";
  title: string;
  detail: string;
  count: number;
  amount: number | null;
  href: string;
  action: string;
  tone: Tone;
}

export interface Attention {
  items: AttentionItem[];
  /** Every transaction with something open, for the Needs attention view. */
  ids: Record<"momo" | "collect" | "refunds", string[]>;
}

const unique = <T,>(xs: Array<T | null | undefined>) => Array.from(new Set(xs.filter((x): x is T => x != null)));

async function txIdsForOrigins(db: Db, businessId: string, originIds: string[], placeId: string | null): Promise<Array<{ id: string; origin_id: string }>> {
  const out: Array<{ id: string; origin_id: string }> = [];
  for (let i = 0; i < originIds.length; i += CHUNK) {
    let q = db
      .from("commercial_transaction")
      .select("id, origin_id")
      .eq("business_id", businessId)
      .in("origin_id", originIds.slice(i, i + CHUNK))
      .not("earned_at", "is", null)
      .not("status", "in", "(draft,cancelled)");
    if (placeId) q = q.eq("location_id", placeId);
    const { data, error } = await q;
    if (error) throw error;
    out.push(...((data ?? []) as Array<{ id: string; origin_id: string }>));
  }
  return out;
}

/** What is still open on sales, over all dates, in the place being looked
 *  at. Each category counts distinct transactions; one sale can sit in two
 *  categories, so the counts are never added together. Null if it could
 *  not be read. */
export async function loadAttention(businessId: string, placeId: string | null): Promise<Attention | null> {
  const db = supabaseServer();
  try {
    // 1. MoMo the business recorded itself, never confirmed by a provider.
    let momoQ = db
      .from("payment")
      .select("id, amount, source_entity_id")
      .eq("business_id", businessId)
      .eq("method", "mobile_money")
      .eq("status", "confirmed")
      .eq("verification", "merchant_declared")
      .is("reversal_of", null)
      .limit(RESTRICT_CAP);
    if (placeId) momoQ = momoQ.eq("location_id", placeId);
    const momoPays = await momoQ;
    if (momoPays.error) throw momoPays.error;
    const momoTx = await txIdsForOrigins(db, businessId, unique((momoPays.data ?? []).map((p) => p.source_entity_id as string)), placeId);
    const momoOrigins = new Set(momoTx.map((t) => t.origin_id));
    const momoAmount = (momoPays.data ?? []).filter((p) => momoOrigins.has(p.source_entity_id as string)).reduce((n, p) => n + Number(p.amount), 0);

    // 2. Earned sales with money still owed on them.
    const owed = await db
      .from("obligation_balance")
      .select("transaction_id, outstanding, status")
      .eq("business_id", businessId)
      .gt("outstanding", 0)
      .not("status", "in", "(cancelled,written_off)")
      .limit(RESTRICT_CAP);
    if (owed.error) throw owed.error;
    const owedBy = new Map<string, number>();
    for (const o of owed.data ?? []) owedBy.set(o.transaction_id as string, (owedBy.get(o.transaction_id as string) ?? 0) + Number(o.outstanding));
    const owedIds: string[] = [];
    const owedList = Array.from(owedBy.keys());
    for (let i = 0; i < owedList.length; i += CHUNK) {
      let q = db
        .from("commercial_transaction")
        .select("id")
        .eq("business_id", businessId)
        .in("id", owedList.slice(i, i + CHUNK))
        .not("earned_at", "is", null)
        .not("status", "in", "(draft,cancelled,reversed,refunded)");
      if (placeId) q = q.eq("location_id", placeId);
      const { data, error } = await q;
      if (error) throw error;
      owedIds.push(...(data ?? []).map((t) => t.id as string));
    }
    const owedAmount = owedIds.reduce((n, id) => n + (owedBy.get(id) ?? 0), 0);

    // 3. Till refunds: asked for and waiting on a decision, or approved on
    // a cash sale and not yet handed back across the counter (0123).
    const approvals = await db
      .from("approval_request")
      .select("id, status, source_entity_id, amount")
      .eq("business_id", businessId)
      .eq("kind", "refund")
      .eq("source_entity_type", "sale")
      .in("status", ["requested", "approved"])
      .limit(RESTRICT_CAP);
    if (approvals.error) throw approvals.error;
    const asked = (approvals.data ?? []).filter((a) => a.status === "requested");
    const approved = (approvals.data ?? []).filter((a) => a.status === "approved");

    let unpaid: Array<{ approvalId: string; saleId: string; cash: number }> = [];
    if (approved.length) {
      const saleIds = unique(approved.map((a) => a.source_entity_id as string));
      const [payouts, cashPays] = await Promise.all([
        db.from("till_refund_payout").select("approval_id").eq("business_id", businessId).in("approval_id", approved.map((a) => a.id as string).slice(0, CHUNK)),
        db
          .from("payment")
          .select("source_entity_id, amount")
          .eq("business_id", businessId)
          .eq("source_entity_type", "sale")
          .eq("method", "cash")
          .eq("status", "confirmed")
          .is("reversal_of", null)
          .in("source_entity_id", saleIds.slice(0, CHUNK)),
      ]);
      // Without the payout record nothing can be said about what was handed
      // back, so the category is left out rather than guessed.
      if (!payouts.error && !cashPays.error) {
        const paid = new Set((payouts.data ?? []).map((p) => p.approval_id as string));
        const cashBy = new Map<string, number>();
        for (const p of cashPays.data ?? []) cashBy.set(p.source_entity_id as string, (cashBy.get(p.source_entity_id as string) ?? 0) + Number(p.amount));
        unpaid = approved
          .filter((a) => !paid.has(a.id as string) && (cashBy.get(a.source_entity_id as string) ?? 0) > 0)
          .map((a) => ({ approvalId: a.id as string, saleId: a.source_entity_id as string, cash: cashBy.get(a.source_entity_id as string) ?? 0 }));
      }
    }
    const refundTx = await txIdsForOrigins(db, businessId, unique([...asked.map((a) => a.source_entity_id as string), ...unpaid.map((u) => u.saleId)]), placeId);
    const inPlace = new Set(refundTx.map((t) => t.origin_id));
    const askedHere = asked.filter((a) => inPlace.has(a.source_entity_id as string));
    const unpaidHere = unpaid.filter((u) => inPlace.has(u.saleId));

    const items: AttentionItem[] = [];
    if (momoTx.length) {
      items.push({
        key: "momo",
        title: "External MoMo records need review.",
        detail: `${momoTx.length} sale${momoTx.length === 1 ? "" : "s"} paid by MoMo the business recorded itself. Check each against your MoMo statement.`,
        count: momoTx.length,
        amount: Math.round(momoAmount * 100) / 100,
        href: "/sales?view=momo&period=all",
        action: "Review MoMo records",
        tone: "warn",
      });
    }
    if (owedIds.length) {
      items.push({
        key: "collect",
        title: "Some sales still have money to collect.",
        detail: `${owedIds.length} sale${owedIds.length === 1 ? "" : "s"} with an amount still to collect.`,
        count: owedIds.length,
        amount: Math.round(owedAmount * 100) / 100,
        href: "/sales?view=collect&period=all",
        action: "See what is owed",
        tone: "warn",
      });
    }
    if (askedHere.length) {
      items.push({
        key: "refunds",
        title: askedHere.length === 1 ? "A refund is awaiting approval." : `${askedHere.length} refunds are awaiting approval.`,
        detail: "The person who asked cannot approve their own request.",
        count: askedHere.length,
        amount: null,
        href: askedHere.length === 1 ? `/work/approvals?id=${askedHere[0].id}` : "/work/approvals",
        action: askedHere.length === 1 ? "Open the request" : "Open approvals",
        tone: "info",
      });
    }
    if (unpaidHere.length) {
      const cash = unpaidHere.reduce((n, u) => n + u.cash, 0);
      items.push({
        key: "refund_unpaid",
        title: "Refund is approved. Payment is not yet returned.",
        detail: `${unpaidHere.length} approved cash refund${unpaidHere.length === 1 ? "" : "s"} still to hand back at the till.`,
        count: unpaidHere.length,
        amount: Math.round(cash * 100) / 100,
        href: "/sales?view=refunds&period=all",
        action: "See these refunds",
        tone: "warn",
      });
    }

    return {
      items,
      ids: {
        momo: momoTx.map((t) => t.id),
        collect: owedIds,
        refunds: refundTx.map((t) => t.id),
      },
    };
  } catch {
    return null;
  }
}

// --------------------------------------------------------------- the list --

export interface SaleRow {
  id: string;
  at: string;
  channel: string;
  channelLabel: string;
  /** The till or phone it was sold on, when there was one. */
  device: string | null;
  reference: string;
  customer: string | null;
  items: string;
  total: number;
  currency: string;
  status: string;
  pay: { text: string; tone: Tone };
}

export interface RegisterPage {
  rows: SaleRow[];
  /** Cursor for the page after this one, and before it. */
  next: string | null;
  prev: string | null;
  /** A filtered queue read only its first RESTRICT_CAP records. */
  capped: boolean;
}

const TX_COLS = "id, earned_at, channel, origin_type, origin_id, total, status, currency_code, customer_id, location_id, actor_membership_id";

interface TxRow {
  id: string;
  earned_at: string;
  channel: string;
  origin_type: string;
  origin_id: string;
  total: number;
  status: string;
  currency_code: string;
  customer_id: string | null;
  location_id: string | null;
  actor_membership_id: string | null;
}

const likeSafe = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Transactions a search finds, by receipt or invoice number, customer name
 *  or number, or product. Only this business's records are looked at. */
async function searchIds(db: Db, businessId: string, q: string): Promise<{ ids: string[]; capped: boolean }> {
  const like = `%${likeSafe(q)}%`;
  const digits = q.replace(/\D/g, "");
  const LIM = 300;
  const [sales, docs, customers, lines, items] = await Promise.all([
    db.from("sale").select("id").eq("business_id", businessId).ilike("receipt_number", like).limit(LIM),
    db.from("document").select("id").eq("business_id", businessId).ilike("number", like).limit(LIM),
    digits.length >= 6
      ? db.from("customer").select("id").eq("business_id", businessId).or(`display_name.ilike.${like.replace(/[(),"]/g, "")},phone_e164.ilike.%${digits}%`).limit(LIM)
      : db.from("customer").select("id").eq("business_id", businessId).ilike("display_name", like).limit(LIM),
    db.from("transaction_line").select("transaction_id").eq("business_id", businessId).ilike("description", like).limit(LIM),
    db.from("catalogue_item").select("id").eq("business_id", businessId).ilike("name", like).limit(60),
  ]);
  const originIds = unique([...(sales.data ?? []).map((s) => s.id as string), ...(docs.data ?? []).map((d) => d.id as string)]);
  const customerIds = unique((customers.data ?? []).map((c) => c.id as string));
  const itemIds = unique((items.data ?? []).map((i) => i.id as string));
  const found = new Set<string>((lines.data ?? []).map((l) => l.transaction_id as string));

  const reads: Array<PromiseLike<{ data: Array<{ id?: string; transaction_id?: string }> | null }>> = [];
  for (let i = 0; i < originIds.length; i += CHUNK) {
    reads.push(db.from("commercial_transaction").select("id").eq("business_id", businessId).in("origin_id", originIds.slice(i, i + CHUNK)));
  }
  for (let i = 0; i < customerIds.length; i += CHUNK) {
    reads.push(db.from("commercial_transaction").select("id").eq("business_id", businessId).in("customer_id", customerIds.slice(i, i + CHUNK)).limit(LIM));
  }
  if (itemIds.length) {
    reads.push(db.from("transaction_line").select("transaction_id").eq("business_id", businessId).in("item_id", itemIds).limit(LIM));
  }
  for (const r of await Promise.all(reads)) {
    for (const x of r.data ?? []) found.add((x.id ?? x.transaction_id) as string);
  }
  // A shop order or booking reference as printed (ABCD1234, BK-1A2B3C) finds
  // its own sale; read straight off the origin, never guessed.
  const ref = q.toUpperCase().replace(/^BK-/, "");
  if (/^[0-9A-F]{6,8}$/.test(ref)) {
    const { data } = await db
      .from("commercial_transaction")
      .select("id, origin_id")
      .eq("business_id", businessId)
      .in("origin_type", ["shop_order", "service_booking"])
      .order("earned_at", { ascending: false })
      .limit(RESTRICT_CAP);
    for (const t of data ?? []) {
      if ((t.origin_id as string).replace(/-/g, "").toUpperCase().startsWith(ref)) found.add(t.id as string);
    }
  }
  return { ids: Array.from(found), capped: found.size >= RESTRICT_CAP };
}

function encodeCursor(t: { earned_at: string; id: string }): string {
  return Buffer.from(`${t.earned_at}|${t.id}`).toString("base64url");
}

function decodeCursor(c: string | undefined | null): { at: string; id: string } | null {
  if (!c) return null;
  try {
    const [at, id] = Buffer.from(c, "base64url").toString("utf8").split("|");
    if (!at || Number.isNaN(Date.parse(at)) || !/^[0-9a-f-]{36}$/i.test(id ?? "")) return null;
    return { at, id };
  } catch {
    return null;
  }
}

/** Newest first, then by id, so a page boundary never repeats or skips a
 *  sale that shares a second with another. */
const newer = (a: TxRow, b: TxRow) => (a.earned_at === b.earned_at ? (a.id < b.id ? 1 : -1) : a.earned_at < b.earned_at ? 1 : -1);

/** Which transactions a view and search restrict the list to, or null for
 *  no restriction. */
export async function restriction(
  businessId: string,
  filters: SalesFilters,
  attention: Attention | null
): Promise<{ ids: string[] | null; capped: boolean }> {
  const db = supabaseServer();
  let ids: string[] | null = null;
  let capped = false;
  if (filters.view === "attention" || filters.view === "momo" || filters.view === "collect" || filters.view === "refunds") {
    if (!attention) throw new Error("attention unavailable");
    const a = attention.ids;
    ids = filters.view === "attention" ? unique([...a.momo, ...a.collect, ...a.refunds]) : a[filters.view];
  }
  if (filters.device) {
    // The till's own sales, newest first, found through the sale records it
    // made. Scoped to this business, so another business's till reads nothing.
    const { data, error } = await db
      .from("sale")
      .select("id")
      .eq("business_id", businessId)
      .eq("device_id", filters.device)
      .order("occurred_at", { ascending: false })
      .limit(RESTRICT_CAP);
    if (error) throw error;
    const saleIds = (data ?? []).map((r) => r.id as string);
    if (saleIds.length === RESTRICT_CAP) capped = true;
    const tx = (await txIdsForOrigins(db, businessId, saleIds, null)).map((t) => t.id);
    ids = ids === null ? tx : ids.filter((id) => tx.includes(id));
  }
  if (filters.q.length >= 2) {
    const s = await searchIds(db, businessId, filters.q);
    capped = s.capped;
    ids = ids === null ? s.ids : ids.filter((id) => s.ids.includes(id));
  }
  if (ids && ids.length > RESTRICT_CAP) {
    ids = ids.slice(0, RESTRICT_CAP);
    capped = true;
  }
  return { ids, capped };
}

/** The base question every list read asks: earned, not a draft or a
 *  cancelled order, in the period, the place and the filters. */
function scoped(db: Db, businessId: string, period: SalesPeriod, placeId: string | null, filters: SalesFilters, cols = TX_COLS) {
  let q = db
    .from("commercial_transaction")
    .select(cols)
    .eq("business_id", businessId)
    .not("earned_at", "is", null)
    .not("status", "in", "(draft,cancelled)");
  const b = periodBounds(period);
  if (b) q = q.gte("earned_at", b.start).lt("earned_at", b.end);
  if (placeId) q = q.eq("location_id", placeId);
  if (filters.channel) q = q.eq("channel", filters.channel);
  if (filters.min !== null) q = q.gte("total", filters.min);
  if (filters.max !== null) q = q.lte("total", filters.max);
  if (filters.view === "returned") q = q.in("status", ["reversed", "refunded", "partially_refunded"]);
  return q;
}

/** Transactions paid at least partly by one method. */
async function methodIds(db: Db, businessId: string, method: string, period: SalesPeriod): Promise<Set<string>> {
  let q = db
    .from("payment")
    .select("source_entity_id")
    .eq("business_id", businessId)
    .eq("method", method)
    .eq("status", "confirmed")
    .is("reversal_of", null)
    .limit(RESTRICT_CAP * 2);
  const b = periodBounds(period);
  // A payment can come a little before or long after the sale is earned, so
  // the window is widened rather than matched exactly.
  if (b) q = q.gte("occurred_at", new Date(Date.parse(b.start) - 120 * 864e5).toISOString());
  const { data } = await q;
  return new Set((data ?? []).map((p) => p.source_entity_id as string));
}

/** One page of the list. Null if it could not be read. */
export async function loadRegister(
  businessId: string,
  period: SalesPeriod,
  placeId: string | null,
  filters: SalesFilters,
  attention: Attention | null,
  cursor: { after?: string; before?: string }
): Promise<RegisterPage | null> {
  const db = supabaseServer();
  try {
    const r = await restriction(businessId, filters, attention);
    const after = decodeCursor(cursor.after);
    const before = after ? null : decodeCursor(cursor.before);
    const byMethod = filters.method ? await methodIds(db, businessId, filters.method, period) : null;

    let rows: TxRow[];
    let more: boolean;
    if (r.ids !== null || byMethod) {
      // A restricted list: read every candidate's place in the order, then
      // take the page from that. Bounded by RESTRICT_CAP.
      const candidates: TxRow[] = [];
      if (r.ids !== null) {
        for (let i = 0; i < r.ids.length; i += CHUNK) {
          const { data, error } = await scoped(db, businessId, period, placeId, filters).in("id", r.ids.slice(i, i + CHUNK));
          if (error) return null;
          candidates.push(...((data ?? []) as unknown as TxRow[]));
        }
      } else {
        const { data, error } = await scoped(db, businessId, period, placeId, filters).order("earned_at", { ascending: false }).limit(RESTRICT_CAP * 2);
        if (error) return null;
        candidates.push(...((data ?? []) as unknown as TxRow[]));
        if (candidates.length >= RESTRICT_CAP * 2) r.capped = true;
      }
      let list = byMethod ? candidates.filter((t) => byMethod.has(t.origin_id)) : candidates;
      list = list.sort(newer);
      let start = 0;
      if (after) start = list.findIndex((t) => newer(t, { earned_at: after.at, id: after.id } as TxRow) > 0);
      else if (before) {
        const end = list.findIndex((t) => newer(t, { earned_at: before.at, id: before.id } as TxRow) >= 0);
        start = Math.max(0, (end === -1 ? list.length : end) - PAGE_SIZE);
      }
      if (start === -1) start = list.length;
      rows = list.slice(start, start + PAGE_SIZE);
      const hasNext = start + PAGE_SIZE < list.length;
      const hasPrev = start > 0;
      return {
        rows: await decorate(db, rows),
        next: hasNext && rows.length ? encodeCursor(rows[rows.length - 1]) : null,
        prev: hasPrev && rows.length ? encodeCursor(rows[0]) : null,
        capped: r.capped,
      };
    }

    // The whole register: keyset pages straight from the index.
    let q = scoped(db, businessId, period, placeId, filters);
    if (after) {
      q = q.or(`earned_at.lt."${after.at}",and(earned_at.eq."${after.at}",id.lt.${after.id})`);
    } else if (before) {
      q = q.or(`earned_at.gt."${before.at}",and(earned_at.eq."${before.at}",id.gt.${before.id})`);
    }
    const asc = !!before;
    const { data, error } = await q
      .order("earned_at", { ascending: asc })
      .order("id", { ascending: asc })
      .limit(PAGE_SIZE + 1);
    if (error) return null;
    rows = (data ?? []) as unknown as TxRow[];
    more = rows.length > PAGE_SIZE;
    rows = rows.slice(0, PAGE_SIZE);
    if (asc) rows.reverse();
    const hasNext = before ? true : more;
    const hasPrev = before ? more : !!after;
    return {
      rows: await decorate(db, rows),
      next: hasNext && rows.length ? encodeCursor(rows[rows.length - 1]) : null,
      prev: hasPrev && rows.length ? encodeCursor(rows[0]) : null,
      capped: false,
    };
  } catch {
    return null;
  }
}

/** Every transaction the filters pick out, oldest first, for the export.
 *  Read a thousand at a time; stops at `max`. */
export async function* exportRows(
  businessId: string,
  period: SalesPeriod,
  placeId: string | null,
  filters: SalesFilters,
  attention: Attention | null,
  max: number
): AsyncGenerator<{ rows: SaleRow[]; stopped: boolean }> {
  const db = supabaseServer();
  const r = await restriction(businessId, filters, attention);
  const byMethod = filters.method ? await methodIds(db, businessId, filters.method, period) : null;
  let seen = 0;
  if (r.ids !== null) {
    for (let i = 0; i < r.ids.length; i += CHUNK) {
      const { data, error } = await scoped(db, businessId, period, placeId, filters).in("id", r.ids.slice(i, i + CHUNK));
      if (error) throw error;
      const rows = ((data ?? []) as unknown as TxRow[]).filter((t) => !byMethod || byMethod.has(t.origin_id)).sort(newer);
      seen += rows.length;
      yield { rows: await decorate(db, rows), stopped: false };
    }
    if (r.capped) yield { rows: [], stopped: true };
    return;
  }
  const PAGE = 500;
  for (let from = 0; ; from += PAGE) {
    if (seen >= max) {
      yield { rows: [], stopped: true };
      return;
    }
    const { data, error } = await scoped(db, businessId, period, placeId, filters)
      .order("earned_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const raw = (data ?? []) as unknown as TxRow[];
    const rows = raw.filter((t) => !byMethod || byMethod.has(t.origin_id));
    seen += raw.length;
    yield { rows: await decorate(db, rows), stopped: false };
    if (raw.length < PAGE) return;
  }
}

// -------------------------------------------------------- what a row says --

interface PayFacts {
  status: string;
  total: number;
  outstanding: number;
  hasObligation: boolean;
  pays: Array<{ method: string; verification: string; amount: number }>;
}

/** The payment column: one short, honest answer. Paid, owed and refunded are
 *  different things, and a MoMo the business recorded is not a MoMo a
 *  provider confirmed (spec 8 and 16). */
export function payState(f: PayFacts): { text: string; tone: Tone } {
  if (f.status === "reversed") return { text: "Reversed", tone: "mute" };
  if (f.status === "refunded") return { text: "Refund completed", tone: "mute" };
  if (f.status === "disputed") return { text: "Under review", tone: "bad" };
  const real = f.pays.filter((p) => p.method !== "credit");
  if (f.hasObligation && f.outstanding > 0.004) {
    return real.length ? { text: "Partially paid", tone: "warn" } : { text: "Amount still to collect", tone: "warn" };
  }
  if (f.status === "partially_refunded") return { text: "Part refunded", tone: "mute" };
  if (real.length === 0) {
    if (f.pays.some((p) => p.method === "credit")) return { text: "On credit", tone: "warn" };
    return f.total > 0 ? { text: "No payment recorded", tone: "mute" } : { text: "Nothing to pay", tone: "mute" };
  }
  if (real.some((p) => p.method === "mobile_money" && p.verification === "merchant_declared")) {
    return { text: "MoMo recorded externally", tone: "warn" };
  }
  const methods = unique(real.map((p) => p.method));
  if (real.every((p) => p.verification === "provider_confirmed")) return { text: "Payment confirmed", tone: "ok" };
  if (methods.length > 1) return { text: `Split: ${methods.map((m) => METHOD_LABEL[m] ?? m).join(" and ")}`, tone: "teal" };
  return { text: `${METHOD_LABEL[methods[0]] ?? methods[0]} recorded`, tone: "teal" };
}

async function names(db: Db, membershipIds: string[]): Promise<Map<string, string>> {
  if (membershipIds.length === 0) return new Map();
  const { data } = await db.from("business_membership").select("id, person:person_id(full_name)").in("id", membershipIds);
  return new Map(
    (data ?? []).map((m) => [m.id as string, ((m.person as unknown as { full_name: string | null } | null)?.full_name ?? "").trim() || "Staff"])
  );
}

export function referenceOf(t: { origin_type: string; origin_id: string }, receipt?: string | null, docNumber?: string | null): string {
  if (t.origin_type === "sale") return receipt ?? `Sale ${t.origin_id.slice(0, 8).toUpperCase()}`;
  if (t.origin_type === "document") return docNumber ?? "Invoice, number not given";
  if (t.origin_type === "shop_order") return `Order ${orderRef(t.origin_id)}`;
  if (t.origin_type === "service_booking") return `Booking ${bookingRef(t.origin_id)}`;
  return t.origin_id.slice(0, 8).toUpperCase();
}

async function decorate(db: Db, rows: TxRow[]): Promise<SaleRow[]> {
  if (rows.length === 0) return [];
  const out: SaleRow[] = [];
  for (let i = 0; i < rows.length; i += CHUNK) {
    const part = rows.slice(i, i + CHUNK);
    const ids = part.map((t) => t.id);
    const saleIds = part.filter((t) => t.origin_type === "sale").map((t) => t.origin_id);
    const docIds = part.filter((t) => t.origin_type === "document").map((t) => t.origin_id);
    const customerIds = unique(part.map((t) => t.customer_id));

    const [lines, balances, obligations, sales, docs, customers] = await Promise.all([
      db.from("transaction_line").select("transaction_id, description, quantity, line_number, item:item_id(name)").in("transaction_id", ids).order("line_number"),
      db.from("obligation_balance").select("transaction_id, outstanding, status").in("transaction_id", ids),
      db.from("payment_obligation").select("id, transaction_id").in("transaction_id", ids),
      saleIds.length ? db.from("sale").select("id, receipt_number, device_id").in("id", saleIds) : Promise.resolve({ data: [] as Array<{ id: string; receipt_number: string | null; device_id: string | null }> }),
      docIds.length ? db.from("document").select("id, number").in("id", docIds) : Promise.resolve({ data: [] as Array<{ id: string; number: string | null }> }),
      customerIds.length ? db.from("customer").select("id, display_name").in("id", customerIds) : Promise.resolve({ data: [] as Array<{ id: string; display_name: string | null }> }),
    ]);
    const obl = obligations.data ?? [];
    const allocations = obl.length
      ? (await db.from("payment_allocation").select("obligation_id, payment_id").in("obligation_id", obl.map((o) => o.id as string))).data ?? []
      : [];
    const payments = allocations.length
      ? (await db.from("payment").select("id, method, verification, status, amount, reversal_of").in("id", unique(allocations.map((a) => a.payment_id as string)))).data ?? []
      : [];
    const deviceIds = unique((sales.data ?? []).map((s) => s.device_id));
    const devices = deviceIds.length ? (await db.from("device_registration").select("id, label, mode").in("id", deviceIds)).data ?? [] : [];

    const saleById = new Map((sales.data ?? []).map((s) => [s.id as string, s]));
    const docById = new Map((docs.data ?? []).map((d) => [d.id as string, d]));
    const custById = new Map((customers.data ?? []).map((c) => [c.id as string, (c.display_name as string | null) ?? null]));
    const devById = new Map(devices.map((d) => [d.id as string, d]));
    const owedBy = new Map<string, number>();
    const hasOblig = new Set<string>();
    for (const b of balances.data ?? []) {
      if (["cancelled", "written_off"].includes(b.status as string)) continue;
      hasOblig.add(b.transaction_id as string);
      owedBy.set(b.transaction_id as string, (owedBy.get(b.transaction_id as string) ?? 0) + Number(b.outstanding));
    }
    const txByObligation = new Map(obl.map((o) => [o.id as string, o.transaction_id as string]));
    const payById = new Map(payments.map((p) => [p.id as string, p]));
    const paysBy = new Map<string, PayFacts["pays"]>();
    const counted = new Set<string>();
    for (const a of allocations) {
      const p = payById.get(a.payment_id as string);
      const tx = txByObligation.get(a.obligation_id as string);
      if (!p || !tx || p.status !== "confirmed" || p.reversal_of) continue;
      // One payment split over two obligations of the same sale is still one.
      if (counted.has(`${tx}:${p.id}`)) continue;
      counted.add(`${tx}:${p.id}`);
      const list = paysBy.get(tx) ?? [];
      list.push({ method: String(p.method), verification: String(p.verification), amount: Number(p.amount) });
      paysBy.set(tx, list);
    }
    const linesBy = new Map<string, string[]>();
    for (const l of lines.data ?? []) {
      // The line as it was sold, not the item as it is named today (SAL-34).
      const name = (l.description as string | null) || (l.item as unknown as { name: string } | null)?.name || "Item";
      const q = Number(l.quantity);
      const list = linesBy.get(l.transaction_id as string) ?? [];
      list.push(q === 1 ? name : `${name} x ${q % 1 === 0 ? q : q.toFixed(2)}`);
      linesBy.set(l.transaction_id as string, list);
    }

    for (const t of part) {
      const sale = t.origin_type === "sale" ? saleById.get(t.origin_id) : undefined;
      const doc = t.origin_type === "document" ? docById.get(t.origin_id) : undefined;
      const dev = sale?.device_id ? devById.get(sale.device_id) : undefined;
      const items = linesBy.get(t.id) ?? [];
      const channelLabel = t.channel === "pos" && dev?.mode === "business_mobile" ? "Business app" : CHANNEL_LABEL[t.channel] ?? "Other";
      out.push({
        id: t.id,
        at: t.earned_at,
        channel: t.channel,
        channelLabel,
        device: dev ? ((dev.label as string | null) ?? null) : null,
        reference: referenceOf(t, sale?.receipt_number, doc?.number),
        customer: t.customer_id ? custById.get(t.customer_id) ?? null : null,
        items: items.length <= 3 ? items.join(", ") : `${items.slice(0, 2).join(", ")} and ${items.length - 2} more`,
        total: Number(t.total),
        currency: t.currency_code,
        status: t.status,
        pay: payState({
          status: t.status,
          total: Number(t.total),
          outstanding: owedBy.get(t.id) ?? 0,
          hasObligation: hasOblig.has(t.id),
          pays: paysBy.get(t.id) ?? [],
        }),
      });
    }
  }
  return out;
}

export { names as memberNames };
export type { Db };
