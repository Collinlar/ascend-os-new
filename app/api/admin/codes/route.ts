// Marks a waiting sign-in code as sent by this admin (0227), so two people
// on Ascend's team do not both send it. The code itself is not changed.

import { NextRequest, NextResponse } from "next/server";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

export const dynamic = "force-dynamic";

async function handlePOST(request: NextRequest) {
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const body = (await request.json().catch(() => ({}))) as { id?: string };
  if (!body.id || !/^[0-9a-f-]{36}$/i.test(body.id)) {
    return NextResponse.json({ error: "We could not tell which code." }, { status: 422 });
  }
  const { data, error } = await supabaseServer()
    .from("otp_challenge")
    .update({ relayed_at: new Date().toISOString(), relayed_by: admin.personId })
    .eq("id", body.id)
    .not("relay_code", "is", null)
    .is("relayed_at", null)
    .select("id")
    .maybeSingle();
  if (error) return NextResponse.json({ error: "That did not save. The code can still be sent." }, { status: 500 });
  return NextResponse.json({ marked: !!data });
}

export const POST = withAuthority("admin/codes", "POST", handlePOST);
