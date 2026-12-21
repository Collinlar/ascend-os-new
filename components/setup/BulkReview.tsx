"use client";

import Link from "next/link";
// Bulk Setup review and import in the browser (round 8, R5): the owner's
// prices, duplicate choices, pack size and stock cut-off, the manifest as
// they change, approval, then the import batch by batch. A batch that is
// cut off leaves nothing behind; opening the job again picks up where it
// stopped.

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { readNumber } from "@/lib/catalogue/import";
import type { Decisions } from "@/lib/setup/review";

const btn = "tap inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control bg-teal-700 px-5 text-[14.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const btn2 = "tap inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand disabled:opacity-60";
const card = "flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-[18px]";
const n = (v: number) => v.toLocaleString("en-GB", { maximumFractionDigits: 3 });
const ghs = (v: number | null) => (v === null ? "no cost" : `GHS ${v.toLocaleString("en-GB", { maximumFractionDigits: 2 })}`);

export interface ReviewProps {
  businessId: string;
  jobId: string;
  base: number;
  missing: Array<{ line: number; name: string; sku: string; barcode?: string; category?: string; cost: number | null; stock: number | null; carton: boolean }>;
  missingTotal: number;
  groups: Array<{ key: string; label: string; rows: Array<{ line: number; name: string; price: number | null; stock: number | null; carton: boolean }>; keep: number }>;
  sameGroups: number;
  duplicates: number;
  cartons: string[];
  cartonCount: number;
  cartonStock: number;
  otherStock: number;
  alreadyHere: number;
  problems: number;
  noName: number;
  capacityLeft: number;
  places: Array<{ id: string; name: string }>;
  placeId: string;
  hasStock: boolean;
  canStock: boolean;
  /** Choices saved part-way, on this device or another. */
  initial?: Decisions;
}

