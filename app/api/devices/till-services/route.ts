// Services at the till (0198), from Counter setup. Owners and managers
// (catalogue.manage, checked by the policy) choose whether the business's
// tills show its services, or hand the choice back to the kind of business.
// Tills pick it up on their next catalogue pull; nothing is deleted.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  }
  let body: { businessId?: string; show?: boolean | null };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  if (!body.businessId) return NextResponse.json({ error: "Pick a business first." }, { status: 422 });
  const show = body.show === true || body.show === false ? body.show : null;

  const db = supabaseServer();
  const { data: before, error: readError } = await db.from("business").select("till_shows_services").eq("id", body.businessId).maybeSingle();
  if (readError) {
    return NextResponse.json({ error: "This switch arrives with this week's update. Your tills keep showing services until then." }, { status: 503 });
  }
  const { error } = await db.from("business").update({ till_shows_services: show }).eq("id", body.businessId);
  if (error) {
    return NextResponse.json({ error: "We could not save that just now. Tap again in a moment." }, { status: 500 });
  }

  const { data: member } = await db
    .from("business_membership")
    .select("id")
    .eq("business_id", body.businessId)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  await db
    .from("audit_log")
    .insert({
      business_id: body.businessId,
      actor_membership_id: member?.id ?? null,
      action: "till.services_shown",
      entity_type: "business",
      entity_id: body.businessId,
      detail: { from: (before as { till_shows_services: boolean | null } | null)?.till_shows_services ?? null, to: show },
    })
    .then(undefined, () => undefined);

  return NextResponse.json({ show });
}

export const POST = withAuthority("devices/till-services", "POST", handlePOST);
