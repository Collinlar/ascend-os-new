// Improving existing products with Ascend's help (Products, Catalogue &
// Setup spec v1.0, section 9.3). Two steps, so nothing changes without the
// merchant's review:
//
//   suggest  drafts a description and/or a category for up to 10 of the
//            business's products, from each one's name, category and photo.
//            Writes nothing and uses no capacity, but needs Smart Setup
//            capacity left, as photo naming does.
//   save     saves what the merchant approved (up to 50), only the fields
//            sent, through update_catalogue_item. A product whose text
//            actually changes uses one Smart Setup unit, once per product:
//            use_pack_unit keys it as "item_details" plus the product, so
//            improving it again is free, and it is kept apart from the unit
//            that made the product (a photo, or Bulk Setup's
//            "catalogue_item"), which 0156 matches by key alone. No change,
//            no unit. Prices, stock, photos and identifiers are
//            never touched here.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { deniedByDatabase } from "@/lib/authority/denied";
import { AiUnavailable, suggestProductDetails } from "@/lib/groq";
import { smartSetupLeft } from "@/lib/billing/packs";
import { categoriesOf } from "@/lib/catalogue/page";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const UUID = /^[0-9a-f-]{36}$/i;
const ENTITY = "item_details";
type Field = "description" | "category";

