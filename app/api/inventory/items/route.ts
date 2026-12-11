// The products a stock sheet picks from (Receive, Adjust, Transfer, Order):
// a search as the person types, or a look-up of products already on the
// sheet. Never the whole list: a shop with 5,000 products would wait for
// over a megabyte and then scroll a list of 5,000.
// Owners and managers only, as the sheets are; average cost comes with it
// because the same people see it in Receive stock today.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

export const dynamic = "force-dynamic";

async function handleGET(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  }
  const businessId = request.nextUrl.searchParams.get("businessId") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(businessId)) {
    return NextResponse.json({ error: "Open Inventory again and pick the sheet once more." }, { status: 422 });
  }
  const db = supabaseServer();
  const { data: membership } = await db
    .from("business_membership")
    .select("id, role:role_id(key)")
    .eq("business_id", businessId)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  const role = (membership?.role as { key?: string } | null)?.key ?? "";
  if (!membership || !["owner", "manager", "setup_operator"].includes(role)) {
    return NextResponse.json({ error: "Your role does not allow this." }, { status: 403 });
  }

  // Either a search (name, SKU or barcode; 20 at most, A to Z) or the
  // products already on a sheet (a product chosen, a prefilled order).
  const params = request.nextUrl.searchParams;
  const ids = (params.get("ids") ?? "").split(",").filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 200);
  // Characters that would break the filter syntax are dropped, not escaped.
  const q = (params.get("q") ?? "").replace(/[,()*%_\\:"]/g, " ").trim().slice(0, 80);

  try {
    let query = db
      .from("catalogue_item")
      .select("id, kind, name, sku, barcode, track_stock, average_cost, tracks_expiry")
      .eq("business_id", businessId)
      .eq("active", true)
      .or("track_stock.eq.true,kind.neq.service");
    if (ids.length) query = query.in("id", ids);
    else if (q) query = query.or(`name.ilike.*${q}*,sku.ilike.*${q}*,barcode.ilike.*${q}*`);
    const { data: rows, error } = await query.order("name").order("id").limit(ids.length ? 200 : 20);
    if (error) throw error;
    const found = (rows ?? []) as Array<{ id: string; name: string; sku: string | null; barcode: string | null; track_stock: boolean; average_cost: number | string | null; tracks_expiry: boolean | null }>;
    const onHand = new Map<string, Record<string, number>>();
    if (found.length) {
      const { data: bal, error: balError } = await db
        .from("stock_balance")
        .select("location_id, item_id, quantity_on_hand")
        .eq("business_id", businessId)
        .is("variant_id", null)
        .in("item_id", found.map((r) => r.id));
      if (balError) throw balError;
      for (const b of bal ?? []) {
        const m = onHand.get(b.item_id as string) ?? {};
        m[b.location_id as string] = Number(b.quantity_on_hand);
        onHand.set(b.item_id as string, m);
      }
    }
    const items = found.map((r) => ({
      id: r.id,
      name: r.name,
      sku: r.sku,
      barcode: r.barcode,
      tracked: Boolean(r.track_stock),
      averageCost: r.average_cost === null ? null : Number(r.average_cost),
      tracksExpiry: Boolean(r.tracks_expiry),
      onHand: onHand.get(r.id) ?? {},
    }));
    return NextResponse.json({ items, more: !ids.length && items.length === 20 }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "We could not search your products just now. Try again in a moment." }, { status: 503 });
  }
}

export const GET = withAuthority("inventory/items", "GET", handleGET);
