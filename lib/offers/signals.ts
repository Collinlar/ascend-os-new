// What the pilot offers read from a business's own records (round 6, S6).
// Trigger and Offer Catalogue T09, T10 and T12. Each signal needs enough
// recorded history before it says anything: missing history is not zero
// sales, and a short history never makes a best seller.

import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { expiryRows, stockLevels } from "@/lib/domains/inventory";

const DAY = 864e5;
const accraDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });

interface SoldLine {
  itemId: string;
  quantity: number;
  at: string;
}

/** Completed till sales since a date, line by line. Voided or refunded
 *  sales are not completed, so they do not count. */
async function soldSince(businessId: string, sinceIso: string): Promise<SoldLine[]> {
  const { data } = await supabaseServer()
    .from("sale_line")
    .select("item_id, quantity, sale:sale_id!inner(business_id, status, occurred_at)")
    .eq("sale.business_id", businessId)
    .eq("sale.status", "completed")
    .gte("sale.occurred_at", sinceIso)
    .limit(20000);
  return ((data ?? []) as unknown as Array<{ item_id: string; quantity: number; sale: { occurred_at: string } }>).map((r) => ({
    itemId: r.item_id,
    quantity: Number(r.quantity),
    at: r.sale.occurred_at,
  }));
}

/** An eligible Discover listing for each item, and whether a campaign is
 *  already running or waiting for review on it. */
async function listingsFor(businessId: string): Promise<Map<string, { listingId: string; busy: boolean }>> {
  const db = supabaseServer();
  const [listings, campaigns] = await Promise.all([
    db.from("discover_listing").select("id, item_id").eq("business_id", businessId).eq("status", "eligible").not("item_id", "is", null).limit(2000),
    db.from("discover_campaign").select("listing_id, status, review_status").eq("business_id", businessId).limit(2000),
  ]);
  const busy = new Set(
    ((campaigns.data ?? []) as Array<{ listing_id: string; status: string; review_status: string | null }>)
      .filter((c) => c.status === "running" || (c.review_status === "pending" && c.status !== "ended"))
      .map((c) => c.listing_id),
  );
  const out = new Map<string, { listingId: string; busy: boolean }>();
  for (const l of (listings.data ?? []) as Array<{ id: string; item_id: string }>) out.set(l.item_id, { listingId: l.id, busy: busy.has(l.id) });
  return out;
}

export interface BestSeller {
  itemId: string;
  name: string;
  units: number;
  days: number;
  available: number | null;
  listingId: string;
}

/** T09: the product with the most units sold in 30 days, sold on at least
 *  3 different days, in a business with at least 10 sales on 5 different
 *  days; with stock to sell (when its stock is counted) and a Discover
 *  listing nothing is promoting yet. */
export async function bestSeller(businessId: string): Promise<BestSeller | null> {
  const lines = await soldSince(businessId, new Date(Date.now() - 30 * DAY).toISOString());
  if (lines.length < 10 || new Set(lines.map((l) => accraDay(l.at))).size < 5) return null;
  const per = new Map<string, { units: number; days: Set<string> }>();
  for (const l of lines) {
    const x = per.get(l.itemId) ?? { units: 0, days: new Set<string>() };
    x.units += l.quantity;
    x.days.add(accraDay(l.at));
    per.set(l.itemId, x);
  }
  const ranked = Array.from(per.entries()).filter(([, x]) => x.days.size >= 3).sort((a, b) => b[1].units - a[1].units);
  if (ranked.length === 0) return null;
  const [levels, listings] = await Promise.all([stockLevels(businessId).catch(() => null), listingsFor(businessId)]);
  for (const [itemId, x] of ranked.slice(0, 5)) {
    const line = levels?.lines.find((l) => l.itemId === itemId);
    if (!line) continue; // switched off, or stock unreadable
    if (line.tracked && line.available <= 0) continue;
    const listing = listings.get(itemId);
    if (!listing || listing.busy) continue;
    return { itemId, name: line.name, units: x.units, days: x.days.size, available: line.tracked ? line.available : null, listingId: listing.listingId };
  }
  return null;
}

