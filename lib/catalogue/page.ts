// One page of the catalogue (Products, Catalogue & Setup spec v1.0,
// section 5.1). Searching, filtering, sorting and paging happen in the
// database, so a shop of 5,000 products sends 50 to the browser, never all
// of them. Stock is not read here: what you have is Inventory's, and each
// tracked product links to its stock record there.
//
// The same filter builds the page and, for "select all matching", the list
// of ids a bulk change applies to (app/api/catalogue/bulk), so what the
// merchant sees counted is what is changed.

import type { SupabaseClient } from "@supabase/supabase-js";
import { tillShowsServices } from "@/lib/pos/till-services";

export const PAGE_SIZE = 50;
/** The most products one bulk change can select. */
export const MAX_SELECT = 5000;

export type Status = "active" | "archived" | "all";
export type Sort = "name" | "price" | "new";

export interface CatalogueFilters {
  q: string;
  status: Status;
  /** On the till (sellable at the counter) or not. */
  till: "" | "on" | "off";
  /** Published on the Shop or not. */
  shop: "" | "on" | "off";
  /** Something missing. */
  fix: "" | "price" | "barcode" | "photo";
  cat: string;
  sort: Sort;
  dir: "asc" | "desc";
  page: number;
}

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export function parseFilters(sp: Params): CatalogueFilters {
  const pick = <T extends string>(v: string, allowed: readonly T[], fallback: T): T => ((allowed as readonly string[]).includes(v) ? (v as T) : fallback);
  const sort = pick(one(sp.sort), ["name", "price", "new"] as const, "name");
  return {
    q: one(sp.q).trim().slice(0, 80),
    status: pick(one(sp.status), ["active", "archived", "all"] as const, "active"),
    till: pick(one(sp.till), ["", "on", "off"] as const, ""),
    shop: pick(one(sp.shop), ["", "on", "off"] as const, ""),
    fix: pick(one(sp.fix), ["", "price", "barcode", "photo"] as const, ""),
    // Exactly as stored: a category typed with a stray space is its own name.
    cat: one(sp.cat).slice(0, 80),
    sort,
    dir: pick(one(sp.dir), ["asc", "desc"] as const, sort === "new" ? "desc" : "asc"),
    page: Math.max(1, Math.min(1000, Math.floor(Number(one(sp.page)) || 1))),
  };
}

/** The filters as a query string, leaving out defaults. */
export function filterQuery(f: CatalogueFilters, change: Partial<CatalogueFilters> = {}): string {
  const g = { ...f, ...change };
  const out = new URLSearchParams();
  if (g.q) out.set("q", g.q);
  if (g.status !== "active") out.set("status", g.status);
  if (g.till) out.set("till", g.till);
  if (g.shop) out.set("shop", g.shop);
  if (g.fix) out.set("fix", g.fix);
  if (g.cat) out.set("cat", g.cat);
  if (g.sort !== "name") out.set("sort", g.sort);
  if (g.dir !== (g.sort === "new" ? "desc" : "asc")) out.set("dir", g.dir);
  if (g.page > 1) out.set("page", String(g.page));
  const s = out.toString();
  return s ? `?${s}` : "";
}

// A value inside a PostgREST or=(...) list, quoted so commas, brackets and
// dots in what the merchant typed are read as text.
const quoted = (v: string) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

export interface Scope {
  businessId: string;
  /** Whether this business's tills show services (lib/pos/till-services). */
  tillServices: boolean;
}

/** The business and whether its tills show services, as the till decides. */
export async function catalogueScope(db: SupabaseClient, businessId: string): Promise<Scope> {
  const { data, error } = await db.from("business").select("archetype, till_shows_services").eq("id", businessId).maybeSingle();
  const row = data as { archetype: string | null; till_shows_services: boolean | null } | null;
  return { businessId, tillServices: error ? true : tillShowsServices(row?.till_shows_services, row?.archetype) };
}

