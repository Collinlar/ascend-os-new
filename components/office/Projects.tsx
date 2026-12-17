"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ProjectRow } from "@/lib/office/load";
import { StatusPill, Tag, type Tone } from "@/components/shell/Parts";
import { Icon } from "@/components/shell/icons";
import { primaryAction, secondaryAction } from "@/components/shell/Page";
import { Toast, useToast } from "@/components/shell/Toast";
import { ProjectForm, TaskForm, type PlaceOption, type TeamOption } from "./OfficeForms";
import { fieldClass, useOfficeAction } from "./useOfficeAction";

// Projects (Office spec v1.0, 6.3): a compact list and one project open
// beside it. Progress is tasks completed out of tasks that still count
// (called-off ones do not), and a project with tasks done but a milestone
// left says so rather than showing a full bar (OE17).

const ACCRA = "Africa/Accra";
const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short" });
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: ACCRA });

type Filter = "active" | "done" | "cancelled";

const TASK_STATE: Record<string, { text: string; tone: Tone }> = {
  open: { text: "To do", tone: "mute" },
  in_progress: { text: "In progress", tone: "info" },
  blocked: { text: "Waiting", tone: "warn" },
  done: { text: "Completed", tone: "ok" },
  cancelled: { text: "Called off", tone: "mute" },
};

function progress(p: ProjectRow) {
  const counted = p.tasks.filter((t) => t.status !== "cancelled");
  const done = counted.filter((t) => t.status === "done").length;
  const reached = p.milestones.filter((m) => m.reachedAt).length;
  const waiting = counted.filter((t) => t.status === "blocked").length;
  const openWork = counted.length - done + (p.milestones.length - reached);
  return { done, total: counted.length, reached, milestones: p.milestones.length, waiting, openWork };
}

export default function Projects({
  projects,
  me,
  runsThePlace,
  team,
  places,
  defaultPlace,
  focus,
  startAdding,
}: {
  projects: ProjectRow[];
  me: string;
  runsThePlace: boolean;
  team: TeamOption[];
  places: PlaceOption[];
  defaultPlace: string;
  focus: string | null;
  startAdding: boolean;
}) {
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>("active");
  const [adding, setAdding] = useState(startAdding);
  const [selected, setSelected] = useState<string | null>(focus ?? projects.find((p) => p.status === "active")?.id ?? null);
  const detail = useRef<HTMLDivElement>(null);
  const counts = {
    active: projects.filter((p) => p.status === "active").length,
    done: projects.filter((p) => p.status === "done").length,
    cancelled: projects.filter((p) => p.status === "cancelled").length,
  };
  const shown = projects.filter((p) => p.status === filter);
  const current = projects.find((p) => p.id === selected) ?? null;

  useEffect(() => {
    if (focus) detail.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focus]);

  const form = adding && (
    <ProjectForm
      team={team}
      places={places}
      defaultPlace={defaultPlace}
      onDone={(m) => {
        setAdding(false);
        toast.show(m);
      }}
      onCancel={() => setAdding(false)}
    />
  );

  if (projects.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        {form || (
          <section className="flex flex-col items-start gap-2 rounded-[20px] border border-line-brand bg-white px-5 py-6">
            <h2 className="font-heading text-lg font-bold text-ink-heading">Group related work into a project.</h2>
            <p className="max-w-[540px] text-[13.5px] leading-relaxed text-neutral-700">
              Opening a branch in Kumasi, a client&apos;s wedding, the Christmas push. Give it a lead and a date, list its milestones, and put its tasks in it. You see what is left at a glance.
            </p>
            {runsThePlace ? (
              <button type="button" onClick={() => setAdding(true)} className={`${primaryAction} mt-1`}>
                <Icon name="plus" size={16} />
                Start a project
              </button>
            ) : (
              <p className="text-[13px] text-neutral-600">Projects you lead or have tasks in show here.</p>
            )}
          </section>
        )}
        <Toast message={toast.message} />
      </div>
    );
  }

  const chip = (on: boolean) =>
    `tap flex h-9 flex-none items-center gap-1.5 whitespace-nowrap rounded-full border-[1.5px] px-3 text-[12.5px] font-semibold ${
      on ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
    }`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {(
            [
              ["active", "Open"],
              ["done", "Completed"],
              ["cancelled", "Called off"],
            ] as Array<[Filter, string]>
          )
            .filter(([k]) => k === "active" || counts[k] > 0)
            .map(([k, label]) => (
              <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={chip(filter === k)}>
                {label} <span className="num text-[11.5px] font-bold">{counts[k]}</span>
              </button>
            ))}
        </div>
        {runsThePlace && !adding && (
          <button type="button" onClick={() => setAdding(true)} className={primaryAction}>
            <Icon name="plus" size={16} />
            New project
          </button>
        )}
      </div>
      {form}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <section aria-label="Projects" className="overflow-hidden rounded-[20px] border border-line-brand bg-white">
          {shown.length === 0 ? (
            <p className="px-4 py-5 text-sm text-neutral-600">{filter === "active" ? "No open projects. Completed ones are under Completed." : "Nothing here."}</p>
          ) : (
            shown.map((p, i) => {
              const g = progress(p);
              const pct = g.total ? Math.round((g.done / g.total) * 100) : 0;
              const late = p.status === "active" && p.dueOn && p.dueOn < today();
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={selected === p.id}
                  onClick={() => {
                    setSelected(p.id);
                    if (window.matchMedia("(max-width: 1023px)").matches) detail.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  className={`tap flex w-full flex-col gap-1.5 px-4 py-3 text-left ${i > 0 ? "border-t border-neutral-100" : ""} ${selected === p.id ? "bg-teal-50" : "hover:bg-neutral-50"}`}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate text-[14px] font-semibold text-ink">{p.name}</span>
                    {late ? <StatusPill tone="bad">Past its date</StatusPill> : p.dueOn ? <span className="flex-none text-xs text-neutral-600">Due {day(p.dueOn)}</span> : null}
                  </span>
                  <span className="text-xs text-neutral-600">
                    {p.ownerName ? `Led by ${p.ownerName}` : "No lead yet"}
                    {places.length > 1 ? ` · ${p.locationName ?? "Whole business"}` : ""}
                  </span>
                  <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-neutral-100">
                    <span className="block h-full rounded-full bg-teal-600" style={{ width: `${pct}%` }} />
                  </span>
                  <span className="text-xs text-neutral-600">
                    {g.total ? `${g.done} of ${g.total} tasks` : "No tasks yet"}
                    {g.milestones ? ` · ${g.reached} of ${g.milestones} milestones` : ""}
                    {g.waiting ? ` · ${g.waiting} waiting` : ""}
                  </span>
                </button>
              );
            })
          )}
        </section>

        <div ref={detail} className="scroll-mt-20">
          {current ? (
            <ProjectDetail
              key={current.id}
              p={current}
              canManage={runsThePlace || current.ownerId === me}
              runsThePlace={runsThePlace}
              team={team}
              places={places}
              onSaid={(m) => toast.show(m)}
            />
          ) : (
            <section className="rounded-[20px] border border-line-brand bg-white px-5 py-6 text-sm text-neutral-600">Pick a project to see its tasks and milestones.</section>
          )}
        </div>
      </div>
      <Toast message={toast.message} />
    </div>
  );
}

