// Picture Sync (20 December 2026): photos matched to products the business
// already has. Two steps, so nothing changes without the owner:
//
//   match   one photo: its file name first (a SKU or barcode in it is a
//           sure match, no AI), then the model's reading of the photo,
//           scored against the products with no photo (lib/catalogue/
//           photo-match.ts). Writes nothing and uses no unit, but asking
//           the model needs a Smart Setup unit left, as photo naming does.
//   attach  the owner approved a pair: the photo (already stored by
//           /api/catalogue/photo, in this business's folder) goes on the
//           product, and the model's description fills an empty one. Uses
//           one Smart Setup unit per product, once: use_pack_unit keyed
//           "item_photo" plus the product, so a later better photo of the
//           same product is free. No unit left, nothing attached.
//
// A photo that matches nothing can become a new product through the usual
// photo route (/api/shop/catalogue with its suggestion), which uses a unit
// the same way. Prices and stock are never touched here.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { resolveAuthority } from "@/lib/authority/context";
import { deniedByDatabase } from "@/lib/authority/denied";
import { AiUnavailable, suggestCatalogueFromPhoto, type CatalogueSuggestion } from "@/lib/groq";
import { smartSetupLeft } from "@/lib/billing/packs";
import { rank, rankByFileName, tokens, type MatchProduct } from "@/lib/catalogue/photo-match";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const UUID = /^[0-9a-f-]{36}$/i;
const TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ENTITY = "item_photo";

interface Body {
  action?: "match" | "attach";
  businessId?: string;
  fileName?: string;
  imageBase64?: string;
  mediaType?: string;
  itemId?: string;
  photoUrl?: string;
  description?: string;
  category?: string;
}

async function withoutPhoto(businessId: string): Promise<MatchProduct[]> {
  const { data } = await supabaseServer()
    .from("catalogue_item")
    .select("id, name, sku, barcode, category")
    .eq("business_id", businessId)
    .eq("active", true)
    .is("photo_url", null)
    .limit(20000);
  return (data ?? []) as MatchProduct[];
}

