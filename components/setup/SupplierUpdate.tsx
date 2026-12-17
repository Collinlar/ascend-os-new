"use client";

// A supplier update in the browser (round 8, R6, design screen 26): the
// cost changes with the selling price rule the owner picks, capacity, and
// approval. Prices move only when the owner approves.

import { useState } from "react";
import { useRouter } from "next/navigation";

const btn = "tap inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control bg-teal-700 px-5 text-[14.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const btn2 = "tap inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand disabled:opacity-60";
const card = "flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-[18px]";
const n = (v: number) => v.toLocaleString("en-GB");
const ghs = (v: number | null) => (v === null ? "None" : `GHS ${v.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

export interface ChangeRow {
  line: number;
  name: string;
  oldCost: number | null;
  newCost: number;
  price: number | null;
  marginPrice: number | null;
}

export function CostChanges({
  businessId,
  jobId,
  rows,
  total,
  capacityLeft,
  canPrice,
  buy,
}: {
  businessId: string;
  jobId: string;
  rows: ChangeRow[];
  total: number;
  capacityLeft: number;
  canPrice: boolean;
  buy: React.ReactNode;
}) {
  const router = useRouter();
  const [rule, setRule] = useState<"keep" | "margin">("keep");
  const [hand, setHand] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const short = capacityLeft < total;
  const applying = short ? capacityLeft : total;
  const blocked = short && !hand;

  async function apply() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/setup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "supplier_update", businessId, jobId, rule, partial: hand }),
        signal: AbortSignal.timeout(90000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "That did not go through. Nothing was changed. Tap again.");
        return;
      }
      router.refresh();
    } catch {
      setError("We could not reach Ascend just now. Nothing was changed. Tap again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <section className={`${card} min-w-0`} aria-labelledby="costs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="costs" className="font-sans text-[16px] font-semibold text-ink-heading">Cost changes</h3>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="What happens to your selling prices">
            {(
              [
                ["keep", "Keep my selling prices"],
                ["margin", "Keep my margin"],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={rule === k}
                disabled={k === "margin" && !canPrice}
                onClick={() => setRule(k)}
                className={`tap min-h-[44px] rounded-full px-3.5 text-[13px] font-bold ${rule === k ? "bg-teal-700 text-white" : "bg-neutral-100 text-neutral-700"} disabled:opacity-50`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        {!canPrice && <p className="text-[12.5px] text-neutral-600">Moving selling prices needs someone who can change prices. Your costs can still be updated.</p>}
        <div className="flex flex-col">
          <div className="hidden grid-cols-[1.6fr_1.2fr_1fr_1fr] gap-3 pb-2 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-neutral-500 sm:grid" aria-hidden>
            <span>Product</span>
            <span>Supplier cost</span>
            <span>Selling now</span>
            <span>New selling price</span>
          </div>
          <ul className="flex flex-col divide-y divide-neutral-100">
            {rows.map((r) => {
              const next = rule === "margin" ? r.marginPrice : null;
              const label = "text-[11.5px] font-semibold uppercase tracking-[0.06em] text-neutral-500 sm:hidden";
              return (
                <li key={r.line} className="grid grid-cols-3 gap-x-3 gap-y-1 py-2.5 text-[13px] sm:grid-cols-[1.6fr_1.2fr_1fr_1fr] sm:items-center">
                  <strong className="col-span-3 text-[13.5px] text-ink sm:col-span-1">{r.name}</strong>
                  <span className="num flex flex-col text-neutral-700">
                    <span className={label}>Supplier cost</span>
                    <span>
                      {r.oldCost === null ? "None" : ghs(r.oldCost)} <span aria-hidden>→</span>
                      <span className="sr-only">to</span> <strong className="text-ink">{ghs(r.newCost)}</strong>
                    </span>
                  </span>
                  <span className="num flex flex-col text-neutral-700">
                    <span className={label}>Selling now</span>
                    {ghs(r.price)}
                  </span>
                  <span className="num flex flex-col">
                    <span className={label}>New price</span>
                    {rule === "keep" || next === r.price ? (
                      <span className="text-neutral-600">Unchanged</span>
                    ) : next === null ? (
                      <span className="text-neutral-600">Unchanged, no earlier cost</span>
                    ) : (
                      <strong className="text-ink">{ghs(next)}</strong>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        {total > rows.length && <p className="text-[12.5px] text-neutral-600">Showing {n(rows.length)} of {n(total)}. Every change is in the export after you approve.</p>}
        {rule === "margin" && <p className="text-[12.5px] text-neutral-600">Each price moves with its cost, rounded up to the next 10 pesewas.</p>}
        <p className="rounded-[12px] bg-teal-50 px-3 py-2 text-[12.5px] text-teal-800">
          Products missing from this file stay exactly as they are. Ascend never deletes a product because a file leaves it out.
        </p>
      </section>

      <section className={card} aria-labelledby="cap">
        <h3 id="cap" className="font-sans text-[16px] font-semibold text-ink-heading">Capacity for this update</h3>
        <p className="flex justify-between gap-3 text-[13.5px]"><span>Changed records to apply</span><strong className="num">{n(total)}</strong></p>
        <p className="flex justify-between gap-3 text-[13.5px]"><span>Bulk Setup capacity left</span><strong className="num">{n(capacityLeft)}</strong></p>
        {short ? (
          <div className="flex flex-col gap-2 rounded-[12px] bg-gold-100 px-3 py-2.5 text-[13px] text-gold-700">
            <span>
              {hand
                ? `Applying ${n(capacityLeft)} now. The other ${n(total - capacityLeft)} stay listed for you to change by hand.`
                : `You have ${n(capacityLeft)} left. The other ${n(total - capacityLeft)} changes need more capacity.`}
            </span>
            {!hand && (
              <button type="button" className={btn2} onClick={() => setHand(true)}>
                Do the rest by hand, free
              </button>
            )}
          </div>
        ) : (
          <p className="rounded-[12px] bg-success-tint px-3 py-2 text-[13px] text-success-ink">Covered by your capacity.</p>
        )}
        {short && !hand && buy}
        {error && <p role="alert" className="rounded-[12px] bg-danger-tint px-3 py-2 text-[13px] text-danger-ink">{error}</p>}
        <button type="button" className={btn} disabled={busy || blocked || applying === 0} onClick={apply}>
          {busy ? "Applying your changes..." : `Approve ${n(applying)} change${applying === 1 ? "" : "s"}`}
        </button>
        <span className="text-[12.5px] text-neutral-600">Conflicts wait for you and are never charged. Price changes go live only after you approve them.</span>
      </section>
    </div>
  );
}
