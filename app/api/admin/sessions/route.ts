// Sign a person out on every phone and computer (0230). Admins and
// moderators; the database checks again, refuses Ascend's own team, needs a
// reason, and writes the audit log.

import { NextRequest, NextResponse } from "next/server";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/i;

const SAID: Array<[string, string, number]> = [
  ["admin_only", "Only an admin or moderator can sign someone out.", 403],
  ["reason_needed", "Say why, in a few words, for the record.", 422],
  ["is_platform_admin", "This person works on Ascend's team. Manage them where admins are managed.", 409],
  ["person_not_found", "We could not find that person. Refresh and try again.", 404],
  ["sign_out_everywhere", "This needs this week's update (0230).", 503],
];

async function handlePOST(request: NextRequest) {
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const body = (await request.json().catch(() => ({}))) as { personId?: string; businessId?: string; reason?: string };
  if (!body.personId || !UUID.test(body.personId)) return NextResponse.json({ error: "We could not tell who. Refresh and try again." }, { status: 422 });
  const { data, error } = await supabaseServer().rpc("sign_out_everywhere", {
    p: {
      admin_person_id: admin.personId,
      person_id: body.personId,
      business_id: body.businessId && UUID.test(body.businessId) ? body.businessId : null,
      reason: (body.reason ?? "").trim(),
    },
  });
  if (error) {
    const hit = SAID.find(([k]) => error.message.includes(k));
    return NextResponse.json({ error: hit?.[1] ?? "That did not go through. Tap again." }, { status: hit?.[2] ?? 500 });
  }
  return NextResponse.json(data);
}

export const POST = withAuthority("admin/sessions", "POST", handlePOST);
