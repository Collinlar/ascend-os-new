// Bulk changes from the Products list (Products, Catalogue & Setup spec
// v1.0, section 5.1). Two steps, so selecting never changes anything:
//
//   match  the ids of every product matching the list's filters (up to
//          5,000), for "select all matching"; nothing is written.
//   apply  one change to a batch of those ids: a category, Shop
//          visibility, or archive / bring back. With migration 0201 the
//          whole batch (up to 1,000) is one call to
//          bulk_update_catalogue_items, which checks the permission in the
//          database and refreshes Discover once. Before 0201, up to 50 at a
//          time go through the functions that edit one product
//          (update_catalogue_item, set_channel_listing), about ten a second.
//          The answer says which ("mode"), so the page sizes its batches.
//
// Prices are not changed here: a price change needs its own review.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { deniedByDatabase } from "@/lib/authority/denied";
import { catalogueScope, matchingIds, parseFilters } from "@/lib/catalogue/page";
import { NEEDS_OPENING, shopNeedsOpening } from "@/lib/shop/opening";
import { resolveAuthority } from "@/lib/authority/context";

export const dynamic = "force-dynamic";

const BATCH = 1000;
const ONE_BY_ONE = 50;
const UUID = /^[0-9a-f-]{36}$/i;

type Change = { kind: "category"; value: string | null } | { kind: "shop"; visible: boolean } | { kind: "active"; active: boolean };

interface Body {
  businessId?: string;
  action?: "match" | "apply";
  filters?: Record<string, string>;
  ids?: unknown;
  change?: Change;
  /** The owner confirmed opening their Shop (lib/shop/opening.ts). */
  openShop?: boolean;
}

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  const membership = await activeMembership<{ id: string; business_id: string }>(personId, "id, business_id");
  if (!membership || membership.business_id !== body.businessId) {
    return NextResponse.json({ error: "You do not have access to this business." }, { status: 403 });
  }
  const db = supabaseServer();
  const business = membership.business_id;

  if (body.action === "match") {
    try {
      const scope = await catalogueScope(db, business);
      const { ids, total } = await matchingIds(db, scope, parseFilters(body.filters ?? {}));
      return NextResponse.json({ ids, total });
    } catch {
      return NextResponse.json({ error: "We could not gather those products just now. Tap again in a moment." }, { status: 500 });
    }
  }

  if (body.action !== "apply") return NextResponse.json({ error: "We could not tell what to change." }, { status: 422 });
  const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string" && UUID.test(x)) : [];
  if (ids.length === 0 || ids.length > BATCH) return NextResponse.json({ error: `Send between 1 and ${BATCH} products at a time.` }, { status: 422 });
  const c = body.change;
  if (!c || !["category", "shop", "active"].includes(c.kind)) return NextResponse.json({ error: "We could not tell what to change." }, { status: 422 });
  if (c.kind === "category" && c.value !== null && (typeof c.value !== "string" || c.value.trim().length > 60)) {
    return NextResponse.json({ error: "Keep the category to 60 characters." }, { status: 422 });
  }

  // The first products on a Shop nobody can see yet: nothing is written
  // until the owner has seen what opening it means and said yes. Opening
  // makes the business public, so it is for whoever runs the business.
  if (c.kind === "shop" && c.visible && (await shopNeedsOpening(db, business))) {
    if (body.openShop !== true) {
      return NextResponse.json(
        { code: NEEDS_OPENING, error: "Your Shop is not open yet. Open it to show these products to customers." },
        { status: 409 }
      );
    }
    const ctx = await resolveAuthority(personId, business).catch(() => null);
    if (!ctx?.active || !ctx.permissions.has("business.settings")) {
      return NextResponse.json({ error: "Only the owner or a manager can open the Shop." }, { status: 403 });
    }
  }

  // One call for the batch (0201). The database keeps to this business's
  // products whatever ids are sent.
  const bulk = await db.rpc("bulk_update_catalogue_items", {
    p: {
      business_id: business,
      actor_membership_id: membership.id,
      item_ids: ids,
      change: c.kind === "category" ? { category: (c.value ?? "").trim() } : c.kind === "active" ? { active: c.active } : { shop_visible: c.visible },
    },
  });
  if (!bulk.error) {
    const changed = Number((bulk.data as { changed?: number } | null)?.changed ?? 0);
    return NextResponse.json({ mode: "bulk", done: changed, failed: Array.from({ length: Math.max(0, ids.length - changed) }, () => ({ why: "Not one of your products" })) });
  }
  const missing = bulk.error.code === "PGRST202" || /bulk_update_catalogue_items/.test(bulk.error.message);
  if (!missing) {
    const denied = deniedByDatabase(bulk.error);
    if (denied) return denied;
    return NextResponse.json({ error: "We could not change those products just now. Tap again in a moment." }, { status: 500 });
  }
  if (ids.length > ONE_BY_ONE) return NextResponse.json({ error: `Send ${ONE_BY_ONE} products at a time.`, mode: "single" }, { status: 422 });

  // Only this business's products, whatever ids were sent.
  const { data: owned, error: ownedError } = await db.from("catalogue_item").select("id").eq("business_id", business).in("id", ids);
  if (ownedError) return NextResponse.json({ error: "We could not reach your products just now. Tap again." }, { status: 500 });
  const mine = ((owned ?? []) as Array<{ id: string }>).map((r) => r.id);

  const failed: Array<{ id: string; why: string }> = [];
  let done = 0;
  let refused: NextResponse | null = null;
  // Five at a time: quick enough for a batch, gentle on the database.
  for (let i = 0; i < mine.length && !refused; i += 5) {
    await Promise.all(
      mine.slice(i, i + 5).map(async (id) => {
        const base = { business_id: business, item_id: id, actor_membership_id: membership.id };
        const { error } =
          c.kind === "shop"
            ? await db.rpc("set_channel_listing", { p: { ...base, channel: "shop", visible: c.visible } })
            : c.kind === "active"
              ? await db.rpc("update_catalogue_item", { p: { ...base, active: c.active } })
              : await db.rpc("update_catalogue_item", { p: { ...base, category: (c.value ?? "").trim() } });
        if (error) {
          const denied = deniedByDatabase(error);
          if (denied) refused = denied;
          failed.push({ id, why: "Not changed" });
        } else done += 1;
      })
    );
  }
  if (refused) return refused;
  for (const id of ids) if (!mine.includes(id)) failed.push({ id, why: "Not one of your products" });
  return NextResponse.json({ mode: "single", done, failed });
}

export const POST = withAuthority("catalogue/bulk", "POST", handlePOST);
