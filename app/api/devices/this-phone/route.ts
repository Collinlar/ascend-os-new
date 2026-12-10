// "Use this phone as my till" (Mobile App PRD §11).
//
// The owner is already signed in on the phone in their hand, so making it
// a till should not mean generating a code on one screen and typing it on
// the same screen. This does both halves of pairing in one request: it
// issues a pairing code exactly as devices/pairing-code does, then spends
// it through register_device exactly as pos/pair does. The device row, its
// till number, the audit entry and the token rules are therefore the ones
// every other till already has. Nothing here is a second way to make a
// device.
//
// The token is returned once, in this reply, and the phone keeps it in its
// secure store. The session token is not reused for this: a till token is
// scoped to one business and place and can be stopped from the devices
// page without signing the owner out.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { currentPlaceChoice } from "@/lib/auth/current-place";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import {
  hashPairingCode,
  hashToken,
  newDeviceToken,
  newPairingCode,
  LEASE_DAYS,
} from "@/lib/pos/device-auth";
import { releaseFingerprint } from "@/lib/pos/pairing";

// The code is spent in the same request. It only needs to outlive that.
const CODE_TTL_MINUTES = 2;

async function sellerContext(personId: string, businessId: string) {
  const { data } = await supabaseServer()
    .from("business_membership")
    .select("id, role:role_id(key)")
    .eq("business_id", businessId)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  if (!data) return null;
  const roleKey = (data.role as unknown as { key: string } | null)?.key;
  // Same rule as pairing a till from the dashboard.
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

  let body: {
    businessId?: string;
    locationId?: string;
    label?: string;
    model?: string;
    deviceFingerprint?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  if (!body.businessId || !body.locationId) {
    return NextResponse.json(
      { error: "Pick which place this phone sells for." },
      { status: 422 }
    );
  }

  const context = await sellerContext(personId, body.businessId);
  if (!context) {
    return NextResponse.json(
      { error: "Only the owner or a manager can make a phone into a till." },
      { status: 403 }
    );
  }

  const db = supabaseServer();
  const code = newPairingCode();
  const label = (body.label ?? "").trim().slice(0, 60) || "Phone";

  const { error: codeError } = await db.from("device_pairing_code").insert({
    business_id: body.businessId,
    location_id: body.locationId,
    code_hash: hashPairingCode(code),
    mode: "business_mobile",
    label,
    created_by: context.membershipId,
    expires_at: new Date(Date.now() + CODE_TTL_MINUTES * 60_000).toISOString(),
  });
  if (codeError) {
    return NextResponse.json(
      { error: "We could not set up this phone just now. Tap again in a moment." },
      { status: 500 }
    );
  }

  // This phone was a till before: that till lets go of the fingerprint, or
  // the database refuses the new one (lib/pos/pairing). The code above was
  // just made, so it is good.
  try {
    await releaseFingerprint(db, body.deviceFingerprint);
  } catch {
    return NextResponse.json(
      { error: "We could not set up this phone just now. Tap again in a moment." },
      { status: 500 }
    );
  }

  const token = newDeviceToken();
  const { data, error } = await db.rpc("register_device", {
    p: {
      code_hash: hashPairingCode(code),
      token_hash: hashToken(token),
      device_fingerprint: body.deviceFingerprint ?? "",
      model: body.model ?? null,
      lease_days: LEASE_DAYS,
    },
  });
  if (error || !data) {
    return NextResponse.json(
      { error: "We could not set up this phone just now. Tap again in a moment." },
      { status: 500 }
    );
  }

  // Same shape as pos/pair, so the till code on the phone stores it the
  // same way a paired terminal does.
  return NextResponse.json({
    token,
    deviceId: data.device_id,
    businessId: data.business_id,
    locationId: data.location_id,
    leaseExpiresAt: data.lease_expires_at,
    deviceNumber: data.device_number ?? null,
  });
}

// Whether the person signed in on this browser may make it a till, and for
// which business and place. The till's setup screen asks this to offer
// "Sell from this phone" instead of only a pairing code box. The place is
// the one they are looking at on the dashboard when it is a live place of
// the business, otherwise the first.
async function handleGET() {
  const none = NextResponse.json({ canUse: false });
  const personId = await currentPersonId();
  if (!personId) return none;
  const membership = await activeMembership<{ business_id: string }>(personId);
  if (!membership) return none;
  const businessId = membership.business_id;
  const seller = await sellerContext(personId, businessId);
  if (!seller) return none;

  const db = supabaseServer();
  const [{ data: places }, { data: business }] = await Promise.all([
    db.from("location").select("id, name").eq("business_id", businessId).eq("active", true).order("created_at"),
    db.from("business").select("name").eq("id", businessId).maybeSingle(),
  ]);
  const list = (places ?? []) as { id: string; name: string }[];
  if (list.length === 0) return none;
  const chosen = currentPlaceChoice();
  const place = list.find((p) => p.id === chosen) ?? list[0];

  return NextResponse.json({
    canUse: true,
    businessId,
    // Their own membership, so a till they just set up can take their PIN.
    membershipId: seller.membershipId,
    locationId: place.id,
    placeName: place.name,
    businessName: (business as { name: string } | null)?.name ?? null,
    places: list.length,
  });
}

export const GET = withAuthority("devices/this-phone", "GET", handleGET);
export const POST = withAuthority("devices/this-phone", "POST", handlePOST);
