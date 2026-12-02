// Plans and billing (round 3, P4): ask Ascend for something or a top-up,
// cancel what was asked for, or hide a suggestion. P5 pays an order online.
// K1 (0154): pay a held quote from the Balance or directly, and approve
// something that waits for the owner before it runs.

import { NextRequest, NextResponse } from "next/server";
import { deniedByDatabase } from "@/lib/authority/denied";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { originFromRequest } from "@/lib/origin";
import { startOnlinePayment } from "@/lib/billing/pay-online";

export const dynamic = "force-dynamic";

interface Body {
  action?: "request" | "cancel" | "dismiss" | "pay_online" | "pay_quote" | "approve" | "report_checkout";
  /** dismiss (K3): the offer rule, for the record, and where it was dismissed. */
  ruleId?: string;
  surface?: string;
  /** report_checkout (K3): the place and what slows checkout down. */
  locationId?: string;
  note?: string;
  /** pay_quote (K1): the held quote, paid from the Balance or directly. */
  quoteId?: string;
  funding?: "balance" | "direct";
  /** pay_online (P5): where Paystack sends them back, on this site only. */
  returnPath?: string;
  businessId?: string;
  sku?: string;
  topUp?: number;
  orderId?: string;
  key?: string;
}

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  }
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  const membership = await activeMembership<{ id: string; business_id: string }>(personId, "id, business_id");
  if (!membership || membership.business_id !== body.businessId) {
    return NextResponse.json({ error: "You do not have access to this business." }, { status: 403 });
  }
  const db = supabaseServer();
  const business = membership.business_id;

  if (body.action === "dismiss") {
    const key = (body.key ?? "").trim();
    if (!/^[a-z0-9_:-]{2,80}$/.test(key)) return NextResponse.json({ error: "We could not tell which suggestion." }, { status: 422 });
    const { error } = await db
      .from("billing_suggestion_dismissal")
      // Dated now: a dismissal hides the offer for 14 days on every device (K3).
      .upsert({ business_id: business, suggestion_key: key, dismissed_by: membership.id, dismissed_at: new Date().toISOString() }, { onConflict: "business_id,suggestion_key" });
    if (error) return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 500 });
    if (body.ruleId && /^[TA][0-9]{2}$/.test(body.ruleId)) {
      // Before 0155 there is nowhere to record it; the dismissal still counts.
      await db.rpc("record_offer_event", { p: { business_id: business, rule_id: body.ruleId, event: "dismissed", surface: (body.surface ?? "").slice(0, 30) } });
    }
    return NextResponse.json({ dismissed: true });
  }

  if (body.action === "report_checkout") {
    const note = (body.note ?? "").trim();
    if (note.length < 3) return NextResponse.json({ error: "Say a few words about what slows checkout down." }, { status: 422 });
    const { error } = await db.rpc("report_offer_signal", {
      p: { business_id: business, actor_membership_id: membership.id, kind: "checkout_friction", location_id: body.locationId ?? "", note: note.slice(0, 300) },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      if (/location_not_found/.test(error.message)) return NextResponse.json({ error: "We could not find that place. Refresh the page." }, { status: 404 });
      if (/function .* does not exist|Could not find the function/.test(error.message)) return NextResponse.json({ error: "Reporting this switches on after this week's update." }, { status: 503 });
      return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 500 });
    }
    return NextResponse.json({ reported: true });
  }

  if (body.action === "request") {
    const { data, error } = await db.rpc("request_ascend_order", {
      p: {
        business_id: business,
        actor_membership_id: membership.id,
        sku: body.sku ?? "",
        top_up_amount: body.sku ? "" : String(Number(body.topUp) || ""),
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      const said: Array<[RegExp, string, number]> = [
        [/top_up_out_of_range/, "A top-up is between GHS 20 and GHS 20,000.", 422],
        [/not_for_sale_here/, "This is arranged with Ascend, not bought here. Ask Ascend on WhatsApp.", 409],
        [/not_in_the_price_book/, "That is not offered for your country right now.", 404],
        [/function .* does not exist|Could not find the function/, "Buying switches on after this week's update.", 503],
      ];
      const hit = said.find(([re]) => re.test(error.message));
      return NextResponse.json({ error: hit?.[1] ?? "That did not go through. Tap again." }, { status: hit?.[2] ?? 500 });
    }
    return NextResponse.json(data);
  }

  if (body.action === "pay_quote") {
    if (!body.quoteId) return NextResponse.json({ error: "We could not tell which quote." }, { status: 422 });
    const funding = body.funding === "balance" ? "balance" : "direct";
    const { data, error } = await db.rpc("pay_ascend_quote", {
      p: { business_id: business, actor_membership_id: membership.id, quote_id: body.quoteId, funding },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      const short = /balance_short: ([\d.]+)/.exec(error.message);
      if (short) {
        return NextResponse.json({ error: `Your Balance has GHS ${Number(short[1]).toLocaleString("en-GB")} you can use here. Top up, or pay directly.` }, { status: 409 });
      }
      const waiting = /order_waiting: (\S+)/.exec(error.message);
      if (waiting) {
        return NextResponse.json({ error: `A payment for order ${waiting[1]} is already under way. Wait for it to be confirmed, so you are not charged twice.` }, { status: 409 });
      }
      const said: Array<[RegExp, string, number]> = [
        [/quote_expired/, "This price is no longer held. Refresh the page to see the current price.", 409],
        [/quote_not_open/, "This quote was already used. Refresh the page to see where it is.", 409],
        [/quote_not_found/, "We could not find that quote. Refresh the page.", 404],
        [/function .* does not exist|Could not find the function/, "Paying from a quote switches on after this week's update.", 503],
      ];
      const hit = said.find(([re]) => re.test(error.message));
      return NextResponse.json({ error: hit?.[1] ?? "That did not go through. Tap again." }, { status: hit?.[2] ?? 500 });
    }
    return NextResponse.json(data);
  }

  if (body.action === "approve") {
    if (!body.orderId) return NextResponse.json({ error: "We could not tell which purchase." }, { status: 422 });
    const { error } = await db.rpc("approve_ascend_order", { p: { business_id: business, actor_membership_id: membership.id, order_id: body.orderId } });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      if (/order_not_awaiting_approval/.test(error.message)) return NextResponse.json({ error: "This is not waiting for your approval any more. Refresh the page." }, { status: 409 });
      if (/order_not_found/.test(error.message)) return NextResponse.json({ error: "We could not find that purchase." }, { status: 404 });
      return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 500 });
    }
    return NextResponse.json({ approved: true });
  }

  if (body.action === "pay_online") {
    if (!body.orderId) return NextResponse.json({ error: "We could not tell which order." }, { status: 422 });
    const returnPath = /^\/billing\/get\/[a-z0-9_-]{2,60}$/.test(body.returnPath ?? "") ? (body.returnPath as string) : "/billing/usage";
    const r = await startOnlinePayment({ orderId: body.orderId, businessId: business, membershipId: membership.id, origin: originFromRequest(), returnPath });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json({ checkoutUrl: r.checkoutUrl });
  }

  if (body.action === "cancel") {
    if (!body.orderId) return NextResponse.json({ error: "We could not tell which order." }, { status: 422 });
    const { error } = await db.rpc("cancel_ascend_order", { p: { business_id: business, actor_membership_id: membership.id, order_id: body.orderId } });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      if (/order_not_waiting/.test(error.message)) return NextResponse.json({ error: "Ascend already recorded this payment, so it cannot be cancelled here." }, { status: 409 });
      if (/order_not_found/.test(error.message)) return NextResponse.json({ error: "We could not find that order." }, { status: 404 });
      return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 500 });
    }
    return NextResponse.json({ cancelled: true });
  }

  return NextResponse.json({ error: "We could not tell what to do." }, { status: 422 });
}

export const POST = withAuthority("billing", "POST", handlePOST);
