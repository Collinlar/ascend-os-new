// What opening the Shop means, for the sheet that asks the owner
// (lib/shop/opening.ts; Onboarding spec v1.0, 5.2). Read only: the Shop's
// link, the products about to go on it, and how customers receive and pay,
// all from the records customers would see. Opening itself is the Products
// bulk change with openShop, so there is one way products reach the Shop.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { shopUrlFor } from "@/lib/shop/public-url";
import { SETTINGS_COLUMNS, settingsFromRow } from "@/lib/shop/settings";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/i;

async function handleGET(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  }
  const url = new URL(request.url);
  const businessId = url.searchParams.get("businessId") ?? "";
  const ids = (url.searchParams.get("ids") ?? "").split(",").filter((x) => UUID.test(x)).slice(0, 30);
  if (!UUID.test(businessId)) return NextResponse.json({ error: "Pick which business." }, { status: 422 });

  const db = supabaseServer();
  const [biz, places, settingsRow, items] = await Promise.all([
    db.from("business").select("shop_slug").eq("id", businessId).maybeSingle(),
    db.from("location").select("name, city").eq("business_id", businessId).eq("active", true).order("created_at").limit(5),
    db.from("shop_settings").select(SETTINGS_COLUMNS).eq("business_id", businessId).maybeSingle(),
    ids.length
      ? db.from("catalogue_item").select("id, name, base_price").eq("business_id", businessId).eq("active", true).in("id", ids)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string; base_price: number | null }> }),
  ]);
  const settings = settingsFromRow((settingsRow.data ?? null) as Record<string, unknown> | null);
  const all = (items.data ?? []) as Array<{ id: string; name: string; base_price: number | null }>;
  const slug = (biz.data?.shop_slug as string | null) ?? null;

  return NextResponse.json({
    url: shopUrlFor(slug),
    slug,
    products: all.filter((i) => i.base_price !== null).map((i) => ({ id: i.id, name: i.name, price: Number(i.base_price) })),
    // A product with no price stays off the Shop whatever is chosen.
    unpriced: all.filter((i) => i.base_price === null).length,
    pickup: settings.pickupEnabled
      ? ((places.data ?? []) as Array<{ name: string; city: string | null }>).map((p) => (p.city ? `${p.name}, ${p.city}` : p.name))
      : [],
    deliveryAreas: settings.deliveryEnabled ? settings.deliveryAreas.map((a) => a.name) : [],
    settingsSaved: settings.saved,
  });
}

export const GET = withAuthority("shop/opening", "GET", handleGET);
