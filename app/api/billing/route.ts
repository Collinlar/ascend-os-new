// Plans and billing (round 3, P4): ask Ascend for something or a top-up,
// cancel what was asked for, or hide a suggestion. P5 pays an order online.
// K1 (0154): pay a held quote from the Balance or directly, and approve
// something that waits for the owner before it runs. R7a: Tell me when.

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
  action?: "request" | "cancel" | "dismiss" | "pay_online" | "pay_quote" | "approve" | "report_checkout" | "ask_quote" | "withdraw_request" | "decide_operator" | "revoke_operator" | "accept_setup" | "request_correction" | "notify_me" | "accept_sponsored";
  /** decide_operator and revoke_operator (round 6, S2): the assignment,
   *  and approve or decline. Only someone who may authorise outside access
   *  (the owner) can; the database checks it. */
  assignmentId?: string;
  decision?: "approve" | "decline";
  /** ask_quote (round 6, S1): what the owner wants ready, and the rest of
   *  the intake. Checked again in the database. */
  wants?: string[];
  productCount?: string;
  recordsNow?: string;
  places?: number;
  deliveryWay?: string;
  city?: string;
  from?: string;
  /** ask_quote from Products' Get help (0202): the work asked for and the
   *  system used today; locationId (below) is the place it is for. */
  helpScope?: string[];
  currentSystem?: string;
  /** withdraw_request (S1). */
  requestId?: string;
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

  if (body.action === "notify_me") {
    // Tell me when (R7a, 0175): one row per business and service.
    const key = (body.key ?? "").trim().toLowerCase();
    if (!/^[a-z][a-z0-9_]{1,40}$/.test(key)) return NextResponse.json({ error: "We could not tell which service." }, { status: 422 });
    const { data, error } = await db.rpc("register_service_interest", { p: { business_id: business, actor_membership_id: membership.id, service_key: key } });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      if (/function .* does not exist|Could not find the function/.test(error.message)) return NextResponse.json({ error: "Tell me when switches on after this week's update." }, { status: 503 });
      return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 500 });
    }
    return NextResponse.json({ noted: true, new: Boolean((data as { new?: boolean } | null)?.new) });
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

  if (body.action === "ask_quote") {
    const helpScope = Array.isArray(body.helpScope) ? body.helpScope.filter((w) => typeof w === "string").slice(0, 6) : [];
    const currentSystem = (body.currentSystem ?? "").trim().slice(0, 80);
    const helpLocation = typeof body.locationId === "string" && /^[0-9a-f-]{36}$/i.test(body.locationId) ? body.locationId : "";
    // Before 0202 the database has nowhere to keep these, so they are added
    // to the note for whoever writes the quote rather than lost.
    let note = (body.note ?? "").slice(0, 600);
    if (helpScope.length || currentSystem || helpLocation) {
      const probe = await db.from("setup_request").select("help_scope").limit(0);
      if (probe.error) {
        const { HELP_SCOPES } = await import("@/lib/billing/setup");
        const place = helpLocation ? (await db.from("location").select("name").eq("id", helpLocation).eq("business_id", business).maybeSingle()).data?.name : null;
        const extra = [
          helpScope.length ? `Help with: ${helpScope.map((k) => HELP_SCOPES.find((h) => h.key === k)?.label ?? k).join(", ")}.` : "",
          currentSystem ? `Uses now: ${currentSystem}.` : "",
          place ? `For: ${place}.` : "",
        ].filter(Boolean).join(" ");
        note = [extra, note].filter(Boolean).join("\n").slice(0, 600);
      }
    }
    const { data, error } = await db.rpc("request_setup", {
      p: {
        business_id: business,
        actor_membership_id: membership.id,
        sku: body.sku ?? "",
        wants: Array.isArray(body.wants) ? body.wants.filter((w) => typeof w === "string").slice(0, 9) : [],
        product_count: body.productCount ?? "",
        records_now: body.recordsNow ?? "",
        places: Number.isInteger(body.places) ? String(body.places) : "",
        delivery_way: body.deliveryWay ?? "",
        city: (body.city ?? "").slice(0, 60),
        note,
        from: body.from && /^[TA][0-9]{2}$/.test(body.from) ? body.from : "",
        help_scope: helpScope,
        current_system: currentSystem,
        location_id: helpLocation,
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      const said: Array<[RegExp, string, number]> = [
        [/say_what_you_want_ready/, "Pick at least one thing you want ready.", 422],
        [/location_not_found/, "That place is not one of your business's. Pick it from the list.", 422],
        [/_check/, "One of the answers was not one we know. Pick from the list.", 422],
        [/not_by_quote/, "This one is bought straight away, from its own page. No quote is needed.", 409],
        [/not_in_the_price_book/, "That is not offered for your country right now.", 404],
        [/function .* does not exist|Could not find the function|relation .* does not exist/, "Asking for a quote switches on after this week's update.", 503],
      ];
      const hit = said.find(([re]) => re.test(error.message));
      return NextResponse.json({ error: hit?.[1] ?? "That did not go through. Tap again." }, { status: hit?.[2] ?? 500 });
    }
    return NextResponse.json(data);
  }

  if (body.action === "withdraw_request") {
    if (!body.requestId) return NextResponse.json({ error: "We could not tell which request." }, { status: 422 });
    const { error } = await db.rpc("withdraw_setup_request", { p: { business_id: business, actor_membership_id: membership.id, request_id: body.requestId } });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      if (/request_not_open/.test(error.message)) return NextResponse.json({ error: "This request has already moved on. Refresh the page to see where it is." }, { status: 409 });
      if (/request_not_found/.test(error.message)) return NextResponse.json({ error: "We could not find that request." }, { status: 404 });
      return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 500 });
    }
    return NextResponse.json({ withdrawn: true });
  }

  if (body.action === "decide_operator" || body.action === "revoke_operator") {
    if (!body.assignmentId) return NextResponse.json({ error: "We could not tell which operator." }, { status: 422 });
    const revoke = body.action === "revoke_operator";
    const { data, error } = revoke
      ? await db.rpc("revoke_setup_operator", { p: { business_id: business, actor_membership_id: membership.id, assignment_id: body.assignmentId } })
      : await db.rpc("decide_setup_operator", {
          p: { business_id: business, actor_membership_id: membership.id, assignment_id: body.assignmentId, decision: body.decision === "approve" ? "approve" : "decline" },
        });
    if (error) {
      if (/permission_denied/.test(error.message)) {
        return NextResponse.json({ error: "Only the owner can let someone from Ascend into the business, or remove them." }, { status: 403 });
      }
      const said: Array<[RegExp, string, number]> = [
        [/assignment_not_proposed/, "This has already been answered. Refresh the page.", 409],
        [/assignment_not_active/, "Their access has already ended. Refresh the page.", 409],
        [/assignment_not_found/, "We could not find that.", 404],
        [/operator_not_ascend_staff/, "This person no longer works for Ascend, so they cannot be let in. Ascend will propose someone else.", 409],
        [/operator_partner_not_active/, "This partner is not working for Ascend right now, so they cannot be let in. Ascend will be in touch.", 409],
        [/operator_already_in_this_business/, "This person is already in your team another way. Ascend will propose someone else.", 409],
      ];
      const hit = said.find(([re]) => re.test(error.message));
      return NextResponse.json({ error: hit?.[1] ?? "That did not go through. Tap again." }, { status: hit?.[2] ?? 500 });
    }
    return NextResponse.json(data);
  }

  if (body.action === "accept_setup" || body.action === "request_correction") {
    if (!body.requestId) return NextResponse.json({ error: "We could not tell which request." }, { status: 422 });
    const accepting = body.action === "accept_setup";
    const { data, error } = accepting
      ? await db.rpc("accept_setup", { p: { business_id: business, actor_membership_id: membership.id, request_id: body.requestId } })
      : await db.rpc("request_setup_correction", { p: { business_id: business, actor_membership_id: membership.id, request_id: body.requestId, note: (body.note ?? "").slice(0, 600) } });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      const said: Array<[RegExp, string, number]> = [
        [/say_what_to_fix/, "Say what needs fixing, in a few words.", 422],
        [/not_ready_to_check/, "This is not waiting for you to check any more. Refresh the page.", 409],
        [/request_not_found/, "We could not find that request.", 404],
        [/function .* does not exist|Could not find the function/, "Checking the work switches on after this week's update.", 503],
      ];
      const hit = said.find(([re]) => re.test(error.message));
      return NextResponse.json({ error: hit?.[1] ?? "That did not go through. Tap again." }, { status: hit?.[2] ?? 500 });
    }
    return NextResponse.json(data);
  }

  if (body.action === "accept_sponsored") {
    if (!body.quoteId) return NextResponse.json({ error: "We could not tell which quote." }, { status: 422 });
    const { data, error } = await db.rpc("accept_sponsored_quote", {
      p: { business_id: business, actor_membership_id: membership.id, quote_id: body.quoteId },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      const said: Array<[RegExp, string, number]> = [
        [/sponsor_funds_short/, "Your sponsor's money for this has not reached Ascend yet. Ascend will message you on WhatsApp when it can switch on.", 409],
        [/sponsor_offer_not_open|quote_not_open/, "This package was already accepted or taken back. Refresh the page to see where it is.", 409],
        [/quote_expired/, "This offer is no longer held. Ask Ascend on WhatsApp to give it again.", 409],
        [/quote_not_found|quote_not_sponsored/, "We could not find that package. Refresh the page.", 404],
        [/function .* does not exist|Could not find the function/, "Sponsored packages switch on after this week's update.", 503],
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
        [/quote_sponsored/, "A sponsor pays for this package. Accept it instead, there is nothing for you to pay.", 409],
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
      if (/approve_the_workflow/.test(error.message)) return NextResponse.json({ error: "Approve this on its own page, after you look at the draft.", href: "/billing/customer-return" }, { status: 409 });
      return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 500 });
    }
    return NextResponse.json({ approved: true });
  }

  if (body.action === "pay_online") {
    if (!body.orderId) return NextResponse.json({ error: "We could not tell which order." }, { status: 422 });
    const returnPath = /^\/(billing\/get|reports\/advanced|products\/setup)\/[a-z0-9_-]{2,60}(\/update)?$/.test(body.returnPath ?? "") ? (body.returnPath as string) : "/billing/payments";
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
