"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { SheetItem } from "./useSheetItems";

// Find a product by typing part of its name, its SKU or by scanning its
// barcode (a scanner types the code and presses Enter; one match is picked
// at once). Asks the server for 20 at most, so a shop with 5,000 products
// gets the same quick sheet as one with 20.

const field =
  "h-11 w-full rounded-control border-[1.5px] border-line-brand bg-white px-3 text-[16px] text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none";

export default function ProductPicker({
  businessId,
  label,
  value,
  chosen,
  onPick,
  placeId,
  loadingChosen,
}: {
  businessId: string;
  label: string;
  value: string;
  chosen: SheetItem | undefined;
  onPick: (item: SheetItem) => void;
  /** The place the sheet acts at, for the "on hand" line. */
  placeId?: string;
  loadingChosen?: boolean;
}) {
  const id = useId();
  const [editing, setEditing] = useState(!value);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SheetItem[] | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  // What the results on screen were searched for, and a search whose single
  // match should be picked as soon as it arrives (Enter from a scanner comes
  // straight after the code, before the answer).
  const [resultsFor, setResultsFor] = useState<string | null>(null);
  const wantPick = useRef<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (value) setEditing(false);
  }, [value]);

  useEffect(() => {
    if (!editing) return;
    let gone = false;
    const asked = q.trim();
    const t = setTimeout(
      () => {
        setBusy(true);
        setFailed(null);
        fetch(`/api/inventory/items?businessId=${encodeURIComponent(businessId)}&q=${encodeURIComponent(asked)}`, { cache: "no-store" })
          .then(async (r) => {
            const body = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(body.error ?? "We could not search your products just now. Try again in a moment.");
            return body as { items: SheetItem[]; more: boolean };
          })
          .then((body) => {
            if (gone) return;
            if (wantPick.current === asked && body.items.length === 1) {
              wantPick.current = null;
              pick(body.items[0]);
              return;
            }
            setResults(body.items);
            setResultsFor(asked);
            setMore(body.more);
          })
          .catch((e: Error) => {
            if (!gone) setFailed(e.message);
          })
          .finally(() => {
            if (!gone) setBusy(false);
          });
      },
      q ? 250 : 0
    );
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [editing, q, businessId, tries]);

  function pick(item: SheetItem) {
    wantPick.current = null;
    onPick(item);
    setEditing(false);
    setQ("");
  }
  const where = (it: SheetItem) => {
    if (!it.tracked) return "Not counted yet";
    const n = placeId ? (it.onHand[placeId] ?? 0) : Object.values(it.onHand).reduce((a, b) => a + b, 0);
    return `${n.toLocaleString("en-GH")} on hand${placeId ? " here" : ""}`;
  };

  if (!editing) {
    return (
      <div>
        <span className="text-[13px] font-semibold text-neutral-700">{label}</span>
        <div className="mt-1 flex min-h-[44px] items-center justify-between gap-2 rounded-control border-[1.5px] border-line-brand bg-white px-3 py-1.5">
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold text-ink">{chosen?.name ?? (loadingChosen ? "Getting this product..." : "Pick a product")}</span>
            {chosen && <span className="block truncate text-[12px] text-neutral-600">{[chosen.sku, where(chosen)].filter(Boolean).join(" · ")}</span>}
          </span>
          <button
            type="button"
            onClick={() => {
              setEditing(true);
              setTimeout(() => input.current?.focus(), 0);
            }}
            className="tap min-h-[44px] flex-none px-2 text-[13.5px] font-bold text-teal-800"
          >
            Change
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <label htmlFor={id} className="text-[13px] font-semibold text-neutral-700">
        {label}
      </label>
      <input
        ref={input}
        id={id}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          const now = q.trim();
          if (resultsFor === now && results && results.length === 1) pick(results[0]);
          else if (resultsFor !== now) wantPick.current = now;
        }}
        placeholder="Product name, SKU or scan a barcode"
        autoComplete="off"
        aria-controls={`${id}-list`}
        className={`mt-1 ${field}`}
      />
      <div id={`${id}-list`} aria-live="polite" className="mt-1.5 max-h-64 overflow-y-auto rounded-control border border-neutral-100">
        {failed ? (
          <p role="alert" className="px-3 py-2.5 text-[13.5px] text-danger-ink">
            {failed}{" "}
            <button type="button" onClick={() => setTries((n) => n + 1)} className="tap font-bold underline">
              Search again
            </button>
          </p>
        ) : results === null ? (
          <p className="px-3 py-2.5 text-[13.5px] text-neutral-600">Searching your products...</p>
        ) : results.length === 0 ? (
          <p className="px-3 py-2.5 text-[13.5px] text-neutral-600">
            {q.trim() ? `No product matches "${q.trim()}". Check the spelling or try the SKU.` : "You have no products to pick yet. Add them in Products first."}
          </p>
        ) : (
          <ul className={busy ? "opacity-60" : undefined}>
            {results.map((it, i) => (
              <li key={it.id} className={i > 0 ? "border-t border-neutral-100" : undefined}>
                <button
                  type="button"
                  onClick={() => pick(it)}
                  aria-pressed={it.id === value}
                  className="tap flex min-h-[48px] w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-neutral-50"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-semibold text-ink">{it.name}</span>
                    {it.sku && <span className="block truncate text-[12px] text-neutral-600">{it.sku}</span>}
                  </span>
                  <span className="flex-none text-[12.5px] text-neutral-600">{where(it)}</span>
                </button>
              </li>
            ))}
            {more && <li className="border-t border-neutral-100 px-3 py-2 text-[12px] text-neutral-600">Showing the first 20. Type more of the name to narrow it down.</li>}
          </ul>
        )}
      </div>
      {value && (
        <button type="button" onClick={() => setEditing(false)} className="tap mt-1 min-h-[44px] text-[13px] font-semibold text-teal-800">
          Keep {chosen?.name ?? "the product I had"}
        </button>
      )}
    </div>
  );
}
