// Saving a Shop collection (Shop spec v1.0, 6.1; migration 0209). A
// collection points at the business's own products; nothing is copied.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

export const dynamic = "force-dynamic";

interface Body {
  businessId?: string;
  collectionId?: string;
  name?: string;
  featured?: boolean;
  archived?: boolean;
  itemIds?: string[];
}

const bad = (error: string, status = 422) => NextResponse.json({ error }, { status });

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return bad("Your session timed out. Verify your WhatsApp number to continue.", 401);
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return bad("That did not go through. Tap again.", 400);
  }
  if (!body.businessId) return bad("We could not tell which business.");
  const name = (body.name ?? "").trim();
  if (name.length < 2 || name.length > 40) return bad("Give the collection a name of 2 to 40 letters, like Christmas gifts.");
  if (body.itemIds && body.itemIds.length > 500) return bad("Keep a collection to 500 products or fewer.");

  const db = supabaseServer();
  const { data: membership } = await db
    .from("business_membership")
    .select("id")
    .eq("business_id", body.businessId)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  if (!membership) return bad("You do not have access to this business.", 403);

  const { data, error } = await db.rpc("save_shop_collection", {
    p: {
      business_id: body.businessId,
      actor_membership_id: membership.id,
      ...(body.collectionId ? { collection_id: body.collectionId } : {}),
      name,
      featured: body.featured === true,
      archived: body.archived === true,
      ...(body.itemIds ? { item_ids: body.itemIds } : {}),
    },
  });
  if (error) {
    if (error.message.includes("shop_collection_name_once")) return bad(`You already have a collection called ${name}. Pick another name.`);
    if (error.message.includes("collection_not_found")) return bad("That collection is gone. Reload the page.", 404);
    if (error.message.includes("does not exist")) return bad("Collections open once Ascend finishes an update. Try again later today.", 503);
    console.error("save collection failed:", error.message);
    return bad("We could not save that collection just now. Tap again in a moment.", 500);
  }
  return NextResponse.json(data ?? {});
}

export const POST = withAuthority("shop/collections", "POST", handlePOST);
