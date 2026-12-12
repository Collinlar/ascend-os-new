"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { primaryAction, secondaryAction } from "@/components/shell/Page";

// Three Shop settings that each save on their own, because each changes what
// customers can do the moment it is saved (Shop spec v1.0, 5.3, 7, 9.1;
// migration 0209): the Shop address, pausing orders, and the opt-in rule for
// requests nobody answered.

async function post(url: string, body: Record<string, unknown>): Promise<{ ok: boolean; data: Record<string, unknown> | null }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { ok: res.ok, data: await res.json().catch(() => null) };
  } catch {
    return { ok: false, data: { error: "We could not reach Ascend just now. Check your connection and tap again." } };
  }
}

const errorOf = (d: Record<string, unknown> | null) => (typeof d?.error === "string" ? d.error : "That did not go through. Tap again.");

export function AddressEditor({ businessId, slug, origin, canChange }: { businessId: string; slug: string | null; origin: string; canChange: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(slug ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const clean = value.trim().toLowerCase();

  async function change() {
    setBusy(true);
    setError(null);
    const { ok, data } = await post("/api/shop/address", { businessId, slug: clean });
    setBusy(false);
    if (!ok) return setError(errorOf(data));
    setEditing(false);
    setDone(data?.unchanged ? "That is already your address." : `Your Shop is now at ${origin.replace(/^https?:\/\//, "")}/s/${data?.slug}. The old address sends people here.`);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13.5px] font-semibold text-ink">Your Shop address</span>
      {!editing ? (
        <>
          <span className="num break-all rounded-control bg-light-grey px-3 py-2 text-[13.5px] text-ink">
            {slug ? `${origin.replace(/^https?:\/\//, "")}/s/${slug}` : "Being prepared"}
          </span>
          {done && <p role="status" className="text-[13px] text-neutral-700">{done}</p>}
          {canChange && slug && (
            <span>
              <button type="button" onClick={() => setEditing(true)} className="tap min-h-[44px] text-[13.5px] font-bold text-teal-800 underline underline-offset-4">
                Change my address
              </button>
            </span>
          )}
        </>
      ) : (
        <>
          <span className="flex min-h-[44px] items-center overflow-hidden rounded-control border border-neutral-300 focus-within:border-teal">
            <span className="num flex-none bg-light-grey px-2.5 py-3 text-[13px] text-neutral-700">/s/</span>
            <input
              value={value}
              onChange={(e) => setValue(e.target.value.replace(/\s+/g, "-"))}
              maxLength={40}
              aria-label="New Shop address"
              placeholder="What should your link say? Like ama-fabrics"
              className="num min-w-0 flex-1 px-2.5 text-[16px] text-ink focus:outline-none"
            />
          </span>
          <p className="text-[12.5px] leading-relaxed text-neutral-600">
            Small letters, numbers and single dashes. Links and QR codes you already shared keep working: the old address sends people to the new one. Download your QR code again afterwards so new prints show the new address.
          </p>
          {error && <p role="alert" className="text-[13px] font-semibold text-error-dark">{error}</p>}
          <span className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || clean.length < 3} onClick={change} className={primaryAction}>
              {busy ? "Moving your Shop" : "Use this address"}
            </button>
            <button type="button" disabled={busy} onClick={() => { setEditing(false); setValue(slug ?? ""); setError(null); }} className="tap min-h-[44px] px-2 text-[13.5px] font-semibold text-neutral-700">
              Keep my current address
            </button>
          </span>
        </>
      )}
      {!canChange && <p className="text-[12.5px] text-neutral-600">Only the owner or a manager can change the address.</p>}
    </div>
  );
}

