// Customer figures, defined once (Customers spec v1.0, section 6). The
// database applies the same rules in customer_relationships() (0210); this
// file is the same rule for the screens that read rows directly: a single
// customer's profile, and the list until 0210 has run.
//
// A purchase is a commercial transaction from the commerce core that has
// been earned (a till sale completed, a Shop order fulfilled, a booking
// completed, an invoice issued), is not cancelled, reversed or refunded,
// and has not been given back in full by credits, returns or refunds. One
// transaction is one purchase however many payments, receipts or invoices
// it carries. Pending orders, quotations, bookings not yet done and
// messages are never purchases, and never "visits".

export interface CoreTransaction {
  id: string;
  customer_id: string | null;
  total: number | string;
  status: string;
  earned_at: string | null;
}

export interface CoreAdjustment {
  transaction_id: string;
  kind: string;
  amount: number | string;
}

const NOT_A_PURCHASE = new Set(["draft", "cancelled", "reversed", "refunded"]);
const GIVES_BACK = new Set(["credit", "return", "refund", "reversal"]);

/** Earned dates of each customer's qualifying purchases, oldest first. */
export function purchasesByCustomer(transactions: CoreTransaction[], adjustments: CoreAdjustment[]): Map<string, string[]> {
  const givenBack = new Map<string, number>();
  for (const a of adjustments) {
    if (GIVES_BACK.has(a.kind)) givenBack.set(a.transaction_id, (givenBack.get(a.transaction_id) ?? 0) + Number(a.amount));
  }
  const out = new Map<string, string[]>();
  for (const t of transactions) {
    if (!t.customer_id || !t.earned_at || NOT_A_PURCHASE.has(t.status)) continue;
    if (!(Number(t.total) > (givenBack.get(t.id) ?? 0))) continue;
    const list = out.get(t.customer_id) ?? [];
    list.push(t.earned_at);
    out.set(t.customer_id, list);
  }
  for (const list of Array.from(out.values())) list.sort();
  return out;
}

/** Below this many buyers a percentage says more than the numbers do
 *  (6, provisional UI rule): show counts instead. */
export const MIN_BUYERS_FOR_RATE = 10;

/** The observed gap between purchases, in days, only with three or more
 *  distinct purchase days (two gaps). Descriptive, never a prediction. */
export function observedInterval(purchaseDates: string[]): number | null {
  const days = Array.from(new Set(purchaseDates.map((iso) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Africa/Accra" })))).sort();
  if (days.length < 3) return null;
  const t = days.map((d) => new Date(`${d}T00:00:00Z`).getTime());
  const gaps = t.slice(1).map((x, i) => (x - t[i]) / 864e5);
  return Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length);
}

export type MarketingStatus = "opted_in" | "not_opted_in" | "opted_out" | "needs_checking";

/** The same reading as customer_relationships() (0210). Opted in only where
 *  the standing record says how they agreed; a bare tick from before is kept
 *  but asked about again. */
export function marketingStatus(
  flag: boolean,
  optOutAt: string | null,
  latest: { withdrawn_at: string | null; source: string | null; evidence: Record<string, unknown> | null } | null
): MarketingStatus {
  if (optOutAt) return "opted_out";
  if (!latest) return flag ? "needs_checking" : "not_opted_in";
  if (latest.withdrawn_at) return "opted_out";
  if (latest.source === "shop_checkout" || (latest.evidence && "method" in latest.evidence)) return "opted_in";
  return "needs_checking";
}

export const MARKETING_LABEL: Record<MarketingStatus, string> = {
  opted_in: "Opted in",
  not_opted_in: "Not opted in",
  opted_out: "Opted out",
  needs_checking: "Needs checking",
};

export const ACTIVITY_LABEL: Record<string, string> = {
  sale: "Counter sale",
  order: "Shop order",
  booking: "Booking",
  document: "Document",
  payment: "Payment",
};
