// What a business offers to be booked for.
//
// catalogue_item has had a kind column since the second migration, enum
// ('product', 'service'), defaulting to product. Nothing in the app has
// ever set it to service. So the booking page has always queried for
// services and always found none, and the whole of Ascend Services has
// been reachable, gated, scheduled and unbookable.
//
// A service is the same catalogue item a product is, which is the point of
// one catalogue. What makes it bookable is its kind and the handful of
// facts in service_attributes that available_slots and book_service read:
// how long it takes, what gap to leave after it, and what is due up front.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { supabaseServer } from "@/lib/supabase";
import { effectiveAccess } from "@/lib/domains/entitlements";
import { withAuthority } from "@/lib/authority/with-authority";
import { toServiceRow as toRow } from "@/lib/services/catalogue";

export const dynamic = "force-dynamic";

export type { ServiceRow } from "@/lib/services/catalogue";

interface Body {
  businessId?: string;
  itemId?: string;
  name?: string;
  description?: string | null;
  price?: number | null;
  durationMinutes?: number;
  bufferMinutes?: number;
  depositAmount?: number | null;
  active?: boolean;
  bookingModel?: string;
  home?: { enabled?: boolean; travelFee?: number | null; areas?: string | null };
  depositPercent?: number | null;
  /** How the deposit is worked out (spec 10.1): none, a fixed amount, a
   *  share of the price, or the full price up front. */
  depositMode?: "none" | "fixed" | "percent" | "full";
  /** Who can do it (spec 8.1); empty means everyone on the team. */
  providerIds?: string[];
  priceMode?: string;
  /** Save without publishing (spec 5.2: autosaved, resumable setup). */
  draft?: boolean;
  /** One change of state from the list: publish, pause, resume, archive,
   *  or a copy to edit (spec 5.4). Carries no other field. */
  action?: "publish" | "pause" | "resume" | "archive" | "unarchive" | "duplicate";
}

const PRICE_MODES = ["fixed", "free", "from", "quote"];
// The keys this form owns. Anything else already in service_attributes
// (the slot step, the hold time, a draft or archived flag) survives an edit.
const FORM_KEYS = ["duration_minutes", "buffer_minutes", "booking_model", "deposit_amount", "home", "deposit_percent", "price_mode", "deposit_mode", "provider_ids"];
const DEPOSIT_MODES = ["none", "fixed", "percent", "full"];

const MODELS = ["fixed_slot", "class_session", "quote_first"];

// Owner or manager. A service's price and duration are what the business
// charges and promises, so a cashier does not set them.
async function scope(personId: string, businessId: string) {
  const { data } = await supabaseServer()
    .from("business_membership")
    .select("id, role:role_id(key)")
    .eq("business_id", businessId)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  if (!data) return null;
  const role = (data.role as unknown as { key: string } | null)?.key;
  if (role !== "owner" && role !== "manager") return null;
  return { membershipId: data.id as string };
}

