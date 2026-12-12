// One order, read three ways (Shop spec v1.0, section 9). The database keeps
// one status per shop_order (advance_shop_order is the only writer); these
// are views of it, not new states. Payment comes from payment rows, never
// from the status: paid does not mean delivered, delivered does not mean paid.
//
// Pure, so the Orders list in the browser and the counts on the server read
// orders the same way. Overview, the Orders tab badge and the queues all
// come from here (SHX-31).

export type Queue = "new" | "progress" | "ready" | "completed" | "closed";

export const OPEN = ["pending", "confirmed", "preparing", "ready", "out_for_delivery"] as const;

/** Which queue an order sits in. Completed means handed over, paid or not. */
export function queueOf(status: string): Queue {
  if (status === "pending") return "new";
  if (status === "confirmed" || status === "preparing") return "progress";
  if (status === "ready" || status === "out_for_delivery") return "ready";
  if (status === "fulfilled") return "completed";
  return "closed";
}

/** The order decision, as the merchant reads it. */
export const DECISION: Record<string, string> = {
  pending: "Awaiting confirmation",
  confirmed: "Confirmed",
  preparing: "Confirmed",
  ready: "Confirmed",
  out_for_delivery: "Confirmed",
  fulfilled: "Completed",
  cancelled: "Cancelled",
  refunded: "Cancelled",
};

/** Where the order is in getting to the customer. */
export function fulfilmentLabel(status: string, fulfilment: string): string {
  switch (status) {
    case "pending":
    case "confirmed":
      return "Not started";
    case "preparing":
      return "Preparing";
    case "ready":
      return fulfilment === "pickup" ? "Ready for pickup" : "Ready to send";
    case "out_for_delivery":
      return "Out for delivery";
    case "fulfilled":
      return fulfilment === "pickup" ? "Collected" : "Delivered";
    case "refunded":
      return "Returned";
    default:
      return "Stopped";
  }
}

export type Tone = "ok" | "warn" | "bad" | "info" | "mute" | "teal";

/** Where the money stands. Unpaid until money is recorded against it. */
export function paymentOf(o: { status: string; total: number; paid: number }): { text: string; tone: Tone; due: number } {
  const due = Math.max(0, o.total - o.paid);
  if (o.status === "refunded") return { text: "Refunded", tone: "mute", due: 0 };
  if (o.status === "cancelled") return { text: o.paid > 0.005 ? "Paid, needs a refund" : "Nothing owed", tone: o.paid > 0.005 ? "bad" : "mute", due: 0 };
  if (due <= 0.005) return { text: "Paid", tone: "ok", due: 0 };
  if (o.paid > 0.005) return { text: "Partly paid", tone: "info", due };
  if (o.status === "fulfilled") return { text: "Payment due", tone: "bad", due };
  return { text: "Unpaid", tone: "warn", due };
}

/** Handed over with money still owed: the Payment due filter. */
export function paymentDue(o: { status: string; total: number; paid: number }): boolean {
  return o.status === "fulfilled" && o.total - o.paid > 0.005;
}

const DAY = 864e5;

/** Whole days since the customer placed it, from the order's own time. */
export function ageDays(placedAt: string, now = Date.now()): number {
  return Math.max(0, Math.floor((now - new Date(placedAt).getTime()) / DAY));
}

/**
 * Waiting so long that the customer's order may no longer stand: price,
 * stock and their interest all need a fresh check before confirming
 * (spec 9.1). Three days is the pilot's "evaluate" point, not an expiry:
 * nothing is cancelled because of it.
 */
export const STALE_DAYS = 3;
export const isStale = (o: { status: string; placedAt: string }, now = Date.now()) => o.status === "pending" && ageDays(o.placedAt, now) >= STALE_DAYS;

/** "Today", "1 day", "15 days". */
export function ageText(placedAt: string, now = Date.now()): string {
  const d = ageDays(placedAt, now);
  if (d === 0) {
    const h = Math.floor((now - new Date(placedAt).getTime()) / 36e5);
    return h < 1 ? "Just now" : `${h} hr`;
  }
  return `${d} day${d === 1 ? "" : "s"}`;
}

/** The one next step, matching what advance_shop_order accepts. */
export function nextStep(status: string, fulfilment: string): { to: string; label: string } | null {
  switch (status) {
    case "pending":
      return { to: "confirmed", label: "Confirm order" };
    case "confirmed":
      return { to: "preparing", label: "Start preparing" };
    case "preparing":
      return { to: "ready", label: "Mark ready" };
    case "ready":
      return fulfilment === "pickup" ? { to: "fulfilled", label: "Confirm pickup" } : { to: "out_for_delivery", label: "Send for delivery" };
    case "out_for_delivery":
      return { to: "fulfilled", label: "Confirm delivered" };
    default:
      return null;
  }
}

/** The short order reference customers see on tracking. */
export const shortRef = (id: string) => id.slice(0, 8).toUpperCase();
