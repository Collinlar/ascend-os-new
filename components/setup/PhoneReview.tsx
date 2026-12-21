"use client";

import Link from "next/link";
// Bulk Setup review on the phone (round 8, Products and Setup phone,
// screens 31 and 32). Products without a price come one at a time: the
// owner types the price or skips it. Each price is saved as it is set, so
// the job carries on from the same place on a computer. What is easier on a
// big screen (duplicates with different prices, cartons, stock for several
// places) is handed over with "Finish on a computer"; a simple file is
// approved right here. Every step still works on the phone in the full
// review.

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { readNumber } from "@/lib/catalogue/import";
import type { Decisions } from "@/lib/setup/review";
import { ReviewForm, saveDraft, type ReviewProps } from "./BulkReview";

const btn = "tap inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-control bg-teal-700 px-5 text-[15px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const btn2 = "tap inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[14.5px] font-bold text-teal-700 hover:border-teal-brand disabled:opacity-60";
const n = (v: number) => v.toLocaleString("en-GB", { maximumFractionDigits: 3 });
const money = (v: number | null) => (v === null ? "Not in the file" : `GHS ${v.toLocaleString("en-GB", { maximumFractionDigits: 2 })}`);
const okPrice = (v: string | undefined) => {
  if (v === undefined || v.trim() === "") return false;
  const x = readNumber(v);
  return x !== null && !Number.isNaN(x) && x > 0;
};

function localNowIso(): string {
  return new Date().toISOString();
}

export interface PhoneExtra {
  reference: string;
  fileName: string;
  placesWithStock: number;
}

/** The review: one at a time on a phone, the full review on a computer. */
export function ReviewScreen(p: ReviewProps & PhoneExtra) {
  const [mode, setMode] = useState<"full" | "cards" | null>(null);
  // Prices set on the phone go with the owner into the full review.
  const [latest, setLatest] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    setMode(window.matchMedia("(max-width: 767px)").matches ? "cards" : "full");
  }, []);
  if (mode === null || mode === "full") {
    const initial = latest && p.initial ? { ...p.initial, prices: latest } : latest ? { prices: latest, keep: {}, pack: { mode: null, size: null }, skipMissing: false, cutoff: null } : p.initial;
    return <ReviewForm key={mode ?? "first"} {...p} initial={initial as Decisions | undefined} />;
  }
  return (
    <PhoneReview
      {...p}
      onFull={(prices) => {
        setLatest(prices);
        setMode("full");
      }}
    />
  );
}