function validate(body: Body): string | null {
  const name = (body.name ?? "").trim();
  if (name.length < 2) {
    return "Give this service a name your customers would recognise.";
  }
  // A quotation has no fixed length (spec SX-009); the rest do.
  const duration = body.durationMinutes ?? 0;
  if (body.bookingModel !== "quote_first" && !(duration >= 5 && duration <= 8 * 60)) {
    return "How long does it take? Anything from 5 minutes to 8 hours.";
  }
  if (body.priceMode !== undefined && !PRICE_MODES.includes(body.priceMode)) {
    return "Pick how the price reads: a fixed price, a starting price, free, or on quotation.";
  }
  if ((body.priceMode === "fixed" || body.priceMode === "from") && !(typeof body.price === "number" && body.price > 0)) {
    return body.priceMode === "from" ? "What is the lowest it starts from, in GHS?" : "What does it cost, in GHS?";
  }
  if (body.priceMode === "quote" && body.bookingModel !== "quote_first") {
    return "A price on quotation needs customers to ask for a quotation. Pick Request a quotation.";
  }
  if (body.price !== null && body.price !== undefined && body.price < 0) {
    return "A price cannot be less than nothing.";
  }
  if (
    body.depositAmount !== null &&
    body.depositAmount !== undefined &&
    body.price !== null &&
    body.price !== undefined &&
    body.depositAmount > body.price
  ) {
    return "The deposit cannot be more than the whole price.";
  }
  if (body.bookingModel !== undefined && !MODELS.includes(body.bookingModel)) {
    return "Pick how it is booked: a time, a class, or a quotation first.";
  }
  if (body.home?.enabled) {
    const fee = Number(body.home.travelFee ?? 0);
    if (!(fee >= 0 && fee <= 5000)) return "A travel fee is between GHS 0 and GHS 5,000.";
    if ((body.home.areas ?? "").trim().length < 3) return "Say where you go, like Within Accra or East Legon and Airport.";
  }
  if (body.depositPercent !== null && body.depositPercent !== undefined && !(body.depositPercent >= 0 && body.depositPercent <= 100)) {
    return "A deposit share is between 0 and 100 percent.";
  }
  if (body.depositMode !== undefined && !DEPOSIT_MODES.includes(body.depositMode)) {
    return "Pick how the deposit works: none, a fixed amount, a share of the price, or the full price.";
  }
  if (body.bookingModel !== "quote_first" && (body.depositMode === "percent" || body.depositMode === "full")) {
    // A share of a starting price is a guess; the deposit must come from the
    // price the customer actually sees (spec 10.1).
    if (body.priceMode !== "fixed" || !(typeof body.price === "number" && body.price > 0)) {
      return "A share of the price, or the full price, needs a fixed price. For a starting price, take a fixed deposit.";
    }
    if (body.depositMode === "percent" && !(Number(body.depositPercent) > 0 && Number(body.depositPercent) <= 100)) {
      return "What share of the price is the deposit? Between 1 and 100 percent.";
    }
  }
  if (body.depositMode === "fixed" && !(Number(body.depositAmount) > 0)) {
    return "How much is the deposit, in GHS?";
  }
  if (body.providerIds !== undefined && (!Array.isArray(body.providerIds) || body.providerIds.length > 50)) {
    return "Pick who can do this service from your team.";
  }
  return null;
}

/** The price stored for a price mode: never 0 for a quotation (spec 5.3). */
function storedPrice(body: Body): number | null {
  if (body.priceMode === "quote") return null;
  if (body.priceMode === "free") return 0;
  return body.price ?? null;
}

function attributes(body: Body) {
  return {
    duration_minutes: body.bookingModel === "quote_first" && !(Number(body.durationMinutes) >= 5) ? 60 : body.durationMinutes,
    ...(PRICE_MODES.includes(body.priceMode ?? "") ? { price_mode: body.priceMode } : {}),
    buffer_minutes: body.bufferMinutes ?? 0,
    // How it is booked (round 4, S3): a real slot, a class with seats, or
    // a quotation first. Home service is only for a slot.
    booking_model: MODELS.includes(body.bookingModel ?? "") ? body.bookingModel : "fixed_slot",
    ...depositAttributes(body),
    ...(body.providerIds && body.providerIds.length > 0 ? { provider_ids: Array.from(new Set(body.providerIds)) } : {}),
    ...((body.bookingModel ?? "fixed_slot") === "fixed_slot" && body.home?.enabled
      ? { home: { enabled: true, travel_fee: Number(body.home.travelFee ?? 0), areas: (body.home.areas ?? "").trim().slice(0, 120) } }
      : {}),
  };
}

/** The deposit, worked out here from the price, never by the browser. A
 *  form that sends no mode keeps the old behaviour: an amount if given. */
