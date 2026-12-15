// Where a booking stands, as three separate things (Services spec v1.0, 7.1).
//
// The database keeps one booking_status (0003) that mixes the request, the
// reservation and the delivery, and keeps the deposit apart in
// deposit_required and deposit_paid. The spec asks that a screen never
// collapses them into one lifecycle, and also that the enum is not renamed
// without a migration. So the three dimensions are read from what is stored,
// here, once, and every Services screen asks this file.
//
// A cancelled booking can still have money to return; a confirmed booking can
// have a deposit outstanding; a completed job can have a balance owed; a
// no-show says nothing about whether a deposit is kept. Each of those stays
// representable because the dimensions are independent.

export type Tone = "teal" | "ok" | "warn" | "bad" | "info" | "mute";

export interface Dimension {
  key: string;
  text: string;
  tone: Tone;
}

export interface BookingFacts {
  status: string;
  model?: string | null;
  start: string | null;
  price: number | null;
  depositRequired: number;
  depositPaid: number;
  /** All money received against the booking, deposit included. */
  received?: number;
}

/** The request or reservation: is there a commitment, and on what terms. */
export function bookingState(b: Pick<BookingFacts, "status" | "start">): Dimension {
  switch (b.status) {
    case "requested":
      return { key: "request", text: b.start ? "Asked for a time" : "Request", tone: "warn" };
    case "quoted":
      return { key: "quoted", text: "Price sent, waiting", tone: "info" };
    case "cancelled":
      return { key: "cancelled", text: "Cancelled", tone: "mute" };
    default:
      // confirmed, in_progress, completed and no_show were all confirmed
      // bookings; what happened after is the delivery dimension.
      return { key: "confirmed", text: "Confirmed", tone: "teal" };
  }
}

/** The delivery: has the service happened. Only for a confirmed booking. */
export function deliveryState(b: Pick<BookingFacts, "status">): Dimension | null {
  switch (b.status) {
    case "confirmed":
      return { key: "not_started", text: "Not started", tone: "mute" };
    case "in_progress":
      return { key: "in_progress", text: "In progress", tone: "info" };
    case "completed":
      return { key: "completed", text: "Done", tone: "ok" };
    case "no_show":
      return { key: "no_show", text: "Did not come", tone: "bad" };
    default:
      return null;
  }
}

/** The money: what is agreed, received and still owed. Never a sale. */
export function moneyFacts(b: BookingFacts): { agreed: number | null; received: number; outstanding: number | null; depositOwed: number } {
  const received = Math.max(b.received ?? 0, b.depositPaid);
  const depositOwed = b.status === "cancelled" ? 0 : Math.max(0, b.depositRequired - b.depositPaid);
  const outstanding = b.price === null || b.status === "cancelled" ? null : Math.max(0, b.price - received);
  return { agreed: b.price, received, outstanding, depositOwed };
}

export function paymentState(b: BookingFacts): Dimension {
  const m = moneyFacts(b);
  if (b.status === "cancelled") {
    return m.received > 0.005 ? { key: "to_resolve", text: "Money to resolve", tone: "warn" } : { key: "none", text: "Nothing paid", tone: "mute" };
  }
  if (m.agreed === null) return { key: "not_agreed", text: "Price not agreed", tone: "mute" };
  if (m.agreed < 0.005) return { key: "free", text: "No payment", tone: "mute" };
  if (m.depositOwed > 0.005) return { key: "deposit_due", text: "Deposit not in", tone: "warn" };
  if (m.outstanding !== null && m.outstanding <= 0.005) return { key: "paid", text: "Paid", tone: "ok" };
  if (b.depositRequired > 0.005) return { key: "deposit_in", text: "Deposit in", tone: "teal" };
  if (m.received > 0.005) return { key: "part_paid", text: "Part paid", tone: "info" };
  return { key: "due_later", text: "Due on the day", tone: "mute" };
}

export type NextAction =
  | { kind: "review"; label: string }
  | { kind: "confirm"; label: string }
  | { kind: "deposit"; label: string }
  | { kind: "start"; label: string }
  | { kind: "complete"; label: string }
  | { kind: "balance"; label: string }
  | null;

/** The one next step a booking asks for (spec 6.3). Payment is never
 *  required where nothing is owed. */
export function nextAction(b: BookingFacts): NextAction {
  const m = moneyFacts(b);
  switch (b.status) {
    case "requested":
    case "quoted":
      return { kind: "review", label: "Review request" };
    case "confirmed":
      if (m.depositOwed > 0.005) return { kind: "deposit", label: "Request deposit" };
      return { kind: "start", label: "Start service" };
    case "in_progress":
      return { kind: "complete", label: "Complete service" };
    case "completed":
      return m.outstanding !== null && m.outstanding > 0.005 ? { kind: "balance", label: "Review balance" } : null;
    default:
      return null;
  }
}

export const SOURCE_LABEL: Record<string, string> = {
  booking_page: "Booking page",
  whatsapp: "WhatsApp",
  phone: "Phone call",
  walk_in: "Walk-in",
  referral: "Referral",
  merchant: "Entered by the team",
  other: "Other",
};

/** Price as the customer should read it (spec 5.3): never GHS 0 for a
 *  quotation, and a starting price says so. */
export type PriceMode = "fixed" | "free" | "from" | "quote";

export function priceModeOf(attrs: Record<string, unknown> | null | undefined, base: number | null, model?: string | null): PriceMode {
  const mode = attrs?.price_mode;
  if (mode === "fixed" || mode === "free" || mode === "from" || mode === "quote") return mode;
  if (model === "quote_first" && (base === null || base === 0)) return "quote";
  if (base === null) return "quote";
  if (base === 0) return "free";
  return "fixed";
}

export function priceText(mode: PriceMode, base: number | null, format: (n: number) => string): string {
  if (mode === "quote" || base === null) return "Price on quotation";
  if (mode === "free" || base === 0) return "Free";
  if (mode === "from") return `From ${format(base)}`;
  return format(base);
}

/** The three customer actions the spec offers, over the stored models. */
export type CustomerAction = "appointment" | "request" | "quotation";

export function customerActionOf(model: string | null | undefined, home: boolean): CustomerAction {
  if (model === "quote_first") return "quotation";
  if (home) return "request";
  return "appointment";
}

export const CUSTOMER_ACTION_LABEL: Record<CustomerAction, string> = {
  appointment: "Book an appointment",
  request: "Request a service",
  quotation: "Request a quotation",
};

/** Draft, live, paused or archived, from catalogue_item.active and two
 *  flags in service_attributes. Only live takes new bookings. */
export type Publication = "draft" | "live" | "paused" | "archived";

export function publicationOf(active: boolean, attrs: Record<string, unknown> | null | undefined): Publication {
  if (attrs?.archived === true) return "archived";
  if (active) return "live";
  if (attrs?.draft === true) return "draft";
  return "paused";
}
