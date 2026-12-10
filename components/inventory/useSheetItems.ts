"use client";

import { useCallback, useEffect, useState } from "react";

// The product list a stock sheet picks from (Receive, Adjust, Transfer,
// Order). A page that already has it passes it in; the Inventory header
// does not, so a shop with thousands of products does not carry them all on
// every visit: the list is fetched the first time the sheet opens and kept
// for the rest of the visit.

export interface SheetItem {
  id: string;
  name: string;
  averageCost: number | null;
  tracksExpiry: boolean;
  onHand: Record<string, number>;
}

const cache = new Map<string, SheetItem[]>();

export function useSheetItems<T extends { id: string; name: string }>(given: T[] | undefined, open: boolean, businessId: string) {
  const [fetched, setFetched] = useState<SheetItem[] | null>(() => (given ? null : cache.get(businessId) ?? null));
  const [failed, setFailed] = useState<string | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (given || !open || fetched) return;
    let gone = false;
    setFailed(null);
    fetch(`/api/inventory/items?businessId=${encodeURIComponent(businessId)}`, { cache: "no-store" })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error ?? "We could not fetch your products just now. Try again.");
        return body.items as SheetItem[];
      })
      .then((items) => {
        cache.set(businessId, items);
        if (!gone) setFetched(items);
      })
      .catch((e: Error) => {
        if (!gone) setFailed(e.message);
      });
    return () => {
      gone = true;
    };
  }, [given, open, fetched, businessId, tries]);

  const retry = useCallback(() => setTries((n) => n + 1), []);
  const items = (given ?? fetched ?? []) as unknown as T[];
  return { items, loading: !given && !fetched && !failed, failed, retry };
}
