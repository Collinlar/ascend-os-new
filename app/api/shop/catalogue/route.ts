// Approved catalogue creation (SHP-003, SHP-006). The merchant reviewed and
// edited the AI suggestion; this endpoint writes the shared catalogue item
// plus its Shop channel listing, records approval status, and publishes the
// catalogue event.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { NEEDS_OPENING, shopNeedsOpening } from "@/lib/shop/opening";

interface CreateItemBody {
  businessId?: string;
  name?: string;
  description?: string;
  category?: string;
  price?: number;
  media?: string[];
  photoUrl?: string | null;
  aiSuggestion?: Record<string, unknown>; // original suggestion, kept for provenance (API-012)
  /** False keeps it off the Shop until the owner chooses (added by hand, round 8). */
  shopVisible?: boolean;
  /** Added by hand (20 December 2026): the barcode on the pack, checked
   *  before anything is saved so a taken one never leaves half a product. */
  barcode?: string;
  /** And the stock on the shelf now, at one place: an opening balance. */
  openingStock?: number;
  locationId?: string;
}

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json(
      { error: "Your session timed out. Verify your WhatsApp number to continue." },
      { status: 401 }
    );
  }

  let body: CreateItemBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "That did not go through. Tap save again." },
      { status: 400 }
    );
  }

  const name = (body.name ?? "").trim();

  // These were one check, so a request with no business reported itself as
  // a missing name. A merchant then stared at a perfectly good name being
  // rejected for being absent, which is the sort of thing that makes people
  // stop trusting the tool.
  if (!body.businessId) {
    return NextResponse.json(
      { error: "We lost track of which business this is. Refresh and try again." },
      { status: 422 }
    );
  }
  if (name.length < 2) {
    return NextResponse.json(
      { error: "Give the product a name your customers will recognise." },
      { status: 422 }
    );
  }
  if (body.price !== undefined && !(body.price > 0)) {
    return NextResponse.json(
      { error: "Set a price above zero, in GHS." },
      { status: 422 }
    );
  }

  const barcode = typeof body.barcode === "string" ? body.barcode.trim() : "";
  if (barcode.length > 60) {
    return NextResponse.json({ error: "That barcode is longer than 60 characters. Check it and scan again." }, { status: 422 });
  }
  const opening = body.openingStock;
  if (opening !== undefined && !(Number.isFinite(opening) && opening >= 0)) {
    return NextResponse.json({ error: "Write the stock as a number, like 24. Leave it empty if you have not counted." }, { status: 422 });
  }
  if (opening !== undefined && opening > 0 && !body.locationId) {
    return NextResponse.json({ error: "Choose the place this stock is at." }, { status: 422 });
  }

  const db = supabaseServer();

  // Membership scope check: only active members create catalogue records.
  const { data: membership } = await db
    .from("business_membership")
    .select("id, role:role_id(key)")
    .eq("business_id", body.businessId)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  if (!membership) {
    return NextResponse.json(
      { error: "You do not have access to this business." },
      { status: 403 }
    );
  }

  // Asked first, so a barcode another product has (even a switched-off one,
  // 0035) stops the save instead of leaving a product without it.
  if (barcode) {
    const { data: taken } = await db.from("catalogue_item").select("name").eq("business_id", body.businessId).eq("barcode", barcode).limit(1).maybeSingle();
    if (taken) {
      return NextResponse.json({ error: `${(taken as { name: string }).name} already uses barcode ${barcode}. Check the pack, or leave the barcode empty.` }, { status: 409 });
    }
  }
  const roleKey = (membership.role as unknown as { key: string } | null)?.key;
  const stockWanted = opening !== undefined && opening > 0;
  if (stockWanted && roleKey !== "owner" && roleKey !== "manager") {
    return NextResponse.json({ error: "Only the owner or a manager can record stock. Leave the stock empty and they can add it." }, { status: 403 });
  }
  if (stockWanted) {
    const { data: place } = await db.from("location").select("id").eq("id", body.locationId!).eq("business_id", body.businessId).maybeSingle();
    if (!place) return NextResponse.json({ error: "Choose one of your places for the stock." }, { status: 422 });
  }

  // One call: the product, its shop listing and its event are written in a
  // single transaction (0071). These used to be three separate writes, so a
  // failure in between left a product with no listing, invisible in the shop
  // with nothing to say why, or a listing with no event behind it.
  // Asked before saving: the save itself puts the product on the Shop.
  const heldForOpening = body.shopVisible !== false && (await shopNeedsOpening(db, body.businessId!));

  const { data, error } = await db.rpc("publish_catalogue_item", {
    p: {
      business_id: body.businessId,
      actor_membership_id: membership.id,
      name,
      description: body.description ?? "",
      category: body.category ?? "",
      base_price: body.price ?? "",
      currency_code: "GHS",
      ai_suggestion: body.aiSuggestion ?? null,
      photo_url: body.photoUrl ?? "",
      media: body.media ?? [],
    },
  });

  if (error || !data?.item_id) {
    if (error) console.error("publish_catalogue_item failed:", error.message);
    return NextResponse.json(
      { error: "We could not save this product just now. Tap again in a moment." },
      { status: 500 }
    );
  }

  // K4: a product saved from a photo suggestion uses one Smart Setup unit,
  // once. Never blocks the save: a product is the merchant's either way.
  if (body.aiSuggestion && typeof body.aiSuggestion === "object") {
    await db.rpc("use_pack_unit", {
      p: { business_id: body.businessId, capability: "smart_setup", entity_type: "catalogue_item", entity_id: data.item_id },
    });
  }

  // Added by hand from Products and setup: on the till now, off the Shop
  // until the owner chooses (the design's "Hidden until you choose").
  // Saved from photos onto a Shop nobody can see yet: held off it too,
  // until the owner confirms opening the Shop (lib/shop/opening.ts). It
  // went straight onto the public Shop before, with nothing said.
  if (body.shopVisible === false || heldForOpening) {
    const { error: hideError } = await db.rpc("set_channel_listing", {
      p: { business_id: body.businessId, item_id: data.item_id, actor_membership_id: membership.id, channel: "shop", visible: false },
    });
    if (hideError) console.error("set_channel_listing (hide) failed:", hideError.message);
  }

  // The barcode and the opening stock, on the product just made. The save
  // above already stands, so a failure here says what is missing rather
  // than undoing it.
  const missing: string[] = [];
  if (barcode || stockWanted) {
    const { error: upError } = await db.rpc("update_catalogue_item", {
      p: {
        business_id: body.businessId,
        item_id: data.item_id,
        actor_membership_id: membership.id,
        ...(barcode ? { barcode } : {}),
        ...(stockWanted ? { track_stock: true } : {}),
      },
    });
    if (upError) {
      console.error("update_catalogue_item (hand) failed:", upError.message);
      if (barcode) missing.push("barcode");
    }
  }
  if (stockWanted) {
    const { error: stockError } = await db.rpc("record_stock_movement", {
      p: {
        business_id: body.businessId,
        location_id: body.locationId,
        item_id: data.item_id,
        kind: "opening_balance",
        quantity: String(opening),
        counted_quantity: null,
        unit_cost: "",
        reason: "Counted when the product was added",
        actor_membership_id: membership.id,
        client_ref: `hand:${data.item_id}`,
      },
    });
    if (stockError) {
      console.error("record_stock_movement (hand) failed:", stockError.message);
      missing.push("stock");
    }
  }

  return NextResponse.json({ itemId: data.item_id, ...(missing.length ? { missing } : {}), ...(heldForOpening ? { code: NEEDS_OPENING } : {}) });
}

export const POST = withAuthority("shop/catalogue", "POST", handlePOST);
