// Recording what kind of selling device a till is: Mobile POS, Smart POS or
// Counter POS (Devices spec v1.0, 6.3 and 8.1).
//
// Tills set up before 0212 were never asked, and the spec forbids guessing
// Smart POS from "Android" or Counter POS from "Windows". So the owner says,
// once, from the device's page. It is a label for the owner's own clarity:
// it grants nothing, changes no permission and touches no sale.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { MODE_LABEL, type DeploymentMode } from "@/lib/devices/states";

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  }

  let body: { deviceId?: string; deploymentMode?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  const mode = body.deploymentMode as DeploymentMode | undefined;
  if (!body.deviceId) return NextResponse.json({ error: "Pick which device this is about." }, { status: 422 });
  if (!mode || !(mode in MODE_LABEL)) {
    return NextResponse.json({ error: "Pick Mobile POS, Smart POS or Counter POS." }, { status: 422 });
  }

  const db = supabaseServer();
  const { data: device, error: readError } = await db
    .from("device_registration")
    .select("id, business_id, deployment_mode")
    .eq("id", body.deviceId)
    .maybeSingle();
  if (readError) {
    return NextResponse.json({ error: "Ascend cannot record this yet. It needs an update on our side first." }, { status: 503 });
  }
  if (!device) return NextResponse.json({ error: "We could not find that device." }, { status: 404 });

  const { data: member } = await db
    .from("business_membership")
    .select("id, role:role_id(key)")
    .eq("business_id", device.business_id)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  const roleKey = (member?.role as unknown as { key: string } | null)?.key;
  if (!member || (roleKey !== "owner" && roleKey !== "manager")) {
    return NextResponse.json({ error: "Only the owner or a manager can change this." }, { status: 403 });
  }

  if (device.deployment_mode === mode) return NextResponse.json({ saved: false });

  const { error } = await db.from("device_registration").update({ deployment_mode: mode }).eq("id", device.id);
  if (error) {
    return NextResponse.json({ error: "We could not save that just now. Tap again in a moment." }, { status: 500 });
  }

  await db
    .from("audit_log")
    .insert({
      business_id: device.business_id,
      actor_membership_id: member.id,
      action: "device.kind.recorded",
      entity_type: "device_registration",
      entity_id: device.id,
      detail: { from: device.deployment_mode ? MODE_LABEL[device.deployment_mode as DeploymentMode] : null, to: MODE_LABEL[mode] },
    })
    .then(undefined, () => undefined);

  return NextResponse.json({ saved: true });
}

export const POST = withAuthority("devices/kind", "POST", handlePOST);
