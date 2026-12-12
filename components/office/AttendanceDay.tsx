"use client";

import { useState } from "react";
import type { AttendanceSession, TillShift } from "@/lib/office/load";
import { Avatar, StatusPill, type Tone } from "@/components/shell/Parts";
import { primaryAction } from "@/components/shell/Page";
import { Toast, useToast } from "@/components/shell/Toast";
import { fieldClass, useOfficeAction } from "./useOfficeAction";

// One day of attendance (Office spec v1.0, 8.2). For each person: the
// status in plain words, their working sessions, and any till shifts they
// ran, as separate lines. An owner or manager can close a session somebody
// forgot to check out of, or add hours nothing recorded; the times as first
// recorded stay with the record (0208; OE30).

export interface DayRow {
  membershipId: string;
  name: string;
  role: string;
  sessions: AttendanceSession[];
  shifts: TillShift[];
  onLeave: boolean;
  canCorrect: boolean;
}

const ACCRA = "Africa/Accra";
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: ACCRA, hour: "2-digit", minute: "2-digit" });
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: ACCRA });
const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short" });

const SOURCE: Record<string, string> = {
  mobile: "Checked in on a phone",
  manual: "Checked in on Office",
  pos_shift: "Checked in at the till",
  correction: "Added by a manager",
};

/** The day's status, from what was recorded and nothing else (8.2). */
function status(r: DayRow, day: string, isToday: boolean): { text: string; tone: Tone } {
  const open = r.sessions.find((s) => !s.checkOut);
  if (open) {
    // Still open from an earlier day: somebody forgot to check out.
    if (!isToday || dayOf(open.checkIn) < day) return { text: "Attendance incomplete", tone: "warn" };
    return { text: `Checked in since ${clock(open.checkIn)}`, tone: "ok" };
  }
  if (r.sessions.length > 0) {
    const last = r.sessions[r.sessions.length - 1];
    return { text: `Checked out at ${clock(last.checkOut!)}`, tone: "info" };
  }
  if (r.onLeave) return { text: "On approved leave", tone: "info" };
  return { text: isToday ? "Not checked in" : "No attendance recorded", tone: "mute" };
}

function hours(r: DayRow): string | null {
  const ms = r.sessions.filter((s) => s.checkOut).reduce((n, s) => n + (new Date(s.checkOut!).getTime() - new Date(s.checkIn).getTime()), 0);
  if (ms <= 0) return null;
  const h = Math.floor(ms / 3600e3), m = Math.round((ms % 3600e3) / 60e3);
  return `${h} hr${h === 1 ? "" : "s"}${m ? ` ${m} min` : ""} finished`;
}

export default function AttendanceDay({ rows, day, isToday }: { rows: DayRow[]; day: string; isToday: boolean }) {
  const toast = useToast();
  const recorded = rows.filter((r) => r.sessions.length > 0).length;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-neutral-700">
        {recorded} of {rows.length} {rows.length === 1 ? "person has" : "people have"} attendance recorded{isToday ? " so far today" : ""}.
      </p>
      <ul className="flex flex-col overflow-hidden rounded-[20px] border border-line-brand bg-white">
        {rows.map((r, i) => (
          <Person key={r.membershipId} r={r} day={day} isToday={isToday} first={i === 0} onDone={(m) => toast.show(m)} />
        ))}
      </ul>
      <p className="text-xs leading-relaxed text-neutral-600">
        Opening a till does not check anyone in, and closing one does not check them out. Ascend keeps no rota yet, so nobody here is called absent or late.
      </p>
      <Toast message={toast.message} />
    </div>
  );
}

