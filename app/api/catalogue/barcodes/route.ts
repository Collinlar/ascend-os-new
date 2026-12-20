// Barcodes Ascend makes (0224): for products with none, an EAN-13 in the
// in-store 20 range. One unit per product, once; the first few are free.
// Owners and managers (catalogue.manage), checked here and in the database.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { resolveAuthority } from "@/lib/authority/context";
import { withAuthority } from "@/lib/authority/with-authority";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Sign in again to carry on." }, { status: 401 });
  let body: { businessId?: string; itemIds?: string[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  const ids = Array.isArray(body.itemIds) ? body.itemIds.filter((x) => typeof x === "string").slice(0, 500) : [];
  if (!body.businessId || ids.length === 0) return NextResponse.json({ error: "Pick at least one product." }, { status: 400 });
  const ctx = await resolveAuthority(personId, body.businessId).catch(() => null);
  if (!ctx?.active || !ctx.membershipId || !ctx.permissions.has("catalogue.manage")) {
    return NextResponse.json({ error: "Making barcodes is for the owner or a manager." }, { status: 403 });
  }
  const { data, error } = await supabaseServer().rpc("generate_barcodes", {
    p: { business_id: body.businessId, actor_membership_id: ctx.membershipId, item_ids: ids },
  });
  if (error) {
    if (/function .* does not exist|Could not find the function/.test(error.message))
      return NextResponse.json({ error: "Making barcodes switches on after migration 0224 is run." }, { status: 503 });
    if (/permission|not_permitted|denied/.test(error.message)) return NextResponse.json({ error: "Making barcodes is for the owner or a manager." }, { status: 403 });
    if (/bad_request/.test(error.message)) return NextResponse.json({ error: "Pick at least one product." }, { status: 400 });
    return NextResponse.json({ error: "We could not make those barcodes just now. Try again in a moment." }, { status: 500 });
  }
  return NextResponse.json(data);
}

export const POST = withAuthority("catalogue/barcodes", "POST", handlePOST);