interface Body {
  businessId?: string;
  action?: "suggest" | "save";
  itemIds?: unknown;
  fields?: unknown;
  items?: Array<{ itemId?: string; description?: string; category?: string }>;
}

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId)
    return NextResponse.json(
      {
        error:
          "Your session timed out. Verify your WhatsApp number to continue.",
      },
      { status: 401 },
    );
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "That did not go through. Tap again." },
      { status: 400 },
    );
  }
  const membership = await activeMembership<{
    id: string;
    business_id: string;
  }>(personId, "id, business_id");
  if (!membership || membership.business_id !== body.businessId) {
    return NextResponse.json(
      { error: "You do not have access to this business." },
      { status: 403 },
    );
  }
  const db = supabaseServer();
  const business = membership.business_id;

  if (body.action === "suggest") {
    if (!process.env.GROQ_API_KEY) {
      return NextResponse.json(
        {
          error:
            "Ascend's writing help is not switched on for this site yet. Write the details yourself for now.",
        },
        { status: 503 },
      );
    }
    const ids = Array.isArray(body.itemIds)
      ? body.itemIds
          .filter((x): x is string => typeof x === "string" && UUID.test(x))
          .slice(0, 10)
      : [];
    const fields = (Array.isArray(body.fields) ? body.fields : []).filter(
      (f): f is Field => f === "description" || f === "category",
    );
    if (!ids.length || !fields.length)
      return NextResponse.json(
        { error: "Choose the products and what to improve." },
        { status: 422 },
      );
    const left = await smartSetupLeft(business);
    if (left !== null && left <= 0) {
      return NextResponse.json(
        {
          error:
            "You have no products covered for Ascend's help. Get more, or write the details yourself.",
          outOfUnits: true,
        },
        { status: 402 },
      );
    }
    const [{ data: items, error }, categories] = await Promise.all([
      db
        .from("catalogue_item")
        .select("id, name, category, photo_url")
        .eq("business_id", business)
        .in("id", ids),
      categoriesOf(db, business).catch(() => [] as string[]),
    ]);
    if (error)
      return NextResponse.json(
        { error: "We could not reach your products just now. Tap again." },
        { status: 500 },
      );
    const rows = (items ?? []) as Array<{
      id: string;
      name: string;
      category: string | null;
      photo_url: string | null;
    }>;
    const out: Array<Record<string, unknown>> = [];
    let limited = false;
    // One at a time, and once more after a pause when the provider says
    // it is busy: a free tier limits tokens a minute, and a photo is many.
    const draftOne = async (r: (typeof rows)[number]) => {
      try {
        return await suggestProductDetails(
          { name: r.name, category: r.category, photoUrl: r.photo_url },
          fields,
          categories,
        );
      } catch (e) {
        if (!(e instanceof AiUnavailable && e.kind === "rate_limited")) throw e;
        await new Promise((ok) => setTimeout(ok, 2500));
        return suggestProductDetails(
          { name: r.name, category: r.category, photoUrl: r.photo_url },
          fields,
          categories,
        );
      }
    };
    for (const r of rows) {
      await (async () => {
        try {
          const s = await draftOne(r);
          out.push({ itemId: r.id, ...s });
        } catch (e) {
          if (e instanceof AiUnavailable && e.kind === "rate_limited")
            limited = true;
          out.push({
            itemId: r.id,
            error:
              e instanceof AiUnavailable && e.kind === "rate_limited"
                ? "Ascend is busy, try this one again in a minute."
                : e instanceof AiUnavailable &&
                    (e.kind === "bad_model" || e.kind === "unconfigured")
                  ? "Ascend's writing help is not set up correctly on this site. Write this one yourself for now."
                  : "We could not draft this one. Try again or write it yourself.",
          });
        }
      })();
    }
    return NextResponse.json({ suggestions: out, left, limited });
  }

  if (body.action === "save") {
    const items = (Array.isArray(body.items) ? body.items : [])
      .filter((x) => x && typeof x.itemId === "string" && UUID.test(x.itemId))
      .slice(0, 50);
    if (!items.length)
      return NextResponse.json(
        { error: "Nothing approved to save." },
        { status: 422 },
      );
    for (const it of items) {
      if (
        it.category !== undefined &&
        (typeof it.category !== "string" || it.category.trim().length > 60)
      ) {
        return NextResponse.json(
          { error: "Keep each category to 60 characters." },
          { status: 422 },
        );
      }
      if (
        it.description !== undefined &&
        (typeof it.description !== "string" ||
          it.description.trim().length > 600)
      ) {
        return NextResponse.json(
          { error: "Keep each description to 600 characters." },
          { status: 422 },
        );
      }
    }
    const { data: current, error } = await db
      .from("catalogue_item")
      .select("id, description, category")
      .eq("business_id", business)
      .in(
        "id",
        items.map((i) => i.itemId as string),
      );
    if (error)
      return NextResponse.json(
        { error: "We could not reach your products just now. Tap again." },
        { status: 500 },
      );
    const now = new Map(
      (
        (current ?? []) as Array<{
          id: string;
          description: string | null;
          category: string | null;
        }>
      ).map((r) => [r.id, r]),
    );

    const saved: string[] = [];
    const unchanged: string[] = [];
    const notCovered: string[] = [];
    const failed: string[] = [];
    for (const it of items) {
      const id = it.itemId as string;
      const was = now.get(id);
      if (!was) {
        failed.push(id);
        continue;
      }
      const patch: Record<string, string> = {};
      if (
        it.description !== undefined &&
        it.description.trim() &&
        it.description.trim() !== (was.description ?? "").trim()
      )
        patch.description = it.description.trim();
      if (
        it.category !== undefined &&
        it.category.trim() &&
        it.category.trim() !== (was.category ?? "").trim()
      )
        patch.category = it.category.trim();
      if (!Object.keys(patch).length) {
        unchanged.push(id);
        continue;
      }
      if (notCovered.length) {
        notCovered.push(id);
        continue;
      }
      const unit = await db.rpc("use_pack_unit", {
        p: {
          business_id: business,
          capability: "smart_setup",
          entity_type: ENTITY,
          entity_id: id,
        },
      });
      const used = unit.data as { used?: boolean; duplicate?: boolean } | null;
      if (unit.error || !used?.used) {
        notCovered.push(id);
        continue;
      }
      const { error: saveError } = await db.rpc("update_catalogue_item", {
        p: {
          business_id: business,
          item_id: id,
          actor_membership_id: membership.id,
          ...patch,
        },
      });
      if (saveError) {
        // The product did not change, so it does not use the unit.
        if (!used.duplicate)
          await db.rpc("return_pack_unit", {
            p_business: business,
            p_type: ENTITY,
            p_entity: id,
          });
        const denied = deniedByDatabase(saveError);
        if (denied) return denied;
        failed.push(id);
        continue;
      }
      saved.push(id);
    }
    const left = await smartSetupLeft(business);
    return NextResponse.json({ saved, unchanged, notCovered, failed, left });
  }

  return NextResponse.json(
    { error: "We could not tell what to do." },
    { status: 422 },
  );
}

export const POST = withAuthority("catalogue/enrich", "POST", handlePOST);
