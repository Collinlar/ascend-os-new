// Categories (Products, Catalogue & Setup spec v1.0): the names a business
// has typed on its products, counted, so they can be renamed, merged and
// tidied in one place. A category is not a record of its own: it is the
// text on each product, so renaming one changes every product carrying it
// (through the bulk route, app/api/catalogue/bulk).

import type { SupabaseClient } from "@supabase/supabase-js";

export interface CategoryCount {
  name: string;
  /** Products selling now. */
  active: number;
  archived: number;
}

export interface CategorySummary {
  categories: CategoryCount[];
  /** Products with no category. */
  none: { active: number; archived: number };
  /** Groups of names that look like one category, largest first in each. */
  alike: string[][];
  /** True when the business has more products than were counted. */
  partial: boolean;
}

const LIMIT = 20000;

/** Every category and how many products carry it. The database answers
 *  1,000 rows a read, so products are read in pages side by side. */
export async function loadCategories(db: SupabaseClient, businessId: string): Promise<CategorySummary> {
  const q = () => db.from("catalogue_item").select("category, active", { count: "exact" }).eq("business_id", businessId);
  const first = await q().order("id").range(0, 999);
  if (first.error) throw new Error(first.error.message);
  const total = first.count ?? 0;
  const pages = Math.ceil(Math.min(total, LIMIT) / 1000);
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => q().order("id").range((i + 1) * 1000, (i + 2) * 1000 - 1)));
  const by = new Map<string, CategoryCount>();
  const none = { active: 0, archived: 0 };
  for (const r of [first, ...rest]) {
    if (r.error) throw new Error(r.error.message);
    for (const row of (r.data ?? []) as Array<{ category: string | null; active: boolean }>) {
      const name = (row.category ?? "").trim();
      const slot = name ? by.get(row.category as string) ?? { name: row.category as string, active: 0, archived: 0 } : none;
      if (row.active) slot.active += 1;
      else slot.archived += 1;
      if (name) by.set(row.category as string, slot as CategoryCount);
    }
  }
  const categories = Array.from(by.values()).sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.name.localeCompare(b.name));
  return { categories, none, alike: lookAlike(categories), partial: total > LIMIT };
}

/** How a name reads once case, spacing, "&" and plurals are set aside:
 *  "Drinks", "drinks " and "Drink" read the same. */
export function sameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .join(" ");
}

function lookAlike(categories: CategoryCount[]): string[][] {
  const groups = new Map<string, CategoryCount[]>();
  for (const c of categories) {
    const k = sameKey(c.name);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  return Array.from(groups.values())
    .filter((g) => g.length > 1)
    .map((g) => g.sort((a, b) => b.active + b.archived - (a.active + a.archived)).map((c) => c.name));
}
