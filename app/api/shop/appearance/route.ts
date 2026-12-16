// The storefront's look, saved as a draft and published on purpose (Shop
// spec v1.0, 6.1, SHX-08; migration 0209). Logo and cover are JPEGs the
// browser made from what was picked, so a phone photo never travels whole.
// Free with the Shop: unlike the documents logo, this is not a Plus feature.

import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { isLayout } from "@/lib/shop/look";
import { isAccent } from "@/lib/shop/appearance";

export const dynamic = "force-dynamic";

interface Body {
  businessId?: string;
  action?: "draft" | "publish" | "discard";
  logoBase64?: string;
  removeLogo?: boolean;
  coverBase64?: string;
  removeCover?: boolean;
  layout?: string;
  accent?: string;
  summary?: string;
  expectedPublishedAt?: string | null;
}

const bad = (error: string, status = 422) => NextResponse.json({ error }, { status });

function jpeg(b64: string, max: number): Buffer | null {
  const buf = Buffer.from(b64, "base64");
  if (buf.byteLength < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf.byteLength > max) return null;
  return buf;
}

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

  const db = supabaseServer();
  const { data: membership } = await db
    .from("business_membership")
    .select("id")
    .eq("business_id", body.businessId)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  if (!membership) return bad("You do not have access to this business.", 403);

  const { data: row, error: readError } = await db
    .from("shop_settings")
    .select("storefront_draft, published_at")
    .eq("business_id", body.businessId)
    .maybeSingle();
  if (readError) return bad("Your Shop's look can be changed once Ascend finishes an update. Try again later today.", 503);

  if (body.action === "publish") {
    const { data, error } = await db.rpc("publish_storefront", {
      p: {
        business_id: body.businessId,
        actor_membership_id: membership.id,
        ...(body.expectedPublishedAt !== undefined ? { expected_published_at: body.expectedPublishedAt ?? "" } : {}),
      },
    });
    if (error) {
      if (error.message.includes("stale_revision")) return bad("Someone published your Shop while you were editing. Reload to see their changes first.", 409);
      if (error.message.includes("nothing_to_publish")) return bad("There are no changes waiting to go on your Shop.");
      console.error("publish storefront failed:", error.message);
      return bad("We could not publish that just now. Tap again in a moment.", 500);
    }
    return NextResponse.json({ published: true, publishedAt: (data as { published_at?: string } | null)?.published_at ?? null });
  }

  if (body.action === "discard") {
    await db.from("shop_settings").update({ storefront_draft: null }).eq("business_id", body.businessId);
    return NextResponse.json({ discarded: true });
  }

  // Draft: laid over what is already waiting.
  const draft: Record<string, unknown> = { ...((row?.storefront_draft as Record<string, unknown> | null) ?? {}) };
  const upload = async (b64: string, kind: "logo" | "cover", max: number) => {
    const buf = jpeg(b64, max);
    if (!buf) return null;
    const path = `${body.businessId}/shop-${kind}-${randomUUID()}.jpg`;
    const { error } = await db.storage.from("catalogue").upload(path, buf, { contentType: "image/jpeg", upsert: false });
    if (error) {
      console.error(`shop ${kind} upload failed:`, error.message);
      return undefined;
    }
    return db.storage.from("catalogue").getPublicUrl(path).data.publicUrl;
  };

  if (body.logoBase64) {
    const url = await upload(body.logoBase64, "logo", 500_000);
    if (url === null) return bad("That logo did not come through as a picture. Pick it again.");
    if (url === undefined) return bad("We could not save your logo just now. Tap again in a moment.", 500);
    draft.logo_url = url;
  } else if (body.removeLogo) draft.logo_url = null;

  if (body.coverBase64) {
    const url = await upload(body.coverBase64, "cover", 900_000);
    if (url === null) return bad("That cover did not come through as a picture. Pick it again.");
    if (url === undefined) return bad("We could not save your cover just now. Tap again in a moment.", 500);
    draft.cover_url = url;
  } else if (body.removeCover) draft.cover_url = null;

  if (body.layout !== undefined) {
    if (!isLayout(body.layout)) return bad("Choose a storefront layout.");
    const { error: unavailable } = await db.from("shop_settings").select("storefront_layout").eq("business_id", body.businessId).maybeSingle();
    if (unavailable) return bad("Layout choices need the latest Shop update.", 503);
    draft.storefront_layout = body.layout;
  }
  if (body.accent !== undefined) {
    if (!isAccent(body.accent)) return bad("Pick one of the colours shown.");
    draft.accent = body.accent;
  }
  if (body.summary !== undefined) {
    const s = body.summary.trim();
    if (s.length > 200) return bad("Keep the line about your Shop to 200 characters.");
    draft.public_summary = s || null;
  }

  const { error } = await db
    .from("shop_settings")
    .upsert({ business_id: body.businessId, storefront_draft: draft }, { onConflict: "business_id" });
  if (error) {
    console.error("storefront draft save failed:", error.message);
    return bad("We could not save that just now. Tap again in a moment.", 500);
  }
  return NextResponse.json({ saved: true, draft });
}

export const POST = withAuthority("shop/appearance", "POST", handlePOST);
