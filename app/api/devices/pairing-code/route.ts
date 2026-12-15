// Owner generates a pairing code for a new till, and revokes a lost one.
// Session-guarded and membership-scoped; the code is shown once.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { hashPairingCode, newPairingCode } from "@/lib/pos/device-auth";
import { nextTillName } from "@/lib/pos/till-names";
import { withAuthority } from "@/lib/authority/with-authority";

const CODE_TTL_MINUTES = 30;
const REVOKE_REASONS = ["lost", "replaced", "unused", "untrusted", "other"];

async function ownerContext(personId: string, businessId: string) {
  const db = supabaseServer();
  const { data } = await db
    .from("business_membership")
    .select("id, role:role_id(key)")
    .eq("business_id", businessId)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  if (!data) return null;
  const roleKey = (data.role as unknown as { key: string } | null)?.key;
  // Pairing a till is an owner or manager action, not a cashier one.
  if (roleKey !== "owner" && roleKey !== "manager") return null;
  return { membershipId: data.id as string };
}

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json(
      { error: "Your session timed out. Verify your WhatsApp number to continue." },
      { status: 401 }
    );
  }

  let body: { businessId?: string; locationId?: string; label?: string; deploymentMode?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "That did not go through. Tap again." },
      { status: 400 }
    );
  }
  if (!body.businessId || !body.locationId) {
    return NextResponse.json(
      { error: "Pick which location this till belongs to." },
      { status: 422 }
    );
  }

  const context = await ownerContext(personId, body.businessId);
  if (!context) {
    return NextResponse.json(
      { error: "Only the owner or a manager can set up a till." },
      { status: 403 }
    );
  }

  const db = supabaseServer();

  // The place must be one of this business's own, still open. A till is
  // bound to it for good: its stock, its sales and its receipts.
  const { data: place } = await db
    .from("location")
    .select("id")
    .eq("id", body.locationId)
    .eq("business_id", body.businessId)
    .eq("active", true)
    .maybeSingle();
  if (!place) {
    return NextResponse.json(
      { error: "That place is not one of your shops. Pick it again." },
      { status: 422 }
    );
  }

  // Named within its place unless the owner typed a name (lib/pos/till-names).
  const typed = (body.label ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  const label = typed || (await nextTillName(db, body.businessId, body.locationId));

  // Mobile, Smart or Counter, as chosen on Connect device (spec 8.1). It
  // rides on the code and lands on the till when the code is spent (0212).
  // A phone is still paired as a terminal here: device_mode business_mobile
  // belongs to "Sell from this phone", which signs the phone in as itself.
  const deploymentMode = ["mobile", "smart", "counter"].includes(body.deploymentMode ?? "") ? body.deploymentMode! : null;

  const code = newPairingCode();
  const row: Record<string, unknown> = {
    business_id: body.businessId,
    location_id: body.locationId,
    code_hash: hashPairingCode(code),
    mode: "terminal",
    label,
    created_by: context.membershipId,
    expires_at: new Date(Date.now() + CODE_TTL_MINUTES * 60_000).toISOString(),
  };
  let { error } = await db.from("device_pairing_code").insert(deploymentMode ? { ...row, deployment_mode: deploymentMode } : row);
  // Before 0212 is run the column is not there. The till still pairs; only
  // the kind goes unrecorded.
  if (error && deploymentMode && /deployment_mode/.test(error.message)) {
    ({ error } = await db.from("device_pairing_code").insert(row));
  }

  if (error) {
    return NextResponse.json(
      { error: "We could not create a code just now. Tap again in a moment." },
      { status: 500 }
    );
  }

  // Shown once, on this screen only.
  return NextResponse.json({ code, label, expiresInMinutes: CODE_TTL_MINUTES });
}

async function handleDELETE(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json(
      { error: "Your session timed out. Verify your WhatsApp number to continue." },
      { status: 401 }
    );
  }

  let body: { deviceId?: string; reason?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  if (!body.deviceId) {
    return NextResponse.json({ error: "Pick which till to stop." }, { status: 422 });
  }

  const db = supabaseServer();
  const { data: device } = await db
    .from("device_registration")
    .select("id, business_id, status")
    .eq("id", body.deviceId)
    .maybeSingle();
  if (!device) {
    return NextResponse.json({ error: "We could not find that till." }, { status: 404 });
  }

  const context = await ownerContext(personId, device.business_id);
  if (!context) {
    return NextResponse.json(
      { error: "Only the owner or a manager can stop a till." },
      { status: 403 }
    );
  }
  // Revoking twice would stamp a new time and a new actor over the first.
  if (device.status === "revoked" || device.status === "retired") {
    return NextResponse.json({ revoked: true, already: true });
  }

  // A reason from the short list on the confirmation (spec 11.1), kept as
  // a key so the history can say it in plain words.
  const reason = REVOKE_REASONS.includes(body.reason ?? "") ? body.reason! : "other";
  const { error } = await db.rpc("revoke_device", {
    p: {
      device_id: device.id,
      actor_membership_id: context.membershipId,
      reason,
    },
  });
  if (error) {
    return NextResponse.json(
      { error: "We could not stop that till just now. Tap again in a moment." },
      { status: 500 }
    );
  }

  return NextResponse.json({ revoked: true });
}

export const POST = withAuthority("devices/pairing-code", "POST", handlePOST);
export const DELETE = withAuthority("devices/pairing-code", "DELETE", handleDELETE);
