import "server-only";

// The Money page (v3 design, D3), read from the Financial Foundation:
// cash_position (0102) for the five figures kept apart, the money movements
// themselves (financial_event, cash basis), and what customers owe
// (receivables_aging), and what the business owes its suppliers for stock
// (0134). Reads only. No profit figure, and no grand total
// (FINANCIAL_FOUNDATION_PLAN.md decision 6).

import { supabaseServer } from "@/lib/supabase";

export interface CashPosition {
  from: string;
  to: string;
  recorded: { cashIn: number; otherDeclaredIn: number; cashRefunds: number; tillPaidOuts: number; netCash: number };
  verified: { received: number; refunded: number; reversed: number; fees: number; net: number };
  pending: { amount: number; payments: number };
  receivables: { outstanding: number; overdue: number; count: number };
  /** Null on a database without 0134, where payables are not tracked. */
  payables: { owed: number; deliveries: number; suppliers: number; olderThan30: number } | null;
  expenses: { total: number; byCategory: Record<string, number> };
  notes: string[];
}

export interface SupplierDebt {
  /** The supplier as recorded, or null when no supplier was named. */
  supplier: string | null;
  owed: number;
  deliveries: { receiptId: string; receivedAt: string; total: number; reference: string | null; place: string }[];
}

export interface MoneyMovement {
  id: string;
  at: string;
  kind: string;
  direction: "in" | "out";
  amount: number;
  method: string | null;
  verification: string;
  category: string | null;
  customerName: string | null;
  /** A supplier or payee, when it is not a customer. */
  counterparty: string | null;
  sourceType: string;
  sourceId: string;
  locationId: string | null;
}

export interface OwedRow {
  id: string;
  customer: string | null;
  document: string | null;
  origin: string;
  outstanding: number;
  dueDate: string | null;
  daysOverdue: number | null;
  bucket: string;
  /** The place the sale or invoice belongs to; null when business-wide. */
  locationId: string | null;
}

const n = (v: unknown) => Number(v ?? 0);

export async function loadCashPosition(businessId: string, from: string, to: string): Promise<CashPosition | null> {
  const { data, error } = await supabaseServer().rpc("cash_position", { p_business: businessId, p_from: from, p_to: to });
  if (error || !data) return null;
  const c = data as {
    period: { from: string; to: string };
    recorded: Record<string, number>;
    verified: Record<string, number>;
    pending_settlement: { amount: number; payments: number };
    receivables: { outstanding: number; overdue: number; count: number };
    payables: { tracked: boolean; owed?: number; deliveries?: number; suppliers?: number; older_than_30?: number };
    expenses: { total: number; by_category: Record<string, number> };
    notes: Array<{ say: string }>;
  };
  return {
    from: c.period.from,
    to: c.period.to,
    recorded: {
      cashIn: n(c.recorded.cash_in),
      otherDeclaredIn: n(c.recorded.other_declared_in),
      cashRefunds: n(c.recorded.cash_refunds),
      tillPaidOuts: n(c.recorded.till_paid_outs),
      netCash: n(c.recorded.net_cash),
    },
    verified: {
      received: n(c.verified.received),
      refunded: n(c.verified.refunded),
      reversed: n(c.verified.reversed),
      fees: n(c.verified.fees),
      net: n(c.verified.net),
    },
    pending: { amount: n(c.pending_settlement.amount), payments: n(c.pending_settlement.payments) },
    receivables: { outstanding: n(c.receivables.outstanding), overdue: n(c.receivables.overdue), count: n(c.receivables.count) },
    payables: c.payables?.tracked
      ? { owed: n(c.payables.owed), deliveries: n(c.payables.deliveries), suppliers: n(c.payables.suppliers), olderThan30: n(c.payables.older_than_30) }
      : null,
    expenses: { total: n(c.expenses.total), byCategory: c.expenses.by_category ?? {} },
    notes: (c.notes ?? []).map((x) => x.say).filter(Boolean),
  };
}

export const MOVEMENTS_LIMIT = 100;

