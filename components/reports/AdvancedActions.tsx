"use client";

// Advanced reports (round 8, R2): making a report that is already paid for,
// the free "do not reorder" action, and printing a report to PDF.

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    const r = await fetch("/api/reports/advanced", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: controller.signal });
    clearTimeout(timer);
    return { ok: r.ok, data: await r.json().catch(() => ({})) };
  } catch {
    return { ok: false, data: { error: "We could not reach Ascend just now. Check your connection and tap again." } };
  }
}

const primary =
  "tap inline-flex min-h-[48px] w-full items-center justify-center rounded-control bg-teal-700 px-5 text-[14.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";

export function MakeReport({ businessId, report, placeId, label }: { businessId: string; report: string; placeId: string | null; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        className={primary}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await post({ action: "make", businessId, report, placeId });
          if (r.ok && typeof r.data.id === "string") {
            router.push(`/reports/advanced/view/${r.data.id}`);
            return;
          }
          setBusy(false);
          setError((r.data.error as string) ?? "That did not go through. Tap again.");
        }}
      >
        {busy ? "Reading your sales and stock records..." : label}
      </button>
      {error && (
        <p role="alert" className="text-[13px] text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}

export interface ReviewRow {
  itemId: string;
  name: string;
  onHand: string;
  lastSold: string;
  sold90: string;
  atCost: string;
  action: string;
  /** Only stop and price rows are offered for do not reorder. */
  offer: boolean;
  marked: boolean;
}

export function SlowStockList({ businessId, runId, rows, canMark }: { businessId: string; runId: string; rows: ReviewRow[]; canMark: boolean }) {
  const router = useRouter();
  const offered = useMemo(() => rows.filter((r) => r.offer && !r.marked).map((r) => r.itemId), [rows]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const shown = all ? rows : rows.slice(0, 25);

  async function mark(ids: string[], value: boolean) {
    setBusy(true);
    setNote(null);
    const r = await post({ action: "do_not_reorder", businessId, runId, itemIds: ids, value });
    setBusy(false);
    if (!r.ok) return setNote({ ok: false, text: (r.data.error as string) ?? "That did not save. Tap again." });
    const n = Number(r.data.changed ?? 0);
    setPicked(new Set());
    setNote({
      ok: true,
      text: value
        ? `${n} product${n === 1 ? "" : "s"} will not be suggested for reorder. You can still sell and restock them by hand.`
        : "It will be suggested for reorder again when it runs low.",
    });
    router.refresh();
  }

  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="hidden grid-cols-[28px_minmax(0,2.2fr)_repeat(4,minmax(0,1fr))_minmax(0,1.6fr)] gap-3 border-b border-neutral-100 pb-2 text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500 lg:grid">
        <span />
        <span>Product</span>
        <span className="text-right">In stock</span>
        <span>Last sold</span>
        <span className="text-right">Sold, 90 days</span>
        <span className="text-right">At cost</span>
        <span>What to check</span>
      </div>
      <ul className="flex flex-col divide-y divide-neutral-100">
        {shown.map((r) => {
          const can = canMark && r.offer && !r.marked;
          return (
            <li key={r.itemId} className="grid grid-cols-[28px_minmax(0,1fr)] gap-x-3 gap-y-1 py-2.5 lg:grid-cols-[28px_minmax(0,2.2fr)_repeat(4,minmax(0,1fr))_minmax(0,1.6fr)] lg:items-center">
              <span className="row-span-3 flex items-start pt-0.5 lg:row-span-1 lg:items-center lg:pt-0">
                {can ? (
                  <label className="tap -m-2.5 flex h-11 w-11 cursor-pointer items-center justify-center">
                    <input type="checkbox" className="h-[18px] w-[18px] accent-teal-700" checked={picked.has(r.itemId)} onChange={() => toggle(r.itemId)} aria-label={`Do not reorder ${r.name}`} />
                  </label>
                ) : null}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-semibold text-ink">{r.name}</span>
                {r.marked && (
                  <span className="mt-0.5 inline-flex items-center gap-2 text-[12.5px] text-neutral-600">
                    Marked do not reorder
                    {canMark && (
                      <button type="button" disabled={busy} onClick={() => mark([r.itemId], false)} className="tap inline-flex min-h-[44px] items-center font-semibold text-teal-700 hover:text-teal-800 lg:min-h-0">
                        Reorder it again
                      </button>
                    )}
                  </span>
                )}
              </span>
              <span className="col-start-2 flex flex-wrap gap-x-3 text-[12.5px] text-neutral-600 lg:contents lg:text-[13.5px] lg:text-ink">
                <span className="lg:text-right"><span className="lg:hidden">In stock </span><span className="num">{r.onHand}</span></span>
                <span>{r.lastSold.startsWith("No sale") ? null : <span className="lg:hidden">Last sold </span>}{r.lastSold}</span>
                <span className="lg:text-right"><span className="lg:hidden">Sold in 90 days </span><span className="num">{r.sold90}</span></span>
                <span className="lg:text-right">{r.atCost === "No cost" ? null : <span className="lg:hidden">At cost </span>}<span className="num">{r.atCost}</span></span>
              </span>
              <span className={`col-start-2 text-[13px] font-semibold lg:col-start-auto ${r.action === "Check expiry dates first" ? "text-gold-700" : r.action.startsWith("Was out") ? "text-neutral-600" : "text-teal-800"}`}>{r.action}</span>
            </li>
          );
        })}
      </ul>
      {rows.length > 25 && !all && (
        <button type="button" onClick={() => setAll(true)} className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
          Show all {rows.length} products
        </button>
      )}
      {canMark && offered.length > 0 && (
        <div className="flex flex-col gap-2 rounded-[14px] bg-teal-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13.5px] text-ink">
            {picked.size === 0
              ? `Tick the products you will stop buying. ${offered.length} are marked Stop reordering or Review price.`
              : `${picked.size} ticked. They stay on sale; Ascend stops suggesting them when stock runs low.`}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            {picked.size === 0 ? (
              <button type="button" onClick={() => setPicked(new Set(offered))} className="tap inline-flex min-h-[44px] items-center justify-center rounded-control border-[1.5px] border-teal-700 bg-white px-4 text-[13.5px] font-bold text-teal-700">
                Tick all {offered.length}
              </button>
            ) : (
              <button type="button" disabled={busy} onClick={() => mark(Array.from(picked), true)} className="tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60">
                {busy ? "Saving..." : `Mark ${picked.size} as do not reorder`}
              </button>
            )}
          </div>
        </div>
      )}
      {note && (
        <p role={note.ok ? "status" : "alert"} className={`text-[13px] ${note.ok ? "text-success-ink" : "text-danger-ink"}`}>
          {note.text}
        </p>
      )}
    </div>
  );
}

export function PrintReport() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="tap inline-flex min-h-[44px] items-center gap-2 rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand print:hidden"
    >
      Save as PDF
    </button>
  );
}

