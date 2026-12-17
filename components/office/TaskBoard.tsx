"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { BoardTask } from "@/lib/office/load";
import { Avatar, StatusPill, Tag, type Tone } from "@/components/shell/Parts";
import { Icon } from "@/components/shell/icons";
import { primaryAction } from "@/components/shell/Page";
import { Toast, useToast } from "@/components/shell/Toast";
import { TaskForm, worksAt, type PlaceOption, type TeamOption } from "./OfficeForms";
import { fieldClass, useOfficeAction } from "./useOfficeAction";

// Work (Office, People & Operations spec v1.0, 6.1; Modules M2 before it).
//
// One set of tasks, two ways to look at it: a list, sorted by when things
// are due, and a board by state. Switching keeps the filters, because they
// are the same records (OE11). Overdue is worked out from the due time; it
// is never a column of its own. Every move has a button, so nothing depends
// on dragging (6.1). Completing a task changes the task and nothing else: a
// packed order is not a delivered one (6.2; OE15).

type Column = "open" | "in_progress" | "blocked" | "done";
type View = "list" | "board";

const COLUMNS: Array<{ key: Column; label: string; empty: string }> = [
  { key: "open", label: "To do", empty: "Nothing waiting to start." },
  { key: "in_progress", label: "In progress", empty: "Nobody is on anything right now." },
  { key: "blocked", label: "Waiting", empty: "Nothing stuck on someone else." },
  { key: "done", label: "Completed", empty: "Nothing completed this week yet." },
];
const STATE_LABEL: Record<Column, string> = { open: "To do", in_progress: "In progress", blocked: "Waiting", done: "Completed" };
const STATE_TONE: Record<Column, Tone> = { open: "mute", in_progress: "info", blocked: "warn", done: "ok" };

// Where a task can go from each state, in the words a person would use.
const MOVES: Record<Column, Array<{ to: Column; label: string }>> = {
  open: [
    { to: "in_progress", label: "Start" },
    { to: "done", label: "Complete" },
  ],
  in_progress: [
    { to: "blocked", label: "Mark waiting" },
    { to: "done", label: "Complete" },
  ],
  blocked: [
    { to: "in_progress", label: "Resume" },
    { to: "done", label: "Complete" },
  ],
  done: [{ to: "open", label: "Reopen" }],
};

// What a task came from, and where that record lives. The task links back;
// it never copies the order or the booking (6.4).
const SOURCE: Record<string, { label: string; href?: (id: string) => string }> = {
  shop_order: { label: "Shop order", href: (id) => `/orders/${id}` },
  service_booking: { label: "Booking", href: (id) => `/bookings/${id}` },
  document: { label: "Document", href: (id) => `/documents/${id}` },
  // Customers spec v1.0, 8: a follow-up is a task pointing at the customer.
  customer: { label: "Customer follow-up", href: (id) => `/customers/${id}?tab=notes` },
  sale: { label: "Sale" },
  pos_shift: { label: "Till shift" },
  routine_run: { label: "Routine" },
};

