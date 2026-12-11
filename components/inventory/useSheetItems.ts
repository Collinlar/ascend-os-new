"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// The products a stock sheet (Receive, Adjust, Transfer, Order) has in hand:
// the ones picked through ProductPicker, and the ones it opened with (a
// product already chosen, a prefilled order), looked up by id when the sheet
// opens. Never the whole catalogue. Each opening starts fresh, so on-hand
// figures are as of that opening.

export interface SheetItem {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  tracked: boolean;
  averageCost: number | null;
  tracksExpiry: boolean;
  onHand: Record<string, number>;
}

export function useSheetItems(open: boolean, businessId: string, need: string[]) {
  const known = useRef(new Map<string, SheetItem>());
  const [, bump] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const [tries, setTries] = useState(0);

  // A fresh start each time the sheet opens.
  useEffect(() => {
    if (open) {
      known.current = new Map();
      setFailed(null);
      bump((n) => n + 1);
    }
  }, [open]);

  const missing = need.filter((id) => id && !known.current.has(id));
  const key = Array.from(new Set(missing)).sort().join(",");

  useEffect(() => {
    if (!open || !key) return;
    let gone = false;
    setFailed(null);
    fetch(`/api/inventory/items?businessId=${encodeURIComponent(businessId)}&ids=${key}`, { cache: "no-store" })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error ?? "We could not fetch these products just now.");
        return body.items as SheetItem[];
      })
      .then((items) => {
        if (gone) return;
        for (const it of items) known.current.set(it.id, it);
        bump((n) => n + 1);
      })
      .catch((e: Error) => {
        if (!gone) setFailed(e.message);
      });
    return () => {
      gone = true;
    };
  }, [open, key, businessId, tries]);

  const remember = useCallback((item: SheetItem) => {
    known.current.set(item.id, item);
    bump((n) => n + 1);
  }, []);
  const retry = useCallback(() => setTries((n) => n + 1), []);

  return { items: Array.from(known.current.values()), remember, loading: open && !!key && !failed, failed, retry };
}
