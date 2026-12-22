// The owner sends Ascend what it needs to verify the business (0229).
//
//   POST {action: "photo", role, base64}   one photo at a time (the phone
//        shrinks it first), checked by its first bytes, stored in the
//        private 'verification' bucket under the business's own folder.
//        Returns its path. One photo per request keeps each well under the
//        hosting limit on a slow connection.
//   POST {action: "send", ...}             the card number, the name on the
//        card, the TIN (or "CARD" for the Ghana Card PIN), an optional
//        Registrar-General number, and the photo paths. The database checks
//        every rule again (submit_business_verification).

import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { withAuthority } from "@/lib/authority/with-authority";
import { supabaseServer } from "@/lib/supabase";
import { PHOTO_ROLES, VERIFY_BUCKET, normaliseCard, normaliseTin, verifyError, type PhotoRole } from "@/lib/verification";

export const dynamic = "force-dynamic";

const MAX_BYTES = 3_000_000;

function sniff(b: Buffer): { type: string; ext: string } | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: "image/jpeg", ext: "jpg" };
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { type: "image/png", ext: "png" };
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return { type: "image/webp", ext: "webp" };
  return null;
}

interface Body {
  action?: string;
  businessId?: string;
  role?: string;
  base64?: string;
  cardNumber?: string;
  cardName?: string;
  tin?: string;
  tinIsCard?: boolean;
  registrationNumber?: string;
  files?: Array<{ role?: string; path?: string }>;
}

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That photo did not reach us. Check your connection and tap again." }, { status: 400 });
  }
  const membership = await activeMembership<{ id: string; business_id: string }>(personId, "id, business_id");
  if (!membership || membership.business_id !== body.businessId) {
    return NextResponse.json({ error: "You do not have access to this business." }, { status: 403 });
  }
  const db = supabaseServer();
  // business.settings, read the way submit_business_verification reads it
  // (membership_permissions, which includes delegated rights), so nobody
  // else in the team can put photos in the business's folder either.
  const perms = await db.rpc("membership_permissions", { p_membership: membership.id });
  const keys = ((perms.data ?? []) as Array<{ permission_key: string }>).map((r) => r.permission_key);
  if (!keys.includes("business.settings")) {
    return NextResponse.json({ error: "Only the owner can send verification documents." }, { status: 403 });
  }

  if (body.action === "photo") {
    const role = body.role as PhotoRole;
    if (!PHOTO_ROLES.includes(role)) return NextResponse.json({ error: "We could not tell which photo that was. Pick it again." }, { status: 422 });
    const bytes = Buffer.from(String(body.base64 ?? ""), "base64");
    if (bytes.length === 0) return NextResponse.json({ error: "That photo was empty. Take it again." }, { status: 422 });
    if (bytes.length > MAX_BYTES) return NextResponse.json({ error: "That photo is too big. Take it again with the camera." }, { status: 413 });
    const kind = sniff(bytes);
    if (!kind) return NextResponse.json({ error: "Use a photo (JPEG, PNG or WebP)." }, { status: 415 });
    const path = `${membership.business_id}/${randomUUID()}-${role}.${kind.ext}`;
    const { error } = await db.storage.from(VERIFY_BUCKET).upload(path, bytes, { contentType: kind.type, upsert: false });
    if (error) return NextResponse.json({ error: "That photo did not save. Tap again." }, { status: 500 });
    return NextResponse.json({ role, path });
  }

  if (body.action !== "send") return NextResponse.json({ error: "That did not go through. Refresh and try again." }, { status: 422 });
  const card = normaliseCard(body.cardNumber ?? "");
  if (!card) return NextResponse.json({ error: "A Ghana Card number looks like GHA-123456789-0." }, { status: 422 });
  const tin = body.tinIsCard ? "CARD" : normaliseTin(body.tin ?? "");
  if (!tin) return NextResponse.json({ error: "A TIN is a letter and ten numbers, like C0012345678, or your Ghana Card number." }, { status: 422 });
  const files = (body.files ?? [])
    .filter((f) => PHOTO_ROLES.includes(f.role as PhotoRole) && typeof f.path === "string")
    .map((f) => ({ role: f.role, path: f.path }));

  const { data, error } = await db.rpc("submit_business_verification", {
    p: {
      actor_membership_id: membership.id,
      business_id: membership.business_id,
      ghana_card_number: card,
      card_name: (body.cardName ?? "").trim(),
      tin,
      registration_number: (body.registrationNumber ?? "").trim() || null,
      files,
    },
  });
  if (error) {
    const [message, status] = verifyError(error.message);
    return NextResponse.json({ error: message }, { status });
  }
  return NextResponse.json(data);
}

export const POST = withAuthority("business/verification", "POST", handlePOST);
