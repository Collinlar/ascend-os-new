// An unpaid invoice from the older Ascend: not owed, or ask again (0233).
// "Still owed" is answered by POST /api/documents, which makes the invoice.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { withAuthority } from "@/lib/authority/with-authority";
import { supabaseServer } from "@/lib/supabase";

async function handlePOST(request: NextRequest, { params }: { params: { id: string } }) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as { action?: string } | null;
  if (body?.action !== "not_owed" && body?.action !== "reopen") {
    return NextResponse.json({ error: "Say whether this invoice is still owed." }, { status: 422 });
  }
  const db = supabaseServer();
  const { data: record } = await db.from("old_record").select("id, business_id").eq("id", params.id).maybeSingle();
  const { data: membership } = record
    ? await db.from("business_membership").select("id").eq("business_id", record.business_id).eq("person_id", personId).eq("status", "active").maybeSingle()
    : { data: null };
  if (!record || !membership) {
    return NextResponse.json({ error: "We could not find that older invoice." }, { status: 404 });
  }
  const { error } = await db.rpc("answer_old_invoice", {
    p: { business_id: record.business_id, actor_membership_id: membership.id, record_id: record.id, answer: body.action },
  });
  if (error) {
    if (error.message.includes("has_an_invoice_here")) {
      return NextResponse.json({ error: "The new invoice for this one has been sent. Open that invoice to correct it." }, { status: 409 });
    }
    if (error.message.includes("already_answered") || error.message.includes("nothing_to_answer")) {
      return NextResponse.json({ error: "This one is already answered. Refresh to see what was chosen." }, { status: 409 });
    }
    console.error("old invoice answer failed:", error.message);
    return NextResponse.json({ error: "We could not save that answer just now. Tap again in a moment." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

export const POST = withAuthority("documents/older/[id]", "POST", handlePOST);
