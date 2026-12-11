// Shop readiness (Products, Catalogue & Setup spec v1.0, sections 9.3 and
// 11): which products a customer would find thin on the Shop, and what is
// missing from each. Four things a shopper looks for: a photo, a few words
// about it, a category to browse by, and a price. Ascend can draft the
// words and the category; the photo and the price stay the merchant's.
//
// "On your Shop" is what customers see: active, with a Shop listing that is
// visible. "Everything you sell" is every active product, for a merchant
// getting ready before listing.

import type { SupabaseClient } from "@supabase/supabase-js";
import { categoriesOf } from "./page";

export type Gap = "photo" | "description" | "category" | "price";
export const GAPS: Gap[] = ["photo", "description", "category", "price"];
export type ReadyScope = "shop" | "all";

export const READY_PAGE = 50;

export interface ReadyRow {
  itemId: string;
  name: string;
  sku: string | null;
  category: string | null;
  description: string | null;
  photoUrl: string | null;
  price: number | null;
  shopVisible: boolean;
  missing: Gap[];
}

export interface Readiness {
  scope: ReadyScope;
  /** Products in scope. */
  total: number;
  /** Products in scope missing at least one thing. */
  needing: number;
  counts: Record<Gap, number>;
  rows: ReadyRow[];
  /** How many match the list's filter (for paging). */
  matching: number;
  categories: string[];
}

const GAP_OR: Record<Gap, string> = {
  photo: "photo_url.is.null,photo_url.eq.",
  description: "description.is.null,description.eq.",
  category: "category.is.null",
  price: "base_price.is.null",
};
const ANY_GAP = Object.values(GAP_OR).join(",");

function missingOf(r: { photo_url: string | null; description: string | null; category: string | null; base_price: unknown }): Gap[] {
  const out: Gap[] = [];
  if (!r.photo_url) out.push("photo");
  if (!(r.description ?? "").trim()) out.push("description");
  if (!r.category) out.push("category");
  if (r.base_price === null || r.base_price === undefined) out.push("price");
  return out;
}

export async function loadReadiness(
  db: SupabaseClient,
  businessId: string,
  opts: { scope: ReadyScope; gap: Gap | ""; page: number; ids?: string[] }
): Promise<Readiness> {
  // The Shop scope joins the visible Shop listing; "all" needs no join.
  const base = (select: string, head = false) => {
    const join = opts.scope === "shop" ? `${select}, sl:channel_listing!inner(id)` : select;
    let q = db.from("catalogue_item").select(join, { count: "exact", head }).eq("business_id", businessId).eq("active", true);
    if (opts.scope === "shop") q = q.eq("sl.channel", "shop").eq("sl.visible", true);
    return q;
  };
  const count = async (or?: string) => {
    let q = base("id", true);
    if (or) q = q.or(or);
    const { count: c, error } = await q;
    if (error) throw new Error(error.message);
    return c ?? 0;
  };

  const from = (opts.page - 1) * READY_PAGE;
  let list = base("id, name, sku, category, description, photo_url, base_price, shop:channel_listing(channel, visible)").eq("shop.channel", "shop");
  if (opts.ids?.length) list = list.in("id", opts.ids);
  else list = list.or(opts.gap ? GAP_OR[opts.gap] : ANY_GAP);
  list = list.order("name").order("id").range(from, from + READY_PAGE - 1);

  const [total, needing, photo, description, category, price, page, cats] = await Promise.all([
    count(),
    count(ANY_GAP),
    count(GAP_OR.photo),
    count(GAP_OR.description),
    count(GAP_OR.category),
    count(GAP_OR.price),
    list,
    categoriesOf(db, businessId),
  ]);
  if (page.error) throw new Error(page.error.message);

  const rows = ((page.data ?? []) as unknown as Array<Record<string, unknown>>).map((r) => {
    const listing = ((r.shop ?? []) as Array<{ channel: string; visible: boolean }>).find((l) => l.channel === "shop");
    const raw = r as { photo_url: string | null; description: string | null; category: string | null; base_price: unknown };
    return {
      itemId: r.id as string,
      name: r.name as string,
      sku: (r.sku as string | null) ?? null,
      category: raw.category,
      description: raw.description,
      photoUrl: raw.photo_url || null,
      price: raw.base_price === null || raw.base_price === undefined ? null : Number(raw.base_price),
      shopVisible: !!listing?.visible,
      missing: missingOf(raw),
    };
  });

  return {
    scope: opts.scope,
    total,
    needing,
    counts: { photo, description, category, price },
    rows,
    matching: page.count ?? rows.length,
    categories: cats.slice(0, 80),
  };
}

/** How many products on the Shop miss something a customer looks for. */
export async function shopNeedingCount(db: SupabaseClient, businessId: string): Promise<number> {
  const { count, error } = await db
    .from("catalogue_item")
    .select("id, sl:channel_listing!inner(id)", { count: "exact", head: true })
    .eq("business_id", businessId)
    .eq("active", true)
    .eq("sl.channel", "shop")
    .eq("sl.visible", true)
    .or(ANY_GAP);
  if (error) throw new Error(error.message);
  return count ?? 0;
}
