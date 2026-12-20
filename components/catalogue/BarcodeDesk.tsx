"use client";

// Barcodes, fast (20 December 2026). Every product without a barcode, one
// box each. Scan the pack: the code saves and the cursor moves to the next
// product, so a shelf of products is one scan each and no clicks. Typing
// works the same way (Enter saves). A code another product has is refused
// with its name, and the box keeps the code so it can be checked.
//
// Saves through PATCH /api/catalogue/items, the same as the product editor,
// so the till's catalogue picks the codes up on its next refresh.
//
// No code on the pack (fruit, loose goods, things made in the shop): Ascend
// makes one (0224), one unit per product, the first few free. Then print
// labels for them.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

type Row = { id: string; name: string; category: string | null; barcode: string | null };
type State = { value: string; status: "idle" | "saving" | "saved" | "error"; note: string | null };

const input =
  "num min-h-[44px] w-full rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-[16px] text-ink placeholder:text-neutral-500 focus:border-teal-700 focus:outline-none sm:text-[14.5px]";

export default function BarcodeDesk({
  businessId,
  rows,
  total,
  all,
  codesLeft,
}: {
  businessId: string;
  rows: Row[];
  total: number;
  all: boolean;
  /** Barcodes Ascend can still make for this business; null before 0224. */
  codesLeft: number | null;
}) {
  const [state, setState] = useState<Record<string, State>>(() =>
    Object.fromEntries(rows.map((r) => [r.id, { value: r.barcode ?? "", status: "idle", note: null }]))
  );
  const [filter, setFilter] = useState("");
  const refs = useRef<Record<string, HTMLInputElement | null>>({});
  const [left, setLeft] = useState<number | null>(codesLeft);
  const [making, setMaking] = useState<string | null>(null);
  const [makeNote, setMakeNote] = useState<string | null>(null);
  const [madeIds, setMadeIds] = useState<string[]>([]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? rows.filter((r) => r.name.toLowerCase().includes(q) || (r.category ?? "").toLowerCase().includes(q)) : rows;
  }, [rows, filter]);
  const saved = Object.values(state).filter((s) => s.status === "saved").length;

  // The first empty box is ready for the first scan.
  useEffect(() => {
    const first = shown.find((r) => !(state[r.id]?.value ?? ""));
    if (first) refs.current[first.id]?.focus();
    // Only when the list first shows or the filter changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  const set = (id: string, s: Partial<State>) => setState((all) => ({ ...all, [id]: { ...all[id], ...s } }));

  function next(id: string) {
    const i = shown.findIndex((r) => r.id === id);
    const after = shown.slice(i + 1).find((r) => state[r.id]?.status !== "saved" && !(state[r.id]?.value ?? ""));
    if (after) {
      refs.current[after.id]?.focus();
      refs.current[after.id]?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }

  // Ascend makes the codes for these products (0224), in the order shown.
  async function make(ids: string[], key: string) {
    if (ids.length === 0) return;
    setMaking(key);
    setMakeNote(null);
    try {
      const res = await fetch("/api/catalogue/barcodes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ businessId, itemIds: ids }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setMakeNote(data.error ?? "We could not make those barcodes just now. Try again in a moment.");
      const made = (data.made ?? []) as { item_id: string; barcode: string }[];
      setState((all) => {
        const nextState = { ...all };
        for (const m of made) nextState[m.item_id] = { value: m.barcode, status: "saved", note: null };
        return nextState;
      });
      setMadeIds((x) => [...x, ...made.map((m) => m.item_id)]);
      setLeft(typeof data.left === "number" ? data.left : null);
      setMakeNote(
        data.out_of_units
          ? `${made.length ? `Made ${made.length}. ` : ""}You have used your free barcodes. Get a pack to make the rest.`
          : made.length === 0
            ? "Those products already have a barcode."
            : `Made ${made.length} ${made.length === 1 ? "barcode" : "barcodes"}. Print the labels and stick them on.`
      );
    } catch {
      setMakeNote("We could not reach Ascend just now. Check your connection and try again.");
    } finally {
      setMaking(null);
    }
  }
  const needCodes = shown.filter((r) => !(state[r.id]?.value ?? "").trim() && state[r.id]?.status !== "saving").map((r) => r.id);
  const labelIds = Array.from(new Set([...madeIds, ...shown.filter((r) => state[r.id]?.status === "saved").map((r) => r.id)]));

  async function save(row: Row) {
    const value = (state[row.id]?.value ?? "").trim();
    if (value === (row.barcode ?? "") && state[row.id]?.status !== "error") return next(row.id);
    if (value.length > 60) return set(row.id, { status: "error", note: "That is longer than a barcode. Scan it again." });
    set(row.id, { status: "saving", note: null });
    // The next box is ready while this one saves, so a fast scanner never waits.
    next(row.id);
    try {
      const res = await fetch("/api/catalogue/items", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ businessId, itemId: row.id, barcode: value || null }),
        signal: AbortSignal.timeout(20000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return set(row.id, { status: "error", note: data.error ?? "That did not save. Press Enter to try again." });
      }
      set(row.id, { status: "saved", note: null });
    } catch {
      set(row.id, { status: "error", note: "We could not reach Ascend. Press Enter on this box to try again." });
    }
  }

  return (
    <div className="flex max-w-[860px] flex-col gap-3">
      <section className="flex flex-col gap-2 rounded-[16px] border border-line-brand bg-white px-5 py-4">
        <h2 className="font-heading text-[20px] font-bold leading-tight text-ink-heading">
          {all ? "Every product's barcode" : total === 0 ? "Every product has a barcode." : `${total.toLocaleString("en-GB")} ${total === 1 ? "product has" : "products have"} no barcode.`}
        </h2>
        <p className="text-[13.5px] text-neutral-700">
          Scan each pack with your scanner. The code saves and the next product is ready, so you can go down the shelf without touching the screen. Typing works too: press Enter to save.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Find a product or group"
            aria-label="Find a product or group"
            className="min-h-[44px] w-full rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-[16px] text-ink placeholder:text-neutral-500 focus:border-teal-700 focus:outline-none sm:max-w-[320px] sm:text-[14px]"
          />
          <span role="status" aria-live="polite" className="text-[13px] font-semibold text-teal-800">
            {saved > 0 ? `${saved.toLocaleString("en-GB")} saved` : ""}
          </span>
          <Link
            href={all ? "/products/barcodes" : "/products/barcodes?all=1"}
            className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800 sm:ml-auto"
          >
            {all ? "Only products with no barcode" : "Change barcodes I already have"}
          </Link>
        </div>
        {left === null ? null : (
          <div className="flex flex-col gap-2 border-t border-neutral-100 pt-3">
            <p className="text-[13.5px] text-neutral-700">
              <span className="font-semibold text-ink">No code on the pack?</span> For fruit, loose goods and things you make, Ascend makes a barcode and you print the label.{" "}
              {left > 0 ? `${left.toLocaleString("en-GB")} left to make.` : "You have none left to make."}
            </p>
            <div className="flex flex-wrap gap-2">
              {left > 0 && needCodes.length > 0 && (
                <button
                  type="button"
                  onClick={() => make(needCodes.slice(0, Math.min(left, 500)), "all")}
                  disabled={making !== null}
                  className="tap min-h-[44px] rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {making === "all"
                    ? "Making the barcodes..."
                    : `Make barcodes for ${Math.min(needCodes.length, left, 500) === needCodes.length ? (needCodes.length === 1 ? "this product" : `all ${needCodes.length.toLocaleString("en-GB")}`) : `the first ${Math.min(left, 500).toLocaleString("en-GB")}`}`}
                </button>
              )}
              {left === 0 && (
                <Link href="/billing/get/barcode_codes_100" className="tap inline-flex min-h-[44px] items-center rounded-control border-[1.5px] border-teal-700 px-4 text-[13.5px] font-bold text-teal-700 hover:bg-teal-50">
                  Get more barcodes
                </Link>
              )}
              {labelIds.length > 0 && (
                <Link
                  href={`/products/barcodes/labels?ids=${labelIds.slice(0, 200).join(",")}`}
                  className="tap inline-flex min-h-[44px] items-center rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand"
                >
                  Print labels for {labelIds.length === 1 ? "this one" : `these ${Math.min(labelIds.length, 200).toLocaleString("en-GB")}`}
                </Link>
              )}
            </div>
            {makeNote && (
              <p role="status" className="text-[13px] text-neutral-800">
                {makeNote}
              </p>
            )}
          </div>
        )}
        {rows.length < total && (
          <p className="text-[12.5px] text-neutral-600">
            Showing the first {rows.length.toLocaleString("en-GB")}. Saved ones drop off when you open this page again, and the next ones show.
          </p>
        )}
      </section>

      {shown.length > 0 && (
        <ul className="flex flex-col divide-y divide-neutral-100 rounded-[16px] border border-line-brand bg-white">
          {shown.map((r) => {
            const s = state[r.id];
            return (
              <li key={r.id} className="grid grid-cols-1 gap-1.5 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_260px] sm:items-center sm:gap-3">
                <label htmlFor={`bc-${r.id}`} className="min-w-0">
                  <span className="block truncate text-[14px] font-semibold text-ink">{r.name}</span>
                  {r.category && <span className="block truncate text-[12px] text-neutral-600">{r.category}</span>}
                </label>
                <div className="flex flex-col gap-1">
                  <div className="relative">
                    <input
                      id={`bc-${r.id}`}
                      ref={(el) => {
                        refs.current[r.id] = el;
                      }}
                      value={s?.value ?? ""}
                      onChange={(e) => set(r.id, { value: e.target.value, status: s?.status === "saved" ? "idle" : s?.status ?? "idle", note: null })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void save(r);
                        }
                      }}
                      onBlur={() => {
                        const v = (s?.value ?? "").trim();
                        if (v && v !== (r.barcode ?? "") && s?.status === "idle") void save(r);
                      }}
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="Scan or type"
                      aria-invalid={s?.status === "error"}
                      aria-describedby={s?.note ? `bc-note-${r.id}` : undefined}
                      className={`${input} pr-20 ${s?.status === "error" ? "border-danger" : s?.status === "saved" ? "border-teal-700 bg-teal-50" : ""}`}
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] font-semibold">
                      {s?.status === "saving" ? <span className="text-neutral-600">Saving</span> : s?.status === "saved" ? <span className="text-teal-800">Saved</span> : null}
                    </span>
                  </div>
                  {left !== null && left > 0 && !(s?.value ?? "").trim() && (
                    <button
                      type="button"
                      onClick={() => make([r.id], r.id)}
                      disabled={making !== null}
                      className="tap min-h-[44px] self-start px-1 text-[13px] font-semibold text-teal-700 hover:text-teal-800 disabled:opacity-60"
                      aria-label={`Make a barcode for ${r.name}`}
                    >
                      {making === r.id ? "Making it..." : "No code on it? Make one"}
                    </button>
                  )}
                  {s?.note && (
                    <span id={`bc-note-${r.id}`} role="alert" className="text-[12.5px] text-danger-ink">
                      {s.note}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