/** Applies every filter except paging and sorting to a catalogue_item query.
 *  `shopJoin` is the alias of a channel_listing embed the select includes
 *  for the Shop filter ("sf"). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applyFilters(query: any, f: CatalogueFilters, scope: Scope): any {
  let q = query.eq("business_id", scope.businessId);
  if (f.status === "active") q = q.eq("active", true);
  else if (f.status === "archived") q = q.eq("active", false);
  if (f.q) {
    const loose = f.q.replace(/[%_*]/g, " ").trim();
    const parts = [`sku.eq.${quoted(f.q)}`, `barcode.eq.${quoted(f.q)}`];
    if (loose) parts.push(`name.ilike.${quoted(`*${loose}*`)}`, `category.ilike.${quoted(`*${loose}*`)}`);
    q = q.or(parts.join(","));
  }
  if (f.cat) q = f.cat === "__none" ? q.is("category", null) : q.eq("category", f.cat);
  if (f.fix === "price") q = q.is("base_price", null);
  if (f.fix === "barcode") q = q.or("barcode.is.null,barcode.eq.");
  if (f.fix === "photo") q = q.or("photo_url.is.null,photo_url.eq.");
  // The till sells what is active and priced, and services only where the
  // business shows them (app/api/pos/catalogue).
  if (f.till === "on") {
    q = q.eq("active", true).not("base_price", "is", null);
    if (!scope.tillServices) q = q.neq("kind", "service");
  } else if (f.till === "off") {
    q = q.or(scope.tillServices ? "active.is.false,base_price.is.null" : "active.is.false,base_price.is.null,kind.eq.service");
  }
  if (f.shop) {
    q = q.eq("sf.channel", "shop").eq("sf.visible", true);
    if (f.shop === "off") q = q.is("sf", null);
  }
  return q;
}

/** The select clause for the filter join, empty when the Shop filter is off. */
export function shopFilterSelect(f: CatalogueFilters): string {
  if (f.shop === "on") return ", sf:channel_listing!inner(id)";
  if (f.shop === "off") return ", sf:channel_listing(id)";
  return "";
}

export interface CatalogueRow {
  itemId: string;
  name: string;
  kind: string;
  sku: string | null;
  description: string | null;
  photoUrl: string | null;
  category: string | null;
  price: number | null;
  barcode: string | null;
  trackStock: boolean;
  active: boolean;
  lowStockThreshold: number | null;
  /** Null when the business has never listed it on its Shop. */
  shopVisible: boolean | null;
  shopPriceOverride: number | null;
  sizes: Array<{ id: string; name: string; priceDelta: number }>;
  details?: { use: string; inside: string; goodFor: string };
}

export interface CataloguePage {
  rows: CatalogueRow[];
  /** Products matching the filters. */
  total: number;
  /** Every product in view (active, archived or both), and what is missing. */
  counts: { all: number; price: number; barcode: number; photo: number; archived: number };
  categories: string[];
}

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

