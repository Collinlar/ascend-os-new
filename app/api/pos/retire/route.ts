// A till setting itself aside because this device is becoming another till.
//
// Opening a pairing link on a till that is already set up offers "Set this
// device up as the new till". That used to clear the device and nothing
// else, so the till it had been stayed "active" on Devices for good: no
// device behind it, its lease running down, an owner left wondering which
// counter "Till 3" is. The device now tells the server first, with its own
// token, and the old till is marked retired (kept, with its number and its
// history, as every till is).
//
// Device-authenticated: only the till itself can retire itself, so a leaked
// pairing link cannot take a working counter out of service.

import { NextRequest, NextResponse } from "next/server";
import { authenticateDevice } from "@/lib/pos/device-auth";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

const NO_STORE = { "Cache-Control": "no-store" };

async function handlePOST(request: NextRequest) {
  const device = await authenticateDevice(request);
  if (!device) {
    // Already stopped or retired: there is nothing left to set aside, and
    // the device is free to become another till.
    return NextResponse.json(
      { error: "This till is no longer active. Ask the owner to set it up again." },
      { status: 401, headers: NO_STORE }
    );
  }

  let body: { cashierMembershipId?: string } = {};
  try {
    body = await request.json();
  } catch {
    // An empty body is fine; who was at the till is only a detail.
  }

  const db = supabaseServer();

  // Who was signed in, if anyone, and only if they belong to this business.
  let actor: string | null = null;
  if (body.cashierMembershipId) {
    const { data: member } = await db
      .from("business_membership")
      .select("id")
      .eq("id", body.cashierMembershipId)
      .eq("business_id", device.businessId)
      .maybeSingle();
    actor = (member?.id as string | undefined) ?? null;
  }

  const now = new Date().toISOString();
  const { data: retired, error } = await db
    .from("device_registration")
    .update({ status: "retired", revoked_at: now, revoked_by: actor, offline_lease_expires_at: now })
    .eq("id", device.deviceId)
    .in("status", ["registered", "active"])
    .select("id")
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: "We could not set this till aside just now. Tap again in a moment." },
      { status: 500, headers: NO_STORE }
    );
  }

  if (retired) {
    await db.from("audit_log").insert({
      business_id: device.businessId,
      actor_membership_id: actor,
      action: "device.retired",
      entity_type: "device_registration",
      entity_id: device.deviceId,
      detail: { reason: "set up as another till", label: device.label, device_number: device.deviceNumber },
    });
  }

  return NextResponse.json({ retired: true }, { headers: NO_STORE });
}

export const POST = withAuthority("pos/retire", "POST", handlePOST);