export interface SlowItem {
  itemId: string;
  name: string;
  available: number;
  listingId: string | null;
}

/** T10: stock on hand, listed more than 60 days ago, not sold in 60 days,
 *  in a business whose recorded sales go back at least 60 days with at
 *  least 20 sales in that time; never expired or expiring stock. */
export async function slowStock(businessId: string): Promise<SlowItem[]> {
  const since = new Date(Date.now() - 60 * DAY).toISOString();
  const db = supabaseServer();
  const [lines, firstSale, levels, items, expiring, listings] = await Promise.all([
    soldSince(businessId, since),
    db.from("sale").select("occurred_at").eq("business_id", businessId).eq("status", "completed").order("occurred_at").limit(1),
    stockLevels(businessId).catch(() => null),
    db.from("catalogue_item").select("id, created_at").eq("business_id", businessId).eq("active", true).lte("created_at", since).limit(20000),
    expiryRows(businessId, 30).catch(() => null),
    listingsFor(businessId),
  ]);
  const first = (firstSale.data ?? [])[0] as { occurred_at: string } | undefined;
  if (!first || new Date(first.occurred_at).getTime() > Date.now() - 60 * DAY || lines.length < 20 || !levels || expiring === null) return [];
  const sold = new Set(lines.map((l) => l.itemId));
  const old = new Set(((items.data ?? []) as Array<{ id: string }>).map((i) => i.id));
  const dated = new Set(expiring.map((r) => r.itemId));
  return levels.lines
    .filter((l) => l.tracked && l.available > 0 && old.has(l.itemId) && !sold.has(l.itemId) && !dated.has(l.itemId))
    .sort((a, b) => b.available - a.available)
    .map((l) => {
      const listing = listings.get(l.itemId);
      return { itemId: l.itemId, name: l.name, available: l.available, listingId: listing && !listing.busy ? listing.listingId : null };
    });
}

export interface RepeatedLow {
  itemId: string;
  name: string;
  times: number;
  lowAt: number;
}

/** T12 and Stock Watch: products whose counted stock dropped to their low
 *  mark (or ran out) at least twice in the window, from the stock history.
 *  Only products with a low mark set: without one, "low" is unknown. */
export async function repeatedLows(businessId: string, days = 30): Promise<RepeatedLow[]> {
  const levels = await stockLevels(businessId).catch(() => null);
  if (!levels) return [];
  const marked = levels.lines.filter((l) => l.tracked && l.lowAt !== null);
  if (marked.length === 0) return [];
  const since = new Date(Date.now() - days * DAY).toISOString();
  const { data } = await supabaseServer()
    .from("stock_movement")
    .select("item_id, quantity, occurred_at, kind")
    .eq("business_id", businessId)
    .in("item_id", marked.map((l) => l.itemId))
    .gte("occurred_at", since)
    .not("kind", "in", "(reservation,reservation_release)")
    .order("occurred_at")
    .limit(20000);
  const moves = (data ?? []) as Array<{ item_id: string; quantity: number; occurred_at: string }>;
  const out: RepeatedLow[] = [];
  for (const l of marked) {
    const mine = moves.filter((m) => m.item_id === l.itemId);
    if (mine.length === 0) continue;
    // Walk forward from what was on hand when the window opened.
    let balance = l.onHand - mine.reduce((n, m) => n + Number(m.quantity), 0);
    let low = balance <= (l.lowAt as number);
    let times = 0;
    for (const m of mine) {
      balance += Number(m.quantity);
      const now = balance <= (l.lowAt as number);
      if (now && !low) times += 1;
      low = now;
    }
    if (times >= 2) out.push({ itemId: l.itemId, name: l.name, times, lowAt: l.lowAt as number });
  }
  return out.sort((a, b) => b.times - a.times);
}