function ProjectDetail({
  p,
  canManage,
  runsThePlace,
  team,
  places,
  onSaid,
}: {
  p: ProjectRow;
  canManage: boolean;
  runsThePlace: boolean;
  team: TeamOption[];
  places: PlaceOption[];
  onSaid: (m: string) => void;
}) {
  const { run, busy, error, setError } = useOfficeAction();
  const [editing, setEditing] = useState(false);
  const [addingTask, setAddingTask] = useState(false);
  const [name, setName] = useState(p.name);
  const [due, setDue] = useState(p.dueOn ?? "");
  const [owner, setOwner] = useState(p.ownerId ?? "");
  const [place, setPlace] = useState(p.locationId ?? "");
  const [milestone, setMilestone] = useState("");
  const [calling, setCalling] = useState(false);
  const g = progress(p);
  const open = p.status === "active";

  async function save() {
    if (name.trim().length < 2) return setError("Give the project a name.");
    const payload: Record<string, unknown> = { action: "update_project", projectId: p.id };
    if (name.trim() !== p.name) payload.name = name.trim();
    if (due !== (p.dueOn ?? "")) payload.dueOn = due || null;
    if (owner !== (p.ownerId ?? "")) payload.ownerMembershipId = owner || null;
    if (place !== (p.locationId ?? "")) payload.locationId = place || null;
    const ok = await run("save", payload);
    if (ok) {
      setEditing(false);
      onSaid("Project updated.");
    }
  }
  async function setStatus(status: "active" | "done" | "cancelled") {
    const ok = await run(status, { action: "update_project", projectId: p.id, projectStatus: status });
    if (ok) {
      setCalling(false);
      onSaid(status === "done" ? "Marked complete." : status === "cancelled" ? "Called off. Its tasks stay as they are." : "Reopened.");
    }
  }
  async function reach(id: string, reached: boolean) {
    await run(`m:${id}`, { action: "set_milestone", projectId: p.id, milestoneId: id, reached });
  }
  async function addMilestone() {
    if (milestone.trim().length < 2) return setError("Say what the milestone is.");
    const ok = await run("milestone", { action: "set_milestone", projectId: p.id, title: milestone.trim() });
    if (ok) setMilestone("");
  }

  const statusPill: { text: string; tone: Tone } =
    p.status === "done" ? { text: "Completed", tone: "ok" } : p.status === "cancelled" ? { text: "Called off", tone: "mute" } : { text: "Open", tone: "info" };

  return (
    <section aria-label="The project" className="flex flex-col gap-4 rounded-[20px] border border-line-brand bg-white px-5 py-5">
      <div className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col gap-1">
          <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-neutral-600">Project</span>
          <h2 className="font-heading text-[20px] font-extrabold leading-tight text-ink-heading">{p.name}</h2>
          {p.detail && <p className="text-[13.5px] leading-relaxed text-neutral-700">{p.detail}</p>}
        </span>
        <StatusPill tone={statusPill.tone}>{statusPill.text}</StatusPill>
      </div>

      {editing ? (
        <div className="flex flex-col gap-2.5 rounded-panel bg-neutral-100 px-4 py-3">
          <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} className={fieldClass} />
          </label>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
              Due by
              <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={fieldClass} />
            </label>
            {runsThePlace && (
              <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
                Who leads it
                <select value={owner} onChange={(e) => setOwner(e.target.value)} className={fieldClass}>
                  <option value="">Nobody yet</option>
                  {team.map((m) => (
                    <option key={m.membershipId} value={m.membershipId}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {places.length > 1 && (
              <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
                Where
                <select value={place} onChange={(e) => setPlace(e.target.value)} className={fieldClass}>
                  <option value="">The whole business</option>
                  {places.map((x) => (
                    <option key={x.id} value={x.id}>
                      At {x.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {error && (
            <p role="alert" className="text-[13px] font-semibold text-danger-ink">
              {error}
            </p>
          )}
          <span className="flex flex-wrap gap-2">
            <button type="button" onClick={save} disabled={busy === "save"} className={`${primaryAction} disabled:opacity-60`}>
              {busy === "save" ? "Saving the project..." : "Save the project"}
            </button>
            <button type="button" onClick={() => setEditing(false)} className="tap flex min-h-[44px] items-center px-3 text-[13.5px] font-semibold text-neutral-700">
              Keep it as it is
            </button>
          </span>
        </div>
      ) : (
        <dl className="grid grid-cols-2 gap-3 rounded-panel bg-neutral-100 px-4 py-3 sm:grid-cols-4">
          <Fact label="Led by" value={p.ownerName ?? "Nobody yet"} />
          <Fact label="Due" value={p.dueOn ? day(p.dueOn) : "No date set"} />
          <Fact label="Tasks" value={g.total ? `${g.done} of ${g.total} completed` : "None yet"} />
          <Fact label={places.length > 1 ? "Where" : "Milestones"} value={places.length > 1 ? p.locationName ?? "Whole business" : g.milestones ? `${g.reached} of ${g.milestones} reached` : "None"} />
        </dl>
      )}

      {open && g.total > 0 && g.done === g.total && g.reached < g.milestones && (
        <p className="rounded-panel bg-gold-100 px-4 py-3 text-[13px] text-gold-dark">Every task is completed, but {g.milestones - g.reached} milestone{g.milestones - g.reached === 1 ? " is" : "s are"} not reached yet.</p>
      )}

      <div className="flex flex-col gap-2">
        <span className="text-xs font-semibold text-neutral-600">Milestones</span>
        {p.milestones.length === 0 && <span className="text-[12.5px] text-neutral-600">No milestones. Add the points that mark real progress.</span>}
        {p.milestones.map((m) => (
          <label key={m.id} className="flex min-h-[44px] items-center gap-3 rounded-[12px] px-1">
            <input
              type="checkbox"
              checked={Boolean(m.reachedAt)}
              disabled={!canManage || !open || busy === `m:${m.id}`}
              onChange={(e) => reach(m.id, e.target.checked)}
              className="h-5 w-5 flex-none accent-teal-700"
            />
            <span className={`min-w-0 flex-1 text-[13.5px] ${m.reachedAt ? "text-neutral-600 line-through" : "text-ink"}`}>{m.title}</span>
            <span className="flex-none text-xs text-neutral-600">{m.reachedAt ? `Reached ${day(m.reachedAt)}` : m.dueOn ? `By ${day(m.dueOn)}` : ""}</span>
          </label>
        ))}
        {canManage && open && (
          <span className="flex gap-2">
            <input value={milestone} onChange={(e) => setMilestone(e.target.value)} placeholder="Add a milestone, like Lease signed" aria-label="New milestone" className={fieldClass} />
            <button type="button" onClick={addMilestone} disabled={busy === "milestone"} className={`${secondaryAction} flex-none disabled:opacity-60`}>
              {busy === "milestone" ? "Adding..." : "Add milestone"}
            </button>
          </span>
        )}
      </div>

      <div className="flex flex-col gap-2 border-t border-neutral-100 pt-3">
        <span className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-neutral-600">Tasks</span>
          {runsThePlace && open && !addingTask && (
            <button type="button" onClick={() => setAddingTask(true)} className="tap flex min-h-[44px] items-center gap-1.5 text-[13px] font-bold text-teal-dark">
              <Icon name="plus" size={16} />
              Add a task to it
            </button>
          )}
        </span>
        {addingTask && (
          <TaskForm
            team={team}
            places={places}
            defaultPlace={p.locationId ?? ""}
            projectId={p.id}
            onDone={(m) => {
              setAddingTask(false);
              onSaid(m);
            }}
            onCancel={() => setAddingTask(false)}
          />
        )}
        {p.tasks.length === 0 && !addingTask && (
          <span className="text-[12.5px] text-neutral-600">No tasks in it yet. Add one here, or move a task in from the board.</span>
        )}
        {p.tasks.map((t) => {
          const st = TASK_STATE[t.status] ?? { text: t.status, tone: "mute" as Tone };
          return (
            <div key={t.id} className="flex items-center gap-3 border-t border-neutral-100 pt-2 first:border-t-0 first:pt-0">
              <span className="flex min-w-0 flex-1 flex-col">
                <Link href={`/work/board?task=${t.id}`} className="tap min-h-[24px] truncate text-[13.5px] font-semibold text-ink hover:underline">
                  {t.title}
                </Link>
                <span className="text-xs text-neutral-600">
                  {t.assigneeName ?? "Not given to anyone"}
                  {t.dueAt ? ` · due ${day(t.dueAt)}` : ""}
                </span>
              </span>
              <StatusPill tone={st.tone}>{st.text}</StatusPill>
            </div>
          );
        })}
      </div>

      {error && !editing && (
        <p role="alert" className="text-[13px] font-semibold text-danger-ink">
          {error}
        </p>
      )}

      {canManage && (
        <div className="flex flex-wrap gap-2 border-t border-neutral-100 pt-3">
          {open && !editing && (
            <button type="button" onClick={() => setEditing(true)} className={secondaryAction}>
              Change name, date or lead
            </button>
          )}
          {open && (
            <button
              type="button"
              onClick={() => setStatus("done")}
              disabled={busy === "done"}
              className={`${primaryAction} disabled:opacity-60`}
              title={g.openWork > 0 ? "Finish the open tasks and milestones first" : undefined}
            >
              <Icon name="check" size={16} />
              {busy === "done" ? "Marking it complete..." : "Mark project complete"}
            </button>
          )}
          {open && !calling && (
            <button type="button" onClick={() => setCalling(true)} className="tap flex min-h-[44px] items-center px-3 text-[13.5px] font-semibold text-neutral-700">
              Call it off
            </button>
          )}
          {open && calling && (
            <span className="flex basis-full flex-wrap items-center gap-2 rounded-panel bg-neutral-100 px-3 py-2 text-[13px] text-ink">
              Call off {p.name}? Its tasks stay where they are.
              <button type="button" onClick={() => setStatus("cancelled")} disabled={busy === "cancelled"} className={`${secondaryAction} disabled:opacity-60`}>
                {busy === "cancelled" ? "Calling it off..." : "Yes, call it off"}
              </button>
              <button type="button" onClick={() => setCalling(false)} className="tap flex min-h-[44px] items-center px-2 font-semibold text-neutral-700">
                Keep it open
              </button>
            </span>
          )}
          {!open && (
            <button type="button" onClick={() => setStatus("active")} disabled={busy === "active"} className={`${secondaryAction} disabled:opacity-60`}>
              {busy === "active" ? "Reopening..." : "Reopen the project"}
            </button>
          )}
        </div>
      )}
      {!canManage && (
        <p className="border-t border-neutral-100 pt-3 text-[12.5px] text-neutral-600">
          {p.ownerName ? `${p.ownerName} leads this project.` : "An owner or manager runs this project."} Your tasks in it are on the board.
          {places.length > 1 && p.locationName && <Tag>At {p.locationName}</Tag>}
        </p>
      )}
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-neutral-600">{label}</dt>
      <dd className="truncate text-[13.5px] font-semibold text-ink">{value}</dd>
    </div>
  );
}
