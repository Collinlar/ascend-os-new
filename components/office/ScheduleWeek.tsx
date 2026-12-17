"use client";

import { useEffect, useState } from "react";
import type { LeaveSpan, PlannedShift } from "@/lib/office/load";
import { StatusPill, type Tone } from "@/components/shell/Parts";
import { Icon } from "@/components/shell/icons";
import { primaryAction, secondaryAction } from "@/components/shell/Page";
import { Toast, useToast } from "@/components/shell/Toast";
import { worksAt, type PlaceOption, type TeamOption } from "./OfficeForms";
import { fieldClass, useOfficeAction } from "./useOfficeAction";

// One week of planned shifts, a day at a time (Office spec v1.0, 8.3). A
// list, not a grid: on a 375px phone a grid of seven columns shows times,
// not people. Agreed time off sits on the day it covers, without its reason
// (approved leave is not a public disclosure).

const ACCRA = "Africa/Accra";
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: ACCRA, hour: "2-digit", minute: "2-digit" });
const accraDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: ACCRA });
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: ACCRA, weekday: "long", day: "numeric", month: "short" });

/** A date and a clock time in Accra (UTC all year). A finish at or before
 *  the start is the next morning: a night shift. */
function span(date: string, start: string, end: string): { startsAt: string; endsAt: string } {
  const s = new Date(`${date}T${start}:00Z`);
  let e = new Date(`${date}T${end}:00Z`);
  if (e.getTime() <= s.getTime()) e = new Date(e.getTime() + 864e5);
  return { startsAt: s.toISOString(), endsAt: e.toISOString() };
}

function shiftState(s: PlannedShift, planner: boolean): { text: string; tone: Tone } {
  if (s.status === "cancelled") return { text: "Called off", tone: "mute" };
  if (s.status === "draft") return { text: "Not published", tone: "warn" };
  if (s.acknowledgedAt) return { text: planner ? "Seen" : "You have seen it", tone: "ok" };
  if (s.revision > 1) return { text: "Changed, not seen yet", tone: "warn" };
  return { text: "Not seen yet", tone: "info" };
}