function depositAttributes(body: Body): Record<string, unknown> {
  if (body.bookingModel === "quote_first") {
    // Charged on the accepted quotation's total (0152).
    return body.depositPercent !== null && body.depositPercent !== undefined ? { deposit_percent: Number(body.depositPercent) } : {};
  }
  const price = Number(body.price ?? 0);
  switch (body.depositMode) {
    case "none":
      return { deposit_mode: "none" };
    case "fixed":
      return { deposit_mode: "fixed", deposit_amount: Math.round(Number(body.depositAmount) * 100) / 100 };
    case "percent": {
      const pct = Number(body.depositPercent);
      return { deposit_mode: "percent", deposit_percent: pct, deposit_amount: Math.round(price * pct) / 100 };
    }
    case "full":
      return { deposit_mode: "full", deposit_amount: price };
    default:
      return body.depositAmount ? { deposit_amount: body.depositAmount } : {};
  }
}

/** Only people on this business's team can be named as providers. */
async function teamOnly(businessId: string, ids: string[] | undefined): Promise<boolean> {
  if (!ids || ids.length === 0) return true;
  const { data } = await supabaseServer().from("business_membership").select("id").eq("business_id", businessId).eq("status", "active").in("id", ids);
  return (data ?? []).length === new Set(ids).size;
}

async function handleGET() {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json({ error: "Your session timed out." }, { status: 401 });
  }
  const membership = await activeMembership<{ business_id: string }>(personId);
  if (!membership) return NextResponse.json({ services: [] });

  const { data } = await supabaseServer()
    .from("catalogue_item")
    .select("id, name, description, base_price, active, service_attributes")
    .eq("business_id", membership.business_id)
    .eq("kind", "service")
    .order("name");

  return NextResponse.json({ services: (data ?? []).map(toRow) });
}

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json(
      { error: "Your session timed out. Sign in to pick up where you left off." },
      { status: 401 }
    );
  }

  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap save again." }, { status: 400 });
  }

  if (!body.businessId) {
    return NextResponse.json(
      { error: "We lost track of which business this is. Refresh and try again." },
      { status: 422 }
    );
  }
  const problem = validate(body);
  if (!problem && !(await teamOnly(body.businessId as string, body.providerIds))) {
    return NextResponse.json({ error: "Someone you picked is no longer on your team. Refresh and pick again." }, { status: 422 });
  }
  if (problem) return NextResponse.json({ error: problem }, { status: 422 });

  const acting = await scope(personId, body.businessId);
  if (!acting) {
    return NextResponse.json(
      { error: "Only the owner or a manager can change what you offer." },
      { status: 403 }
    );
  }

  const access = await effectiveAccess(body.businessId).catch(() => null);
  if (!access?.capabilities.has("services.bookings")) {
    return NextResponse.json(
      { error: "Add Ascend Services before you set up what you offer." },
      { status: 403 }
    );
  }

  const { data: item, error } = await supabaseServer()
    .from("catalogue_item")
    .insert({
      business_id: body.businessId,
      kind: "service",
      name: (body.name ?? "").trim(),
      description: body.description ?? null,
      base_price: storedPrice(body),
      currency_code: "GHS",
      // A draft is saved but not offered until it is published.
      active: body.draft !== true,
      service_attributes: { ...attributes(body), ...(body.draft === true ? { draft: true } : {}) },
    })
    .select("id, name, description, base_price, active, service_attributes")
    .single();

  if (error || !item) {
    return NextResponse.json(
      { error: "We could not save this service just now. Tap save again." },
      { status: 500 }
    );
  }

  return NextResponse.json({ service: toRow(item) });
}

