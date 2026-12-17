"use client";

import { useState } from "react";
import type { Routine } from "@/lib/office/load";
import { StatusPill } from "@/components/shell/Parts";
import { EmptyState, primaryAction } from "@/components/shell/Page";
import { Toast, useToast } from "@/components/shell/Toast";
import { fieldClass, useOfficeAction } from "./useOfficeAction";

// Routines (Office spec v1.0, 7). Each routine shows today's run as a
// checklist ("3 of 5 steps") with a tick per step, and the last two weeks
// as a line of finished and unfinished days. Ticking a step completes its
// task through the ordinary task move, so Work and the Overview agree.

type Option = { membershipId: string; name: string };
type Place = { id: string; name: string };

const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", weekday: "short", day: "numeric" });

export default function Routines({
  routines,
  canSetUp,
  me,
  team,
  places,
}: {
  routines: Routine[];
  canSetUp: boolean;
  me: string;
  team: Option[];
  places: Place[];
}) {
  const toast = useToast();
  const [editing, setEditing] = useState<Routine | "new" | null>(null);
  const active = routines.filter((r) => r.active);
  const paused = routines.filter((r) => !r.active);

  return (
    <div className="flex flex-col gap-4">
      {editing ? (
        <RoutineForm
          routine={editing === "new" ? null : editing}
          team={team}
          places={places}
          onClose={() => setEditing(null)}
          onSaved={(m) => {
            setEditing(null);
            toast.show(m);
          }}
        />
      ) : (
        canSetUp &&
        routines.length > 0 && (
          <button type="button" onClick={() => setEditing("new")} className={`${primaryAction} self-start`}>
            Set up a routine
          </button>
        )
      )}

      {routines.length === 0 && !editing && (
        <EmptyState
          title="Write down what has to happen every day, once."
          detail={
            canSetUp
              ? "Daily opening, closing up, the Monday stock check. Start it each morning and tick the steps off as they are done."
              : "Nobody has set up a routine yet. The owner or a manager can."
          }
          action={
            canSetUp ? (
              <button type="button" onClick={() => setEditing("new")} className={primaryAction}>
                Set up a routine
              </button>
            ) : undefined
          }
        />
      )}

      {active.map((r) => (
        <RoutineCard key={r.id} r={r} me={me} canSetUp={canSetUp} onEdit={() => setEditing(r)} onDone={(m) => toast.show(m)} />
      ))}

      {paused.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-neutral-600 font-sans">Paused</h2>
          {paused.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 rounded-[16px] border border-line-brand bg-white px-4 py-3">
              <span className="min-w-0 truncate text-[14px] font-semibold text-ink">{r.name}</span>
              {canSetUp && (
                <button type="button" onClick={() => setEditing(r)} className="tap flex min-h-[44px] items-center px-2 text-[13px] font-bold text-teal-dark">
                  Edit or turn back on
                </button>
              )}
            </div>
          ))}
        </section>
      )}

      {routines.length > 0 && (
        <p className="text-xs leading-relaxed text-neutral-600">
          Routines start when someone taps Start, not on their own. Starting one at a set time every day is part of Automation.
        </p>
      )}
      <Toast message={toast.message} />
    </div>
  );
}

