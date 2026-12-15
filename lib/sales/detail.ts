import "server-only";

// One sale, everything that happened to it (Sales spec v1.0, 7). Reads only.
// The original lines as they were sold, every payment with where its proof
// came from, what is still owed, what came off it, and the records it is
// tied to. Actions are links into the product that already does the work:
// Sales never posts a payment, a refund or a correction of its own.

import { supabaseServer } from "@/lib/supabase";
import { orderRef } from "@/lib/shop/tracking";
import { bookingRef } from "@/lib/services/booking-link";
import type { Tone } from "@/components/shell/Parts";
import { CHANNEL_LABEL, METHOD_LABEL, memberNames, payState, referenceOf } from "./workspace";

export interface DetailLine {
  name: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  tax: number;
  total: number;
  priceNote: string | null;
}

export interface DetailPayment {
  id: string;
  method: string;
  amount: number;
  at: string;
  /** Where the proof came from, said plainly. */
  proof: string;
  tone: Tone;
  reference: string | null;
  by: string | null;
  reversed: boolean;
}

export interface DetailAdjustment {
  kind: string;
  label: string;
  amount: number;
  reason: string;
  at: string;
  by: string | null;
}

export interface DetailLink {
  label: string;
  detail: string;
  href: string | null;
}

export interface DetailAction {
  label: string;
  href: string;
  why: string;
}

export interface SaleDetail {
  id: string;
  reference: string;
  originType: string;
  originId: string;
  channelLabel: string;
  device: string | null;
  place: string | null;
  status: string;
  statusLabel: { text: string; tone: Tone };
  earnedAt: string | null;
  occurredAt: string;
  currency: string;
  subtotal: number;
  discount: number;
  tax: number;
  charges: number;
  total: number;
  customer: { id: string; name: string } | null;
  soldBy: string | null;
  lines: DetailLine[];
  money: {
    due: number;
    paid: number;
    outstanding: number;
    credited: number;
    refunded: number;
    hasObligation: boolean;
  };
  pay: { text: string; tone: Tone };
  payments: DetailPayment[];
  adjustments: DetailAdjustment[];
  links: DetailLink[];
  refunds: Array<{ id: string; status: string; at: string; decidedAt: string | null; amount: number | null; handedBack: boolean }>;
  actions: DetailAction[];
  activity: Array<{ id: string; title: string; at: string; tone: Tone }>;
}

const STATUS_LABEL: Record<string, { text: string; tone: Tone }> = {
  completed: { text: "Completed", tone: "ok" },
  fulfilled: { text: "Fulfilled", tone: "ok" },
  confirmed: { text: "Confirmed", tone: "teal" },
  partially_fulfilled: { text: "Partly fulfilled", tone: "info" },
  pending: { text: "Pending", tone: "mute" },
  partially_refunded: { text: "Part refunded", tone: "mute" },
  refunded: { text: "Refunded", tone: "mute" },
  disputed: { text: "Under review", tone: "bad" },
  reversed: { text: "Reversed", tone: "mute" },
  cancelled: { text: "Cancelled", tone: "mute" },
};

const ADJUSTMENT_LABEL: Record<string, string> = {
  refund: "Refund",
  overpayment_refund: "Extra payment given back",
  credit: "Credit",
  return: "Return",
  reversal: "Reversal",
};

const PRICE_NOTE: Record<string, string> = {
  manual_override: "Price changed at the till",
  shop_override: "Shop price",
  quote: "Price from a quote",
};

/** Masks all but the last four characters of a provider reference. */
function mask(ref: string | null): string | null {
  if (!ref) return null;
  const s = ref.trim();
  return s.length <= 4 ? s : `•••${s.slice(-4)}`;
}

/** The sale, or null when it is not this business's (or not in the place
 *  this person may see). Throws if the core could not be read. */