export async function loadCataloguePage(db: SupabaseClient, scope: Scope, f: CatalogueFilters): Promise<CataloguePage> {
  const from = (f.page - 1) * PAGE_SIZE;
  const select =
    "id, name, kind, sku, description, category, base_price, barcode, photo_url, track_stock, active, low_stock_threshold, created_at, shop:channel_listing(channel, visible, price_override)" +
    shopFilterSelect(f);
  let list = applyFilters(db.from("catalogue_item").select(select, { count: "exact" }), f, scope).eq("shop.channel", "shop");
  const asc = f.dir === "asc";
  if (f.sort === "price") list = list.order("base_price", { ascending: asc, nullsFirst: false }).order("name");
  else if (f.sort === "new") list = list.order("created_at", { ascending: asc }).order("name");
  else list = list.order("name", { ascending: asc });
  list = list.order("id").range(from, from + PAGE_SIZE - 1);

  // The counts on the chips follow the status in view, not the other chips.
  const base = { ...f, q: "", till: "", shop: "", fix: "", cat: "" } as CatalogueFilters;
  const head = (g: Partial<CatalogueFilters>) => applyFilters(db.from("catalogue_item").select("id", { count: "exact", head: true }), { ...base, ...g }, scope);
  const [page, all, price, barcode, photo, archived, cats] = await Promise.all([
    list,
    head({}),
    head({ fix: "price" }),
    head({ fix: "barcode" }),
    head({ fix: "photo" }),
    head({ status: "archived" }),
    categoriesOf(db, scope.businessId),
  ]);
  if (page.error) throw new Error(page.error.message);

  const raw = (page.data ?? []) as Array<Record<string, unknown>>;
  const ids = raw.map((r) => r.id as string);
  const sizesBy = new Map<string, CatalogueRow["sizes"]>();
  const detailsBy = new Map<string, NonNullable<CatalogueRow["details"]>>();
  if (ids.length) {
    const [variants, details] = await Promise.all([
      db.from("item_variant").select("id, item_id, name, price_delta").in("item_id", ids).eq("active", true).order("name"),
      db.from("catalogue_item").select("id, how_to_use, what_is_inside, good_for").in("id", ids),
    ]);
    for (const v of (variants.data ?? []) as Array<Record<string, unknown>>) {
      const list2 = sizesBy.get(v.item_id as string) ?? [];
      list2.push({ id: v.id as string, name: v.name as string, priceDelta: Number(v.price_delta) });
      sizesBy.set(v.item_id as string, list2);
    }
    if (!details.error) {
      for (const d of (details.data ?? []) as Array<Record<string, string | null>>) {
        detailsBy.set(d.id as string, { use: d.how_to_use ?? "", inside: d.what_is_inside ?? "", goodFor: d.good_for ?? "" });
      }
    }
  }

  const categories = cats;

  return {
    total: page.count ?? raw.length,
    counts: { all: all.count ?? 0, price: price.count ?? 0, barcode: barcode.count ?? 0, photo: photo.count ?? 0, archived: archived.count ?? 0 },
    categories,
    rows: raw.map((r) => {
      const listing = ((r.shop ?? []) as Array<{ channel: string; visible: boolean; price_override: number | string | null }>).find((l) => l.channel === "shop");
      return {
        itemId: r.id as string,
        name: r.name as string,
        kind: (r.kind as string) ?? "product",
        sku: (r.sku as string | null) ?? null,
        description: (r.description as string | null) ?? null,
        photoUrl: (r.photo_url as string | null) || null,
        category: (r.category as string | null) ?? null,
        price: num(r.base_price),
        barcode: (r.barcode as string | null) || null,
        trackStock: !!r.track_stock,
        active: !!r.active,
        lowStockThreshold: num(r.low_stock_threshold),
        shopVisible: listing ? !!listing.visible : null,
        shopPriceOverride: listing ? num(listing.price_override) : null,
        sizes: sizesBy.get(r.id as string) ?? [],
        details: detailsBy.get(r.id as string),
      };
    }),
  };
}

/** Every category the business uses. The database answers at most 1,000
 *  rows a read, so the names are read in pages of 1,000, side by side. */
export async function categoriesOf(db: SupabaseClient, businessId: string): Promise<string[]> {
  const q = () => db.from("catalogue_item").select("category", { count: "exact" }).eq("business_id", businessId).not("category", "is", null);
  const first = await q().order("id").range(0, 999);
  if (first.error) return [];
  const total = Math.min(first.count ?? 0, 20000);
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, Math.ceil(total / 1000) - 1) }, (_, i) => q().order("id").range((i + 1) * 1000, (i + 2) * 1000 - 1))
  );
  const names = new Set<string>();
  for (const r of [first, ...rest]) for (const row of (r.data ?? []) as Array<{ category: string | null }>) if (row.category?.trim()) names.add(row.category);
  return Array.from(names).sort((a, b) => a.localeCompare(b)).slice(0, 300);
}

/** The ids of every product matching the filters, for a bulk change. */
export async function matchingIds(db: SupabaseClient, scope: Scope, f: CatalogueFilters): Promise<{ ids: string[]; total: number }> {
  const ids: string[] = [];
  let total = 0;
  for (let from = 0; from < MAX_SELECT; from += 1000) {
    const { data, error, count } = await applyFilters(db.from("catalogue_item").select("id" + shopFilterSelect(f), { count: "exact" }), f, scope)
      .order("id")
      .range(from, Math.min(from + 999, MAX_SELECT - 1));
    if (error) throw new Error(error.message);
    total = count ?? total;
    ids.push(...((data ?? []) as Array<{ id: string }>).map((r) => r.id));
    if ((data ?? []).length < 1000) break;
  }
  return { ids, total };
}