export function PauseControl({ businessId, paused: initialPaused, note: initialNote }: { businessId: string; paused: boolean; note: string | null }) {
  const router = useRouter();
  const [paused, setPaused] = useState(initialPaused);
  const [note, setNote] = useState(initialNote ?? "");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function set(next: boolean) {
    setBusy(true);
    setError(null);
    const { ok, data } = await post("/api/shop/settings", { businessId, paused: next, pausedNote: note });
    setBusy(false);
    if (!ok) return setError(errorOf(data));
    setPaused(next);
    setAsking(false);
    router.refresh();
  }

  return (
    <div className={`flex flex-col gap-2 rounded-[14px] border px-3.5 py-3 ${paused ? "border-gold bg-gold-light" : "border-neutral-200"}`}>
      <span className="text-[14px] font-bold text-ink">{paused ? "Your Shop is paused" : "Taking orders"}</span>
      <p className="text-[13px] leading-relaxed text-neutral-700">
        {paused
          ? "Customers can still look at your products but cannot place orders. Orders you already have are not touched."
          : "Pausing keeps your Shop and link up but stops new orders, for a holiday, a stock count or a busy week. Orders you already have are not touched."}
      </p>
      {(asking || paused) && (
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-semibold text-ink">What customers see</span>
          <input
            value={note}
            maxLength={160}
            onChange={(e) => setNote(e.target.value)}
            placeholder="When are you back? Like: Back on Monday 5 January"
            className="min-h-[44px] rounded-control border border-neutral-300 bg-white px-3 text-[16px] text-ink"
          />
        </label>
      )}
      {error && <p role="alert" className="text-[13px] font-semibold text-error-dark">{error}</p>}
      <span className="flex flex-wrap gap-2">
        {paused ? (
          <>
            <button type="button" disabled={busy} onClick={() => set(false)} className={primaryAction}>
              {busy ? "Opening your Shop" : "Start taking orders again"}
            </button>
            {note.trim() !== (initialNote ?? "") && (
              <button type="button" disabled={busy} onClick={() => set(true)} className={secondaryAction}>
                Save the message
              </button>
            )}
          </>
        ) : asking ? (
          <>
            <button type="button" disabled={busy} onClick={() => set(true)} className={primaryAction}>
              {busy ? "Pausing your Shop" : "Pause new orders"}
            </button>
            <button type="button" disabled={busy} onClick={() => setAsking(false)} className="tap min-h-[44px] px-2 text-[13.5px] font-semibold text-neutral-700">
              Keep taking orders
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setAsking(true)} className={secondaryAction}>
            Pause my Shop
          </button>
        )}
      </span>
    </div>
  );
}

const DAY_CHOICES = [3, 5, 7, 14] as const;

export function UnansweredRule({ businessId, days: initialDays, from }: { businessId: string; days: number | null; from: string | null }) {
  const router = useRouter();
  const [days, setDays] = useState<number | null>(initialDays);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const since = from ? new Date(from).toLocaleDateString("en-GH", { day: "numeric", month: "long", year: "numeric" }) : null;

  async function save(next: number | null) {
    setBusy(true);
    setError(null);
    const { ok, data } = await post("/api/shop/settings", { businessId, unansweredDays: next });
    setBusy(false);
    if (!ok) return setError(errorOf(data));
    setDays(next);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2 rounded-[14px] border border-neutral-200 px-3.5 py-3">
      <span className="text-[14px] font-bold text-ink">Requests nobody answered</span>
      <p className="text-[13px] leading-relaxed text-neutral-700">
        Off unless you turn it on. When on, Ascend cancels an order still waiting for your answer after the days you pick, releases any stock it held, and records why. It never touches an order with money recorded on it, and never one placed before you turned it on.
      </p>
      <div role="radiogroup" aria-label="Cancel unanswered requests after" className="flex flex-wrap gap-1.5">
        <button type="button" role="radio" aria-checked={days === null} disabled={busy} onClick={() => days !== null && save(null)} className={`tap min-h-[44px] rounded-chip border px-3.5 text-[13px] font-semibold ${days === null ? "border-ink bg-light-grey text-ink" : "border-neutral-200 text-neutral-700"}`}>
          Off, I answer every one
        </button>
        {DAY_CHOICES.map((d) => (
          <button key={d} type="button" role="radio" aria-checked={days === d} disabled={busy} onClick={() => days !== d && save(d)} className={`tap min-h-[44px] rounded-chip border px-3.5 text-[13px] font-semibold ${days === d ? "border-ink bg-light-grey text-ink" : "border-neutral-200 text-neutral-700"}`}>
            After {d} days
          </button>
        ))}
      </div>
      {days !== null && since && <p className="text-[12.5px] text-neutral-600">Covers orders placed from {since}.</p>}
      {error && <p role="alert" className="text-[13px] font-semibold text-error-dark">{error}</p>}
    </div>
  );
}
