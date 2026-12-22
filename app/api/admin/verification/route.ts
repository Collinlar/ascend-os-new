// The verification desk (0229).
//
//   GET ?id=<request>&role=<photo>   a two-minute private link to one photo.
//   POST {id, decision, reason?, registrationVerified?}
//        decision "verify", "send_back" (with a reason the owner reads) or
//        "revoke" (with a reason). The database lets only the admin role
//        decide, records it in the audit log, and works the score out again.

import { NextRequest, NextResponse } from "next/server";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { PHOTO_ROLES, VERIFY_BUCKET, type PhotoRole } from "@/lib/verification";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/i;

async function handleGET(request: NextRequest) {
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const id = request.nextUrl.searchParams.get("id") ?? "";
  const role = request.nextUrl.searchParams.get("role") as PhotoRole;
  if (!UUID.test(id) || !PHOTO_ROLES.includes(role)) return NextResponse.json({ error: "We could not tell which photo." }, { status: 422 });
  const db = supabaseServer();
  const { data } = await db.from("verification_request").select("files").eq("id", id).maybeSingle();
  const file = ((data?.files ?? []) as Array<{ role: string; path: string }>).find((f) => f.role === role);
  if (!file) return NextResponse.json({ error: "That photo is not in this request." }, { status: 404 });
  const { data: signed } = await db.storage.from(VERIFY_BUCKET).createSignedUrl(file.path, 120);
  if (!signed?.signedUrl) return NextResponse.json({ error: "We could not open that photo just now. Tap again." }, { status: 502 });
  return NextResponse.json({ url: signed.signedUrl });
}

const SAID: Array<[string, string, number]> = [
  ["admin_only", "Only an admin can decide on verification. A moderator can look but not decide.", 403],
  ["reason_needed", "Write what the owner should fix, in a full sentence.", 422],
  ["not_waiting", "Someone has already decided on this one. Refresh to see it.", 409],
  ["not_verified", "This business is not verified, so there is nothing to take away.", 409],
  ["request_not_found", "We could not find that request. Refresh and try again.", 404],
];

async function handlePOST(request: NextRequest) {
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const body = (await request.json().catch(() => ({}))) as { id?: string; decision?: string; reason?: string; registrationVerified?: boolean };
  if (!body.id || !UUID.test(body.id) || !["verify", "send_back", "revoke"].includes(body.decision ?? "")) {
    return NextResponse.json({ error: "We could not tell what to do. Refresh and try again." }, { status: 422 });
  }
  const { data, error } = await supabaseServer().rpc("review_business_verification", {
    p: {
      admin_person_id: admin.personId,
      request_id: body.id,
      decision: body.decision,
      reason: (body.reason ?? "").trim() || null,
      registration_verified: !!body.registrationVerified,
    },
  });
  if (error) {
    const hit = SAID.find(([k]) => error.message.includes(k));
    return NextResponse.json({ error: hit?.[1] ?? "That did not save. Tap again." }, { status: hit?.[2] ?? 500 });
  }
  return NextResponse.json(data);
}

export const GET = withAuthority("admin/verification", "GET", handleGET);
export const POST = withAuthority("admin/verification", "POST", handlePOST);
