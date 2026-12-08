// What is on the shelf, as the till should show it.
//
// The catalogue the till keeps holds the stock counts the office sent on
// the last pull. A sale lowered the count on screen only, so anything that
// read the catalogue again put the sold items back: a reload, and also the
// catalogue refresh every ten minutes, on focus and on reconnect. On a day
// with no network, the worst day for it, a cashier could sell the last tin
// twice and the counts were wrong until the sales reached the office and
// the next pull came back.
//
// So the till works its counts out rather than remembering them: what the
// office last said, less what this till has sold since that the office had
// not counted yet. Those sales are on the device already (they are saved
// before the cashier is told the sale worked), so the answer survives a
// reload, a refresh and a crash.

import { getAll, getMeta, setMeta, STORE, type LocalItem, type LocalSale } from "./db";

const PULLED_AT_KEY = "cataloguePulledAt";

/** Marks when the catalogue now on the device was asked for. */
export async function noteCataloguePulled(askedAt: string): Promise<void> {
  await setMeta(PULLED_AT_KEY, askedAt);
}

/**
 * Whether the office's last count could not have included this sale.
 *
 * Not yet sent: never in it. Sent after the till asked for the catalogue:
 * perhaps not in it, so it still comes off. That can show one sale too few
 * until the next pull, which is the safe way round; showing it twice
 * over is what sells stock the shop does not have.
 */
export function notYetCounted(sale: LocalSale, pulledAt: string | undefined): boolean {
  // Set aside when a stopped till was set up again: the office will never
  // count it, and this device's catalogue is the new till's now.
  if (sale.notSent) return false;
  if (!sale.synced) return true;
  if (!sale.syncedAt || !pulledAt) return false;
  return sale.syncedAt > pulledAt;
}

/** The office's counts, less what this till has sold that they do not include. */
export function applySales(items: LocalItem[], sales: LocalSale[], pulledAt: string | undefined): LocalItem[] {
  const sold = new Map<string, number>();
  for (const sale of sales) {
    if (!notYetCounted(sale, pulledAt)) continue;
    for (const line of sale.lines) {
      if (!line.trackStock) continue;
      sold.set(line.itemId, (sold.get(line.itemId) ?? 0) + line.quantity);
    }
  }
  if (sold.size === 0) return items;
  return items.map((item) => {
    const less = sold.get(item.id);
    if (!less || !item.trackStock || item.localStock === undefined) return item;
    return { ...item, localStock: item.localStock - less };
  });
}

/** The shelf as the till should show it now. */
export async function loadShelf(): Promise<LocalItem[]> {
  const [items, sales, pulledAt] = await Promise.all([
    getAll<LocalItem>(STORE.catalogue),
    getAll<LocalSale>(STORE.sales),
    getMeta<string>(PULLED_AT_KEY),
  ]);
  return applySales(items, sales, pulledAt);
}