export default function ScheduleWeek({
  week,
  today,
  shifts,
  leave,
  planner,
  team,
  places,
  defaultPlace,
}: {
  week: string;
  today: string;
  shifts: PlannedShift[];
  leave: LeaveSpan[];
  planner: boolean;
  team: TeamOption[];
  places: PlaceOption[];
  defaultPlace: string;
}) {
  const toast = useToast();
  const { run, busy, error } = useOfficeAction();
  const [adding, setAdding] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const days = Array.from({ length: 7 }, (_, i) => new Date(new Date(`${week}T12:00:00Z`).getTime() + i * 864e5).toLocaleDateString("en-CA", { timeZone: ACCRA }));
  const last = days[6];
  const drafts = shifts.filter((s) => s.status === "draft").length;
  const unseen = shifts.filter((s) => s.publishedAt && !s.acknowledgedAt).length;

  async function publish() {
    const data = await run("publish", { action: "publish_schedule", fromDate: week, toDate: last });
    if (data) toast.show(`Published ${data.published} shift${data.published === 1 ? "" : "s"} for ${data.people} ${data.people === 1 ? "person" : "people"}.`);
  }
  async function seen() {
    const data = await run("seen", { action: "acknowledge_shifts", fromDate: week, toDate: last });
    if (data) toast.show("Thanks. Your manager can see you have it.");
  }
  async function callOff(s: PlannedShift) {
    const ok = await run(`off:${s.id}`, { action: "cancel_shift", shiftId: s.id });
    if (ok) toast.show(s.publishedAt ? `Called off. ${s.name.split(/\s+/)[0]} sees it is off.` : "Shift removed from the draft.");
  }

  const leaveOn = (d: string) => leave.filter((l) => accraDay(l.startsAt) <= d && accraDay(new Date(new Date(l.endsAt).getTime() - 1).toISOString()) >= d);

  return (
    <div className="flex flex-col gap-4">
      {planner ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-line-brand bg-white px-4 py-3">
          <span className="text-[13.5px] text-ink">
            {drafts > 0
              ? `${drafts} shift${drafts === 1 ? " is" : "s are"} not published yet. Nobody sees ${drafts === 1 ? "it" : "them"} until you publish.`
              : shifts.length === 0
                ? "No shifts planned for this week."
                : unseen > 0
                  ? `Everything is published. ${unseen} not seen yet by the person working it.`
                  : "Everything is published and seen."}
          </span>
          {drafts > 0 && (
            <button type="button" onClick={publish} disabled={busy === "publish"} className={`${primaryAction} disabled:opacity-60`}>
              {busy === "publish" ? "Publishing the week..." : `Publish this week`}
            </button>
          )}
        </div>
      ) : (
        unseen > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-teal-brand bg-teal-50 px-4 py-3">
            <span className="text-[13.5px] text-ink">
              {unseen === 1 ? "One shift is new or changed." : `${unseen} shifts are new or changed.`} Check the times, then let your manager know you have them.
            </span>
            <button type="button" onClick={seen} disabled={busy === "seen"} className={`${primaryAction} disabled:opacity-60`}>
              {busy === "seen" ? "Saving..." : "I have seen my shifts"}
            </button>
          </div>
        )
      )}
      {error && !adding && !editing && (
        <p role="alert" className="rounded-panel bg-danger-tint px-4 py-3 text-[13px] font-semibold text-danger-ink">
          {error}
        </p>
      )}

      <div className="flex flex-col gap-3">
        {days.map((d) => {
          const mine = shifts.filter((s) => accraDay(s.startsAt) === d);
          const off = leaveOn(d);
          const isToday = d === today;
          return (
            <section key={d} aria-label={dayLabel(d)} className={`flex flex-col gap-2 rounded-[20px] border bg-white px-4 py-3 ${isToday ? "border-teal-brand" : "border-line-brand"}`}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-sans text-[15px] font-semibold text-ink-heading">
                  {dayLabel(d)}
                  {isToday && <span className="ml-2 text-xs font-semibold text-teal-dark">Today</span>}
                </h3>
                {planner && adding !== d && (
                  <button type="button" onClick={() => { setAdding(d); setEditing(null); }} className="tap flex min-h-[44px] items-center gap-1.5 text-[13px] font-bold text-teal-dark">
                    <Icon name="plus" size={16} />
                    Add a shift
                  </button>
                )}
              </div>
              {off.map((l) => (
                <p key={l.id} className="flex items-center gap-2 text-[12.5px] text-neutral-600">
                  <Icon name="calendar" size={14} />
                  {planner ? l.name : "You"}: {l.status === "approved" ? "off work" : "asked for time off, not decided yet"}
                </p>
              ))}
              {planner && adding === d && (
                <ShiftForm
                  date={d}
                  team={team}
                  places={places}
                  defaultPlace={defaultPlace}
                  onDone={(m) => {
                    setAdding(null);
                    toast.show(m);
                  }}
                  onCancel={() => setAdding(null)}
                />
              )}
              {mine.length === 0 && adding !== d && off.length === 0 && (
                <p className="text-[12.5px] text-neutral-600">{planner ? "Nobody planned." : "No shift."}</p>
              )}
              {mine.map((s) => {
                const st = shiftState(s, planner);
                if (editing === s.id)
                  return (
                    <ShiftForm
                      key={s.id}
                      date={d}
                      shift={s}
                      team={team}
                      places={places}
                      defaultPlace={s.locationId ?? ""}
                      onDone={(m) => {
                        setEditing(null);
                        toast.show(m);
                      }}
                      onCancel={() => setEditing(null)}
                    />
                  );
                return (
                  <div key={s.id} className="flex flex-col gap-2 border-t border-neutral-100 pt-2 sm:flex-row sm:items-center sm:gap-3">
                    <span className="num w-[108px] flex-none text-[14px] font-bold text-ink">
                      {clock(s.startsAt)} to {clock(s.endsAt)}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className={`text-[13.5px] font-semibold ${s.status === "cancelled" ? "text-neutral-600 line-through" : "text-ink"}`}>
                        {planner ? s.name : s.roleLabel ?? "Your shift"}
                        {planner && s.roleLabel ? <span className="font-normal text-neutral-600"> · {s.roleLabel}</span> : null}
                      </span>
                      <span className="text-xs text-neutral-600">
                        {places.length > 1 || s.locationName ? s.locationName ?? "Any place" : ""}
                        {s.note ? `${places.length > 1 || s.locationName ? " · " : ""}${s.note}` : ""}
                        {planner && s.overLeave ? " · Over agreed time off, reason recorded" : ""}
                      </span>
                    </span>
                    <span className="flex flex-none flex-wrap items-center gap-2">
                      <StatusPill tone={st.tone}>{st.text}</StatusPill>
                      {planner && s.status !== "cancelled" && (
                        <>
                          <button type="button" onClick={() => { setEditing(s.id); setAdding(null); }} className="tap flex min-h-[44px] items-center rounded-[10px] border border-line-brand px-3 text-[12.5px] font-bold text-teal-800 hover:border-teal-brand">
                            Change
                          </button>
                          <button type="button" onClick={() => callOff(s)} disabled={busy === `off:${s.id}`} className="tap flex min-h-[44px] items-center px-2 text-[12.5px] font-semibold text-neutral-700 disabled:opacity-60">
                            {busy === `off:${s.id}` ? "Calling it off..." : "Call it off"}
                          </button>
                        </>
                      )}
                    </span>
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
      <Toast message={toast.message} />
    </div>
  );
}

function ShiftForm({
  date,
  shift,
  team,
  places,
  defaultPlace,
  onDone,
  onCancel,
}: {
  date: string;
  shift?: PlannedShift;
  team: TeamOption[];
  places: PlaceOption[];
  defaultPlace: string;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const { run, busy, error, setError } = useOfficeAction();
  const [who, setWho] = useState(shift?.membershipId ?? "");
  const [place, setPlace] = useState(shift ? shift.locationId ?? "" : defaultPlace);
  const [on, setOn] = useState(date);
  const [start, setStart] = useState(shift ? clock(shift.startsAt) : "09:00");
  const [end, setEnd] = useState(shift ? clock(shift.endsAt) : "17:00");
  const [role, setRole] = useState(shift?.roleLabel ?? "");
  const [note, setNote] = useState(shift?.note ?? "");
  const [override, setOverride] = useState("");
  const [needsReason, setNeedsReason] = useState(false);
  const people = team.filter((m) => worksAt(m, place));
  // The server says when the person has agreed time off; the form then
  // asks for the reason instead of making the manager start again (OE31).
  useEffect(() => {
    if (error?.startsWith("They have agreed time off")) setNeedsReason(true);
  }, [error]);

  async function save() {
    if (!who) return setError("Pick who works this shift.");
    if (needsReason && override.trim().length < 3) return setError("Say why they are needed on a day off.");
    const { startsAt, endsAt } = span(on, start, end);
    const data = await run("shift", {
      action: "save_shift",
      shiftId: shift?.id,
      membershipId: who,
      locationId: place || undefined,
      startsAt,
      endsAt,
      roleLabel: role,
      note,
      leaveOverrideReason: needsReason ? override : undefined,
    });
    if (data) {
      const name = team.find((m) => m.membershipId === who)?.name.split(/\s+/)[0] ?? "They";
      onDone(
        data.leave_pending
          ? `Saved. ${name} has asked for time off then, not decided yet.`
          : shift?.publishedAt
            ? `Changed. ${name} is asked to look again.`
            : "Saved as a draft. Publish the week when it is ready."
      );
    }
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-panel bg-neutral-100 px-3 py-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
          Who
          <select value={who} onChange={(e) => setWho(e.target.value)} className={fieldClass}>
            <option value="">Pick someone</option>
            {people.map((m) => (
              <option key={m.membershipId} value={m.membershipId}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        {places.length > 1 ? (
          <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
            Where
            <select
              value={place}
              onChange={(e) => {
                setPlace(e.target.value);
                const keeps = team.find((m) => m.membershipId === who);
                if (keeps && !worksAt(keeps, e.target.value)) setWho("");
              }}
              className={fieldClass}
            >
              <option value="">Any place</option>
              {places.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
            Day
            <input type="date" value={on} onChange={(e) => setOn(e.target.value)} className={fieldClass} />
          </label>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {places.length > 1 && (
          <label className="col-span-2 flex flex-col gap-1 text-xs font-semibold text-neutral-600 sm:col-span-2">
            Day
            <input type="date" value={on} onChange={(e) => setOn(e.target.value)} className={fieldClass} />
          </label>
        )}
        <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
          Starts
          <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={fieldClass} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
          Ends
          <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className={fieldClass} />
        </label>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="What they do on it? Till, kitchen, delivery" aria-label="Role on this shift" className={fieldClass} />
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything they should know" aria-label="Note for this shift" className={fieldClass} />
      </div>
      {needsReason && (
        <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
          They have agreed time off then. Why are they needed?
          <input value={override} onChange={(e) => setOverride(e.target.value)} placeholder="Agreed with them to cover stocktake" className={fieldClass} />
        </label>
      )}
      {error && (
        <p role="alert" className="text-[13px] font-semibold text-danger-ink">
          {error}
        </p>
      )}
      <span className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={save}
          disabled={busy === "shift"}
          className={`${primaryAction} disabled:opacity-60`}
        >
          {busy === "shift" ? "Saving the shift..." : shift ? "Save the change" : "Add this shift"}
        </button>
        <button type="button" onClick={onCancel} className={secondaryAction}>
          Not now
        </button>
      </span>
    </div>
  );
}
