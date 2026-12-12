// Saving a shop's customer-side settings (Modules round 2, R3): pickup,
// delivery areas and fees, the cut-off, returns, the contact line and the
// promotion. One row per business, so an upsert.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

export const dynamic = "force-dynamic";

interface Body {
  businessId?: string;
  pickupEnabled?: boolean;
  pickupReadyMinutes?: number | null;
  deliveryEnabled?: boolean;
  deliveryAreas?: Array<{ name?: string; fee?: number | string; placeId?: string | null }>;
  /** The place deliveries go out from when an area names none (0178). */
  deliveryPlaceId?: string | null;
  deliveryCutoff?: string | null;
  deliveryNote?: string;
  returnsDays?: number | null;
  returnsNote?: string;
  contactLine?: string;
  promoHeadline?: string;
  promoBody?: string;
  promoItemId?: string | null;
  promoUntil?: string | null;
  /** Pause the Shop: browsing stays, ordering stops (0209). */
  paused?: boolean;
  pausedNote?: string;
  /** Cancel requests nobody answered after this many days; null turns it off (0209). */
  unansweredDays?: number | null;
}

const bad = (error: string) => NextResponse.json({ error }, { status: 422 });
const text = (v: string | undefined, max: number) => (v ?? "").trim().slice(0, max) || null;

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  }
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap save again." }, { status: 400 });
  }
  if (!body.businessId) return bad("We could not tell which business.");

  const unanswered = body.unansweredDays === undefined || body.unansweredDays === null ? null : Math.round(Number(body.unansweredDays));
  if (unanswered !== null && !(unanswered >= 3 && unanswered <= 30)) return bad("Pick between 3 and 30 days.");

  if (body.pickupEnabled === false && body.deliveryEnabled === false) {
    return bad("Keep pickup or delivery on, or customers have no way to get their order.");
  }
  const ready = body.pickupReadyMinutes === null || body.pickupReadyMinutes === undefined ? null : Math.round(Number(body.pickupReadyMinutes));
  if (ready !== null && !(ready >= 5 && ready <= 10080)) return bad("Pick a ready time between 5 minutes and 7 days.");

  const areas: Array<{ name: string; fee: number; place_id?: string }> = [];
  const seen = new Set<string>();
  for (const a of body.deliveryAreas ?? []) {
    const name = (a.name ?? "").trim().slice(0, 40);
    if (!name) continue;
    const fee = Math.round(Number(a.fee) * 100) / 100;
    if (!Number.isFinite(fee) || fee < 0 || fee > 5000) return bad(`Give ${name} a delivery fee between GHS 0 and GHS 5,000.`);
    if (seen.has(name.toLowerCase())) return bad(`${name} is listed twice. Keep one.`);
    seen.add(name.toLowerCase());
    areas.push({ name, fee, ...(a.placeId ? { place_id: String(a.placeId) } : {}) });
  }
  if (areas.length > 20) return bad("Keep it to 20 delivery areas or fewer.");

  const cutoff = body.deliveryCutoff ? String(body.deliveryCutoff) : null;
  if (cutoff && !/^([01]\d|2[0-3]):[0-5]\d$/.test(cutoff)) return bad("Pick a cut-off time like 15:00.");
  const returns = body.returnsDays === null || body.returnsDays === undefined ? null : Math.round(Number(body.returnsDays));
  if (returns !== null && !(returns >= 0 && returns <= 90)) return bad("Returns can be up to 90 days.");

  const headline = text(body.promoHeadline, 60);
  const until = body.promoUntil || null;
  if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) return bad("Pick the date the promotion ends.");

  const db = supabaseServer();
  const { data: membership } = await db
    .from("business_membership")
    .select("id")
    .eq("business_id", body.businessId)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  if (!membership) return NextResponse.json({ error: "You do not have access to this business." }, { status: 403 });

  // A delivery goes out from one of this business's open places (0178).
  const named = Array.from(new Set([body.deliveryPlaceId, ...areas.map((a) => a.place_id)].filter((x): x is string => !!x)));
  if (named.length) {
    const { data: open } = await db.from("location").select("id").eq("business_id", body.businessId).eq("active", true).in("id", named);
    if ((open ?? []).length !== named.length) return bad("Pick the shop deliveries go out from again. One of them is closed or not yours.");
  }

  // The promotion links to one of this business's own items, or nothing.
  let promoItem: string | null = null;
  if (body.promoItemId) {
    const { data: item } = await db
      .from("catalogue_item")
      .select("id")
      .eq("business_id", body.businessId)
      .eq("id", body.promoItemId)
      .maybeSingle();
    if (!item) return bad("Pick the product or service again for the promotion.");
    promoItem = item.id;
  }

  // Only what was sent is written (Shop spec v1.0, 11): Settings sends
  // pickup, delivery, policies and contact; Storefront sends the featured
  // offer. Neither overwrites the other's fields.
  const has = (k: keyof Body) => body[k] !== undefined;
  const row: Record<string, unknown> = { business_id: body.businessId, updated_at: new Date().toISOString() };
  if (has("pickupEnabled")) row.pickup_enabled = body.pickupEnabled !== false;
  if (has("pickupReadyMinutes")) row.pickup_ready_minutes = ready;
  if (has("deliveryEnabled")) row.delivery_enabled = body.deliveryEnabled !== false;
  if (has("deliveryAreas")) row.delivery_areas = areas;
  if (has("deliveryCutoff")) row.delivery_cutoff = cutoff;
  if (has("deliveryNote")) row.delivery_note = text(body.deliveryNote, 160);
  if (has("returnsDays")) row.returns_days = returns;
  if (has("returnsNote")) row.returns_note = text(body.returnsNote, 200);
  if (has("contactLine")) row.contact_line = text(body.contactLine, 160);
  if (has("promoHeadline")) {
    row.promo_headline = headline;
    row.promo_body = headline ? text(body.promoBody, 160) : null;
    row.promo_item_id = headline ? promoItem : null;
    row.promo_until = headline ? until : null;
  }
  const { error } = await db.from("shop_settings").upsert(row, { onConflict: "business_id" });
  if (error) {
    console.error("shop settings save failed:", error.message);
    return NextResponse.json({ error: "We could not save that just now. Tap again in a moment." }, { status: 500 });
  }
  // Pause and the unanswered rule (0209), saved apart so the rest still saves
  // before 0209 is run.
  if (body.paused !== undefined || body.unansweredDays !== undefined) {
    const extra: Record<string, unknown> = {};
    if (body.paused !== undefined) {
      extra.paused = body.paused === true;
      extra.paused_note = body.paused ? text(body.pausedNote, 160) : null;
    }
    if (body.unansweredDays !== undefined) {
      extra.unanswered_cancel_days = unanswered;
      if (unanswered === null) extra.unanswered_cancel_from = null;
      else {
        // The rule covers orders placed from when it was first turned on,
        // never older ones (spec 9.1). Changing the days keeps that date.
        const { data: cur } = await db.from("shop_settings").select("unanswered_cancel_from").eq("business_id", body.businessId).maybeSingle();
        extra.unanswered_cancel_from = (cur as { unanswered_cancel_from?: string | null } | null)?.unanswered_cancel_from ?? new Date().toISOString();
      }
    }
    const { error: extraError } = await db.from("shop_settings").update(extra).eq("business_id", body.businessId);
    if (extraError) {
      console.error("shop pause or rule save failed:", extraError.message);
      return NextResponse.json({ error: "This opens once Ascend finishes an update. Try again later today." }, { status: 503 });
    }
  }
  // Saved apart, so everything else still saves before 0178 adds the column.
  if (body.deliveryPlaceId !== undefined) {
    const { error: placeError } = await db
      .from("shop_settings")
      .update({ delivery_location_id: body.deliveryPlaceId || null })
      .eq("business_id", body.businessId);
    if (placeError && body.deliveryPlaceId) {
      console.error("shop delivery place save failed:", placeError.message);
      return NextResponse.json({ error: "Everything saved except where deliveries go out from. Tap save again in a moment." }, { status: 500 });
    }
  }
  return NextResponse.json({ saved: true });
}

export const POST = withAuthority("shop/settings", "POST", handlePOST);
