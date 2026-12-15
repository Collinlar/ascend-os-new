// A booking the business enters itself (Services spec v1.0, 6.2; 0211).
//
// GET  the free times for a service, a person and a day, for the team. The
//      same available_slots the booking page asks, but also for a paused
//      service, which the business can still book by hand.
// POST record_manual_booking: with a time, a confirmed booking only if that
//      time is free; without one, a request with no fake slot. The database
//      checks the permission, the customer, the service and the time again.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { deniedByDatabase } from "@/lib/authority/denied";
import { normalizePhone } from "@/lib/auth/phone";

export const dynamic = "force-dynamic";

async function membershipFor(personId: string, businessId: string) {
  const { data } = await supabaseServer()
    .from("business_membership")
    .select("id")
    .eq("business_id", businessId)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

async function handleGET(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Sign in again to pick up where you left off." }, { status: 401 });
  const p = request.nextUrl.searchParams;
  const businessId = p.get("businessId") ?? "";
  const itemId = p.get("itemId") ?? "";
  const memberId = p.get("membershipId") ?? "";
  const date = p.get("date") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !itemId || !memberId) return NextResponse.json({ error: "Pick a service, a person and a day." }, { status: 422 });
  if (!(await membershipFor(personId, businessId))) return NextResponse.json({ error: "You do not have access to this business." }, { status: 403 });

  const db = supabaseServer();
  const { data: item } = await db.from("catalogue_item").select("id").eq("id", itemId).eq("business_id", businessId).eq("kind", "service").maybeSingle();
  if (!item) return NextResponse.json({ error: "We could not find that service." }, { status: 404 });
  const { data: member } = await db.from("business_membership").select("id").eq("id", memberId).eq("business_id", businessId).eq("status", "active").maybeSingle();
  if (!member) return NextResponse.json({ error: "Pick someone on your team." }, { status: 422 });

  const { data, error } = await db.rpc("available_slots", { p_item_id: itemId, p_membership_id: memberId, p_date: date });
  if (error) return NextResponse.json({ error: "We could not check that day just now. Tap again in a moment." }, { status: 503 });
  return NextResponse.json({ slots: ((data ?? []) as Array<{ slot_start: string; slot_end: string }>).map((s) => ({ start: s.slot_start, end: s.slot_end })) });
}

interface Body {
  businessId?: string;
  clientRef?: string;
  itemId?: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  scheduledStart?: string | null;
  membershipId?: string | null;
  locationId?: string | null;
  source?: string;
  price?: number | null;
  deposit?: number | null;
  note?: string;
  serviceAddress?: string;
}

const MESSAGES: Array<[RegExp, string, number]> = [
  [/slot_unavailable/, "That time is not free any more. Pick another one.", 409],
  [/slot_taken/, "Someone just took that time. Pick another one.", 409],
  [/slot_in_past/, "That time has passed. Pick a later one.", 409],
  [/provider_required/, "Pick who will do it, then choose a time.", 422],
  [/provider_not_on_team/, "Pick someone on your team.", 422],
  [/price_needed/, "Agree a price before you give this a time, or save it as a request.", 422],
  [/deposit_out_of_range/, "The deposit has to be between nothing and the agreed price.", 422],
  [/price_out_of_range/, "A price cannot be less than nothing.", 422],
  [/class_use_seats/, "Seats in a class are booked from the class itself. Pick another service.", 409],
  [/service_unavailable/, "That service is not offered any more. Pick another.", 409],
  [/customer_not_found/, "We could not find that customer. Search again or add them.", 404],
  [/customer_required/, "Who is it for? Add a name or a WhatsApp number.", 422],
  [/source_unknown/, "Say where this booking came from.", 422],
  [/function .* does not exist|Could not find the function/, "New bookings switch on after this week's update.", 503],
];

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Sign in again to pick up where you left off." }, { status: 401 });
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  const businessId = body.businessId ?? "";
  const actor = await membershipFor(personId, businessId);
  if (!actor) return NextResponse.json({ error: "You do not have access to this business." }, { status: 403 });

  let phone: string | null = null;
  if (!body.customerId && (body.customerPhone ?? "").trim()) {
    const normal = normalizePhone(body.customerPhone ?? "");
    if (!normal.ok) return NextResponse.json({ error: normal.error }, { status: 422 });
    phone = normal.e164 ?? null;
  }
  const name = (body.customerName ?? "").trim().slice(0, 120);
  if (!body.customerId && name.length < 2 && !phone) return NextResponse.json({ error: "Who is it for? Add a name or a WhatsApp number." }, { status: 422 });

  const { data, error } = await supabaseServer().rpc("record_manual_booking", {
    p: {
      business_id: businessId,
      actor_membership_id: actor,
      client_ref: (body.clientRef ?? "").slice(0, 80) || null,
      item_id: body.itemId ?? "",
      customer_id: body.customerId ?? "",
      customer_name: name,
      customer_phone: phone ?? "",
      scheduled_start: body.scheduledStart ?? "",
      membership_id: body.membershipId ?? "",
      location_id: body.locationId ?? "",
      source: body.source ?? "merchant",
      price: body.price === null || body.price === undefined ? "" : body.price,
      deposit: body.deposit === null || body.deposit === undefined ? "" : body.deposit,
      note: (body.note ?? "").trim().slice(0, 500),
      service_address: (body.serviceAddress ?? "").trim().slice(0, 200),
    },
  });
  if (error) {
    const denied = deniedByDatabase(error);
    if (denied) return denied;
    const hit = MESSAGES.find(([re]) => re.test(error.message));
    if (hit) return NextResponse.json({ error: hit[1] }, { status: hit[2] });
    return NextResponse.json({ error: "We could not save that booking just now. Tap again in a moment." }, { status: 500 });
  }
  return NextResponse.json({ bookingId: data.booking_id, status: data.status, duplicate: data.duplicate === true });
}

export const GET = withAuthority("services/bookings", "GET", handleGET);
export const POST = withAuthority("services/bookings", "POST", handlePOST);
