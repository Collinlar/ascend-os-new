"use client";

// The terms customers book under (Services spec v1.0, 10.2; 0213): how long
// they can change or cancel themselves, what happens to money paid when they
// cancel late or do not come, and a short note in your own words. Each save
// is a new version; bookings already made keep the version they were made
// under.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { secondaryAction } from "@/components/shell/Page";

export interface Terms {
  version: number;
  changeWindowHours: number;
  lateCancel: "return" | "keep" | "decide";
  noShow: "return" | "keep" | "decide";
  note: string;
}

const WINDOWS: Array<[number, string]> = [
  [0, "up to the start"],
  [2, "2 hours before"],
  [12, "12 hours before"],
  [24, "24 hours before"],
  [48, "2 days before"],
  [72, "3 days before"],
  [168, "a week before"],
];

const MONEY: Array<["return" | "keep" | "decide", string]> = [
  ["decide", "I decide each time"],
  ["return", "Give it back"],
  ["keep", "Keep the deposit"],
];

export default function BookingTerms({ businessId, terms, ready }: { businessId: string; terms: Terms; ready: boolean }) {
  const router = useRouter();
  const [hours, setHours] = useState(terms.changeWindowHours);
  const [late, setLate] = useState(terms.lateCancel);
  const [noShow, setNoShow] = useState(terms.noShow);
  const [note, setNote] = useState(terms.note);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const windows = WINDOWS.some(([h]) => h === hours) ? WINDOWS : [...WINDOWS, [hours, `${hours} hours before`] as [number, string]];
  const changed = hours !== terms.changeWindowHours || late !== terms.lateCancel || noShow !== terms.noShow || note.trim() !== terms.note.trim();

  const chips = (value: string, set: (v: "return" | "keep" | "decide") => void, label: string) => (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {MONEY.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          disabled={!ready}
          onClick={() => {
            set(v);
            setMsg(null);
          }}
          className={`tap min-h-[44px] rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold disabled:opacity-50 ${
            value === v ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700"
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/services/booking-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          ready
            ? { businessId, action: "set_terms", hours, lateCancel: late, noShow, termsNote: note }
            : { businessId, action: "set_window", hours }
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setMsg({ ok: false, text: data.error ?? "That did not save. Tap again." });
      setMsg({ ok: true, text: "Saved. New bookings follow these terms; bookings already made keep theirs." });
      router.refresh();
    } catch {
      setMsg({ ok: false, text: "We could not reach Ascend just now. Tap again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-[20px] border border-line-brand bg-white px-5 py-5">
      <span className="flex flex-col gap-1">
        <h2 className="font-sans text-base font-semibold text-ink-heading">Booking terms</h2>
        <p className="text-[13px] leading-relaxed text-neutral-700">
          Customers see these before they book. Each booking keeps the terms it was made under, so changing them here never changes a booking already made.
          {terms.version > 0 ? ` These are version ${terms.version}.` : ""}
        </p>
      </span>

      <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink">
        Customers can change or cancel themselves until
        <select
          value={hours}
          onChange={(e) => {
            setHours(Number(e.target.value));
            setMsg(null);
          }}
          className="min-h-[44px] rounded-control border border-line bg-white px-3 text-base font-normal text-ink sm:max-w-[320px] sm:text-[14px]"
        >
          {windows.map(([h, l]) => (
            <option key={h} value={h}>
              {l.charAt(0).toUpperCase() + l.slice(1)}
            </option>
          ))}
        </select>
        <span className="text-[12px] font-normal text-neutral-600">A customer who cancels from their link before this gets their money back in full. After it, they message you.</span>
      </label>

      <span className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold text-ink">If they cancel after that, their deposit</span>
        {chips(late, setLate, "Deposit when a customer cancels late")}
      </span>
      <span className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold text-ink">If they do not come, their deposit</span>
        {chips(noShow, setNoShow, "Deposit when a customer does not come")}
        <span className="text-[12px] text-neutral-600">If you call a booking off yourself, the customer&apos;s money always goes back to them.</span>
      </span>

      <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink">
        Anything else customers should know
        <textarea
          value={note}
          disabled={!ready}
          onChange={(e) => {
            setNote(e.target.value.slice(0, 600));
            setMsg(null);
          }}
          rows={3}
          placeholder="For example: arrive 10 minutes early. Bring your own hair extensions."
          className="rounded-control border border-line bg-white px-3 py-2.5 text-base font-normal text-ink placeholder:text-neutral-500 disabled:opacity-50 sm:text-[14px]"
        />
        <span className="text-[12px] font-normal text-neutral-600">{note.length}/600. Keep it to what a customer must know before booking.</span>
      </label>

      <span className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !changed} onClick={save} className={`${secondaryAction} min-h-[44px] disabled:opacity-50`}>
          {busy ? "Saving..." : "Save my booking terms"}
        </button>
        {!ready && <span className="text-[12.5px] text-neutral-600">Deposit rules and the note switch on after this week&apos;s update.</span>}
      </span>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`text-[13px] ${msg.ok ? "text-success-ink" : "text-danger-ink"}`}>
          {msg.text}
        </p>
      )}
    </section>
  );
}
