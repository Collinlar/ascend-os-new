// Shop visits and the customer journey (Shop spec v1.0, 14; migration 0209).
// Counted as nested session cohorts: of the browsers that opened the Shop,
// how many looked at a product, of those how many started checkout, of
// those how many placed an order. Anonymous: a random key the browser keeps,
// no name, phone or address.

import type { SupabaseClient } from "@supabase/supabase-js";

export const VISIT_KINDS = ["shop_view", "product_view", "checkout_start", "order_placed"] as const;
export type VisitKind = (typeof VISIT_KINDS)[number];
export const VISIT_SOURCES = ["direct", "whatsapp", "qr", "discover", "other"] as const;

/** Fewer visits than this and a percentage says more about chance than the Shop. */
export const FUNNEL_MIN_VISITS = 20;

export interface Funnel {
  available: boolean;
  days: number;
  visited: number;
  lookedAtProduct: number;
  startedCheckout: number;
  placedOrder: number;
  bySource: Array<{ source: string; visits: number }>;
}

export async function loadFunnel(db: SupabaseClient, businessId: string, days = 30): Promise<Funnel> {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const { data, error } = await db
    .from("shop_visit_event")
    .select("session_key, kind, source")
    .eq("business_id", businessId)
    .gte("occurred_at", since)
    .limit(20000);
  const empty: Funnel = { available: !error, days, visited: 0, lookedAtProduct: 0, startedCheckout: 0, placedOrder: 0, bySource: [] };
  if (error || !data) return empty;

  const kinds = new Map<string, Set<string>>();
  const sources = new Map<string, string>();
  for (const e of data as Array<{ session_key: string; kind: string; source: string | null }>) {
    const set = kinds.get(e.session_key) ?? new Set<string>();
    set.add(e.kind);
    kinds.set(e.session_key, set);
    if (e.kind === "shop_view") sources.set(e.session_key, e.source ?? "direct");
  }
  // Nested: a step counts only for sessions that took every step before it.
  let visited = 0, product = 0, checkout = 0, placed = 0;
  for (const set of Array.from(kinds.values())) {
    if (!set.has("shop_view")) continue;
    visited += 1;
    if (!set.has("product_view")) continue;
    product += 1;
    if (!set.has("checkout_start")) continue;
    checkout += 1;
    if (set.has("order_placed")) placed += 1;
  }
  const bySourceMap = new Map<string, number>();
  for (const s of Array.from(sources.values())) bySourceMap.set(s, (bySourceMap.get(s) ?? 0) + 1);
  return {
    available: true,
    days,
    visited,
    lookedAtProduct: product,
    startedCheckout: checkout,
    placedOrder: placed,
    bySource: Array.from(bySourceMap.entries()).map(([source, visits]) => ({ source, visits })).sort((a, b) => b.visits - a.visits),
  };
}