/** Saves the review part-way, so the phone and the computer carry on from the same place. */
export async function saveDraft(businessId: string, jobId: string, decisions: Decisions): Promise<boolean> {
  try {
    const res = await fetch("/api/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "save_draft", businessId, jobId, decisions }),
      signal: AbortSignal.timeout(20000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// The phone's own clock, as a datetime-local value (Accra is UTC+0).
function localNow(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function ReviewForm(p: ReviewProps) {
  const router = useRouter();
  const [prices, setPrices] = useState<Record<string, string>>(p.initial?.prices ?? {});
  const [keep, setKeep] = useState<Record<string, number>>(p.initial?.keep ?? {});
  const [packMode, setPackMode] = useState<"size" | "as_is" | null>(p.initial?.pack.mode ?? null);
  const [packSize, setPackSize] = useState(p.initial?.pack.size ? String(p.initial.pack.size) : "");
  const [skipMissing, setSkipMissing] = useState(p.initial?.skipMissing ?? false);
  // Set after the page loads, so the server and the phone agree on the first render.
  const [cutoff, setCutoff] = useState("");
  const [nowMax, setNowMax] = useState<string | undefined>(undefined);
  useEffect(() => {
    const v = localNow();
    setCutoff((c) => c || v);
    setNowMax(v);
  }, []);
  const [place, setPlace] = useState(p.placeId || p.places[0]?.id || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [capacityShort, setCapacityShort] = useState(false);

  // Keep the choices so far, a moment after the last change.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => {
      const sz = Number(packSize);
      void saveDraft(p.businessId, p.jobId, {
        prices,
        keep,
        pack: packMode === "size" && Number.isInteger(sz) && sz >= 2 ? { mode: "size", size: sz } : packMode === "as_is" ? { mode: "as_is", size: null } : { mode: null, size: null },
        skipMissing,
        cutoff: null,
      });
    }, 1200);
    return () => clearTimeout(t);
  }, [prices, keep, packMode, packSize, skipMissing, p.businessId, p.jobId]);

  const pricedRows = useMemo(() => p.missing.filter((m) => {
    const v = prices[String(m.line)];
    const x = v === undefined ? null : readNumber(v);
    return x !== null && !Number.isNaN(x) && x > 0;
  }), [prices, p.missing]);
  const priced = pricedRows.length;
  // A priced row joins the cartons or the rest, just as the server counts it.
  const cartonCount = p.cartonCount + pricedRows.filter((m) => m.carton).length;
  // A different kept duplicate brings its own stock in place of the first row's.
  const swap = p.groups.reduce(
    (a, g) => {
      const was = g.rows.find((r) => r.line === g.keep);
      const now = g.rows.find((r) => r.line === (keep[g.key] ?? g.keep));
      if (!was || !now || was === now) return a;
      for (const [r, sign] of [[was, -1], [now, 1]] as const) {
        if (r.carton) a.carton += sign * (r.stock ?? 0);
        else a.other += sign * (r.stock ?? 0);
      }
      return a;
    },
    { carton: 0, other: 0 },
  );
  const cartonStock = p.cartonStock + swap.carton + pricedRows.reduce((a, m) => a + (m.carton ? m.stock ?? 0 : 0), 0);
  const otherStock = p.otherStock + swap.other + pricedRows.reduce((a, m) => a + (m.carton ? 0 : m.stock ?? 0), 0);
  const unpriced = p.missingTotal - priced;
  const create = p.base + priced;
  const waiting = skipMissing ? 0 : unpriced;
  const held = skipMissing ? unpriced : 0;
  const size = Number(packSize);
  const sizeOk = Number.isInteger(size) && size >= 2 && size <= 1000;
  const units = otherStock + (packMode === "size" && sizeOk ? cartonStock * size : cartonStock);
  const packDone = cartonCount === 0 || packMode === "as_is" || (packMode === "size" && sizeOk);
  const ready = waiting === 0 && packDone && create > 0 && create <= p.capacityLeft;

  async function approve(skip: boolean) {
    setBusy(true);
    setError(null);
    setCapacityShort(false);
    const decisions: Decisions = {
      prices,
      keep,
      pack: packMode === "size" && sizeOk ? { mode: "size", size } : packMode === "as_is" ? { mode: "as_is", size: null } : { mode: null, size: null },
      skipMissing: skip || skipMissing,
      cutoff: cutoff ? new Date(cutoff).toISOString() : null,
    };
    try {
      const res = await fetch("/api/setup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "approve", businessId: p.businessId, jobId: p.jobId, decisions, locationId: place }),
        signal: AbortSignal.timeout(60000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "That did not go through. Tap again.");
        setCapacityShort(!!data.capacity);
        return;
      }
      router.push(`/products/setup/${p.jobId}`);
      router.refresh();
    } catch {
      setError("We could not reach Ascend just now. Nothing was approved. Tap again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="flex min-w-0 flex-col gap-4">
        {p.missingTotal > 0 && (
          <section className={card} aria-labelledby="prices">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="prices" className="font-heading text-[16px] font-bold text-ink-heading">
                {n(p.missingTotal)} product{p.missingTotal === 1 ? " has" : "s have"} no selling price
              </h3>
              <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-bold ${unpriced === 0 ? "bg-success-tint text-success-ink" : skipMissing ? "bg-neutral-100 text-neutral-700" : "bg-gold-100 text-gold-700"}`}>
                {unpriced === 0 ? "All priced" : skipMissing ? `${n(unpriced)} left out for now` : `${n(unpriced)} to price`}
              </span>
            </div>
            <p className="text-[13px] text-neutral-700">Type the price you sell each one for. We never guess a price.</p>
            <ul className="grid max-h-[480px] grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
              {p.missing.map((m) => {
                const v = prices[String(m.line)] ?? "";
                const x = v === "" ? null : readNumber(v);
                const bad = v !== "" && (x === null || Number.isNaN(x) || x <= 0);
                return (
                  <li key={m.line} className="flex items-center gap-3 rounded-[12px] bg-neutral-50 px-3 py-2">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <strong className="truncate text-[13.5px] text-ink">{m.name}</strong>
                      <span className="text-[12px] text-neutral-600">{m.sku ? `SKU ${m.sku} · ` : ""}cost {ghs(m.cost)}</span>
                    </span>
                    <label className="flex flex-col">
                      <span className="sr-only">Selling price of {m.name}, GHS</span>
                      <input
                        inputMode="decimal"
                        aria-label={`Selling price of ${m.name}, GHS`}
                        value={v}
                        placeholder="GHS"
                        onChange={(e) => setPrices((s) => ({ ...s, [String(m.line)]: e.target.value }))}
                        className={`min-h-[44px] w-[96px] rounded-control border-[1.5px] bg-white px-2.5 text-[16px] text-ink ${bad ? "border-danger" : "border-neutral-200"}`}
                      />
                    </label>
                  </li>
                );
              })}
            </ul>
            {p.missingTotal > p.missing.length && <p className="text-[12.5px] text-neutral-600">Showing {n(p.missing.length)} of {n(p.missingTotal)}. The rest can be left out and priced by hand later.</p>}
            <label className="flex min-h-[44px] items-center gap-2.5 text-[13.5px] text-ink">
              <input type="checkbox" checked={skipMissing} onChange={(e) => setSkipMissing(e.target.checked)} className="h-5 w-5 accent-teal-700" />
              Leave the ones without a price out, and add them by hand later
            </label>
          </section>
        )}

        {p.duplicates > 0 && (
          <section className={card} aria-labelledby="dups">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="dups" className="font-heading text-[16px] font-bold text-ink-heading">
                {n(p.duplicates)} row{p.duplicates === 1 ? " repeats" : "s repeat"} a product already in the file
              </h3>
              <span className="rounded-full bg-success-tint px-2.5 py-0.5 text-[12px] font-bold text-success-ink">One of each is kept</span>
            </div>
            {p.groups.length > 0 && <p className="text-[13px] text-neutral-700">Where the prices differ, choose the row to keep.</p>}
            <ul className="flex flex-col gap-2">
              {p.groups.map((g) => {
                const chosen = keep[g.key] ?? g.keep;
                return (
                  <li key={g.key} className="flex flex-col gap-1.5 rounded-[12px] bg-neutral-50 px-3 py-2.5">
                    <strong className="text-[13.5px] text-ink">{g.rows[0].name}</strong>
                    <span className="text-[12px] text-neutral-600">{g.label}</span>
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={`Which ${g.rows[0].name} to keep`}>
                      {g.rows.map((r) => (
                        <button
                          key={r.line}
                          type="button"
                          role="radio"
                          aria-checked={chosen === r.line}
                          onClick={() => setKeep((s) => ({ ...s, [g.key]: r.line }))}
                          className={`tap min-h-[44px] rounded-control border-[1.5px] px-3 text-[13px] font-semibold ${chosen === r.line ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700"}`}
                        >
                          Line {r.line}: {r.price === null ? "no price" : ghs(r.price)}
                        </button>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
            {p.sameGroups > 0 && <p className="text-[12.5px] text-neutral-600">{n(p.sameGroups)} more group{p.sameGroups === 1 ? " has" : "s have"} the same price on every row: the first row is kept.</p>}
            <p className="text-[12.5px] text-neutral-600">Duplicate rows are never charged. They are skipped and listed in your report.</p>
          </section>
        )}

        {cartonCount > 0 && (
          <section className={card} aria-labelledby="packs">
            <h3 id="packs" className="font-heading text-[16px] font-bold text-ink-heading">
              {n(cartonCount)} carton{cartonCount === 1 ? " needs" : "s need"} a pack size
            </h3>
            <p className="text-[13px] text-neutral-700">
              {p.cartons.length > 0 ? p.cartons.join(", ") : "Some of the products you priced"}
              {p.cartons.length > 0 && cartonCount > p.cartons.length ? ` and ${n(cartonCount - p.cartons.length)} others` : ""} {cartonCount === 1 ? "is" : "are"} listed by the carton.
            </p>
            <div className="flex flex-col gap-2" role="radiogroup" aria-label="How these are sold">
              <label className={`flex min-h-[48px] flex-wrap items-center gap-2.5 rounded-[12px] border-[1.5px] px-3 py-2 text-[13.5px] ${packMode === "size" ? "border-teal-700 bg-teal-50" : "border-neutral-200"}`}>
                <input type="radio" name="pack" checked={packMode === "size"} onChange={() => setPackMode("size")} className="h-5 w-5 accent-teal-700" />
                Sold by the piece:
                <input
                  inputMode="numeric"
                  aria-label="Pieces in one carton"
                  value={packSize}
                  onFocus={() => setPackMode("size")}
                  onChange={(e) => setPackSize(e.target.value.replace(/\D/g, ""))}
                  className="min-h-[44px] w-[72px] rounded-control border-[1.5px] border-neutral-200 bg-white px-2.5 text-[16px]"
                />
                pieces in a carton
              </label>
              <label className={`flex min-h-[48px] items-center gap-2.5 rounded-[12px] border-[1.5px] px-3 py-2 text-[13.5px] ${packMode === "as_is" ? "border-teal-700 bg-teal-50" : "border-neutral-200"}`}>
                <input type="radio" name="pack" checked={packMode === "as_is"} onChange={() => setPackMode("as_is")} className="h-5 w-5 accent-teal-700" />
                Sold by the carton, as in the file
              </label>
            </div>
            {packMode === "size" && (
              <p className="text-[12.5px] text-neutral-600">Stock and cost are turned into pieces. Selling prices stay as written, so check they are prices for one piece.</p>
            )}
          </section>
        )}

        {(p.alreadyHere > 0 || p.problems > 0 || p.noName > 0) && (
          <ul className="flex flex-col gap-1 rounded-[12px] bg-neutral-50 px-4 py-3 text-[13px] text-neutral-700">
            {p.alreadyHere > 0 && <li>{n(p.alreadyHere)} already in your catalogue: left as they are, never charged.</li>}
            {p.problems > 0 && <li>{n(p.problems)} with a number we cannot read or a cell like a formula: left out and listed in your report.</li>}
            {p.noName > 0 && <li>{n(p.noName)} rows with no name: left out.</li>}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-4">
        <section className={card} aria-labelledby="manifest">
          <h3 id="manifest" className="font-heading text-[16px] font-bold text-ink-heading">Import manifest</h3>
          <dl className="flex flex-col divide-y divide-neutral-100 text-[13.5px]">
            {(
              [
                ["Create products", n(create)],
                ["Skip duplicate rows", n(p.duplicates)],
                ...(held > 0 ? [["Left out, to price by hand", n(held)]] : []),
                ["Waiting for you", n(waiting + (packDone ? 0 : cartonCount))],
                ...(p.hasStock ? [["Opening stock", `${n(units)} units`]] : []),
                ["Capacity this will use", n(create)],
                ["Capacity you have", n(p.capacityLeft)],
              ] as Array<[string, string]>
            ).map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-3 py-2">
                <dt>{k}</dt>
                <dd className="num font-bold text-ink">{v}</dd>
              </div>
            ))}
          </dl>
          {p.hasStock && (
            <div className="flex flex-col gap-2">
              {p.places.length > 1 && (
                <label className="flex flex-col gap-1 text-[12.5px] font-semibold text-neutral-700">
                  Which location is this stock for?
                  <select value={place} onChange={(e) => setPlace(e.target.value)} className="min-h-[44px] rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-[16px] font-normal text-ink">
                    {p.places.map((x) => (
                      <option key={x.id} value={x.id}>{x.name}</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex flex-col gap-1 text-[12.5px] font-semibold text-neutral-700">
                When was this stock counted?
                <input type="datetime-local" value={cutoff} max={nowMax} onChange={(e) => setCutoff(e.target.value)} className="min-h-[44px] rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-[16px] font-normal text-ink" />
              </label>
              <span className="text-[12px] text-neutral-600">Recorded as opening stock at that moment. Sales and deliveries after it are recorded separately.</span>
              {!p.canStock && <span className="text-[12.5px] text-gold-700">Opening stock needs someone who manages stock. Ask the owner to approve.</span>}
            </div>
          )}
          {create > p.capacityLeft && <p className="text-[13px] text-gold-700">You need {n(create - p.capacityLeft)} more capacity before approving.</p>}
          {error && <p role="alert" className="rounded-[12px] bg-danger-tint px-3 py-2 text-[13px] text-danger-ink">{error}</p>}
          {capacityShort && <Link href={`/products/setup/${p.jobId}`} className={btn2}>Get more capacity</Link>}
          <button type="button" className={btn} disabled={busy || !ready} onClick={() => approve(false)}>
            {busy ? "Approving your import..." : `Approve and bring in ${n(create)} product${create === 1 ? "" : "s"}`}
          </button>
          {!skipMissing && unpriced > 0 && packDone && p.base + priced > 0 && (
            <button type="button" disabled={busy} onClick={() => approve(true)} className="tap min-h-[44px] text-[13px] font-bold text-teal-700 hover:text-teal-800">
              Approve without the {n(unpriced)} and price them later
            </button>
          )}
        </section>
        <section className={card} aria-labelledby="where">
          <h3 id="where" className="font-heading text-[16px] font-bold text-ink-heading">Where these products appear</h3>
          <p className="flex justify-between gap-3 text-[13px]"><span>Counter and Mobile POS</span><span className="rounded-full bg-success-tint px-2 py-0.5 text-[12px] font-bold text-success-ink">On approval</span></p>
          <p className="flex justify-between gap-3 text-[13px]"><span>Shop and Discover</span><span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[12px] font-bold text-neutral-700">When your shop is open</span></p>
          <p className="text-[12.5px] text-neutral-600">A product for the till does not need a photo or a description.</p>
        </section>
      </div>
    </div>
  );
}

export function ImportRunner({ businessId, jobId, total, done: start }: { businessId: string; jobId: string; total: number; done: number }) {
  const router = useRouter();
  const [done, setDone] = useState(start);
  const [created, setCreated] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [capacity, setCapacity] = useState(false);
  const [running, setRunning] = useState(false);
  const started = useRef(false);

  async function run() {
    setRunning(true);
    setError(null);
    setCapacity(false);
    try {
      for (let guard = 0; guard < 100; guard++) {
        const res = await fetch("/api/setup", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "import_batch", businessId, jobId }),
          signal: AbortSignal.timeout(120000),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data.error ?? "That batch did not finish. Nothing from it was kept. Pick up where it stopped.");
          setCapacity(!!data.capacity);
          return;
        }
        if (data.finished) {
          router.refresh();
          return;
        }
        setDone(data.done);
        setCreated((c) => c + (data.created ?? 0));
      }
    } catch {
      setError("The connection dropped. Nothing from the unfinished batch was kept. Pick up where it stopped.");
    } finally {
      setRunning(false);
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <section className={card} aria-live="polite">
      <h3 className="font-heading text-[18px] font-bold text-ink-heading">{error ? "The import paused" : `Bringing in your products, batch ${Math.min(done + 1, total)} of ${total}`}</h3>
      <div className="h-2.5 overflow-hidden rounded-full bg-neutral-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Import progress">
        <div className="h-full rounded-full bg-teal-brand transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-[13.5px] text-neutral-700">
        {done} of {total} batches in{created > 0 ? `, ${n(created)} products created so far` : ""}. Each batch is saved whole or not at all, so nothing is ever half in or charged twice.
      </p>
      {error ? (
        <>
          <p role="alert" className="rounded-[12px] bg-gold-100 px-3 py-2 text-[13px] text-gold-700">{error}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn} disabled={running} onClick={run}>{running ? "Picking up..." : "Pick up where it stopped"}</button>
            {capacity && <Link href="/billing/get/bulk_setup_250" className={btn2}>Get more capacity</Link>}
          </div>
        </>
      ) : (
        <p className="text-[12.5px] text-neutral-600">If you close this page, the import waits and picks up where it stopped when you open it again.</p>
      )}
    </section>
  );
}
