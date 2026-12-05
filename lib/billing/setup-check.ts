// The checklist for a setup job (round 6, S3): what the owner asked to
// have ready, read from the business itself, never from what anyone says
// was done. Setup and Migration PRD 9.3, without test sales: Ascend cannot
// mark a sale as a test, and a made-up sale would reach the ledger and the
// Sustainability Score. Something that cannot be read (a device in your
// hands) says so, and the owner confirms it by accepting.

import "server-only";

import { supabaseServer } from "@/lib/supabase";

export interface CheckItem {
  label: string;
  /** true done, false not yet, null cannot be read: the owner confirms it. */
  done: boolean | null;
  detail: string;
}

const n = (x: number, one: string, many: string) => `${x.toLocaleString("en-GB")} ${x === 1 ? one : many}`;

export async function setupChecklist(businessId: string, wants: string[], sku: string): Promise<CheckItem[]> {
  const db = supabaseServer();
  const count = async (q: PromiseLike<{ count: number | null }>) => (await q).count ?? 0;
  const [products, priced, services, places, biz, shopRows, branding] = await Promise.all([
    count(db.from("catalogue_item").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("kind", "product").eq("active", true)),
    count(db.from("catalogue_item").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("kind", "product").eq("active", true).gt("base_price", 0)),
    count(db.from("catalogue_item").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("kind", "service").eq("active", true)),
    count(db.from("location").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("active", true)),
    db.from("business").select("shop_slug").eq("id", businessId).maybeSingle(),
    db.from("channel_listing").select("id, item:item_id!inner(business_id, active)").eq("channel", "shop").eq("visible", true).eq("item.business_id", businessId).eq("item.active", true).limit(1000),
    // The details printed on quotes, invoices and receipts (0142).
    db.from("document_branding").select("address_line, phone, email, tin").eq("business_id", businessId).maybeSingle(),
  ]);
  const shopListed = (shopRows.data ?? []).length;
  const details = (branding.data ?? {}) as Record<string, unknown>;
  const filled = ["address_line", "phone", "email", "tin"].filter((k) => typeof details[k] === "string" && (details[k] as string).trim()).length;

  const items: CheckItem[] = [];
  const want = new Set(wants);
  if (want.has("sell_in_person") || want.has("move_records") || (sku.startsWith("setup_") && wants.length === 0)) {
    items.push({ label: "Products with prices, ready to sell", done: priced > 0, detail: priced > 0 ? `${n(priced, "product has", "products have")} a price${products > priced ? `, ${n(products - priced, "has", "have")} none yet` : ""}` : products > 0 ? `${n(products, "product", "products")}, none with a price yet` : "No products yet" });
  }
  if (want.has("shop")) {
    items.push({ label: "Your Shop is published", done: !!biz.data?.shop_slug, detail: biz.data?.shop_slug ? "Customers can open your Shop link" : "Not published yet" });
    items.push({ label: "Products showing in your Shop", done: shopListed > 0, detail: shopListed > 0 ? `${n(shopListed, "product is", "products are")} showing` : "Nothing showing yet" });
  }
  if (want.has("services")) {
    items.push({ label: "Services you offer", done: services > 0, detail: services > 0 ? `${n(services, "service", "services")} added` : "No services yet" });
  }
  if (want.has("documents")) {
    items.push({ label: "Your business details for quotes and invoices", done: filled >= 2, detail: filled >= 2 ? `${filled} details filled in` : "Add your phone and address at least" });
  }
  if (want.has("another_place") || sku === "setup_location") {
    items.push({ label: "Your new place is set up", done: places > 1, detail: `${n(places, "place", "places")} in your business` });
  }
  if (want.has("printing") || want.has("device")) {
    items.push({ label: "The device is with you and working", done: null, detail: "Ascend cannot see this. Accept only once it prints for you." });
  }
  return items;
}
