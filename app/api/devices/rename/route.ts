// Renaming a till from Devices.
//
// A till's name was fixed at the moment its pairing code was made, so a
// shop that moved a till from the front counter to the pharmacy kept
// calling it "Till 2" or whatever was typed in a hurry. The name is only a
// name: receipts are numbered by the till's number, which never changes, so
// a rename touches nothing already printed. The till picks the new name up
// on its next catalogue pull (lib/pos/registration, pullCatalogue).

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

const MAX = 40;

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json(
      { error: "Your session timed out. Verify your WhatsApp number to continue." },
      { status: 401 }
    );
  }

  let body: { deviceId?: string; label?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  const label = (body.label ?? "").replace(/\s+/g, " ").trim();
  if (!body.deviceId) return NextResponse.json({ error: "Pick which till to rename." }, { status: 422 });
  if (!label) return NextResponse.json({ error: "Give the till a name, like Front counter." }, { status: 422 });
  if (label.length > MAX) {
    return NextResponse.json({ error: `Keep the name under ${MAX} letters so it fits on the till.` }, { status: 422 });
  }

  const db = supabaseServer();
  const { data: device } = await db
    .from("device_registration")
    .select("id, business_id, location_id, label, status")
    .eq("id", body.deviceId)
    .maybeSingle();
  if (!device) return NextResponse.json({ error: "We could not find that till." }, { status: 404 });

  const { data: member } = await db
    .from("business_membership")
    .select("id, role:role_id(key)")
    .eq("business_id", device.business_id)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  const roleKey = (member?.role as unknown as { key: string } | null)?.key;
  if (!member || (roleKey !== "owner" && roleKey !== "manager")) {
    return NextResponse.json({ error: "Only the owner or a manager can rename a till." }, { status: 403 });
  }

  if (label === device.label) return NextResponse.json({ renamed: false, label });

  // Two working tills with one name in one place is the confusion renaming
  // is for. Each place numbers its own (lib/pos/till-names), so "Till 1" at
  // Osu and "Till 1" at Kumasi are both fine.
  const { data: others } = await db
    .from("device_registration")
    .select("id, label, status, location_id")
    .eq("business_id", device.business_id);
  const taken = (others ?? []).find(
    (d) =>
      d.id !== device.id &&
      d.location_id === device.location_id &&
      (d.status === "active" || d.status === "registered") &&
      String(d.label ?? "").toLowerCase() === label.toLowerCase()
  );
  if (taken) {
    return NextResponse.json({ error: `Another till is already called ${taken.label} at this place. Pick a different name.` }, { status: 409 });
  }

  const { error } = await db.from("device_registration").update({ label }).eq("id", device.id);
  if (error) {
    return NextResponse.json({ error: "We could not rename that till just now. Tap again in a moment." }, { status: 500 });
  }

  await db
    .from("audit_log")
    .insert({
      business_id: device.business_id,
      actor_membership_id: member.id,
      action: "device.renamed",
      entity_type: "device_registration",
      entity_id: device.id,
      detail: { from: device.label, to: label },
    })
    .then(undefined, () => undefined);

  return NextResponse.json({ renamed: true, label });
}

export const POST = withAuthority("devices/rename", "POST", handlePOST);