function Person({ r, day, isToday, first, onDone }: { r: DayRow; day: string; isToday: boolean; first: boolean; onDone: (m: string) => void }) {
  const [form, setForm] = useState<{ recordId: string | null; inT: string; outT: string; base: string } | null>(null);
  const st = status(r, day, isToday);
  const worked = hours(r);
  const tillOnly = r.shifts.length > 0 && r.sessions.length === 0;
  const first_ = r.name.split(/\s+/)[0] || r.name;

  return (
    <li className={`flex flex-col gap-2.5 px-4 py-3.5 ${first ? "" : "border-t border-neutral-100"}`}>
      <div className="flex items-center gap-3">
        <Avatar name={r.name} size={34} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[14px] font-semibold text-ink">{r.name}</span>
          <span className="text-xs text-neutral-600">
            {r.role}
            {worked ? ` · ${worked}` : ""}
          </span>
        </span>
        <StatusPill tone={st.tone}>{st.text}</StatusPill>
      </div>

      {(r.sessions.length > 0 || r.shifts.length > 0) && (
        <div className="flex flex-col gap-1.5 pl-[46px]">
          {r.sessions.map((s) => (
            <div key={s.id} className="flex flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                <strong className="num text-ink">
                  {dayOf(s.checkIn) < day ? `${shortDay(s.checkIn)} ` : ""}
                  {clock(s.checkIn)} to {s.checkOut ? `${dayOf(s.checkOut) > day ? `${shortDay(s.checkOut)} ` : ""}${clock(s.checkOut)}` : "not checked out"}
                </strong>
                <span className="text-neutral-600">
                  Working · {SOURCE[s.source] ?? "Recorded"}
                  {s.locationName ? ` · ${s.locationName}` : ""}
                </span>
                {r.canCorrect && !form && (
                  <button
                    type="button"
                    onClick={() => setForm({ recordId: s.id, inT: clock(s.checkIn), outT: s.checkOut ? clock(s.checkOut) : "", base: dayOf(s.checkIn) })}
                    className="tap flex min-h-[44px] items-center px-1 text-[12.5px] font-bold text-teal-dark"
                  >
                    Correct
                  </button>
                )}
              </span>
              {s.corrections.map((c, i) => (
                <span key={i} className="text-xs text-neutral-600">
                  Corrected by {c.by} on {shortDay(c.at)}: was{" "}
                  {c.was.in ? `${clock(c.was.in)} to ${c.was.out ? clock(c.was.out) : "not checked out"}` : "not recorded"}. &ldquo;{c.reason}&rdquo;
                </span>
              ))}
            </div>
          ))}
          {r.shifts.map((s) => (
            <span key={s.id} className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
              <strong className="num text-ink">
                {clock(s.openedAt)} to {s.closedAt ? clock(s.closedAt) : "still open"}
              </strong>
              <span className="text-neutral-600">Till shift{s.locationName ? ` · ${s.locationName}` : ""}</span>
            </span>
          ))}
          {tillOnly && (
            <span className="text-xs text-neutral-600">
              {first_} ran a till but has no attendance recorded. If they were working, add their hours.
            </span>
          )}
        </div>
      )}

      {r.canCorrect && !form && (
        <button
          type="button"
          onClick={() => setForm({ recordId: null, inT: "", outT: "", base: day })}
          className="tap flex min-h-[44px] items-center self-start pl-[46px] text-[12.5px] font-bold text-teal-dark"
        >
          Add missed hours
        </button>
      )}
      {form && (
        <Correction
          name={first_}
          membershipId={r.membershipId}
          start={form}
          onCancel={() => setForm(null)}
          onDone={(m) => {
            setForm(null);
            onDone(m);
          }}
        />
      )}
    </li>
  );
}

function Correction({
  name,
  membershipId,
  start,
  onCancel,
  onDone,
}: {
  name: string;
  membershipId: string;
  start: { recordId: string | null; inT: string; outT: string; base: string };
  onCancel: () => void;
  onDone: (m: string) => void;
}) {
  const { run, busy, error, setError } = useOfficeAction();
  const [inT, setIn] = useState(start.inT);
  const [outT, setOut] = useState(start.outT);
  const [reason, setReason] = useState("");

  async function save() {
    if (!inT) return setError(`Say when ${name} started.`);
    if (reason.trim().length < 3) return setError("Say why. It stays with the record.");
    // Accra is UTC all year. The times are on the day the session started
    // (a check-out forgotten yesterday is fixed on yesterday). A finish
    // earlier than the start is the next morning, past midnight.
    const checkIn = new Date(`${start.base}T${inT}:00Z`);
    let checkOut: Date | null = outT ? new Date(`${start.base}T${outT}:00Z`) : null;
    if (checkOut && checkOut <= checkIn) checkOut = new Date(checkOut.getTime() + 864e5);
    const ok = await run(`corr:${membershipId}`, {
      action: "correct_attendance",
      recordId: start.recordId ?? undefined,
      membershipId: start.recordId ? undefined : membershipId,
      checkIn: checkIn.toISOString(),
      checkOut: checkOut ? checkOut.toISOString() : null,
      reason: reason.trim(),
    });
    if (ok) onDone(start.recordId ? `${name}'s hours corrected. The first record is kept.` : `Hours added for ${name}.`);
  }

  return (
    <div className="ml-[46px] flex flex-col gap-2.5 rounded-panel bg-neutral-100 px-4 py-3">
      <span className="text-[13px] font-semibold text-ink">
        {start.recordId ? `Correct ${name}'s hours` : `Add hours for ${name}`}, {shortDay(`${start.base}T12:00:00Z`)}
      </span>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
          Started
          <input type="time" value={inT} onChange={(e) => setIn(e.target.value)} className={fieldClass} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
          Finished (leave empty if still working)
          <input type="time" value={outT} onChange={(e) => setOut(e.target.value)} className={fieldClass} />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
        Why
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Forgot to check out, phone was off" className={fieldClass} />
      </label>
      {error && (
        <p role="alert" className="text-[13px] font-semibold text-danger-ink">
          {error}
        </p>
      )}
      <span className="flex flex-wrap gap-2">
        <button type="button" onClick={save} disabled={busy === `corr:${membershipId}`} className={`${primaryAction} disabled:opacity-60`}>
          {busy === `corr:${membershipId}` ? "Saving the hours..." : start.recordId ? "Save the correction" : "Add these hours"}
        </button>
        <button type="button" onClick={onCancel} className="tap flex min-h-[44px] items-center px-3 text-[13.5px] font-semibold text-neutral-700">
          Not now
        </button>
      </span>
    </div>
  );
}
