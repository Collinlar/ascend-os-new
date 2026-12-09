// What a shop customer can order, place by place.
//
// An order collected in person takes stock where it is collected; a
// delivery takes it from the first place (0144, place_shop_order). So the
// storefront carries each place's figure and the customer's choice picks
// one. The figure is the one place_shop_order checks (0127): everything on
// hand there, holds included.
//
// Kept apart from the page so it can be tested against the database, and
// the basket rules apart from the screen so they can be tested on their own.

type Db = { from: (table: string) => any };

/** place id -> item id -> how many can still be ordered there (not below 0). */
export type LeftByPlace = Map<string, Map<string, number>>;

export async function loadLeftByPlace(db: Db, placeIds: string[]): Promise<LeftByPlace> {
  const leftAt: LeftByPlace = new Map();
  if (placeIds.length === 0) return leftAt;
  const [bal, held] = await Promise.all([
    db.from("stock_balance").select("location_id, item_id, quantity_on_hand").in("location_id", placeIds).is("variant_id", null),
    db.from("stock_reserved").select("location_id, item_id, quantity_reserved").in("location_id", placeIds).is("variant_id", null),
  ]);
  const at = (place: string) => {
    let m = leftAt.get(place);
    if (!m) leftAt.set(place, (m = new Map()));
    return m;
  };
  const add = (place: string, item: string, n: number) => {
    const m = at(place);
    m.set(item, (m.get(item) ?? 0) + n);
  };
  for (const b of (bal.data ?? []) as Array<Record<string, unknown>>) add(b.location_id as string, b.item_id as string, Number(b.quantity_on_hand));
  for (const r of (held.data ?? []) as Array<Record<string, unknown>>) add(r.location_id as string, r.item_id as string, Number(r.quantity_reserved));
  return leftAt;
}

/**
 * The stock fields of one counted product on the storefront. With one place,
 * just what is left there. With more, what is left at each place, and as
 * "left" the most any place the customer can order from has ("orderable":
 * every place when collecting is on, else the places deliveries go out
 * from). Browsing then never shows a product as gone that a shop has.
 */
export function stockFields(
  leftAt: LeftByPlace,
  placeIds: string[],
  itemId: string,
  orderable: string[]
): { left: number; leftAt?: Record<string, number> } {
  const here = (place: string) => Math.max(0, Math.floor(leftAt.get(place)?.get(itemId) ?? 0));
  if (placeIds.length <= 1) return { left: placeIds.length ? here(placeIds[0]) : 0 };
  if (orderable.length === 0) orderable = placeIds.slice(0, 1);
  return {
    left: Math.max(...orderable.map(here)),
    leftAt: Object.fromEntries(placeIds.map((p) => [p, here(p)])),
  };
}

/** Where the goods will leave from: the place chosen to collect from, or
 *  for a delivery the place that serves its area (deliveryPlaceFor in
 *  lib/shop/settings.ts, worked out by the caller). */
export function sendingPlace(
  fulfilment: "pickup" | "merchant_delivery",
  placeIds: string[],
  chosen: string,
  deliveringFrom: string = placeIds[0] ?? ""
): string {
  if (fulfilment === "pickup") return placeIds.length > 1 ? chosen : placeIds[0] ?? "";
  return deliveringFrom || placeIds[0] || "";
}

export interface Shortage {
  id: string;
  name: string;
  have: number;
  want: number;
}

/** Products the sending place has fewer of than the basket holds. Sizes
 *  share their product's stock, so the basket is counted per product. */
export function basketShortages(
  perItem: Record<string, number>,
  products: Map<string, { name: string; left?: number; leftAt?: Record<string, number> }>,
  place: string
): Shortage[] {
  const out: Shortage[] = [];
  for (const [id, want] of Object.entries(perItem)) {
    const product = products.get(id);
    if (!product) continue;
    const have = product.leftAt ? product.leftAt[place] ?? 0 : product.left;
    if (have !== undefined && want > have) out.push({ id, name: product.name, have, want });
  }
  return out;
}

/** The basket cut down to what the sending place has. Basket keys are
 *  "item" or "item:size"; the last-added size of a product goes first. */
export function cutToFit(basket: Record<string, number>, shortages: Shortage[]): Record<string, number> {
  const next = { ...basket };
  for (const s of shortages) {
    let over = s.want - s.have;
    for (const key of Object.keys(next).filter((k) => k.split(":")[0] === s.id).reverse()) {
      if (over <= 0) break;
      const cut = Math.min(over, next[key]);
      next[key] -= cut;
      over -= cut;
      if (next[key] <= 0) delete next[key];
    }
  }
  return next;
}