function RoutineCard({ r, me, canSetUp, onEdit, onDone }: { r: Routine; me: string; canSetUp: boolean; onEdit: () => void; onDone: (m: string) => void }) {
  const { run, busy, error } = useOfficeAction();
  const today = r.today;
  const done = today ? today.steps.filter((s) => s.done).length : 0;
  const total = today ? today.steps.length : r.steps.length;
  const finished = today !== null && total > 0 && done === total;

  async function start() {
    const res = await run(`start:${r.id}`, { action: "start_routine", routineId: r.id });
    if (res) onDone(res.duplicate ? "Today's run had already been started." : `${r.name} started for today.`);
  }
  async function tick(taskId: string, isDone: boolean) {
    await run(`tick:${taskId}`, { action: "move_task", taskId, status: isDone ? "open" : "done" });
  }

  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="flex min-w-0 flex-col gap-0.5">
          <h2 className="font-sans text-[17px] font-semibold text-ink-heading">{r.name}</h2>
          <span className="text-xs text-neutral-600">
            {r.assigneeName ? `${r.assigneeName}'s` : "For whoever is on"}
            {r.locationName ? ` · ${r.locationName}` : ""} · {r.steps.length} step{r.steps.length === 1 ? "" : "s"}
          </span>
        </span>
        {today ? (
          <StatusPill tone={finished ? "ok" : "teal"}>{finished ? "Done for today" : `${done} of ${total} steps`}</StatusPill>
        ) : (
          <StatusPill tone="mute">Not started today</StatusPill>
        )}
      </div>

      {today ? (
        <ul className="flex flex-col">
          {today.steps.map((s) => {
            return (
              <li key={s.taskId} className="border-t border-neutral-100 first:border-t-0">
                <label className="tap flex min-h-[44px] cursor-pointer items-center gap-3 py-1.5">
                  <input
                    type="checkbox"
                    checked={s.done}
                    aria-label={s.done ? `${s.title}, done. Untick to reopen` : `${s.title}, mark done`}
                    disabled={busy === `tick:${s.taskId}`}
                    onChange={() => tick(s.taskId, s.done)}
                    className="h-5 w-5 flex-none accent-teal-dark"
                  />
                  <span className={`min-w-0 flex-1 text-[14px] ${s.done ? "text-neutral-600 line-through" : "text-ink"}`}>{s.title}</span>
                  {s.done && s.doneAt && (
                    <span className="num text-xs text-neutral-600">
                      {new Date(s.doneAt).toLocaleTimeString("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" })}
                    </span>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
      ) : (
        <ol className="flex flex-col gap-1 text-[13.5px] text-neutral-700">
          {r.steps.map((s, i) => (
            <li key={i} className="flex gap-2">
              <span className="num w-5 flex-none text-neutral-600">{i + 1}.</span>
              <span className="min-w-0">{s}</span>
            </li>
          ))}
        </ol>
      )}

      {error && (
        <p role="alert" className="text-[13px] font-semibold text-danger-ink">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {!today && (
          <button type="button" onClick={start} disabled={busy === `start:${r.id}`} className={`${primaryAction} disabled:opacity-60`}>
            {busy === `start:${r.id}` ? "Starting today's run..." : `Start today's ${r.name.toLowerCase()}`}
          </button>
        )}
        {canSetUp && (
          <button type="button" onClick={onEdit} className="tap flex min-h-[44px] items-center px-2 text-[13px] font-bold text-teal-dark">
            Edit the steps
          </button>
        )}
        {r.recent.length > 0 && (
          <span className="flex flex-wrap items-center gap-1 text-xs text-neutral-600" aria-label="Earlier days">
            {r.recent.slice(0, 7).map((d) => (
              <span
                key={d.runDate}
                title={`${shortDay(d.runDate)}: ${d.done} of ${d.total}`}
                className={`rounded-full px-2 py-0.5 ${d.total > 0 && d.done === d.total ? "bg-teal-light text-teal-800" : "bg-gold-light text-gold-dark"}`}
              >
                {shortDay(d.runDate)} {d.done}/{d.total}
              </span>
            ))}
          </span>
        )}
      </div>
      {today && r.revision > 1 && today.steps.length !== r.steps.length && (
        <p className="text-xs text-neutral-600">The steps were changed after today&apos;s run started. Tomorrow&apos;s run uses the new steps.</p>
      )}
    </section>
  );
}

function RoutineForm({
  routine,
  team,
  places,
  onClose,
  onSaved,
}: {
  routine: Routine | null;
  team: Option[];
  places: Place[];
  onClose: () => void;
  onSaved: (m: string) => void;
}) {
  const { run, busy, error, setError } = useOfficeAction();
  const [name, setName] = useState(routine?.name ?? "");
  const [steps, setSteps] = useState((routine?.steps ?? []).join("\n"));
  const [who, setWho] = useState(routine?.assigneeId ?? "");
  const [place, setPlace] = useState(routine?.locationId ?? "");
  const [active, setActive] = useState(routine?.active ?? true);

  async function save() {
    const list = steps.split("\n").map((s) => s.trim()).filter(Boolean);
    if (name.trim().length < 2) return setError("Give the routine a name, like Daily opening.");
    if (list.length === 0) return setError("Add at least one step, one per line.");
    const ok = await run("save_routine", {
      action: "save_routine",
      routineId: routine?.id,
      name: name.trim(),
      steps: list,
      assigneeMembershipId: who || undefined,
      locationId: place || undefined,
      active,
    });
    if (ok) onSaved(routine ? "Routine saved. Today's run keeps the steps it started with." : `${name.trim()} is ready. Start it when the day begins.`);
  }

  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-teal-brand bg-white px-5 py-4">
      <h2 className="font-sans text-[17px] font-semibold text-ink-heading">{routine ? `Edit ${routine.name}` : "Set up a routine"}</h2>
      <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
        What is it called?
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Daily opening" className={fieldClass} />
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
        The steps, one per line
        <textarea
          value={steps}
          onChange={(e) => setSteps(e.target.value)}
          rows={6}
          placeholder={"Open the store\nPrepare the checkout counter\nConfirm opening cash\nCheck pending Shop orders"}
          className={`${fieldClass} min-h-[150px] leading-relaxed`}
        />
      </label>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
          Whose is it?
          <select value={who} onChange={(e) => setWho(e.target.value)} className={fieldClass}>
            <option value="">Whoever is on</option>
            {team.map((m) => (
              <option key={m.membershipId} value={m.membershipId}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        {places.length > 1 && (
          <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
            Which place?
            <select value={place} onChange={(e) => setPlace(e.target.value)} className={fieldClass}>
              <option value="">Any place</option>
              {places.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {routine && (
        <label className="tap flex min-h-[44px] items-center gap-2 text-[13.5px] text-ink">
          <input type="checkbox" checked={!active} onChange={(e) => setActive(!e.target.checked)} className="h-5 w-5 accent-teal-dark" />
          Pause this routine. It stays here and can be turned back on.
        </label>
      )}
      {error && (
        <p role="alert" className="text-[13px] font-semibold text-danger-ink">
          {error}
        </p>
      )}
      <span className="flex flex-wrap gap-2">
        <button type="button" onClick={save} disabled={busy === "save_routine"} className={`${primaryAction} disabled:opacity-60`}>
          {busy === "save_routine" ? "Saving the routine..." : routine ? "Save the routine" : "Save this routine"}
        </button>
        <button type="button" onClick={onClose} className="tap flex min-h-[44px] items-center px-3 text-[13.5px] font-semibold text-neutral-700">
          Not now
        </button>
      </span>
    </section>
  );
}
