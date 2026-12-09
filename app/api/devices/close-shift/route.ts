// Counting the drawer of a till the owner stopped, from the office.
//
// A drawer is counted on the till it was opened on. A stopped till can do
// nothing, so its open shift could never close: its cash was never set
// against a count. The owner or a manager now closes it here, with what was
// in the drawer, or with nothing when the drawer cannot be counted (a lost
// till). It closes through close_pos_shift, like any other close, so the
// expected cash, the difference and the variance follow-up are the ones a
// till would have made (lib/domains/pos closeShift).
//
// Only a shift on a stopped (or retired) till: a working till's drawer is
// counted on the till, by the person who stood at it.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { closeShift } from "@/lib/domains/pos";

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json(
      { error: "Your session timed out. Verify your WhatsApp number to continue." },
      { status: 401 }
    );
  }

  let body: { shiftId?: string; declaredCash?: number | null; note?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  if (!body.shiftId) return NextResponse.json({ error: "Pick which shift to close." }, { status: 422 });
  const declared = body.declaredCash;
  if (declared !== null && declared !== undefined && (!Number.isFinite(declared) || declared < 0)) {
    return NextResponse.json({ error: "Enter the cash as an amount, like 250 or 250.50." }, { status: 422 });
  }

  const db = supabaseServer();
  const { data: shift } = await db
    .from("pos_shift")
    .select("id, client_ref, business_id, device_id, status")
    .eq("id", body.shiftId)
    .maybeSingle();
  if (!shift) return NextResponse.json({ error: "We could not find that shift." }, { status: 404 });

  const { data: member } = await db
    .from("business_membership")
    .select("id, role:role_id(key)")
    .eq("business_id", shift.business_id)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  const roleKey = (member?.role as unknown as { key: string } | null)?.key;
  if (!member || (roleKey !== "owner" && roleKey !== "manager")) {
    return NextResponse.json({ error: "Only the owner or a manager can close a till's shift." }, { status: 403 });
  }

  if (shift.status !== "open") {
    return NextResponse.json({ error: "That shift is already closed." }, { status: 409 });
  }
  const { data: device } = shift.device_id
    ? await db.from("device_registration").select("status").eq("id", shift.device_id).maybeSingle()
    : { data: null };
  if (!device || (device.status !== "revoked" && device.status !== "retired")) {
    return NextResponse.json(
      { error: "That till is still working. Its drawer is counted on the till, at the end of the shift." },
      { status: 409 }
    );
  }
  if (!shift.client_ref) {
    return NextResponse.json({ error: "We could not close that shift. Tap again in a moment." }, { status: 500 });
  }

  const counted = declared !== null && declared !== undefined;
  const note = (body.note ?? "").trim().slice(0, 300);
  try {
    const result = await closeShift({
      businessId: shift.business_id,
      shiftClientRef: shift.client_ref,
      declaredCash: counted ? Math.round(declared * 100) / 100 : undefined,
      differenceNote: note || undefined,
      closingNote: counted
        ? "Counted in the office after the till was stopped."
        : "Closed in the office after the till was stopped. The drawer was not counted.",
      closedAt: new Date().toISOString(),
    });

    await db
      .from("audit_log")
      .insert({
        business_id: shift.business_id,
        actor_membership_id: member.id,
        action: "pos.shift.closed_in_office",
        entity_type: "pos_shift",
        entity_id: shift.id,
        detail: { declared_cash: counted ? declared : null, expected_cash: result.expectedCash, difference: result.difference },
      })
      .then(undefined, () => undefined);

    return NextResponse.json({ closed: true, expectedCash: result.expectedCash, difference: result.difference });
  } catch {
    return NextResponse.json(
      { error: "We could not close that shift just now. Tap again in a moment." },
      { status: 500 }
    );
  }
}

export const POST = withAuthority("devices/close-shift", "POST", handlePOST);
