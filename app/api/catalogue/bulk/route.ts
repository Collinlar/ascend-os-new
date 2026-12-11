// Bulk changes from the Products list (Products, Catalogue & Setup spec
// v1.0, section 5.1). Two steps, so selecting never changes anything:
//
//   match  the ids of every product matching the list's filters (up to
//          5,000), for "select all matching"; nothing is written.
//   apply  one change to up to 50 of those ids: a category, Shop
//          visibility, or archive / bring back. Each goes through the same
//          database functions as editing one product (update_catalogue_item,
//          set_channel_listing), so permissions and history are checked and
//          kept per product. The page sends the batches and shows progress.
//
// Prices are not changed here: a price change needs its own review.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { deniedByDatabase } from "@/lib/authority/denied";
import { catalogueScope, matchingIds, parseFilters } from "@/lib/catalogue/page";

export const dynamic = "force-dynamic";

const BATCH = 50;
const UUID = /^[0-9a-f-]{36}$/i;

type Change = { kind: "category"; value: string | null } | { kind: "shop"; visible: boolean } | { kind: "active"; active: boolean };

interface Body {
  businessId?: string;
  action?: "match" | "apply";
  filters?: Record<string, string>;
  ids?: unknown;
  change?: Change;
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
  return NextResponse.json({ done, failed });
}

export const POST = withAuthority("catalogue/bulk", "POST", handlePOST);
