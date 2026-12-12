// Changing the Shop address (Shop spec v1.0, 7, SHX-07; migration 0209).
// The old address keeps working: it sends visitors to the new one, so links
// and QR codes already shared still arrive.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { shopUrlFor } from "@/lib/shop/public-url";

export const dynamic = "force-dynamic";

const bad = (error: string, status = 422) => NextResponse.json({ error }, { status });

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return bad("Your session timed out. Verify your WhatsApp number to continue.", 401);
  let body: { businessId?: string; slug?: string };
  try {
    body = await request.json();
  } catch {
    return bad("That did not go through. Tap again.", 400);
  }
  if (!body.businessId) return bad("We could not tell which business.");
  const slug = (body.slug ?? "").trim().toLowerCase();

  const db = supabaseServer();
  const { data: membership } = await db
    .from("business_membership")
    .select("id")
    .eq("business_id", body.businessId)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  if (!membership) return bad("You do not have access to this business.", 403);

  const { data, error } = await db.rpc("change_shop_slug", {
    p: { business_id: body.businessId, actor_membership_id: membership.id, slug },
  });
  if (error) {
    const m = error.message;
    if (m.includes("not_allowed")) return bad("Only the owner or a manager can change the Shop address.", 403);
    if (m.includes("slug_format")) return bad("Use 3 to 40 small letters, numbers and single dashes, like ama-fabrics.");
    if (m.includes("slug_reserved")) return bad(`${slug} is kept for Ascend. Try your business name instead.`);
    if (m.includes("slug_taken")) return bad(`${slug} is already another Shop's address. Try adding your town, like ${slug}-kumasi.`, 409);
    if (m.includes("does not exist")) return bad("Changing the address opens once Ascend finishes an update. Try again later today.", 503);
    console.error("change shop slug failed:", m);
    return bad("We could not change the address just now. Tap again in a moment.", 500);
  }
  const out = data as { slug: string; previous: string | null; unchanged?: boolean };
  return NextResponse.json({ ...out, url: shopUrlFor(out.slug) });
}

export const POST = withAuthority("shop/address", "POST", handlePOST);
