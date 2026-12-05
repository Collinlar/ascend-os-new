// "Who helped you set up?" (round 7, F2): the owner credits the field
// partner who brought them, in the business's first 14 days, once.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { withAuthority } from "@/lib/authority/with-authority";
import { creditPartner } from "@/lib/partners/attribution";

export const dynamic = "force-dynamic";

const SAID: Record<string, [string, number]> = {
  already: ["Your business is already credited to a partner. That cannot change.", 409],
  too_late: ["A partner can be credited in your business's first 14 days only.", 409],
  not_found: ["No Ascend partner has that Agent ID. Check it on their card, or at ascendsme.africa/verify.", 404],
  not_active: ["That partner is not working for Ascend right now, so they cannot be credited.", 409],
  member: ["Someone in your own team cannot be credited as the partner who brought you.", 409],
  denied: ["Only the owner can say who helped set up the business.", 403],
  not_ready: ["This switches on after this week's update.", 503],
  failed: ["That did not go through. Tap again.", 500],
};

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  let body: { businessId?: string; agentCode?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  const membership = await activeMembership<{ id: string; business_id: string }>(personId, "id, business_id");
  if (!membership || membership.business_id !== body.businessId) return NextResponse.json({ error: "You do not have access to this business." }, { status: 403 });
  const code = (body.agentCode ?? "").trim().toUpperCase().replace(/^AG-?/, "AG-");
  if (!/^AG-[A-HJ-NP-Z2-9]{5}$/.test(code)) return NextResponse.json({ error: "An Agent ID looks like AG- and five letters or numbers." }, { status: 422 });
  const r = await creditPartner(membership.business_id, membership.id, code, "owner_entered");
  if (!r.ok) {
    const [error, status] = SAID[r.why];
    return NextResponse.json({ error }, { status });
  }
  return NextResponse.json({ credited: r.displayName, agentCode: r.agentCode });
}

export const POST = withAuthority("business/attribution", "POST", handlePOST);