export async function loadSaleDetail(businessId: string, id: string, placeId: string | null): Promise<SaleDetail | null> {
  const db = supabaseServer();
  const { data: t, error } = await db
    .from("commercial_transaction")
    .select("id, channel, origin_type, origin_id, location_id, customer_id, currency_code, subtotal, discount_total, tax_total, charges_total, total, status, product_status, earned_at, occurred_at, actor_membership_id, location:location_id(name)")
    .eq("id", id)
    .eq("business_id", businessId)
    .maybeSingle();
  if (error) throw error;
  if (!t) return null;
  // A member limited to one place never learns a record elsewhere exists.
  if (placeId && t.location_id && t.location_id !== placeId) return null;

  const originType = t.origin_type as string;
  const originId = t.origin_id as string;

  const [lines, balances, obligations, adjustments, sale, doc, customer, docs, approvals] = await Promise.all([
    db
      .from("transaction_line")
      .select("line_number, description, quantity, unit_price, discount, tax, line_total, price_source")
      .eq("transaction_id", id)
      .order("line_number"),
    db.from("obligation_balance").select("amount_due, amount_paid, outstanding, amount_credited, amount_refunded, status").eq("transaction_id", id),
    db.from("payment_obligation").select("id").eq("transaction_id", id),
    db.from("commerce_adjustment").select("id, kind, amount, reason, occurred_at, actor_membership_id").eq("transaction_id", id).order("occurred_at"),
    originType === "sale"
      ? db.from("sale").select("id, receipt_number, device_id, shift_id, cashier_membership_id, reversal_of, status").eq("id", originId).maybeSingle()
      : Promise.resolve({ data: null }),
    originType === "document" ? db.from("document").select("id, number, status").eq("id", originId).maybeSingle() : Promise.resolve({ data: null }),
    t.customer_id ? db.from("customer").select("id, display_name").eq("id", t.customer_id as string).maybeSingle() : Promise.resolve({ data: null }),
    db
      .from("document")
      .select("id, type, number, status, issued_at")
      .eq("business_id", businessId)
      .eq("source_entity_type", originType)
      .eq("source_entity_id", originId)
      .order("created_at"),
    originType === "sale"
      ? db.from("approval_request").select("id, status, amount, created_at, decided_at").eq("business_id", businessId).eq("kind", "refund").eq("source_entity_type", "sale").eq("source_entity_id", originId).order("created_at")
      : Promise.resolve({ data: [] as Array<{ id: string; status: string; amount: number | null; created_at: string; decided_at: string | null }> }),
  ]);

  const oblIds = (obligations.data ?? []).map((o) => o.id as string);
  const allocations = oblIds.length ? (await db.from("payment_allocation").select("payment_id").in("obligation_id", oblIds)).data ?? [] : [];
  // Payments are read by their link to the source too, so a payment made
  // before an obligation existed is not lost from view.
  const [byAllocation, bySource] = await Promise.all([
    allocations.length
      ? db
          .from("payment")
          .select("id, method, amount, status, verification, provider_reference, occurred_at, reversal_of, actor_membership_id")
          .in("id", Array.from(new Set(allocations.map((a) => a.payment_id as string))))
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    db
      .from("payment")
      .select("id, method, amount, status, verification, provider_reference, occurred_at, reversal_of, actor_membership_id")
      .eq("business_id", businessId)
      .eq("source_entity_type", originType)
      .eq("source_entity_id", originId),
  ]);
  const payRows = new Map<string, Record<string, unknown>>();
  for (const p of [...(byAllocation.data ?? []), ...(bySource.data ?? [])] as Array<Record<string, unknown>>) payRows.set(p.id as string, p);
  const pays = Array.from(payRows.values()).sort((a, b) => String(a.occurred_at).localeCompare(String(b.occurred_at)));

  const saleRow = sale.data as { id: string; receipt_number: string | null; device_id: string | null; shift_id: string | null; cashier_membership_id: string | null } | null;
  const [device, shift, payouts, reversalSale] = await Promise.all([
    saleRow?.device_id ? db.from("device_registration").select("label, mode").eq("id", saleRow.device_id).maybeSingle() : Promise.resolve({ data: null }),
    saleRow?.shift_id ? db.from("pos_shift").select("id, status, opened_at, closed_at").eq("id", saleRow.shift_id).maybeSingle() : Promise.resolve({ data: null }),
    (approvals.data ?? []).length
      ? db.from("till_refund_payout").select("approval_id").in("approval_id", (approvals.data ?? []).map((a) => a.id as string)).then((r) => (r.error ? null : r.data ?? []))
      : Promise.resolve([] as Array<{ approval_id: string }>),
    saleRow ? db.from("sale").select("id, receipt_number, occurred_at").eq("reversal_of", saleRow.id).maybeSingle() : Promise.resolve({ data: null }),
  ]);

  const people = await memberNames(
    db,
    Array.from(
      new Set(
        [
          t.actor_membership_id as string | null,
          saleRow?.cashier_membership_id ?? null,
          ...pays.map((p) => p.actor_membership_id as string | null),
          ...(adjustments.data ?? []).map((a) => a.actor_membership_id as string | null),
        ].filter((x): x is string => !!x)
      )
    )
  );

  const live = (balances.data ?? []).filter((b) => !["cancelled", "written_off"].includes(b.status as string));
  const sum = (k: string) => Math.round(live.reduce((n, b) => n + Number((b as Record<string, unknown>)[k] ?? 0), 0) * 100) / 100;
  const money = {
    due: sum("amount_due"),
    paid: sum("amount_paid"),
    outstanding: sum("outstanding"),
    credited: sum("amount_credited"),
    refunded: sum("amount_refunded"),
    hasObligation: live.length > 0,
  };

  const payments: DetailPayment[] = pays
    .filter((p) => p.status === "confirmed" || p.status === "refunded" || p.reversal_of)
    .map((p) => {
      const provider = p.verification === "provider_confirmed";
      const external = p.method === "mobile_money" && p.verification === "merchant_declared";
      return {
        id: p.id as string,
        method: METHOD_LABEL[p.method as string] ?? String(p.method),
        amount: Number(p.amount),
        at: p.occurred_at as string,
        proof: p.reversal_of
          ? "Money given back"
          : provider
            ? "Payment confirmed by the provider"
            : external
              ? "MoMo recorded externally. Reconciliation needed."
              : p.verification === "customer_confirmed"
                ? "Confirmed by the customer"
                : p.method === "cash" && shift.data && (shift.data as { status: string }).status === "open"
                  ? "Cash recorded; shift not reconciled."
                  : "Recorded by the business",
        tone: p.reversal_of ? "mute" : provider ? "ok" : external ? "warn" : "teal",
        reference: mask(p.provider_reference as string | null),
        by: p.actor_membership_id ? people.get(p.actor_membership_id as string) ?? null : null,
        reversed: !!p.reversal_of,
      };
    });

  const adj: DetailAdjustment[] = (adjustments.data ?? []).map((a) => ({
    kind: a.kind as string,
    label: ADJUSTMENT_LABEL[a.kind as string] ?? String(a.kind),
    amount: Number(a.amount),
    reason: a.reason as string,
    at: a.occurred_at as string,
    by: a.actor_membership_id ? people.get(a.actor_membership_id as string) ?? null : null,
  }));

  const paidOut = new Set(((payouts as Array<{ approval_id: string }> | null) ?? []).map((p) => p.approval_id));
  const refunds = (approvals.data ?? []).map((a) => ({
    id: a.id as string,
    status: a.status as string,
    at: a.created_at as string,
    decidedAt: (a.decided_at as string | null) ?? null,
    amount: a.amount === null ? null : Number(a.amount),
    handedBack: paidOut.has(a.id as string),
  }));

  // Related records, each opening where it lives.
  const links: DetailLink[] = [];
  if (originType === "shop_order") links.push({ label: `Shop order ${orderRef(originId)}`, detail: "Delivery or pickup, and the order's own history", href: `/orders/${originId}` });
  if (originType === "service_booking") links.push({ label: `Booking ${bookingRef(originId)}`, detail: "The booking, its deposit and the work done", href: `/bookings/${originId}` });
  if (originType === "document" && doc.data) links.push({ label: `Invoice ${(doc.data as { number: string | null }).number ?? ""}`.trim(), detail: "The invoice as issued", href: `/documents/${originId}` });
  for (const d of (docs.data ?? []) as Array<{ id: string; type: string; number: string | null; status: string }>) {
    const kind = d.type === "receipt" ? "Receipt" : d.type === "invoice" ? "Invoice" : d.type === "credit_note" ? "Credit note" : "Document";
    links.push({ label: `${kind} ${d.number ?? "(draft)"}`, detail: d.status === "voided" ? "Voided. The original stays on record." : "Opens the issued copy", href: `/documents/${d.id}` });
  }
  if (customer.data) links.push({ label: (customer.data as { display_name: string | null }).display_name ?? "Customer", detail: "Their history and what they owe", href: `/customers/${(customer.data as { id: string }).id}` });
  if (shift.data) {
    const s = shift.data as { status: string; opened_at: string };
    links.push({ label: "Till shift", detail: s.status === "open" ? "Still open. Cash is counted when it closes." : "Closed and counted", href: "/sales?tab=shifts" });
  }
  if (reversalSale.data) {
    const r = reversalSale.data as { receipt_number: string | null };
    links.push({ label: `Reversal ${r.receipt_number ?? ""}`.trim(), detail: "The record that undid this sale. The original is kept.", href: null });
  }
  for (const r of refunds) {
    links.push({ label: "Refund request", detail: refundWords(r), href: `/work/approvals?id=${r.id}` });
  }

  // The next thing to do, from what is actually true. One primary action;
  // the owning product does the work.
  const actions: DetailAction[] = [];
  const status = t.status as string;
  if (money.hasObligation && money.outstanding > 0.004 && !["reversed", "refunded", "cancelled"].includes(status)) {
    if (originType === "shop_order") actions.push({ label: "Record payment on the order", href: `/orders/${originId}`, why: "Amount still to collect" });
    else if (originType === "service_booking") actions.push({ label: "Record payment on the booking", href: `/bookings/${originId}`, why: "Amount still to collect" });
    else if (originType === "document") actions.push({ label: "Record payment on the invoice", href: `/documents/${originId}`, why: "Amount still to collect" });
    else actions.push({ label: "See what is owed", href: "/money/owed", why: "Amount still to collect" });
  }
  const pendingRefund = refunds.find((r) => r.status === "requested");
  if (pendingRefund) actions.push({ label: "Open the refund request", href: `/work/approvals?id=${pendingRefund.id}`, why: "A refund is awaiting approval" });
  const receipt = ((docs.data ?? []) as Array<{ id: string; type: string }>).find((d) => d.type === "receipt");
  if (receipt) actions.push({ label: "View the receipt", href: `/documents/${receipt.id}`, why: "Print or share the receipt as issued" });
  else if (originType === "shop_order") actions.push({ label: "Open the order", href: `/orders/${originId}`, why: "The order owns delivery and pickup" });
  else if (originType === "service_booking") actions.push({ label: "Open the booking", href: `/bookings/${originId}`, why: "The booking owns the work and its deposit" });
  else if (originType === "document") actions.push({ label: "Open the invoice", href: `/documents/${originId}`, why: "The invoice as issued" });

  const pays_ = pays
    .filter((p) => p.status === "confirmed" && !p.reversal_of)
    .map((p) => ({ method: String(p.method), verification: String(p.verification), amount: Number(p.amount) }));

  const activity: SaleDetail["activity"] = [];
  activity.push({ id: "made", title: originType === "sale" ? "Sold" : originType === "shop_order" ? "Order placed" : originType === "service_booking" ? "Booked" : "Invoice made", at: t.occurred_at as string, tone: "teal" });
  if (t.earned_at && t.earned_at !== t.occurred_at) {
    activity.push({ id: "earned", title: originType === "shop_order" ? "Order fulfilled, counted as a sale" : originType === "service_booking" ? "Work done, counted as a sale" : originType === "document" ? "Invoice issued, counted as a sale" : "Counted as a sale", at: t.earned_at as string, tone: "ok" });
  }
  for (const p of payments) activity.push({ id: `p${p.id}`, title: `${p.reversed ? "Given back" : "Paid"} ${p.method}${p.by ? `, recorded by ${p.by}` : ""}`, at: p.at, tone: p.tone });
  for (const a of adj) activity.push({ id: `a${a.at}${a.kind}`, title: `${a.label}: ${a.reason}`, at: a.at, tone: "mute" });
  for (const r of refunds) {
    activity.push({ id: `r${r.id}`, title: "Refund asked for", at: r.at, tone: "info" });
    if (r.decidedAt) activity.push({ id: `d${r.id}`, title: r.status === "approved" ? "Refund approved" : r.status === "rejected" ? "Refund turned down" : "Refund request closed", at: r.decidedAt, tone: r.status === "approved" ? "ok" : "mute" });
  }
  for (const d of (docs.data ?? []) as Array<{ id: string; type: string; number: string | null; issued_at: string | null }>) {
    if (d.issued_at) activity.push({ id: `doc${d.id}`, title: `${d.type === "receipt" ? "Receipt" : "Document"} ${d.number ?? ""} issued`.trim(), at: d.issued_at, tone: "mute" });
  }
  activity.sort((a, b) => a.at.localeCompare(b.at));

  const dev = device.data as { label: string | null; mode: string } | null;
  return {
    id: t.id as string,
    reference: referenceOf({ origin_type: originType, origin_id: originId }, saleRow?.receipt_number, (doc.data as { number: string | null } | null)?.number),
    originType,
    originId,
    channelLabel: t.channel === "pos" && dev?.mode === "business_mobile" ? "Business app" : CHANNEL_LABEL[t.channel as string] ?? "Other",
    device: dev?.label ?? null,
    place: (t.location as unknown as { name: string } | null)?.name ?? null,
    status,
    statusLabel: STATUS_LABEL[status] ?? { text: status, tone: "mute" },
    earnedAt: (t.earned_at as string | null) ?? null,
    occurredAt: t.occurred_at as string,
    currency: t.currency_code as string,
    subtotal: Number(t.subtotal),
    discount: Number(t.discount_total),
    tax: Number(t.tax_total),
    charges: Number(t.charges_total),
    total: Number(t.total),
    customer: customer.data ? { id: (customer.data as { id: string }).id, name: (customer.data as { display_name: string | null }).display_name ?? "Customer" } : null,
    soldBy: people.get((saleRow?.cashier_membership_id ?? t.actor_membership_id) as string) ?? null,
    lines: (lines.data ?? []).map((l) => ({
      name: (l.description as string | null) ?? "Item",
      quantity: Number(l.quantity),
      unitPrice: Number(l.unit_price),
      discount: Number(l.discount),
      tax: Number(l.tax),
      total: Number(l.line_total),
      priceNote: PRICE_NOTE[l.price_source as string] ?? null,
    })),
    money,
    pay: payState({ status, total: Number(t.total), outstanding: money.outstanding, hasObligation: money.hasObligation, pays: pays_ }),
    payments,
    adjustments: adj,
    links,
    refunds,
    actions,
    activity,
  };
}

function refundWords(r: { status: string; handedBack: boolean }): string {
  if (r.status === "requested") return "Awaiting approval";
  if (r.status === "rejected") return "Turned down";
  if (r.status === "cancelled") return "Withdrawn";
  return r.handedBack ? "Refund completed" : "Approved; refund not yet completed.";
}
