// One anonymous step of a Shop visit (Shop spec v1.0, 14; migration 0209).
// Public and silent: it never stands between a customer and the Shop, and
// answers the same whether or not anything was recorded.

import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { VISIT_KINDS, VISIT_SOURCES } from "@/lib/shop/visits";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function handlePOST(request: NextRequest) {
  let body: { slug?: string; session?: string; kind?: string; ref?: string; source?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: true });
  }
  const kind = body.kind as (typeof VISIT_KINDS)[number];
  if (!body.slug || !body.session || !UUID.test(body.session) || !VISIT_KINDS.includes(kind)) return NextResponse.json({ ok: true });
  const ref = body.ref && UUID.test(body.ref) ? body.ref : null;
  if ((kind === "product_view" || kind === "order_placed") && !ref) return NextResponse.json({ ok: true });

  const db = supabaseServer();
  const { data: business } = await db.from("business").select("id").eq("shop_slug", body.slug).maybeSingle();
  if (!business) return NextResponse.json({ ok: true });

  // What is named must belong to this Shop: a product it lists, or an order
  // placed with it in the last hour. Nobody inflates another shop's figures.
  if (kind === "product_view") {
    const { data } = await db.from("catalogue_item").select("id").eq("id", ref!).eq("business_id", business.id).maybeSingle();
    if (!data) return NextResponse.json({ ok: true });
  }
  if (kind === "order_placed") {
    const { data } = await db
      .from("shop_order")
      .select("id")
      .eq("id", ref!)
      .eq("business_id", business.id)
      .gte("placed_at", new Date(Date.now() - 3600e3).toISOString())
      .maybeSingle();
    if (!data) return NextResponse.json({ ok: true });
  }

  const source = kind === "shop_view" && VISIT_SOURCES.includes(body.source as (typeof VISIT_SOURCES)[number]) ? body.source : null;
  // A repeat in the same session is refused by the unique index; that is
  // the point, so the error is not one.
  await db.from("shop_visit_event").insert({ business_id: business.id, session_key: body.session, kind, ref_id: ref, source });
  return NextResponse.json({ ok: true });
}

export const POST = withAuthority("shop/visit", "POST", handlePOST);