async function handlePATCH(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json({ error: "Your session timed out." }, { status: 401 });
  }

  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap save again." }, { status: 400 });
  }

  if (!body.businessId || !body.itemId) {
    return NextResponse.json({ error: "Pick a service to change." }, { status: 422 });
  }

  const acting = await scope(personId, body.businessId);
  if (!acting) {
    return NextResponse.json(
      { error: "Only the owner or a manager can change what you offer." },
      { status: 403 }
    );
  }

  const db = supabaseServer();
  const { data: current } = await db
    .from("catalogue_item")
    .select("id, name, description, base_price, active, service_attributes, currency_code, category")
    .eq("id", body.itemId)
    .eq("business_id", body.businessId)
    .eq("kind", "service")
    .maybeSingle();
  if (!current) return NextResponse.json({ error: "We could not find that service. Refresh and look again." }, { status: 404 });
  const kept = Object.fromEntries(
    Object.entries((current.service_attributes ?? {}) as Record<string, unknown>).filter(([k]) => !FORM_KEYS.includes(k))
  );
  const without = (attrs: Record<string, unknown>, ...keys: string[]) =>
    Object.fromEntries(Object.entries(attrs).filter(([k]) => !keys.includes(k)));
  const attrsNow = (current.service_attributes ?? {}) as Record<string, unknown>;

  // A copy to edit: same settings, a new name, saved as a draft so it is
  // never offered by accident (spec 5.4).
  if (body.action === "duplicate") {
    const { data: copy, error: copyError } = await db
      .from("catalogue_item")
      .insert({
        business_id: body.businessId,
        kind: "service",
        name: `${current.name} (copy)`.slice(0, 120),
        description: current.description,
        base_price: current.base_price,
        currency_code: current.currency_code ?? "GHS",
        category: current.category ?? null,
        active: false,
        service_attributes: { ...without(attrsNow, "archived"), draft: true },
      })
      .select("id, name, description, base_price, active, service_attributes")
      .single();
    if (copyError || !copy) return NextResponse.json({ error: "We could not copy that service just now. Tap again." }, { status: 500 });
    return NextResponse.json({ service: toRow(copy), created: true });
  }

  // One change of state. Pausing stops new bookings and leaves every
  // existing one where it is (spec SX-016). Archiving hides a service that
  // bookings and documents may still point at; it is never deleted.
  let patch: Record<string, unknown>;
  if (body.action) {
    switch (body.action) {
      case "publish":
      case "resume":
      case "unarchive":
        patch = { active: body.action !== "unarchive", service_attributes: without(attrsNow, "draft", "archived") };
        break;
      case "pause":
        patch = { active: false, service_attributes: without(attrsNow, "draft") };
        break;
      case "archive":
        patch = { active: false, service_attributes: { ...without(attrsNow, "draft"), archived: true } };
        break;
      default:
        return NextResponse.json({ error: "We could not tell what to change." }, { status: 422 });
    }
  } else if (body.active !== undefined && body.name === undefined) {
    // The old "Stop offering" and "Offer again", kept for any open page.
    patch = { active: body.active, service_attributes: body.active ? without(attrsNow, "draft", "archived") : attrsNow };
  } else {
    const problem = validate(body);
    if (!problem && !(await teamOnly(body.businessId as string, body.providerIds))) {
      return NextResponse.json({ error: "Someone you picked is no longer on your team. Refresh and pick again." }, { status: 422 });
    }
    if (problem) return NextResponse.json({ error: problem }, { status: 422 });
    patch = {
      name: (body.name ?? "").trim(),
      description: body.description ?? null,
      // Changing the price changes it for new bookings only: each booking
      // keeps the price it was made at (price_quoted), spec SX-015.
      base_price: storedPrice(body),
      service_attributes: { ...kept, ...attributes(body) },
      ...(body.active !== undefined ? { active: body.active } : {}),
    };
  }

  const { data: item, error } = await db
    .from("catalogue_item")
    .update(patch)
    .eq("id", body.itemId)
    .eq("business_id", body.businessId)
    .eq("kind", "service")
    .select("id, name, description, base_price, active, service_attributes")
    .single();

  if (error || !item) {
    return NextResponse.json(
      { error: "We could not save that change. Tap save again." },
      { status: 500 }
    );
  }

  return NextResponse.json({ service: toRow(item) });
}

export const GET = withAuthority("services/offerings", "GET", handleGET);
export const POST = withAuthority("services/offerings", "POST", handlePOST);
export const PATCH = withAuthority("services/offerings", "PATCH", handlePATCH);
