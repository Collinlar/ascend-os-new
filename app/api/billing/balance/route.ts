// The header's Balance shortcut (Balance, Billing & Payment Experience spec
// v1.0, section 9, BPE-06): the business's own money available to spend on
// Ascend services. Business-wide, never per place. Only for someone who may
// see commercial funds (business.settings, the same as Billing); a cashier
// gets 403. A failed read is 503, never a zero.

import { NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { resolveAuthority } from "@/lib/authority/context";
import { withAuthority } from "@/lib/authority/with-authority";
import { loadBalanceSummary } from "@/lib/billing/account";

export const dynamic = "force-dynamic";

async function handleGET() {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Sign in to pick up where you left off." }, { status: 401 });
  const membership = await activeMembership<{ business_id: string }>(personId, "business_id");
  if (!membership) return NextResponse.json({ error: "You do not have access to a business yet." }, { status: 403 });
  const ctx = await resolveAuthority(personId, membership.business_id);
  if (!ctx.active || !ctx.permissions.has("business.settings")) {
    return NextResponse.json({ error: "The Ascend Balance is for whoever manages the business settings." }, { status: 403 });
  }
  const b = await loadBalanceSummary(membership.business_id);
  if (!b.ok) return NextResponse.json({ error: "We couldn't load your latest balance." }, { status: 503 });
  return NextResponse.json(
    { businessId: membership.business_id, currency: "GHS", available: b.ownAvailable, reserved: b.ownReserved, asOf: b.asOf },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export const GET = withAuthority("billing/balance", "GET", handleGET);
