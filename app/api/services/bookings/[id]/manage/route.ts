// The business changing one booking (Services spec v1.0, wave 2; 0213):
// cancel it with the money decided, decide the money later, move it, or
// set a payment plan. Each database function checks the permission again.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { deniedByDatabase } from "@/lib/authority/denied";
import { formatGHS } from "@/lib/money";

export const dynamic = "force-dynamic";

interface Body {
  action?: "cancel" | "decide_money" | "reschedule" | "plan";
  reason?: string;
  initiatedBy?: "business" | "customer";
  money?: "return" | "keep" | "later";
  note?: string;
  newStart?: string;
  membershipId?: string;
  expectedUpdatedAt?: string;
  parts?: Array<{ amount: number; dueDate: string }>;
}

const FUNCTION: Record<string, string> = {
  cancel: "cancel_booking",
  decide_money: "decide_booking_money",
  reschedule: "reschedule_booking",
  plan: "set_booking_payment_plan",
};

function explain(message: string): { error: string; status: number } {
  const amount = (m: RegExp) => {
    const n = Number(m.exec(message)?.[1]);
    return Number.isFinite(n) ? formatGHS(n) : "the amount left";
  };
  if (/reason_needed/.test(message)) return { error: "Say why it is cancelled. The customer may ask later.", status: 422 };
  if (/money_decision_needed/.test(message)) return { error: `They have paid ${amount(/money_decision_needed: ([\d.]+)/)}. Choose what happens to it.`, status: 422 };
  if (/keep_not_allowed_business_cancelled/.test(message)) return { error: "You called this off, so the customer's money goes back to them.", status: 422 };
  if (/already_decided/.test(message)) return { error: "The money on this booking is already decided.", status: 409 };
  if (/booking_still_open/.test(message)) return { error: "Cancel the booking or mark it as did not come first.", status: 409 };
  if (/nothing_paid/.test(message)) return { error: "Nothing was paid on this booking, so there is nothing to decide.", status: 409 };
  if (/booking_not_cancellable|booking_not_movable|booking_not_planable/.test(message)) return { error: "This booking has moved on and cannot be changed that way. Refresh to see where it stands.", status: 409 };
  if (/changed_meanwhile/.test(message)) return { error: "Someone changed this booking while you were looking. Refresh and try again.", status: 409 };
  if (/slot_unavailable|slot_taken/.test(message)) return { error: "That time is no longer free. Pick another one; the booking stays where it was.", status: 409 };
  if (/slot_in_past/.test(message)) return { error: "That time has already passed. Pick a later one.", status: 422 };
  if (/provider_required|provider_not_found/.test(message)) return { error: "Pick who will do it.", status: 422 };
  if (/new_time_needed/.test(message)) return { error: "Pick the new day and time.", status: 422 };
  if (/price_needed/.test(message)) return { error: "Agree the price first, then plan the payments.", status: 422 };
  if (/plan_exceeds_price/.test(message)) return { error: `The parts add up to more than the price. You can plan up to ${amount(/plan_exceeds_price: ([\d.-]+)/)} after the deposit.`, status: 422 };
  if (/part_amount_invalid/.test(message)) return { error: "Each part needs an amount above GHS 0.", status: 422 };
  if (/part_date_needed/.test(message)) return { error: "Each part needs the date it is due.", status: 422 };
  if (/parts_invalid/.test(message)) return { error: "A plan can have up to six parts.", status: 422 };
  if (/function .* does not exist|Could not find the function/.test(message)) return { error: "This switches on after this week's update.", status: 503 };
  return { error: "That did not save. Tap again in a moment.", status: 500 };
}

async function handlePOST(request: NextRequest, { params }: { params: { id: string } }) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  const fn = body.action ? FUNCTION[body.action] : undefined;
  if (!fn) return NextResponse.json({ error: "We could not tell what to do. Refresh and tap again." }, { status: 422 });

  const db = supabaseServer();
  const { data: booking } = await db.from("service_booking").select("id, business_id").eq("id", params.id).maybeSingle();
  if (!booking) return NextResponse.json({ error: "We could not find that booking." }, { status: 404 });
  const { data: membership } = await db
    .from("business_membership")
    .select("id")
    .eq("business_id", booking.business_id)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  if (!membership) return NextResponse.json({ error: "You do not have access to this business." }, { status: 403 });

  const base = { business_id: booking.business_id, actor_membership_id: membership.id, booking_id: booking.id };
  const p =
    body.action === "cancel"
      ? { ...base, reason: (body.reason ?? "").slice(0, 300), initiated_by: body.initiatedBy, money: body.money, note: (body.note ?? "").slice(0, 300) }
      : body.action === "decide_money"
        ? { ...base, money: body.money, note: (body.note ?? "").slice(0, 300) }
        : body.action === "reschedule"
          ? { ...base, new_start: body.newStart, membership_id: body.membershipId ?? null, expected_updated_at: body.expectedUpdatedAt ?? null }
          : { ...base, parts: (body.parts ?? []).map((x) => ({ amount: Number(x.amount), due_date: x.dueDate })) };

  const { data, error } = await db.rpc(fn, { p });
  if (error) {
    const denied = deniedByDatabase(error);
    if (denied) return denied;
    const e = explain(error.message);
    return NextResponse.json({ error: e.error }, { status: e.status });
  }
  return NextResponse.json(data);
}

export const POST = withAuthority("services/bookings/[id]/manage", "POST", handlePOST);
