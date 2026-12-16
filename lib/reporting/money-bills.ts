import "server-only";

// Bills to pay beyond suppliers (Ascend Money spec v1.0, section 9, phase
// two; 0216) and the receipts kept against money records. Reads only.
//
// A bill's state is worked out here, never stored: paid and part paid from
// its payments, overdue from its due day. With `asOf`, everything is as it
// stood at the end of that day (Accra), from the days Ascend keeps: the day
// a bill came, the day each payment was made and when a bill was cancelled
// (spec 4.1). Bills and payments recorded later but dated earlier are
// counted on their dates: the view is the past as Ascend knows it now.

import { supabaseServer } from "@/lib/supabase";
import { nextDay } from "@/lib/reporting/money";

export type BillState = "outstanding" | "part_paid" | "overdue" | "disputed" | "paid" | "cancelled";

export interface BillPayment {
  id: string;
  amount: number;
  paidOn: string;
  method: string;
}

export interface BillRow {
  id: string;
  payee: string;
  category: string;
  amount: number;
  paid: number;
  outstanding: number;
  issuedOn: string;
  dueOn: string | null;
  state: BillState;
  disputed: boolean;
  stateNote: string | null;
  reference: string | null;
  note: string | null;
  locationId: string | null;
  place: string | null;
  payments: BillPayment[];
  cancelledAt: string | null;
}

const n = (v: unknown) => Number(v ?? 0);
const round = (x: number) => Math.round(x * 100) / 100;
const one = <T,>(v: unknown) => (Array.isArray(v) ? v[0] : v) as T | null;

/** Every bill (0216), as of today or the end of `asOf`. Null when the table is
 *  not there yet (before 0216 runs) or cannot be read. */
export async function loadBills(businessId: string, place: string | null, today: string, asOf: string | null = null): Promise<BillRow[] | null> {
  const db = supabaseServer();
  const day = asOf ?? today;
  let q = db
    .from("bill")
    .select("id, payee, category, amount, issued_on, due_on, state, state_note, reference, note, location_id, cancelled_at, place:location_id(name)")
    .eq("business_id", businessId)
    .lte("issued_on", day);
  if (place) q = q.eq("location_id", place);
  const { data, error } = await q.order("issued_on", { ascending: true }).limit(1000);
  // Before 0216 runs there are no bills to show, which is not a failure.
  if (error) return notThereYet(error) ? [] : null;
  const rows = data ?? [];
  const ids = rows.map((r) => r.id as string);
  const pays: Array<{ id: string; bill_id: string; amount: number; paid_on: string; method: string }> = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data: p, error: pe } = await db
      .from("bill_payment")
      .select("id, bill_id, amount, paid_on, method")
      .in("bill_id", ids.slice(i, i + 200))
      .lte("paid_on", day)
      .order("paid_on");
    if (pe) return null;
    pays.push(...((p ?? []) as typeof pays));
  }
  const byBill = new Map<string, BillPayment[]>();
  for (const p of pays) {
    const list = byBill.get(p.bill_id) ?? [];
    list.push({ id: p.id, amount: n(p.amount), paidOn: p.paid_on, method: p.method });
    byBill.set(p.bill_id, list);
  }
  const cutoff = new Date(`${nextDay(day)}T00:00:00Z`);
  return rows.map((r) => {
    const payments = byBill.get(r.id as string) ?? [];
    const amount = n(r.amount);
    const paid = round(payments.reduce((s, p) => s + p.amount, 0));
    const cancelledAt = (r.cancelled_at as string | null) ?? null;
    const cancelled = !!cancelledAt && new Date(cancelledAt) < cutoff;
    const outstanding = cancelled ? 0 : round(Math.max(0, amount - paid));
    const dueOn = (r.due_on as string | null) ?? null;
    // A dispute is only known as it stands now, so it shows on today's view.
    const disputed = !asOf && r.state === "disputed";
    let state: BillState;
    if (cancelled) state = "cancelled";
    else if (outstanding <= 0) state = "paid";
    else if (disputed) state = "disputed";
    else if (dueOn && dueOn < day) state = "overdue";
    else if (paid > 0) state = "part_paid";
    else state = "outstanding";
    return {
      id: r.id as string,
      payee: String(r.payee),
      category: String(r.category),
      amount,
      paid,
      outstanding,
      issuedOn: String(r.issued_on),
      dueOn,
      state,
      disputed,
      stateNote: (r.state_note as string | null) ?? null,
      reference: (r.reference as string | null) ?? null,
      note: (r.note as string | null) ?? null,
      locationId: (r.location_id as string | null) ?? null,
      place: one<{ name: string }>(r.place)?.name ?? null,
      payments,
      cancelledAt: cancelled ? cancelledAt : null,
    };
  });
}

function notThereYet(error: { code?: string; message?: string }): boolean {
  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|Could not find the table/.test(error.message ?? "");
}

export function billsOwed(bills: BillRow[]): { total: number; count: number; overdue: number } {
  const open = bills.filter((b) => b.outstanding > 0);
  return {
    total: round(open.reduce((s, b) => s + b.outstanding, 0)),
    count: open.length,
    overdue: round(open.filter((b) => b.state === "overdue").reduce((s, b) => s + b.outstanding, 0)),
  };
}

// ---------------------------------------------------------------- receipts --

export type ReceiptOwner = "expense" | "bill" | "bill_payment" | "other_money_in";

export interface Receipt {
  id: string;
  mediaType: string;
}

/** Receipts still attached to each of these records. Empty when 0216 is not run. */
export async function loadReceipts(businessId: string, ownerType: ReceiptOwner, ids: string[]): Promise<Map<string, Receipt[]>> {
  const out = new Map<string, Receipt[]>();
  if (!ids.length) return out;
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabaseServer()
      .from("money_attachment")
      .select("id, owner_id, media_type")
      .eq("business_id", businessId)
      .eq("owner_type", ownerType)
      .in("owner_id", ids.slice(i, i + 200))
      .is("removed_at", null)
      .order("created_at");
    if (error) return out;
    for (const r of data ?? []) {
      const list = out.get(r.owner_id as string) ?? [];
      list.push({ id: r.id as string, mediaType: String(r.media_type) });
      out.set(r.owner_id as string, list);
    }
  }
  return out;
}

/** Receipts for money movements, keyed by the movement's source id. Only
 *  expenses, bill payments and money in carry receipts. */
export async function loadMovementReceipts(
  businessId: string,
  rows: Array<{ sourceType: string; sourceId: string }>
): Promise<Map<string, Receipt[]>> {
  const types: ReceiptOwner[] = ["expense", "bill_payment", "other_money_in"];
  const maps = await Promise.all(
    types.map((t) => loadReceipts(businessId, t, rows.filter((r) => r.sourceType === t).map((r) => r.sourceId)))
  );
  const out = new Map<string, Receipt[]>();
  for (const m of maps) m.forEach((v, k) => out.set(k, v));
  return out;
}

export const RECEIPT_OWNERS = new Set<ReceiptOwner>(["expense", "bill", "bill_payment", "other_money_in"]);