/** Money that moved (cash basis), newest first, within the period. */
export async function loadMovements(
  businessId: string,
  from: string,
  to: string,
  opts: { place?: string | null; direction?: "in" | "out" | null; before?: string | null; limit?: number } = {}
): Promise<MoneyMovement[] | null> {
  const db = supabaseServer();
  let q = db
    .from("financial_event")
    .select("id, occurred_at, kind, direction, amount, method, verification, category, customer_id, counterparty, source_type, source_id, location_id")
    .eq("business_id", businessId)
    .eq("basis", "cash")
    .gte("occurred_at", `${from}T00:00:00Z`)
    .lt("occurred_at", `${nextDay(to)}T00:00:00Z`);
  if (opts.place) q = q.eq("location_id", opts.place);
  if (opts.direction) q = q.eq("direction", opts.direction);
  // Cursor "time|id": everything after the last row already shown, in the
  // same order, so two rows with the same time (a payment and its fee) are
  // never skipped at a page edge.
  const [bt, bid] = (opts.before ?? "").split("|");
  if (bt && !Number.isNaN(Date.parse(bt)) && /^[0-9a-f-]{36}$/.test(bid ?? "")) {
    const t = new Date(bt).toISOString();
    q = q.or(`occurred_at.lt."${t}",and(occurred_at.eq."${t}",id.lt.${bid})`);
  }
  const { data, error } = await q
    .order("occurred_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(opts.limit ?? MOVEMENTS_LIMIT);
  if (error) return null;
  const rows = data ?? [];
  const customerIds = Array.from(new Set(rows.map((r) => r.customer_id as string | null).filter((x): x is string => !!x)));
  const customers = customerIds.length
    ? (await db.from("customer").select("id, display_name").in("id", customerIds)).data ?? []
    : [];
  const nameOf = new Map(customers.map((c) => [c.id as string, c.display_name as string]));
  return rows.map((r) => ({
    id: r.id as string,
    at: r.occurred_at as string,
    kind: r.kind as string,
    direction: r.direction as "in" | "out",
    amount: n(r.amount),
    method: (r.method as string | null) ?? null,
    verification: String(r.verification),
    category: (r.category as string | null) ?? null,
    customerName: r.customer_id ? nameOf.get(r.customer_id as string) ?? null : null,
    counterparty: (r.counterparty as string | null) ?? null,
    sourceType: String(r.source_type),
    sourceId: String(r.source_id),
    locationId: (r.location_id as string | null) ?? null,
  }));
}

/** What customers owe, most overdue first. */
export async function loadOwed(businessId: string, place: string | null = null): Promise<OwedRow[] | null> {
  const { data, error } = await supabaseServer().rpc("receivables_aging", { p_business: businessId });
  if (error) return null;
  return ((data ?? []) as Array<{
    obligation_id: string;
    customer_name: string | null;
    document_number: string | null;
    origin_type: string;
    outstanding: number;
    due_date: string | null;
    days_overdue: number | null;
    bucket: string;
    location_id: string | null;
  }>)
    .filter((r) => !place || r.location_id === place)
    .map((r) => ({
      id: r.obligation_id,
      customer: r.customer_name,
      document: r.document_number,
      origin: r.origin_type,
      outstanding: n(r.outstanding),
      dueDate: r.due_date,
      daysOverdue: r.days_overdue,
      bucket: r.bucket,
      locationId: r.location_id,
    }))
    .sort((a, b) => (b.daysOverdue ?? -1) - (a.daysOverdue ?? -1) || b.outstanding - a.outstanding);
}

/** Stock deliveries with a cost and no money out yet, by supplier, most
 *  owed first; oldest delivery first within each (0134). With `asOf` (a day,
 *  Accra), what was owed at the end of that day: deliveries received by then
 *  and not yet paid by then, as recorded in Ascend. */
export async function loadSupplierDebts(businessId: string, place: string | null = null, asOf: string | null = null): Promise<SupplierDebt[] | null> {
  const db = supabaseServer();
  let q = db
    .from("stock_receipt")
    .select("id, received_at, total_cost, reference, supplier_name, supplier:supplier_id(name), place:location_id(name)")
    .eq("business_id", businessId)
    .gt("total_cost", 0);
  if (place) q = q.eq("location_id", place);
  if (asOf) q = q.lt("received_at", `${nextDay(asOf)}T00:00:00Z`);
  const { data, error } = await q.order("received_at", { ascending: true }).limit(500);
  if (error) return null;
  const rows = data ?? [];
  const ids = rows.map((r) => r.id as string);
  const { data: paid } = ids.length
    ? await db.from("financial_event").select("source_id, occurred_at").eq("source_type", "stock_receipt").eq("kind", "expense").in("source_id", ids)
    : { data: [] };
  const cutoff = asOf ? `${nextDay(asOf)}T00:00:00Z` : null;
  const paidIds = new Set(
    (paid ?? []).filter((p) => !cutoff || new Date(p.occurred_at as string) < new Date(cutoff)).map((p) => p.source_id as string)
  );
  const one = <T,>(v: unknown) => (Array.isArray(v) ? v[0] : v) as T | null;
  const groups = new Map<string, SupplierDebt>();
  for (const r of rows) {
    if (paidIds.has(r.id as string)) continue;
    const name = one<{ name: string }>(r.supplier)?.name ?? ((r.supplier_name as string | null)?.trim() || null);
    const key = name ? name.toLowerCase() : "";
    const g = groups.get(key) ?? { supplier: name, owed: 0, deliveries: [] };
    g.owed += n(r.total_cost);
    g.deliveries.push({
      receiptId: r.id as string,
      receivedAt: r.received_at as string,
      total: n(r.total_cost),
      reference: (r.reference as string | null) ?? null,
      place: one<{ name: string }>(r.place)?.name ?? "",
    });
    groups.set(key, g);
  }
  return Array.from(groups.values()).sort((a, b) => b.owed - a.owed);
}

/** Category keys to the words the business reads (standard list and its own). */
export async function loadCategoryLabels(businessId: string): Promise<Map<string, string>> {
  const { data } = await supabaseServer()
    .from("financial_category")
    .select("key, label, business_id")
    .or(`business_id.is.null,business_id.eq.${businessId}`);
  return new Map((data ?? []).map((c) => [c.key as string, c.label as string]));
}

export function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export const KIND_LABEL: Record<string, string> = {
  money_received: "Money in",
  payment_reversed: "Payment reversed",
  refund_paid: "Refund paid",
  expense: "Expense",
  till_expense: "Paid out from the till",
  provider_fee: "Provider fee",
  settlement_received: "Paid out to your account",
  other_money_in: "Money in, not a sale",
};

// ---------------------------------------------------------------------------
// Money in and money out (Ascend Money spec v1.0, sections 4 and 5).
//
// One reading of financial_event on the cash basis: what the business
// recorded or a provider confirmed as money that moved, never what was only
// earned or owed. A settlement is basis 'transfer', so a payout is never
// counted as money in a second time (MO14). Read in pages so the totals
// cover every record; if there are more than FLOW_CAP rows the totals are
// not shown rather than shown short. Only GHS is added up; another currency
// is said apart (MO20).

const FLOW_PAGE = 1000;
const FLOW_CAP = 30000;

interface CashRow {
  occurred_at: string;
  kind: string;
  direction: "in" | "out";
  amount: number;
  method: string | null;
  verification: string;
  source_type: string;
  location_id: string | null;
  currency_code: string;
}

async function cashRows(businessId: string, from: string, to: string, place: string | null): Promise<CashRow[] | null> {
  const db = supabaseServer();
  const out: CashRow[] = [];
  for (let page = 0; page * FLOW_PAGE < FLOW_CAP; page++) {
    let q = db
      .from("financial_event")
      .select("id, occurred_at, kind, direction, amount, method, verification, source_type, location_id, currency_code")
      .eq("business_id", businessId)
      .eq("basis", "cash")
      .gte("occurred_at", `${from}T00:00:00Z`)
      .lt("occurred_at", `${nextDay(to)}T00:00:00Z`);
    if (place) q = q.eq("location_id", place);
    const { data, error } = await q.order("id").range(page * FLOW_PAGE, page * FLOW_PAGE + FLOW_PAGE - 1);
    if (error) return null;
    const rows = (data ?? []) as unknown as CashRow[];
    out.push(...rows);
    if (rows.length < FLOW_PAGE) return out;
  }
  return null; // too many to total honestly here
}

export interface MoneyFlows {
  /** notSales: money the owner put in, loans, other income (0216). Counted
   *  in money in, never in the sales lines beside it. */
  in: { total: number; cash: number; recordedOther: number; confirmed: number; notSales: number; count: number };
  /** bills: bills paid (0216); expenses: every other expense. */
  out: { total: number; expenses: number; bills: number; stock: number; till: number; refunds: number; fees: number; reversed: number; count: number };
  /** Records with no place, counted once in the whole-business view. */
  businessWide: { in: number; out: number };
  /** Money in another currency, never added to GHS. */
  otherCurrency: boolean;
}

export function sumFlows(rows: CashRow[]): MoneyFlows {
  const f: MoneyFlows = {
    in: { total: 0, cash: 0, recordedOther: 0, confirmed: 0, notSales: 0, count: 0 },
    out: { total: 0, expenses: 0, bills: 0, stock: 0, till: 0, refunds: 0, fees: 0, reversed: 0, count: 0 },
    businessWide: { in: 0, out: 0 },
    otherCurrency: false,
  };
  for (const r of rows) {
    if (r.currency_code !== "GHS") {
      f.otherCurrency = true;
      continue;
    }
    const a = n(r.amount);
    if (r.direction === "in") {
      f.in.total += a;
      f.in.count++;
      if (r.kind === "other_money_in") f.in.notSales += a;
      else if (r.verification === "payment_verified") f.in.confirmed += a;
      else if (r.method === "cash") f.in.cash += a;
      else f.in.recordedOther += a;
      if (!r.location_id) f.businessWide.in += a;
    } else {
      f.out.total += a;
      f.out.count++;
      if (r.kind === "expense" && r.source_type === "stock_receipt") f.out.stock += a;
      else if (r.kind === "expense" && r.source_type === "bill_payment") f.out.bills += a;
      else if (r.kind === "expense") f.out.expenses += a;
      else if (r.kind === "till_expense") f.out.till += a;
      else if (r.kind === "refund_paid") f.out.refunds += a;
      else if (r.kind === "provider_fee") f.out.fees += a;
      else f.out.reversed += a;
      if (!r.location_id) f.businessWide.out += a;
    }
  }
  const round = (x: number) => Math.round(x * 100) / 100;
  for (const side of [f.in, f.out, f.businessWide] as Array<Record<string, number>>) {
    for (const k of Object.keys(side)) if (k !== "count") side[k] = round(side[k]);
  }
  return f;
}

export async function loadFlows(businessId: string, from: string, to: string, place: string | null): Promise<MoneyFlows | null> {
  const rows = await cashRows(businessId, from, to, place);
  return rows ? sumFlows(rows) : null;
}

export interface MonthFlow {
  key: string;
  label: string;
  in: number;
  out: number;
}

/** The last `months` calendar months to today, oldest first (Accra is UTC+0). */
export async function loadMonthlyFlows(businessId: string, today: string, place: string | null, months = 6): Promise<MonthFlow[] | null> {
  const [y, m] = today.split("-").map(Number);
  const keys = Array.from({ length: months }, (_, i) => new Date(Date.UTC(y, m - 1 - (months - 1 - i), 1)).toISOString().slice(0, 7));
  const rows = await cashRows(businessId, `${keys[0]}-01`, today, place);
  if (!rows) return null;
  const by = new Map(keys.map((k) => [k, [] as CashRow[]]));
  for (const r of rows) by.get(r.occurred_at.slice(0, 7))?.push(r);
  return keys.map((k) => {
    const f = sumFlows(by.get(k) ?? []);
    const label = new Date(`${k}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
    return { key: k, label, in: f.in.total, out: f.out.total };
  });
}

/** Has this business ever recorded money going out other than a refund or a fee? */
export async function hasRecordedSpending(businessId: string): Promise<boolean> {
  const { count } = await supabaseServer()
    .from("financial_event")
    .select("id", { count: "exact", head: true })
    .eq("business_id", businessId)
    .in("kind", ["expense", "till_expense"]);
  return (count ?? 0) > 0;
}

export interface ShiftState {
  open: number;
  /** Closed in the period with a drawer that did not count out. */
  off: number;
}

export async function loadShiftState(businessId: string, from: string, to: string, place: string | null): Promise<ShiftState | null> {
  let q = supabaseServer()
    .from("pos_shift")
    .select("closed_at, cash_difference, opened_at")
    .eq("business_id", businessId)
    .lt("opened_at", `${nextDay(to)}T00:00:00Z`)
    .or(`closed_at.is.null,closed_at.gte.${from}T00:00:00Z`);
  if (place) q = q.eq("location_id", place);
  const { data, error } = await q.limit(1000);
  if (error) return null;
  const rows = (data ?? []) as Array<{ closed_at: string | null; cash_difference: number | null }>;
  return {
    open: rows.filter((r) => !r.closed_at).length,
    off: rows.filter((r) => r.closed_at && n(r.cash_difference) !== 0).length,
  };
}

export interface Settlement {
  awaiting: number;
  awaitingPayments: number;
  /** Has this business ever taken a provider-confirmed payment? */
  online: boolean;
}

/** Payouts are business-wide (a provider pays the business, not a place). */
export async function loadSettlement(businessId: string): Promise<Settlement | null> {
  const db = supabaseServer();
  const [{ data, error }, { count }] = await Promise.all([
    db.from("payment_settlement").select("amount").eq("business_id", businessId).eq("state", "awaiting").limit(2000),
    db.from("payment_settlement").select("payment_id", { count: "exact", head: true }).eq("business_id", businessId).neq("state", "in_hand"),
  ]);
  if (error) return null;
  const rows = (data ?? []) as Array<{ amount: number }>;
  return {
    awaiting: Math.round(rows.reduce((s, r) => s + n(r.amount), 0) * 100) / 100,
    awaitingPayments: rows.length,
    online: (count ?? 0) > 0,
  };
}

/** Deliveries that came in with no cost, so what is owed for them is unknown. */
export async function countUncostedDeliveries(businessId: string, place: string | null): Promise<number> {
  let q = supabaseServer()
    .from("stock_receipt")
    .select("id", { count: "exact", head: true })
    .eq("business_id", businessId)
    .is("total_cost", null)
    .eq("paid", false);
  if (place) q = q.eq("location_id", place);
  const { count } = await q;
  return count ?? 0;
}
