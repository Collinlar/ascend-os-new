// Notes about a customer (Customers spec v1.0, 7.3; 0210). Anyone on the
// team adds one; its writer, an owner or a manager changes or removes it,
// and the database keeps the earlier words. Notes are internal and never
// reach a receipt, the Shop or a campaign.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { deniedByDatabase } from "@/lib/authority/denied";

export const dynamic = "force-dynamic";

async function handlePOST(request: NextRequest, { params }: { params: { id: string } }) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Sign in again to save the note." }, { status: 401 });
  let body: { body?: string; noteId?: string; remove?: boolean; expectedUpdatedAt?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap save again." }, { status: 400 });
  }
  const membership = await activeMembership<{ id: string; business_id: string }>(personId, "id, business_id");
  if (!membership) return NextResponse.json({ error: "You do not have access to a business yet." }, { status: 403 });

  const { data, error } = await supabaseServer().rpc("save_customer_note", {
    p: {
      business_id: membership.business_id,
      actor_membership_id: membership.id,
      customer_id: params.id,
      note_id: body.noteId ?? "",
      body: body.body ?? "",
      remove: body.remove === true,
      expected_updated_at: body.expectedUpdatedAt ?? "",
    },
  });
  if (error) {
    const denied = deniedByDatabase(error);
    if (denied) return denied;
    const said: Record<string, [string, number]> = {
      not_allowed: ["Only the person who wrote this note, an owner or a manager can change it.", 403],
      customer_not_found: ["We could not find this customer.", 404],
      note_not_found: ["That note has been removed already.", 404],
      note_empty: ["Write something first.", 422],
      note_too_long: ["Keep a note under 2,000 characters. Split a long one in two.", 422],
      note_changed: ["Someone changed this note a moment ago. We have loaded the latest. Check it and save again.", 409],
    };
    const key = Object.keys(said).find((k) => error.message.includes(k));
    if (key) return NextResponse.json({ error: said[key][0] }, { status: said[key][1] });
    if (/save_customer_note|does not exist|schema cache/.test(error.message)) {
      return NextResponse.json({ error: "Notes switch on once this week's database update has run." }, { status: 503 });
    }
    console.error("save_customer_note failed:", error.message);
    return NextResponse.json({ error: "We could not save the note just now. Nothing was changed. Tap save again." }, { status: 500 });
  }
  return NextResponse.json(data);
}

export const POST = withAuthority("customers/[id]/notes", "POST", handlePOST);
