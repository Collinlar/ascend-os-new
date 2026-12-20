"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Give dates to stock already on the shelf (0222). Before this, stock that
// was there when expiry dates were switched on stayed "date not known" for
// good, so it could never show as expiring. Read the boxes, then put each
// date down with how many carry it; a shelf with two dates is two lines.

type Line = { key: number; quantity: string; expiresOn: string; batchCode: string };

const field =
  "mt-1 min-h-[44px] w-full rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-[16px] font-normal text-ink placeholder:text-neutral-500 focus:border-teal-700 focus:outline-none sm:text-[14px]";

let seq = 0;
const blank = (quantity = ""): Line => ({ key: ++seq, quantity, expiresOn: "", batchCode: "" });

export default function DateShelfStock({
  businessId,
  itemId,
  item,
  placeId,
  place,
  quantity,
}: {
  businessId: string;
  itemId: string;
  item: string;
  placeId: string;
  place: string;
  quantity: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>(() => [blank(String(quantity))]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const total = lines.reduce((n, l) => n + (Number(l.quantity) || 0), 0);
  const set = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  async function save() {
    setError(null);
    if (lines.some((l) => !(Number(l.quantity) > 0) || !l.expiresOn)) {
      setError("Each line needs how many and the date on the box.");
      return;
    }
    if (total > quantity) {
      setError(`Only ${quantity.toLocaleString("en-GB")} here have no date. Lower the numbers.`);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/inventory/expiry", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          businessId,
          action: "date",
          itemId,
          locationId: placeId,
          lines: lines.map((l) => ({ quantity: Number(l.quantity), expiresOn: l.expiresOn, batchCode: l.batchCode })),
        }),
        signal: AbortSignal.timeout(20000),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "We could not save those dates just now. Tap again in a moment.");
        return;
      }
      setOpen(false);
      router.refresh();
    } catch {
      setError("We could not reach Ascend just now. Check your connection and tap again.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="tap min-h-[44px] flex-none rounded-control px-3 text-[13.5px] font-bold text-teal-700 hover:bg-teal-50"
        aria-label={`Add the dates for ${item}${place ? ` at ${place}` : ""}`}
      >
        Add the dates
      </button>
    );
  }

  return (
    <div className="flex w-full flex-col gap-2 pt-1">
      <p className="text-[13px] text-neutral-700">
        Check the boxes of {item} and put down each date you find. Boxes with different dates go on separate lines.
      </p>
      {lines.map((l, i) => (
        <div key={l.key} className="grid grid-cols-2 gap-2 rounded-control border border-neutral-100 p-2.5 sm:grid-cols-[110px_160px_minmax(0,1fr)_auto]">
          <label className="text-[12.5px] font-semibold text-neutral-700">
            How many
            <input value={l.quantity} onChange={(e) => set(l.key, { quantity: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" placeholder="0" className={`num ${field}`} />
          </label>
          <label className="text-[12.5px] font-semibold text-neutral-700">
            Expires on
            <input type="date" value={l.expiresOn} onChange={(e) => set(l.key, { expiresOn: e.target.value })} className={field} />
          </label>
          <label className="col-span-2 text-[12.5px] font-semibold text-neutral-700 sm:col-span-1">
            Batch number
            <input value={l.batchCode} onChange={(e) => set(l.key, { batchCode: e.target.value })} placeholder="If on the box" maxLength={60} className={field} />
          </label>
          {lines.length > 1 && (
            <button
              type="button"
              onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
              className="tap col-span-2 min-h-[44px] self-end rounded-control px-3 text-[13px] font-semibold text-neutral-700 hover:bg-neutral-100 sm:col-span-1"
              aria-label={`Remove date line ${i + 1}`}
            >
              Remove
            </button>
          )}
        </div>
      ))}
      <p className="text-[12.5px] text-neutral-600">
        {total > 0 ? `${total.toLocaleString("en-GB")} of ${quantity.toLocaleString("en-GB")} dated.` : `${quantity.toLocaleString("en-GB")} have no date.`}
        {total > 0 && total < quantity ? " The rest stay as date not known until you date them." : ""}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={save} disabled={busy} className="tap min-h-[44px] rounded-control bg-teal-700 px-3.5 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60">
          {busy ? "Saving the dates..." : "Save these dates"}
        </button>
        {lines.length < 20 && (
          <button
            type="button"
            onClick={() => setLines((ls) => [...ls, blank(total < quantity ? String(Math.round((quantity - total) * 1000) / 1000) : "")])}
            className="tap min-h-[44px] rounded-control border border-line-brand px-3.5 text-[13.5px] font-semibold text-teal-800"
          >
            Another date
          </button>
        )}
        <button type="button" onClick={() => setOpen(false)} className="tap min-h-[44px] rounded-control px-3.5 text-[13.5px] font-semibold text-neutral-700 hover:bg-neutral-100">
          Not now
        </button>
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}