function aiError(err: unknown) {
  if (err instanceof AiUnavailable && err.kind === "rate_limited") return { error: "Photo reading is busy right now. Wait a minute and the rest will carry on.", status: 429, busy: true };
  if (err instanceof AiUnavailable && (err.kind === "bad_model" || err.kind === "unconfigured")) return { error: "Photo reading is not set up correctly on this site. Match these by hand for now.", status: 503 };
  return { error: "We could not read that photo. Match it by hand, or skip it.", status: 502 };
}

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Sign in again to match your photos." }, { status: 401 });
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That photo did not reach us. Try it again." }, { status: 400 });
  }
  const membership = await activeMembership<{ id: string; business_id: string }>(personId, "id, business_id");
  if (!membership || membership.business_id !== body.businessId) return NextResponse.json({ error: "You do not have access to this business." }, { status: 403 });
  const business = membership.business_id;
  // Checked here as well as in the policy, which may still be in shadow mode.
  const ctx = await resolveAuthority(personId, business).catch(() => null);
  if (!ctx?.active || !ctx.permissions.has("catalogue.manage")) {
    return NextResponse.json({ error: "Matching photos is for whoever manages your products. Ask the owner or a manager." }, { status: 403 });
  }

  if (body.action === "match") {
    const fileName = String(body.fileName ?? "").slice(0, 200);
    const products = await withoutPhoto(business);
    if (products.length === 0) return NextResponse.json({ via: "none", candidates: [], suggestion: null, noneLeft: true });
    const byName = rankByFileName(fileName, products);
    if (byName.via === "code" || byName.via === "file_name") return NextResponse.json({ ...byName, suggestion: null });

    // The model, for photos whose names say nothing sure.
    if (!process.env.GROQ_API_KEY) return NextResponse.json({ ...byName, suggestion: null, aiOff: true });
    const left = await smartSetupLeft(business);
    if (left !== null && left <= 0) return NextResponse.json({ ...byName, suggestion: null, outOfUnits: true });
    const mediaType = body.mediaType as (typeof TYPES)[number];
    if (!body.imageBase64 || !TYPES.includes(mediaType)) return NextResponse.json({ error: "Use a JPG, PNG or WebP photo." }, { status: 422 });
    if (Buffer.byteLength(body.imageBase64, "base64") > MAX_IMAGE_BYTES) return NextResponse.json({ error: "That photo is too heavy. Use one under 5MB." }, { status: 422 });
    let suggestion: CatalogueSuggestion;
    try {
      const hint = tokens(fileName).length ? fileName.replace(/\.[a-z0-9]{2,4}$/i, "") : undefined;
      suggestion = await suggestCatalogueFromPhoto(body.imageBase64, mediaType, hint);
    } catch (err) {
      const e = aiError(err);
      return NextResponse.json({ error: e.error, busy: e.busy ?? false }, { status: e.status });
    }
    const words = tokens([suggestion.name, ...suggestion.visible_attributes, fileName].join(" "));
    const byPhoto = rank(words, products);
    // The file name's guesses are kept when the photo found nothing better.
    const seen = new Set(byPhoto.map((c) => c.id));
    const candidates = [...byPhoto, ...byName.candidates.filter((c) => !seen.has(c.id))].slice(0, 3);
    return NextResponse.json({ via: candidates.length ? "photo" : "none", candidates, suggestion });
  }

  if (body.action === "attach") {
    if (!body.itemId || !UUID.test(body.itemId)) return NextResponse.json({ error: "Choose which product this photo is of." }, { status: 422 });
    const db = supabaseServer();
    // Only a photo this business stored (/api/catalogue/photo files it under
    // the business's id), never an address from anywhere else.
    const prefix = db.storage.from("catalogue").getPublicUrl(`${business}/`).data.publicUrl;
    const photoUrl = String(body.photoUrl ?? "");
    if (!photoUrl.startsWith(prefix) || !/^[0-9a-f-]{36}\.(webp|jpg|png)$/i.test(photoUrl.slice(prefix.length))) {
      return NextResponse.json({ error: "That photo did not upload. Try it again." }, { status: 422 });
    }
    const { data: item } = await db.from("catalogue_item").select("id, name, description, category").eq("business_id", business).eq("id", body.itemId).maybeSingle();
    if (!item) return NextResponse.json({ error: "We could not find that product. It may have been removed." }, { status: 404 });

    // Counting first makes sure the free ones exist (ensure_smart_setup_trial),
    // for a business that comes here before ever using photo naming.
    await smartSetupLeft(business).catch(() => null);
    const unit = await db.rpc("use_pack_unit", { p: { business_id: business, capability: "smart_setup", entity_type: ENTITY, entity_id: body.itemId } });
    if (unit.error) {
      console.error("use_pack_unit (photo sync) failed:", unit.error.message);
      return NextResponse.json({ error: "We could not attach that photo just now. Tap again in a moment." }, { status: 500 });
    }
    if (!(unit.data as { used?: boolean })?.used) {
      return NextResponse.json({ error: "Your photo capacity is used up. Get more to attach the rest.", outOfUnits: true }, { status: 402 });
    }

    const it = item as { description: string | null; category: string | null };
    const payload: Record<string, unknown> = { business_id: business, item_id: body.itemId, actor_membership_id: membership.id, photo_url: photoUrl };
    // Fills, never replaces: the owner's own words stay.
    const description = String(body.description ?? "").trim().slice(0, 1000);
    if (description && !(it.description ?? "").trim()) payload.description = description;
    const category = String(body.category ?? "").trim().slice(0, 60);
    if (category && category !== "General" && !(it.category ?? "").trim()) payload.category = category;
    const { error } = await db.rpc("update_catalogue_item", { p: payload });
    if (error) {
      // The unit goes back: nothing was attached.
      if (!(unit.data as { duplicate?: boolean }).duplicate) await db.rpc("return_pack_unit", { p_business: business, p_type: ENTITY, p_entity: body.itemId });
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      console.error("update_catalogue_item (photo sync) failed:", error.message);
      return NextResponse.json({ error: "We could not attach that photo just now. Tap again in a moment." }, { status: 500 });
    }
    return NextResponse.json({ attached: true, filled: { description: "description" in payload, category: "category" in payload }, left: (unit.data as { left?: number }).left ?? null });
  }

  return NextResponse.json({ error: "Choose your photos again." }, { status: 400 });
}

export const POST = withAuthority("catalogue/photo-sync", "POST", handlePOST);