const HIDE_KEY = "ascend.reports.invite.hiddenUntil";

/** The Basic tab's one calm invitation (design screen 71), with "Keep using
 *  basic reports" putting it away for 30 days on this device. */
export function ReportsInvite({ href, detail }: { href: string; detail: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const until = Number(window.localStorage.getItem(HIDE_KEY) ?? 0);
    setShow(!until || until < Date.now());
  }, []);
  if (!show) return null;
  return (
    <section aria-label="Advanced reports" className="flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-[18px] sm:flex-row sm:items-center sm:justify-between">
      <p className="text-[14px] leading-relaxed text-ink">
        <strong className="font-heading text-[15px] font-bold text-ink-heading">Know what to restock, what to stop buying and where your money is tied up. </strong>
        {detail}
      </p>
      <div className="flex flex-none flex-col gap-2 sm:flex-row">
        <a href={href} className="tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800">
          Explore Sales &amp; Stock Intelligence
        </a>
        <button
          type="button"
          onClick={() => {
            window.localStorage.setItem(HIDE_KEY, String(Date.now() + 30 * 864e5));
            setShow(false);
          }}
          className="tap inline-flex min-h-[44px] items-center justify-center rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700"
        >
          Keep using basic reports
        </button>
      </div>
    </section>
  );
}
