// Paying Ascend in the app (round 3, P5): MoMo or card through Ascend's own
// Paystack account, for something the business asked for (an
// ascend_order). Ascend's own revenue, never a merchant's money.
//
// Switched on by PAYSTACK_SECRET_KEY alone. Without it every screen keeps
// paying by transfer, as before.

import "server-only";

import { randomBytes } from "crypto";
import { supabaseServer } from "@/lib/supabase";
import { paymentProvider } from "@/lib/payments/provider";

export function onlinePaymentsReady(): boolean {
  const key = process.env["PAYSTACK_SECRET_KEY"];
  return typeof key === "string" && key.trim().length > 0;
}

/** Ascend's references for its own sales, so the webhook can tell them apart. */
export function isAscendOrderReference(reference: string): boolean {
  return /^ascpay_[a-z0-9_]{8,60}$/.test(reference);
}

export type StartResult = { ok: true; checkoutUrl: string } | { ok: false; error: string; status: number };

export async function startOnlinePayment(input: {
  orderId: string;
  businessId: string;
  membershipId: string;
  origin: string;
  returnPath: string;
}): Promise<StartResult> {
  if (!onlinePaymentsReady()) return { ok: false, error: "Paying by MoMo or card switches on soon. Pay by transfer for now.", status: 503 };
  const db = supabaseServer();
  const reference = `ascpay_${Date.now().toString(36)}_${randomBytes(6).toString("hex")}`;
  const { data, error } = await db.rpc("start_ascend_order_online", {
    p: { business_id: input.businessId, actor_membership_id: input.membershipId, order_id: input.orderId, reference },
  });
  if (error) {
    if (/order_not_waiting/.test(error.message)) return { ok: false, error: "This order is already paid or cancelled.", status: 409 };
    if (/order_not_found/.test(error.message)) return { ok: false, error: "We could not find that order.", status: 404 };
    if (/permission_denied/.test(error.message)) return { ok: false, error: "Only someone who manages the business settings can pay Ascend.", status: 403 };
    if (/function .* does not exist|Could not find the function/.test(error.message)) return { ok: false, error: "Paying by MoMo or card switches on after this week's update.", status: 503 };
    return { ok: false, error: "We could not start the payment just now. Tap again in a moment.", status: 500 };
  }
  const started = data as { amount: number; currency_code: string; reference: string };
  // Paystack needs an email; the business's own, if it gave one.
  const { data: look } = await db.from("document_branding").select("email").eq("business_id", input.businessId).maybeSingle();
  const contact = (look?.email as string | null) || `${input.businessId}@billing.ascendsme.africa`;
  const res = await paymentProvider().initiate({
    reference,
    amount: Number(started.amount),
    currencyCode: started.currency_code || "GHS",
    customerContact: contact,
    callbackUrl: `${input.origin}${input.returnPath}${input.returnPath.includes("?") ? "&" : "?"}paid=${reference}`,
    metadata: { purpose: "ascend_order", ascend_order_id: input.orderId, ascend_reference: started.reference, business_id: input.businessId },
  });
  if (!res.ok || !res.checkoutUrl) {
    await db.rpc("fail_ascend_order_online", { p: { reference, status: "failed", note: res.error ?? "Paystack did not start the payment" } }).then(() => null, () => null);
    return { ok: false, error: "Paystack did not start the payment just now. Tap again, or pay by transfer.", status: 502 };
  }
  return { ok: true, checkoutUrl: res.checkoutUrl };
}

/**
 * Ask Paystack what happened to an online payment and act on a definite
 * answer, exactly as the webhook would. "pending" and "unknown" change
 * nothing: time alone never fails a payment.
 */
export async function confirmOnlinePayment(reference: string): Promise<"paid" | "pending" | "failed" | "needs_a_person" | "unknown"> {
  if (!onlinePaymentsReady() || !isAscendOrderReference(reference)) return "unknown";
  const db = supabaseServer();
  const v = await paymentProvider().verify(reference);
  if (v.status === "succeeded") {
    const { data, error } = await db.rpc("pay_ascend_order_online", {
      p: { reference, amount: v.amount ?? "", currency_code: v.currencyCode ?? "GHS", method: v.method ?? "mobile_money", provider_transaction_id: v.providerReference ?? "" },
    });
    if (error) return "unknown";
    return (data as { needs_a_person?: boolean }).needs_a_person ? "needs_a_person" : "paid";
  }
  if (v.status === "failed" || v.status === "abandoned") {
    await db.rpc("fail_ascend_order_online", { p: { reference, status: v.status, note: v.note ?? "" } }).then(() => null, () => null);
    return "failed";
  }
  return v.status === "pending" ? "pending" : "unknown";
}
