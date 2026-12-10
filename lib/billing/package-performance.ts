// How each package version sells and what it earns (Package Builder, build
// order item 5): for Control Center only, never the owner. Worked out from
// what is already recorded: package quotes (0186), their orders, additions
// (0188), part and whole refunds (0167, 0189) and delivery costs (0192).

export interface PerfQuote {
  id: string;
  versionId: string;
  businessId: string;
  status: string;
  orderId: string | null;
  amount: number;
  heldUntil: string | null;
  changeOf: string | null;
  lines: Array<{ list_amount?: number | string; credit?: number | string }>;
}

export interface PerfOrder {
  id: string;
  status: string;
  amount: number;
  refundedAmount: number;
  recordedAt: string | null;
  deliveredAt: string | null;
}

export interface VersionPerformance {
  /** Businesses that were sent a quote on this version. */
  businessesQuoted: number;
  /** Quotes still held for an owner today. */
  openNow: number;
  paid: number;
  /** Paid over businesses quoted, 0 to 1; null before any quote. */
  conversion: number | null;
  /** Average price below list on paid packages, 0 to 1 (credits for days already held are not discount). */
  averageDiscount: number | null;
  /** Average days from payment to acceptance, over packages accepted. */
  averageDeliveryDays: number | null;
  delivered: number;
  /** What was paid for its packages and their additions, less refunds. */
  kept: number;
  cost: number;
  margin: number;
  /** Paid packages with at least one cost recorded: a margin without costs is not a margin. */
  withCosts: number;
}

const n = (x: unknown) => (x == null || x === "" ? 0 : Number(x));

export function versionPerformance(
  versionId: string,
  quotes: PerfQuote[],
  orders: Map<string, PerfOrder>,
  partRefunds: Map<string, number>,
  costs: Map<string, number>,
  now = Date.now(),
): VersionPerformance {
  const mine = quotes.filter((q) => q.versionId === versionId && !q.changeOf);
  const paidQuotes = mine.filter((q) => q.orderId && orders.get(q.orderId)?.status === "paid");
  const businesses = new Set(mine.map((q) => q.businessId));

  const discounts: number[] = [];
  const delivery: number[] = [];
  let kept = 0;
  let cost = 0;
  let withCosts = 0;
  for (const q of paidQuotes) {
    const o = orders.get(q.orderId as string) as PerfOrder;
    const list = q.lines.reduce((s, l) => s + n(l.list_amount), 0);
    const credit = q.lines.reduce((s, l) => s + n(l.credit), 0);
    if (list > 0) discounts.push(Math.max(0, 1 - (q.amount + credit) / list));
    if (o.recordedAt && o.deliveredAt) delivery.push((new Date(o.deliveredAt).getTime() - new Date(o.recordedAt).getTime()) / 864e5);
    const additions = quotes
      .filter((c) => c.changeOf === o.id && c.orderId)
      .map((c) => orders.get(c.orderId as string))
      .filter((x): x is PerfOrder => !!x && x.status === "paid");
    kept += o.amount - o.refundedAmount + additions.reduce((s, a) => s + a.amount - a.refundedAmount, 0) - (partRefunds.get(o.id) ?? 0);
    const c = costs.get(o.id) ?? 0;
    cost += c;
    if (c > 0) withCosts += 1;
  }
  const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  const round = (x: number) => Math.round(x * 100) / 100;
  return {
    businessesQuoted: businesses.size,
    openNow: mine.filter((q) => q.status === "open" && q.heldUntil && new Date(q.heldUntil).getTime() > now).length,
    paid: paidQuotes.length,
    conversion: businesses.size ? paidQuotes.length / businesses.size : null,
    averageDiscount: avg(discounts),
    averageDeliveryDays: avg(delivery),
    delivered: delivery.length,
    kept: round(kept),
    cost: round(cost),
    margin: round(kept - cost),
    withCosts,
  };
}