function PhoneReview(p: ReviewProps & PhoneExtra & { onFull: (prices: Record<string, string>) => void }) {
  const router = useRouter();
  const [prices, setPrices] = useState<Record<string, string>>(p.initial?.prices ?? {});
  const [skipped, setSkipped] = useState<Set<number>>(new Set());
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const todo = useMemo(() => p.missing.filter((m) => !okPrice(prices[String(m.line)]) && !skipped.has(m.line)), [p.missing, prices, skipped]);
  const current = todo[0] ?? null;
  const pricedHere = p.missing.filter((m) => okPrice(prices[String(m.line)])).length;
  const unpriced = p.missingTotal - pricedHere;
  const create = p.base + pricedHere;
  const typed = value.trim() === "" ? null : readNumber(value);
  const bad = value.trim() !== "" && (typed === null || Number.isNaN(typed) || typed <= 0);

  // What is easier on a big screen.
  const bigScreen: string[] = [];
  if (p.groups.length > 0) bigScreen.push(`${n(p.groups.length)} duplicate${p.groups.length === 1 ? "" : "s"} with different prices`);
  if (p.cartonCount > 0) bigScreen.push(`${n(p.cartonCount)} carton${p.cartonCount === 1 ? "" : "s"} that need a pack size`);
  if (p.hasStock && p.placesWithStock > 1) bigScreen.push(`stock for ${n(p.placesWithStock)} places`);
  if (p.missingTotal > p.missing.length) bigScreen.push(`${n(p.missingTotal - p.missing.length)} more prices`);

  function decisions(next: Record<string, string>, skip = false): Decisions {
    return { prices: next, keep: p.initial?.keep ?? {}, pack: p.initial?.pack ?? { mode: null, size: null }, skipMissing: skip, cutoff: null };
  }

  async function accept() {
    if (!current) return;
    if (typed === null || bad) return setError("Type the price you sell it for, like 45 or 12.50.");
    const next = { ...prices, [String(current.line)]: value.trim() };
    setPrices(next);
    setValue("");
    setError(null);
    const ok = await saveDraft(p.businessId, p.jobId, decisions(next));
    setNote(ok ? null : "Saved on this phone. We could not reach Ascend to keep it for the computer, so we will try again with the next one.");
  }

  function skip() {
    if (!current) return;
    setSkipped((s) => new Set(s).add(current.line));
    setValue("");
    setError(null);
  }

  async function approve(leaveOut: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/setup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "approve", businessId: p.businessId, jobId: p.jobId, decisions: { ...decisions(prices, leaveOut), cutoff: localNowIso() }, locationId: p.placeId }),
        signal: AbortSignal.timeout(60000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? "That did not go through. Tap again.");
      router.push(`/products/setup/${p.jobId}`);
      router.refresh();
    } catch {
      setError("We could not reach Ascend just now. Nothing was approved. Tap again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  async function sendLink() {
    const url = `${window.location.origin}/products/setup/${p.jobId}/review`;
    const text = `Ascend Bulk Setup ${p.reference}: carry on reviewing on a computer. ${url}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `Bulk Setup ${p.reference}`, text, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setNote("Link copied. Paste it into WhatsApp to yourself, then open it on the computer.");
    } catch {
      setNote(`Open ${url} on the computer.`);
    }
  }

  // One product at a time.
  if (current) {
    const position = p.missing.length - todo.length + 1;
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-heading text-[17px] font-bold text-ink-heading">Review products</h3>
          <span className="rounded-full bg-gold-100 px-2.5 py-0.5 text-[12.5px] font-bold text-gold-700">{n(todo.length)} left</span>
        </div>
        <section className="flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-4 py-4" aria-label={`Product ${position} of ${p.missing.length}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
            <span className="text-neutral-600">Row {n(current.line)}{current.sku ? ` · SKU ${current.sku}` : ""}</span>
            <span className="rounded-full bg-danger-tint px-2 py-0.5 font-bold text-danger-ink">No selling price</span>
          </div>
          <h4 className="font-heading text-[19px] font-bold leading-snug text-ink-heading">{current.name}</h4>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[13.5px]">
            {(
              [
                ["Category", current.category || "None"],
                ["Barcode", current.barcode || "None"],
                ["Cost", money(current.cost)],
                ...(p.hasStock ? [["Opening stock", current.stock === null ? "None" : n(current.stock)]] : []),
              ] as Array<[string, string]>
            ).map(([k, v]) => (
              <div key={k} className="flex min-w-0 flex-col">
                <dt className="text-[12px] font-semibold text-neutral-500">{k}</dt>
                <dd className="num truncate text-ink">{v}</dd>
              </div>
            ))}
          </dl>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13.5px] font-semibold text-ink">Selling price (GHS)</span>
            <input
              key={current.line}
              autoFocus
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void accept();
              }}
              placeholder="Like: 45.00"
              aria-invalid={bad}
              className={`min-h-[52px] rounded-control border-[1.5px] bg-white px-3 text-[18px] text-ink placeholder:text-neutral-500 focus:outline-none ${bad ? "border-danger" : "border-neutral-200 focus:border-teal-700"}`}
            />
          </label>
          <p className="text-[12.5px] text-neutral-600">Ascend never guesses a price. You can skip this one and price it later.</p>
          {error && <p role="alert" className="rounded-[12px] bg-danger-tint px-3 py-2 text-[13px] text-danger-ink">{error}</p>}
          <div className="grid grid-cols-[1fr_2fr] gap-2">
            <button type="button" className={btn2} onClick={skip}>
              Skip
            </button>
            <button type="button" className={btn} onClick={() => void accept()}>
              Save price, next
            </button>
          </div>
        </section>
        {note && <p className="rounded-[12px] bg-neutral-50 px-3 py-2 text-[12.5px] text-neutral-700">{note}</p>}
        <button type="button" onClick={() => p.onFull(prices)} className="tap min-h-[44px] self-start text-[13.5px] font-bold text-teal-700">
          See the full review
        </button>
      </div>
    );
  }

  // Done with the prices: hand over to a computer, or approve here.
  if (bigScreen.length > 0) {
    return (
      <div className="flex flex-col gap-3">
        <section className="flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-4 py-4">
          <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Finish on a computer</span>
          <h3 className="font-heading text-[19px] font-bold leading-snug text-ink-heading">
            {bigScreen.join(", ").replace(/^./, (c) => c.toUpperCase())} {bigScreen.length === 1 && !bigScreen[0].startsWith("stock") ? "is" : "are"} easier on a big screen.
          </h3>
          <p className="text-[13.5px] text-neutral-700">
            Your job {p.reference} is saved. Open Ascend on a computer and carry on where you stopped. Nothing is charged twice.
          </p>
          <dl className="flex flex-col divide-y divide-neutral-100 text-[13.5px]">
            {(
              [
                ["Prices set on this phone", n(pricedHere)],
                ["Left for the computer", bigScreen.join(", ")],
                ["Capacity", p.capacityLeft >= create ? `Paid, not used yet: ${n(p.capacityLeft)}` : p.capacityLeft > 0 ? `${n(p.capacityLeft)} paid, ${n(create - p.capacityLeft)} more needed` : "Not bought yet. The count stays free."],
              ] as Array<[string, string]>
            ).map(([k, v]) => (
              <div key={k} className="flex flex-col gap-0.5 py-2">
                <dt className="text-[12px] font-semibold text-neutral-500">{k}</dt>
                <dd className="text-ink">{v}</dd>
              </div>
            ))}
          </dl>
          <button type="button" className={btn} onClick={() => void sendLink()}>
            Send me the link
          </button>
          <button type="button" className={btn2} onClick={() => p.onFull(prices)}>
            Keep going on this phone
          </button>
          <p className="text-[12.5px] text-neutral-600">Every step works on the phone, just slower.</p>
        </section>
        {note && <p className="rounded-[12px] bg-neutral-50 px-3 py-2 text-[12.5px] text-neutral-700">{note}</p>}
      </div>
    );
  }

  const short = create > p.capacityLeft;
  return (
    <div className="flex flex-col gap-3">
      <section className="flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-4 py-4">
        <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Ready to approve</span>
        <h3 className="font-heading text-[19px] font-bold leading-snug text-ink-heading">
          {n(create)} product{create === 1 ? "" : "s"} ready to come in{unpriced > 0 ? `, ${n(unpriced)} still without a price` : ""}.
        </h3>
        <dl className="flex flex-col divide-y divide-neutral-100 text-[13.5px]">
          {(
            [
              ["Create products", n(create)],
              ["Duplicate rows skipped, never charged", n(p.duplicates)],
              ...(p.hasStock ? [["Opening stock", "Counted as of now, at your place"]] : []),
              ["Capacity this uses", `${n(create)} of ${n(p.capacityLeft)}`],
            ] as Array<[string, string]>
          ).map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-3 py-2">
              <dt>{k}</dt>
              <dd className="num text-right font-bold text-ink">{v}</dd>
            </div>
          ))}
        </dl>
        {short && <p className="text-[13px] text-gold-700">You need {n(create - p.capacityLeft)} more capacity before approving.</p>}
        {error && <p role="alert" className="rounded-[12px] bg-danger-tint px-3 py-2 text-[13px] text-danger-ink">{error}</p>}
        {short ? (
          <Link href={`/products/setup/${p.jobId}`} className={btn}>
            Get more capacity
          </Link>
        ) : unpriced === 0 ? (
          <button type="button" className={btn} disabled={busy || create === 0} onClick={() => void approve(false)}>
            {busy ? "Approving your import..." : `Approve and bring in ${n(create)}`}
          </button>
        ) : (
          <button type="button" className={btn} disabled={busy || create === 0} onClick={() => void approve(true)}>
            {busy ? "Approving your import..." : `Approve without the ${n(unpriced)} and price them later`}
          </button>
        )}
        {unpriced > 0 && (
          <button type="button" className={btn2} onClick={() => setSkipped(new Set())}>
            Price the {n(unpriced)} I skipped
          </button>
        )}
      </section>
      <button type="button" onClick={() => p.onFull(prices)} className="tap min-h-[44px] self-start text-[13.5px] font-bold text-teal-700">
        See the full review
      </button>
    </div>
  );
}