const ACCRA = "Africa/Accra";
function day(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short" });
}
function dayTime(iso: string) {
  return new Date(iso).toLocaleString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
function accraDay(d: Date) {
  return d.toLocaleDateString("en-CA", { timeZone: ACCRA });
}

function duePill(t: BoardTask): { text: string; tone: Tone } | null {
  if (t.status === "done") return t.doneAt ? { text: `Completed ${day(t.doneAt)}`, tone: "ok" } : null;
  if (!t.dueAt) return null;
  const due = new Date(t.dueAt);
  const today = accraDay(new Date());
  const dueDay = accraDay(due);
  if (dueDay === today) return due.getTime() < Date.now() ? { text: "Overdue since earlier today", tone: "bad" } : { text: "Due today", tone: "warn" };
  if (dueDay < today) {
    const days = Math.max(1, Math.round((new Date(today).getTime() - new Date(dueDay).getTime()) / 864e5));
    return { text: `${days} day${days === 1 ? "" : "s"} overdue`, tone: "bad" };
  }
  return { text: `Due ${day(t.dueAt)}`, tone: "mute" };
}

export default function TaskBoard({
  tasks,
  team,
  me,
  runsThePlace,
  canAdd,
  startAdding = false,
  focus = null,
  places = [],
  defaultPlace = "",
  projects = [],
}: {
  tasks: BoardTask[];
  team: TeamOption[];
  /** This person's membership, for "My work". */
  me: string;
  runsThePlace: boolean;
  /** The business can write new tasks: free wherever Office is (12.1). */
  canAdd: boolean;
  /** Opened from "New task" or "Assign work" (?new=task). */
  startAdding?: boolean;
  /** A task to open, from the Overview's "Review task" (?task=). */
  focus?: string | null;
  /** The places this person can put work at (0217). */
  places?: PlaceOption[];
  /** The place chosen in the top bar, or "" for the whole business. */
  defaultPlace?: string;
  /** Open projects a task can join. */
  projects?: Array<{ id: string; name: string }>;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const { run, busy, error } = useOfficeAction();
  const toast = useToast();

  // The view and whose work live in the address, so back restores them (4.2).
  const view: View = params.get("view") === "board" ? "board" : "list";
  const whose = params.get("whose") === "mine" ? "mine" : runsThePlace ? "all" : "mine";
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (value === null) next.delete(key);
    else next.set(key, value);
    next.delete("new");
    // The address changes in place: the tasks are already here, so a view
    // switch costs no trip to the server (Next 14.1+ keeps useSearchParams
    // in step with history.replaceState).
    window.history.replaceState(null, "", `${pathname}${next.toString() ? `?${next}` : ""}`);
  };

  const [job, setJob] = useState<string>("all");
  const [person, setPerson] = useState<string>("anyone");
  const [phoneCol, setPhoneCol] = useState<Column>("open");
  const [adding, setAdding] = useState(startAdding);
  const [selected, setSelected] = useState<string | null>(focus && tasks.some((t) => t.id === focus) ? focus : null);
  const detailRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!startAdding) return;
    setAdding(true);
    setParam("new", null);
  }, [startAdding]);
  useEffect(() => {
    if (selected) detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [selected]);

  const jobs = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of tasks) if (t.projectId && t.projectName) m.set(t.projectId, t.projectName);
    return Array.from(m, ([id, name]) => ({ id, name }));
  }, [tasks]);
  const loose = tasks.some((t) => !t.projectId);

  const shown = tasks.filter(
    (t) =>
      (whose === "all" || t.assigneeId === me || (!runsThePlace && !t.assigneeId)) &&
      (job === "all" || (job === "none" ? !t.projectId : t.projectId === job)) &&
      (person === "anyone" || (person === "nobody" ? !t.assigneeId : t.assigneeId === person))
  );
  const openShown = shown.filter((t) => t.status !== "done");
  const current = tasks.find((t) => t.id === selected) ?? null;

  const SAID: Record<Column, string> = {
    open: "Reopened",
    in_progress: "Started",
    blocked: "Marked waiting",
    done: "Completed",
  };
  async function move(t: BoardTask, to: Column) {
    const ok = await run(t.id, { action: "move_task", taskId: t.id, status: to });
    if (ok) toast.show(`${SAID[to]}: ${t.title}`);
  }
  const canMove = (t: BoardTask) => runsThePlace || !t.assigneeId || t.assigneeId === me;

  const chip = (on: boolean) =>
    `tap flex h-9 flex-none items-center gap-1.5 whitespace-nowrap rounded-full border-[1.5px] px-3 text-[12.5px] font-semibold ${
      on ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
    }`;
  const seg = (on: boolean) =>
    `tap flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold ${on ? "bg-white text-ink shadow-sm" : "text-neutral-600"}`;

  const moveButtons = (t: BoardTask, compact = false) =>
    canMove(t) ? (
      <span className={`flex gap-1.5 ${compact ? "" : "border-t border-neutral-100 pt-2"}`}>
        {MOVES[t.status].map((m) => (
          <button
            key={m.to}
            type="button"
            onClick={() => move(t, m.to)}
            disabled={busy === t.id}
            className="tap flex min-h-[44px] flex-1 items-center justify-center whitespace-nowrap rounded-[10px] border border-line-brand px-2.5 text-[12.5px] font-bold text-teal-800 hover:border-teal-brand disabled:opacity-60"
          >
            {busy === t.id ? "Saving..." : m.label}
          </button>
        ))}
      </span>
    ) : null;

  const sourceTag = (t: BoardTask) => {
    const src = t.sourceType ? SOURCE[t.sourceType] : undefined;
    return src ? <Tag>From a {src.label.toLowerCase()}</Tag> : null;
  };

  // A business with no tasks at all gets one clear way in, not four empty
  // columns (6.1).
  if (tasks.length === 0 && !adding) {
    return (
      <div className="flex flex-col gap-4">
        <section className="flex flex-col items-start gap-2 rounded-[20px] border border-line-brand bg-white px-5 py-6">
          <h2 className="font-sans text-lg font-semibold text-ink-heading">Keep track of what needs to get done.</h2>
          <p className="max-w-[520px] text-[13.5px] leading-relaxed text-neutral-700">
            Write down a job, give it to someone and say when it is needed. Work from your bookings and Shop orders shows up here too.
          </p>
          {canAdd && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className={`${primaryAction} mt-1`}
            >
              <Icon name="plus" size={16} />
              Create a task
            </button>
          )}
        </section>
        <Toast message={toast.message} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {runsThePlace && (
            <>
              <button type="button" aria-pressed={whose === "all"} onClick={() => setParam("whose", null)} className={chip(whose === "all" && job === "all")}>
                All work <span className="num text-[11.5px] font-bold">{tasks.filter((t) => t.status !== "done").length}</span>
              </button>
              <button type="button" aria-pressed={whose === "mine"} onClick={() => setParam("whose", "mine")} className={chip(whose === "mine")}>
                My work <span className="num text-[11.5px] font-bold">{tasks.filter((t) => t.status !== "done" && t.assigneeId === me).length}</span>
              </button>
            </>
          )}
          {jobs.map((j) => (
            <button key={j.id} type="button" aria-pressed={job === j.id} onClick={() => setJob(job === j.id ? "all" : j.id)} className={chip(job === j.id)}>
              {j.name}
            </button>
          ))}
          {loose && jobs.length > 0 && (
            <button type="button" aria-pressed={job === "none"} onClick={() => setJob(job === "none" ? "all" : "none")} className={chip(job === "none")}>
              Not in a project
            </button>
          )}
        </div>
        <div className="flex flex-none items-center gap-2">
          {runsThePlace && whose === "all" && team.length > 1 && (
            <label className="flex items-center gap-2 text-[12.5px] font-semibold text-neutral-600">
              <span className="sr-only">Assigned to</span>
              <select
                value={person}
                onChange={(e) => setPerson(e.target.value)}
                className="min-h-[40px] rounded-full border-[1.5px] border-neutral-200 bg-white px-3 text-[13px] font-semibold text-ink focus:border-teal focus:outline-none"
              >
                <option value="anyone">Anyone</option>
                <option value="nobody">Not given to anyone</option>
                {team.map((m) => (
                  <option key={m.membershipId} value={m.membershipId}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div role="group" aria-label="View" className="flex rounded-full bg-neutral-100 p-1">
            <button type="button" aria-pressed={view === "list"} onClick={() => setParam("view", null)} className={seg(view === "list")}>
              List
            </button>
            <button type="button" aria-pressed={view === "board"} onClick={() => setParam("view", "board")} className={seg(view === "board")}>
              Board
            </button>
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-panel bg-danger-tint px-4 py-3 text-[13px] font-semibold text-danger-ink">
          {error}
        </p>
      )}
      {adding && (
        <TaskForm
          team={team}
          places={places}
          defaultPlace={defaultPlace}
          projects={projects}
          onDone={(m) => {
            setAdding(false);
            toast.show(m);
          }}
          onCancel={() => setAdding(false)}
        />
      )}

      {current && (
        <div ref={detailRef} className="scroll-mt-20">
          <TaskDetail
            t={current}
            onClose={() => setSelected(null)}
            actions={moveButtons(current, true)}
            canChange={runsThePlace}
            team={team}
            places={places}
            projects={projects}
            onChanged={(m) => toast.show(m)}
          />
        </div>
      )}

      {view === "list" ? (
        <section aria-label="Tasks" className="overflow-hidden rounded-[20px] border border-line-brand bg-white">
          {openShown.length === 0 ? (
            <p className="px-4 py-5 text-sm text-neutral-600">
              {whose === "mine" ? "Nothing open is yours. Switch to All work to see the rest." : "No open work. Everything is completed."}
            </p>
          ) : (
            [...openShown]
              .sort((a, b) => (a.dueAt ?? "9999") < (b.dueAt ?? "9999") ? -1 : (a.dueAt ?? "9999") > (b.dueAt ?? "9999") ? 1 : 0)
              .map((t, i) => {
                const pill = duePill(t);
                return (
                  <div key={t.id} className={`flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 ${i > 0 ? "border-t border-neutral-100" : ""} ${selected === t.id ? "bg-teal-50" : ""}`}>
                    <button type="button" onClick={() => setSelected(t.id)} className="tap flex min-w-0 flex-1 flex-col items-start gap-1 text-left">
                      <span className="flex flex-wrap items-center gap-1.5">
                        {sourceTag(t)}
                        {t.projectName && <Tag>{t.projectName}</Tag>}
                        {places.length > 1 && t.locationName && <Tag>At {t.locationName}</Tag>}
                      </span>
                      <span className="text-[14px] font-semibold text-ink underline-offset-2 hover:underline">{t.title}</span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-neutral-600">
                        <span>{t.assigneeName ?? "Not given to anyone"}</span>
                        {t.dueAt && <span>· {dayTime(t.dueAt)}</span>}
                        <span>· {STATE_LABEL[t.status]}</span>
                      </span>
                    </button>
                    <span className="flex flex-none flex-wrap items-center gap-2">
                      {pill && <StatusPill tone={pill.tone}>{pill.text}</StatusPill>}
                      {moveButtons(t, true)}
                    </span>
                  </div>
                );
              })
          )}
          {shown.some((t) => t.status === "done") && (
            <details className="border-t border-neutral-100">
              <summary className="tap flex min-h-[44px] cursor-pointer items-center px-4 text-[13px] font-semibold text-teal-dark">
                Completed this week ({shown.filter((t) => t.status === "done").length})
              </summary>
              {shown
                .filter((t) => t.status === "done")
                .map((t) => (
                  <div key={t.id} className="flex items-center justify-between gap-3 border-t border-neutral-100 px-4 py-2.5">
                    <button type="button" onClick={() => setSelected(t.id)} className="tap min-w-0 truncate text-left text-[13.5px] text-ink hover:underline">
                      {t.title}
                    </button>
                    <span className="flex-none text-xs text-neutral-600">
                      {t.assigneeName ? `${t.assigneeName} · ` : ""}
                      {t.doneAt ? day(t.doneAt) : ""}
                    </span>
                  </div>
                ))}
            </details>
          )}
        </section>
      ) : (
        <>
          {/* On a phone, one column at a time. */}
          <div className="flex gap-1 overflow-x-auto [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Columns">
            {COLUMNS.map((c) => (
              <button
                key={c.key}
                type="button"
                role="tab"
                aria-selected={phoneCol === c.key}
                onClick={() => setPhoneCol(c.key)}
                className={`tap flex h-11 flex-none items-center gap-1.5 whitespace-nowrap border-b-[2.5px] px-3 text-sm ${
                  phoneCol === c.key ? "border-teal font-bold text-teal-800" : "border-transparent font-medium text-neutral-600"
                }`}
              >
                {c.label}
                <span className="num text-xs">{shown.filter((t) => t.status === c.key).length}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-4">
            {COLUMNS.map((c) => {
              const cards = shown.filter((t) => t.status === c.key);
              return (
                <section
                  key={c.key}
                  aria-label={c.label}
                  className={`flex-col gap-2.5 rounded-[18px] bg-neutral-100 p-2.5 ${phoneCol === c.key ? "flex" : "hidden lg:flex"}`}
                >
                  <div className="flex items-center justify-between px-1.5 pt-0.5">
                    <h2 className="text-[13.5px] font-semibold text-ink font-sans">
                      {c.label}
                      {c.key === "done" && <span className="font-normal text-neutral-600"> · this week</span>}
                    </h2>
                    <span className="num text-[12.5px] font-bold text-neutral-600">{cards.length}</span>
                  </div>
                  {cards.length === 0 && <p className="px-1.5 pb-1 text-[12.5px] text-neutral-600">{c.empty}</p>}
                  {cards.map((t) => {
                    const pill = duePill(t);
                    return (
                      <article key={t.id} className={`flex flex-col gap-2 rounded-[14px] border bg-white px-3 py-2.5 ${selected === t.id ? "border-teal" : "border-line-brand"}`}>
                        {(t.projectName || sourceTag(t)) && (
                          <span className="flex flex-wrap gap-1">
                            {sourceTag(t)}
                            {t.projectName && <Tag>{t.projectName}</Tag>}
                          </span>
                        )}
                        <button type="button" onClick={() => setSelected(t.id)} className="tap text-left text-[13.5px] font-semibold leading-snug text-ink hover:underline">
                          {t.title}
                        </button>
                        <span className="flex items-center justify-between gap-2">
                          {pill ? <StatusPill tone={pill.tone}>{pill.text}</StatusPill> : <span />}
                          {t.assigneeName ? (
                            <span className="flex items-center gap-1.5 text-xs text-neutral-600">
                              {t.assigneeName.split(/\s+/)[0]}
                              <Avatar name={t.assigneeName} size={24} />
                            </span>
                          ) : (
                            <span className="text-xs text-neutral-600">Anyone</span>
                          )}
                        </span>
                        {moveButtons(t)}
                      </article>
                    );
                  })}
                  {c.key === "open" && canAdd && !adding && (
                    <button
                      type="button"
                      onClick={() => setAdding(true)}
                      className="tap flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-2 text-[13px] font-semibold text-teal-800 hover:bg-white"
                    >
                      <Icon name="plus" size={16} />
                      New task
                    </button>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
      <Toast message={toast.message} />
    </div>
  );
}

// One task, with what it came from, what can happen next, and what has
// happened to it (6.2). An owner or manager can give it to someone else or
// change when it is due; the database keeps what it was (0208).
function TaskDetail({
  t,
  onClose,
  actions,
  canChange,
  team,
  places,
  projects,
  onChanged,
}: {
  t: BoardTask;
  onClose: () => void;
  actions: React.ReactNode;
  canChange: boolean;
  team: TeamOption[];
  places: PlaceOption[];
  projects: Array<{ id: string; name: string }>;
  onChanged: (message: string) => void;
}) {
  const router = useRouter();
  const { run, busy, error, setError } = useOfficeAction();
  const src = t.sourceType ? SOURCE[t.sourceType] : undefined;
  const pill = duePill(t);
  const [editing, setEditing] = useState(false);
  const [who, setWho] = useState(t.assigneeId ?? "");
  const [due, setDue] = useState(t.dueAt ? accraDay(new Date(t.dueAt)) : "");
  const [place, setPlace] = useState(t.locationId ?? "");
  const [project, setProject] = useState(t.projectId ?? "");
  const [history, setHistory] = useState<Array<{ at: string; text: string }> | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [heard, setHeard] = useState(0);

  // The history is read when the panel opens and again after any change,
  // without refreshing the page around it.
  useEffect(() => {
    let live = true;
    setHistory(null);
    fetch("/api/office/actions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "task_history", taskId: t.id }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!live) return;
        const got = d as { entries?: Array<{ at: string; text: string }>; comments?: Comment[] } | null;
        setHistory(got?.entries ?? []);
        setComments(got?.comments ?? []);
      })
      .catch(() => live && setHistory([]));
    return () => {
      live = false;
    };
  }, [t.id, t.updatedAt, t.status, heard]);
  useEffect(() => {
    setWho(t.assigneeId ?? "");
    setDue(t.dueAt ? accraDay(new Date(t.dueAt)) : "");
    setPlace(t.locationId ?? "");
    setProject(t.projectId ?? "");
  }, [t.assigneeId, t.dueAt, t.locationId, t.projectId]);

  async function save() {
    const payload: Record<string, unknown> = { action: "update_task", taskId: t.id, expectedUpdatedAt: t.updatedAt ?? undefined };
    if (who !== (t.assigneeId ?? "")) payload.assignTo = who || null;
    const was = t.dueAt ? accraDay(new Date(t.dueAt)) : "";
    // A date with no time is the end of that working day, as when adding.
    if (due !== was) payload.dueAt = due ? new Date(`${due}T17:00:00Z`).toISOString() : null;
    if (place !== (t.locationId ?? "")) payload.locationId = place || null;
    if (project !== (t.projectId ?? "")) payload.projectId = project || null;
    if (!["assignTo", "dueAt", "locationId", "projectId"].some((k) => k in payload)) {
      setEditing(false);
      return;
    }
    const ok = await run(`edit:${t.id}`, payload);
    if (ok) {
      setEditing(false);
      const name = team.find((m) => m.membershipId === who)?.name;
      onChanged("assignTo" in payload ? `Now with ${name ?? "anyone on the team"}.` : "Change saved.");
    } else {
      // Someone else's change got there first: show the latest underneath.
      router.refresh();
    }
  }

  const facts: Array<[string, string]> = [
    ["Assigned to", t.assigneeName ?? "Not given to anyone"],
    ["Due", t.dueAt ? dayTime(t.dueAt) : "No date set"],
    ["State", STATE_LABEL[t.status]],
  ];
  if (t.createdAt) facts.push(["Added", dayTime(t.createdAt)]);
  if (t.projectName) facts.push(["Project", t.projectName]);
  if (places.length > 1) facts.push(["Where", t.locationName ?? "Whole business"]);
  const open = t.status !== "done";
  return (
    <section aria-label="Task" className="flex flex-col gap-4 rounded-[20px] border border-teal-brand bg-white px-5 py-5">
      <div className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col gap-1.5">
          <span className="flex flex-wrap items-center gap-1.5">
            <StatusPill tone={STATE_TONE[t.status]}>{STATE_LABEL[t.status]}</StatusPill>
            {pill && open && <StatusPill tone={pill.tone}>{pill.text}</StatusPill>}
          </span>
          <h2 className="font-sans text-[19px] font-semibold leading-tight text-ink-heading">{t.title}</h2>
          {t.detail && <p className="text-[13.5px] leading-relaxed text-neutral-700">{t.detail}</p>}
        </span>
        <button type="button" onClick={onClose} aria-label="Close this task" className="tap flex h-11 w-11 flex-none items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-100">
          <Icon name="close" size={18} />
        </button>
      </div>

      {editing ? (
        <div className="flex flex-col gap-2.5 rounded-panel bg-neutral-100 px-4 py-3">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
              Who has it
              <select value={who} onChange={(e) => setWho(e.target.value)} className={fieldClass}>
                <option value="">Anyone on the team</option>
                {team.filter((m) => worksAt(m, place)).map((m) => (
                  <option key={m.membershipId} value={m.membershipId}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
              Needed by
              <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={fieldClass} />
            </label>
            {places.length > 1 && (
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
                  <option value="">The whole business</option>
                  {places.map((p) => (
                    <option key={p.id} value={p.id}>
                      At {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {(projects.length > 0 || t.projectId) && (
              <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
                Project
                <select value={project} onChange={(e) => setProject(e.target.value)} className={fieldClass}>
                  <option value="">Not part of a project</option>
                  {t.projectId && !projects.some((p) => p.id === t.projectId) && <option value={t.projectId}>{t.projectName ?? "Its project"}</option>}
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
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
            <button type="button" onClick={save} disabled={busy === `edit:${t.id}`} className={`${primaryAction} disabled:opacity-60`}>
              {busy === `edit:${t.id}` ? "Saving the change..." : "Save the change"}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setError(null);
              }}
              className="tap flex min-h-[44px] items-center px-3 text-[13.5px] font-semibold text-neutral-700"
            >
              Keep it as it is
            </button>
          </span>
        </div>
      ) : (
        <dl className="grid grid-cols-2 gap-3 rounded-panel bg-neutral-100 px-4 py-3 sm:grid-cols-4">
          {facts.map(([k, v]) => (
            <div key={k} className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-neutral-600">{k}</dt>
              <dd className="truncate text-[13.5px] font-semibold text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      )}

      {src && (
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-neutral-700">
          Came from a {src.label.toLowerCase()}.
          {src.href && t.sourceId && (
            <Link href={src.href(t.sourceId)} className="tap flex min-h-[44px] items-center font-bold text-teal-dark">
              Open the {src.label.toLowerCase()}
            </Link>
          )}
          <span className="basis-full text-xs text-neutral-600">
            Completing this task does not change the {src.label.toLowerCase()} itself. Do that from the {src.label.toLowerCase()}.
          </span>
        </p>
      )}

      <span className="flex flex-wrap items-center gap-1.5">
        <span className="min-w-0 flex-1">{actions}</span>
        {canChange && open && !editing && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="tap flex min-h-[44px] items-center justify-center rounded-[10px] border border-line-brand px-3 text-[12.5px] font-bold text-teal-800 hover:border-teal-brand"
          >
            Change who, when or where
          </button>
        )}
      </span>

      <Comments taskId={t.id} comments={comments} onPosted={() => setHeard((n) => n + 1)} loading={history === null} />

      <div className="flex flex-col gap-1.5 border-t border-neutral-100 pt-3">
        <span className="text-xs font-semibold text-neutral-600">What has happened</span>
        {history === null ? (
          <span className="text-[12.5px] text-neutral-600">Reading the history...</span>
        ) : history.length === 0 ? (
          <span className="text-[12.5px] text-neutral-600">No history recorded yet.</span>
        ) : (
          <ol className="flex flex-col gap-1">
            {history.map((h, i) => (
              <li key={i} className="flex gap-3 text-[12.5px]">
                <span className="num w-[92px] flex-none text-neutral-600">{dayTime(h.at)}</span>
                <span className="min-w-0 text-ink">{h.text}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

interface Comment {
  id: string;
  at: string;
  who: string;
  mine: boolean;
  body: string;
}

// Notes on a task, oldest first, from whoever is working it (6.2). Kept
// with the task; nothing is sent anywhere else.
function Comments({ taskId, comments, onPosted, loading }: { taskId: string; comments: Comment[]; onPosted: () => void; loading: boolean }) {
  const { run, busy, error, setError } = useOfficeAction();
  const [text, setText] = useState("");
  async function post() {
    if (!text.trim()) return setError("Write something first.");
    const ok = await run(`comment:${taskId}`, { action: "comment_task", taskId, body: text.trim() });
    if (ok) {
      setText("");
      onPosted();
    }
  }
  return (
    <div className="flex flex-col gap-2 border-t border-neutral-100 pt-3">
      <span className="text-xs font-semibold text-neutral-600">Notes{comments.length > 0 ? ` (${comments.length})` : ""}</span>
      {!loading && comments.length === 0 && <span className="text-[12.5px] text-neutral-600">No notes yet. Add what the next person needs to know.</span>}
      {comments.length > 0 && (
        <ol className="flex flex-col gap-2">
          {comments.map((c) => (
            <li key={c.id} className={`flex flex-col gap-0.5 rounded-[12px] px-3 py-2 ${c.mine ? "bg-teal-50" : "bg-neutral-100"}`}>
              <span className="text-xs text-neutral-600">
                <strong className="font-semibold text-ink">{c.mine ? "You" : c.who}</strong> · {dayTime(c.at)}
              </span>
              <span className="whitespace-pre-wrap break-words text-[13.5px] text-ink">{c.body}</span>
            </li>
          ))}
        </ol>
      )}
      <label className="sr-only" htmlFor={`note-${taskId}`}>
        Add a note to this task
      </label>
      <textarea
        id={`note-${taskId}`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={2}
        maxLength={1000}
        placeholder="What should the team know about this?"
        className={fieldClass}
      />
      {error && (
        <p role="alert" className="text-[13px] font-semibold text-danger-ink">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={post}
        disabled={busy === `comment:${taskId}`}
        className="tap flex min-h-[44px] items-center justify-center self-start rounded-[10px] border border-line-brand px-3.5 text-[13px] font-bold text-teal-800 hover:border-teal-brand disabled:opacity-60"
      >
        {busy === `comment:${taskId}` ? "Posting your note..." : "Post note"}
      </button>
    </div>
  );
}
