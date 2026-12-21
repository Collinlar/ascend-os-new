"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";

export interface DaySchedule {
  dayOfWeek: number;
  closed: boolean;
  startTime: string;
  endTime: string;
}

export interface TimeOffRow {
  id: string;
  startsAt: string;
  endsAt: string;
  reason: string | null;
  /** Leave asked for through Office; removed there, not here. */
  fromLeave?: boolean;
  /** Asked for and not yet decided: flagged, not absence (0213). */
  pending?: boolean;
}

interface Clash {
  bookingId: string;
  scheduledStart: string;
  customerName: string;
}

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export default function AvailabilityEditor({
  businessId,
  initialDays,
  initialTimeOff,
  membershipId,
  whose = null,
}: {
  /** Someone else's week, opened by a manager; omit for your own. */
  membershipId?: string;
  /** Their first name, for the headings. */
  whose?: string | null;
  businessId: string;
  initialDays: DaySchedule[];
  initialTimeOff: TimeOffRow[];
}) {
  const router = useRouter();
  const [days, setDays] = useState(initialDays);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Time off
  const [offStart, setOffStart] = useState("");
  const [offEnd, setOffEnd] = useState("");
  const [offReason, setOffReason] = useState("");
  // Part of a day (spec 6.6): a morning at the bank, an afternoon off.
  const [partDay, setPartDay] = useState(false);
  const [offFrom, setOffFrom] = useState("12:00");
  const [offTo, setOffTo] = useState("15:00");
  const [clashes, setClashes] = useState<Clash[] | null>(null);

  function updateDay(dow: number, patch: Partial<DaySchedule>) {
    setDays((prev) => prev.map((d) => (d.dayOfWeek === dow ? { ...d, ...patch } : d)));
    setSaved(false);
  }

  async function saveHours() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/services/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          ...(membershipId ? { membershipId } : {}),
          days: days.map((d) => ({
            dayOfWeek: d.dayOfWeek,
            closed: d.closed,
            startTime: d.startTime,
            endTime: d.endTime,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "We could not save your hours. Tap again.");
        return;
      }
      setSaved(true);
      router.refresh();
    } catch {
      setError("We could not reach the network just now. Tap again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  async function blockTime() {
    const lastDay = partDay ? offStart : offEnd;
    if (!offStart || !lastDay) {
      setError(partDay ? "Pick the day to block." : "Pick the first and last day to block.");
      return;
    }
    if (partDay && offTo <= offFrom) {
      setError("The end time is before the start time. Check the two times.");
      return;
    }
    if (!partDay && lastDay < offStart) {
      setError("The last day is before the first day. Check the two dates.");
      return;
    }
    setBusy(true);
    setError(null);
    setClashes(null);
    try {
      const res = await fetch("/api/services/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          ...(membershipId ? { membershipId } : {}),
          timeOff: {
            // Accra keeps UTC all year, so the day written is the day meant.
            startsAt: `${offStart}T${partDay ? offFrom : "00:00"}:00Z`,
            endsAt: partDay ? `${offStart}T${offTo}:00Z` : `${lastDay}T23:59:59Z`,
            reason: offReason || undefined,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "We could not block that time. Tap again.");
        return;
      }
      setClashes(data.clashes ?? []);
      setOffStart("");
      setOffEnd("");
      setOffReason("");
      router.refresh();
    } catch {
      setError("We could not reach the network just now. Tap again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  async function removeTimeOff(id: string) {
    setBusy(true);
    try {
      await fetch("/api/services/availability", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timeOffId: id }),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const openCount = days.filter((d) => !d.closed).length;

  return (
    <div className="space-y-8">
      {error && (
        <p className="rounded-panel bg-gold-light px-4 py-3 text-sm font-semibold text-gold-ink">
          {error}
        </p>
      )}

      <section className="rounded-[18px] border border-line-soft bg-white p-6 shadow-lift">
        <h2 className="text-lg font-extrabold tracking-[-0.02em] text-ink">
          {whose ? `${whose}'s normal week` : "Your normal week"}
        </h2>
        <p className="mt-1 text-sm font-medium text-slate-grey">
          {openCount === 0
            ? "You are closed every day, so nobody can book you."
            : `Open ${openCount} day${openCount === 1 ? "" : "s"} a week.`}
        </p>

        <div className="mt-4 space-y-2">
          {days.map((day) => (
            <div
              key={day.dayOfWeek}
              className="flex flex-wrap items-center gap-3 border-b border-line-soft py-2.5 last:border-0"
            >
              <button
                onClick={() => updateDay(day.dayOfWeek, { closed: !day.closed })}
                className={`tap w-28 shrink-0 px-1 text-left text-[15px] font-bold ${
                  day.closed ? "text-slate-grey" : "text-ink"
                }`}
              >
                {DAY_NAMES[day.dayOfWeek]}
              </button>

              {day.closed ? (
                <button
                  onClick={() => updateDay(day.dayOfWeek, { closed: false })}
                  className="tap rounded-chip px-3 text-[13px] font-bold text-teal-dark hover:bg-teal-light"
                >
                  Closed, tap to open
                </button>
              ) : (
                <div className="flex flex-1 items-center gap-2">
                  <input
                    type="time"
                    value={day.startTime}
                    onChange={(e) => updateDay(day.dayOfWeek, { startTime: e.target.value })}
                    className="num rounded-control border border-line-strong bg-surface px-3 text-sm font-semibold text-ink focus:border-teal focus:outline-none"
                    aria-label={`${DAY_NAMES[day.dayOfWeek]} opening time`}
                  />
                  <span className="text-sm font-medium text-slate-grey">to</span>
                  <input
                    type="time"
                    value={day.endTime}
                    onChange={(e) => updateDay(day.dayOfWeek, { endTime: e.target.value })}
                    className="num rounded-control border border-line-strong bg-surface px-3 text-sm font-semibold text-ink focus:border-teal focus:outline-none"
                    aria-label={`${DAY_NAMES[day.dayOfWeek]} closing time`}
                  />
                  <button
                    onClick={() => updateDay(day.dayOfWeek, { closed: true })}
                    className="tap ml-auto rounded-chip px-3 text-[13px] font-bold text-ink-muted hover:bg-light-grey"
                  >
                    Close
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        <button
          onClick={saveHours}
          disabled={busy}
          className="tap mt-5 flex items-center justify-center rounded-control bg-teal px-4 text-[13.5px] font-bold text-white hover:bg-teal-hover disabled:opacity-60 sm:w-auto"
        >
          {busy ? "Saving..." : saved ? "Saved" : whose ? `Save ${whose}'s hours` : "Save my hours"}
        </button>
      </section>

      <section className="rounded-[18px] border border-line-soft bg-white p-6 shadow-lift">
        <h2 className="text-lg font-extrabold tracking-[-0.02em] text-ink">
          Block time
        </h2>
        <p className="mt-1 text-sm font-medium text-slate-grey">
          Customers cannot book blocked time. Bookings already in it stay as
          they are, and we show you each one so you can decide.
        </p>

        <div className="mt-4 flex gap-1.5" role="radiogroup" aria-label="How much time to block">
          {[
            [false, "Whole days"],
            [true, "Part of a day"],
          ].map(([v, label]) => (
            <button
              key={String(v)}
              type="button"
              role="radio"
              aria-checked={partDay === v}
              onClick={() => setPartDay(v as boolean)}
              className={`tap min-h-[44px] rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
                partDay === v ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700"
              }`}
            >
              {label as string}
            </button>
          ))}
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
            {partDay ? "Day" : "From"}
            <input
              type="date"
              value={offStart}
              onChange={(e) => setOffStart(e.target.value)}
              className="min-h-[44px] rounded-control border border-line-strong bg-surface px-3 text-base font-semibold text-ink focus:border-teal focus:outline-none"
            />
          </label>
          {partDay ? (
            <span className="flex items-end gap-2">
              <label className="flex flex-1 flex-col gap-1 text-xs font-semibold text-neutral-600">
                Starts
                <input type="time" value={offFrom} onChange={(e) => setOffFrom(e.target.value)} className="num min-h-[44px] rounded-control border border-line-strong bg-surface px-3 text-base font-semibold text-ink focus:border-teal focus:outline-none" />
              </label>
              <label className="flex flex-1 flex-col gap-1 text-xs font-semibold text-neutral-600">
                Ends
                <input type="time" value={offTo} onChange={(e) => setOffTo(e.target.value)} className="num min-h-[44px] rounded-control border border-line-strong bg-surface px-3 text-base font-semibold text-ink focus:border-teal focus:outline-none" />
              </label>
            </span>
          ) : (
            <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
              To (last day blocked)
              <input
                type="date"
                value={offEnd}
                min={offStart || undefined}
                onChange={(e) => setOffEnd(e.target.value)}
                className="min-h-[44px] rounded-control border border-line-strong bg-surface px-3 text-base font-semibold text-ink focus:border-teal focus:outline-none"
              />
            </label>
          )}
        </div>
        <input
          value={offReason}
          onChange={(e) => setOffReason(e.target.value)}
          aria-label="Reason, only your team sees it"
          placeholder="Why? Only your team sees this"
          className="mt-2 w-full min-h-[44px] rounded-control border border-neutral-200 px-3 py-2.5 text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none"
        />
        <button
          onClick={blockTime}
          disabled={busy}
          className="tap mt-3 flex min-h-[44px] w-full items-center justify-center rounded-control border-[1.5px] border-teal-700 px-4 text-[14px] font-bold text-teal-800 hover:bg-teal-50 disabled:opacity-60 sm:w-auto"
        >
          {busy ? "Blocking..." : partDay ? "Block this time" : "Block these days"}
        </button>

        {clashes !== null && (
          <div className="mt-4 bg-gold-light px-4 py-3 text-sm text-gold-ink">
            {clashes.length === 0 ? (
              <p>Blocked. Nothing was booked in that time, and customers can no longer book it.</p>
            ) : (
              <>
                <p className="font-medium">
                  Blocked, but {clashes.length} booking
                  {clashes.length === 1 ? " is" : "s are"} already in that time.
                </p>
                <ul className="mt-2 space-y-1">
                  {clashes.map((c) => (
                    <li key={c.bookingId}>
                      <Link href={`/bookings/${c.bookingId}`} className="underline underline-offset-2">
                        {c.customerName} · {formatWhen(c.scheduledStart)}
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className="mt-2">
                  We did not cancel or move them. They are in the review list on this page.
                </p>
              </>
            )}
          </div>
        )}

        {initialTimeOff.length > 0 && (
          <div className="mt-5 space-y-2">
            {initialTimeOff.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-3 rounded-[12px] border border-line px-3 py-2"
              >
                <div>
                  <p className="text-sm text-ink">
                    {formatRange(t.startsAt, t.endsAt)}
                  </p>
                  {t.reason && <p className="text-xs text-ink-muted">{t.reason}</p>}
                  {t.fromLeave && (
                    <p className="text-xs font-semibold text-neutral-600">
                      {t.pending ? "Leave asked for, waiting for a decision. Customers can still book this time." : "Approved leave"}
                    </p>
                  )}
                </div>
                {t.fromLeave ? (
                  <Link href="/work/approvals" className="tap flex items-center px-2 text-sm font-semibold text-teal-800">
                    Open in Office
                  </Link>
                ) : (
                  <button
                    onClick={() => removeTimeOff(t.id)}
                    disabled={busy}
                    className="tap px-2 text-sm font-semibold text-teal-800 disabled:opacity-60"
                  >
                    Unblock
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

const TZ = { timeZone: "Africa/Accra" } as const;

function formatWhen(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-GB", { ...TZ, day: "numeric", month: "short" })} at ${d.toLocaleTimeString("en-GB", { ...TZ, hour: "2-digit", minute: "2-digit" })}`;
}

/** A whole-day block reads as days; a part-day block shows its hours. */
function formatRange(startIso: string, endIso: string): string {
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { ...TZ, weekday: "short", day: "numeric", month: "short" });
  const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { ...TZ, hour: "2-digit", minute: "2-digit" });
  const wholeStart = startIso.slice(11, 16) === "00:00";
  const wholeEnd = endIso.slice(11, 16) >= "23:59";
  const sameDay = startIso.slice(0, 10) === endIso.slice(0, 10);
  if (sameDay && !(wholeStart && wholeEnd)) return `${day(startIso)}, ${time(startIso)} to ${time(endIso)}`;
  if (sameDay) return `${day(startIso)}, all day`;
  if (wholeStart && wholeEnd) return `${day(startIso)} to ${day(endIso)}`;
  return `${day(startIso)} ${time(startIso)} to ${day(endIso)} ${time(endIso)}`;
}
