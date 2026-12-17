import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, primaryAction } from "@/components/shell/Page";
import { Avatar, StatusPill, Tag, type Tone } from "@/components/shell/Parts";
import { Icon, type IconName } from "@/components/shell/icons";
import { AttendanceButton, Shortcuts } from "@/components/office/OfficeForms";
import MyHours from "@/components/office/MyHours";
import { MODULES, officeTabs } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { supabaseServer } from "@/lib/supabase";
import { formatGHS } from "@/lib/money";
import { loadCommandCentre } from "@/lib/office/command-centre";
import { loadSchedule } from "@/lib/office/schedule";
import {
  KIND_LABEL,
  ROLE_LABEL,
  decidersFor,
  loadApprovals,
  loadDeciders,
  loadMyHours,
  loadAttendance,
  loadMembers,
  loadTasks,
  officeContext,
  type ApprovalItem,
  type BoardTask,
  type Decider,
  type OfficeContext,
} from "@/lib/office/load";

export const dynamic = "force-dynamic";

// Office, Overview (Office, People & Operations spec v1.0, 5; formerly
// Today, Modules M2). "Your business should run well, whether you are there
// or not."
//
// Where an owner starts the day: what needs them first, then the work in
// hand, then who is here and what is on. A member of staff gets their own
// day instead: their hours, their tasks and the requests they have made.
// That is a privacy rule as much as a layout one; a cashier has no business
// seeing what the team spent or who asked for Friday off (OFF-MOB-026).

const ACCRA = "Africa/Accra";
const accraDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: ACCRA });
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: ACCRA, hour: "2-digit", minute: "2-digit" });
const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short" });

/** "23 days", "5 hrs", for how long something has waited. */
function age(iso: string): string {
  const hours = Math.max(0, (Date.now() - new Date(iso).getTime()) / 3600e3);
  if (hours < 1) return "under an hour";
  if (hours < 24) return `${Math.round(hours)} hr${Math.round(hours) === 1 ? "" : "s"}`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** Business days late by the calendar in Accra: due yesterday is 1 day. */
function daysLate(dueIso: string): string {
  const due = accraDay(new Date(dueIso));
  const today = accraDay(new Date());
  const days = Math.round((new Date(today).getTime() - new Date(due).getTime()) / 864e5);
  return days < 1 ? "a few hours" : `${days} day${days === 1 ? "" : "s"}`;
}

/** "Amanda", "Amanda or Kofi", "Amanda, Kofi or Ama". */
function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

function greeting(): string {
  const hour = Number(new Date().toLocaleTimeString("en-GB", { timeZone: ACCRA, hour: "2-digit", hour12: false }));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

export default async function OfficeToday({ searchParams }: { searchParams: { new?: string } }) {
  await checkPageAccess("/work");
  const ctx = await officeContext();
  // A business that holds nothing Office carries has no Office. Send it to
  // where it can add something, as Services and Shop do.
  if (ctx === "not_included") redirect("/grow");
  if (ctx === "signed_out" || ctx === "unreadable") {
    return (
      <ModulePage identity={MODULES.office}>
        <EmptyState
          title={ctx === "signed_out" ? "Sign in to see your work." : "We could not open Office just now."}
          detail={ctx === "signed_out" ? "We send a code to the WhatsApp number your business is set up with." : "Refresh in a moment. Nothing has changed."}
        />
      </ModulePage>
    );
  }
  // An old link to the Overview's task form goes to Work, where tasks live.
  if (searchParams.new === "task") redirect("/work/board?new=task");
  return ctx.runsThePlace ? <ManagerToday ctx={ctx} /> : <StaffToday ctx={ctx} />;
}

// ------------------------------------------------------------ the business --

async function ManagerToday({ ctx }: { ctx: OfficeContext }) {
  const m = ctx.modules;
  const db = supabaseServer();
  const [members, tasks, approvals, attendance, centre, schedule, projects] = await Promise.all([
    loadMembers(ctx.businessId),
    m.tasks ? loadTasks(ctx) : Promise.resolve([] as BoardTask[]),
    m.approvals ? loadApprovals(ctx) : Promise.resolve([] as ApprovalItem[]),
    m.attendance ? loadAttendance(ctx.businessId) : Promise.resolve(null),
    m.commandCentre ? loadCommandCentre(ctx.businessId).catch(() => null) : Promise.resolve(null),
    m.schedule ? loadSchedule(ctx.businessId).catch(() => []) : Promise.resolve([]),
    m.projects ? db.rpc("business_projects", { p_business: ctx.businessId }) : Promise.resolve({ data: null }),
  ]);

  const now = Date.now();
  const today = accraDay(new Date());
  const open = tasks.filter((t) => t.status !== "done");
  // Due today and overdue overlap on purpose (spec v1.0, 5.2; OE08): a task
  // due at nine this morning is both. The cards are never added together.
  const dueToday = open.filter((t) => t.dueAt && accraDay(new Date(t.dueAt)) === today);
  const overdue = open
    .filter((t) => t.dueAt && new Date(t.dueAt).getTime() < now)
    .sort((a, b) => new Date(a.dueAt!).getTime() - new Date(b.dueAt!).getTime());

  // Two counts from one request model (spec v1.0, 5.2 and 9.1; OE06, OE07).
  // "Needs your approval" is what this person can decide right now; the
  // rest are still pending in the business, often their own, and the owner
  // should know about them even when somebody else has to say yes.
  const pending = approvals.filter((a) => a.status === "requested");
  const mine = pending.filter((a) => a.canDecide);
  const others = pending.filter((a) => !a.canDecide);
  const deciders = others.length > 0 ? await loadDeciders(members).catch(() => [] as Decider[]) : [];

  const inNow = attendance ? members.filter((p) => attendance.get(p.membershipId)?.inSince) : [];
  const onLeave = attendance ? members.filter((p) => attendance.get(p.membershipId)?.onLeaveUntil) : [];
  const meIn = attendance?.get(ctx.membershipId)?.inSince ?? null;

  const figures: Array<{ label: string; value: string; sub: string; href?: string; tone?: "bad" | "warn" }> = [];
  if (m.tasks) {
    figures.push({
      label: "Due today",
      value: String(dueToday.length),
      sub: dueToday.length === 1 ? "Task due today" : "Tasks due today",
      href: "/work/board",
    });
    figures.push({
      label: "Overdue work",
      value: String(overdue.length),
      sub: overdue.length ? "Needs follow-up" : "Nothing late",
      href: "/work/board",
      tone: overdue.length ? "warn" : undefined,
    });
  }
  if (m.approvals)
    figures.push({
      label: "Needs your approval",
      value: String(mine.length),
      sub: others.length
        ? `${others.length} other request${others.length === 1 ? "" : "s"} pending`
        : mine.length
          ? `${formatGHS(mine.reduce((n, a) => n + (a.amount ?? 0), 0))} in all`
          : "Nothing else pending",
      href: "/work/approvals",
      tone: mine.length ? "warn" : undefined,
    });
  if (attendance)
    figures.push({
      label: "Checked in",
      value: `${inNow.length} of ${members.length}`,
      sub: onLeave.length ? `${onLeave.length} on approved leave` : `${members.length} team member${members.length === 1 ? "" : "s"}`,
      href: "/team",
    });

  // Needs attention: one line per record, its next action beside it
  // (spec v1.0, 5.2). Decisions this person can make first, then late work,
  // oldest first, then requests waiting on someone else, then today's work.
  type Line = { id: string; icon: IconName; tone: string; title: string; sub: string; href: string; cta: string };
  const lines: Line[] = [
    ...mine.slice(0, 5).map((a) => ({
      id: a.id,
      icon: "shield" as IconName,
      tone: "bg-gold-100 text-gold-700",
      title: `${a.amount !== null ? `${formatGHS(a.amount)} ` : ""}${(KIND_LABEL[a.kind] ?? a.kind).toLowerCase()} from ${a.requesterName}`,
      sub: `Waiting ${age(a.createdAt)}${a.receipt ? ` · Receipt ${a.receipt}` : ""}`,
      href: `/work/approvals?id=${a.id}`,
      cta: "Review request",
    })),
    ...overdue.slice(0, 4).map((t) => ({
      id: t.id,
      icon: "alert" as IconName,
      tone: "bg-danger-tint text-danger-ink",
      title: t.title,
      sub: `${t.assigneeName ?? "Not given to anyone"} · ${daysLate(t.dueAt!)} overdue`,
      href: `/work/board?task=${t.id}`,
      cta: "Review task",
    })),
    ...others.slice(0, 4).map((a) => {
      const can = decidersFor(a, deciders);
      const who = a.isOwnRequest ? "Another authorized person must decide." : `Asked by ${a.requesterName}.`;
      const next = can.length
        ? `${listNames(can)} can decide it.`
        : "Nobody on the team can decide it yet. Give someone approval rights on Team.";
      return {
        id: a.id,
        icon: "clock" as IconName,
        tone: "bg-neutral-100 text-neutral-700",
        title: `${a.amount !== null ? `${formatGHS(a.amount)} ` : ""}${(KIND_LABEL[a.kind] ?? a.kind).toLowerCase()} awaiting approval`,
        sub: `Pending ${age(a.createdAt)} · ${who} ${next}`,
        href: `/work/approvals?id=${a.id}`,
        cta: "View request",
      };
    }),
    ...dueToday
      .filter((t) => !overdue.includes(t))
      .slice(0, 4)
      .map((t) => ({
        id: t.id,
        icon: "clipboard" as IconName,
        tone: "bg-teal-50 text-teal-800",
        title: t.title,
        sub: `${t.assigneeName ?? "Not given to anyone"} · due today at ${clock(t.dueAt!)}`,
        href: `/work/board?task=${t.id}`,
        cta: "Open task",
      })),
  ];

  const jobs = ((projects.data ?? []) as Array<Record<string, unknown>>).map((p) => ({
    id: p.id as string,
    name: p.name as string,
    dueOn: (p.due_on as string | null) ?? null,
    done: Number(p.tasks_done ?? 0),
    total: Number(p.tasks_total ?? 0),
    stepsDone: Number(p.milestones_reached ?? 0),
    steps: Number(p.milestones_total ?? 0),
    next: (p.next_milestone as string | null) ?? null,
  }));
  const people = (jobId: string) =>
    Array.from(new Set(tasks.filter((t) => t.projectId === jobId && t.assigneeName).map((t) => t.assigneeName as string))).slice(0, 4);

  const todaysSchedule = schedule.filter((e) => accraDay(new Date(e.at)) === today);
  const recent = tasks
    .filter((t) => t.status === "done" && t.doneAt)
    .sort((a, b) => (a.doneAt! < b.doneAt! ? 1 : -1))
    .slice(0, 4);
  const first = ctx.personName.split(/\s+/)[0] || ctx.personName;
  const team = members.map((p) => ({ membershipId: p.membershipId, name: p.name }));
  const neverHadWork = m.tasks && tasks.length === 0;

  return (
    <ModulePage
      identity={MODULES.office}
      tabs={officeTabs(ctx.capabilities, "/work", { runsThePlace: true, waiting: mine.length })}
      action={
        m.tasks ? (
          <Link href="/work/board?new=task" className={primaryAction}>
            <Icon name="plus" size={16} />
            Assign work
          </Link>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-[18px]">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-col gap-1">
            <span className="text-[13px] text-neutral-600">
              {new Date().toLocaleDateString("en-GB", { timeZone: ACCRA, weekday: "long", day: "numeric", month: "long" })}
              {/* Tasks and requests carry a place (0217). With a place picked
                  in the top bar, work at other places is left out and
                  whole-business work stays in. */}
              {" · "}
              {ctx.placeFilter
                ? `${ctx.places.find((p) => p.id === ctx.placeFilter)?.name ?? ctx.locationName ?? "This place"}, with whole-business work`
                : ctx.places.length > 1
                  ? "Whole business, every place"
                  : ctx.locationName ?? "Whole business"}
            </span>
            <h2 className="font-heading text-[24px] font-medium leading-tight text-ink-heading">
              {greeting()}, {first}.
            </h2>
            <p className="text-[14px] text-neutral-700">Here is what is happening in your business today.</p>
          </div>
          {centre && centre.openShifts.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {centre.openShifts.map((s) => (
                <StatusPill key={s.id} tone="ok">
                  {s.locationName ?? "A till"} selling since {clock(s.openedAt)}
                </StatusPill>
              ))}
            </div>
          )}
        </div>

        {figures.length > 0 && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {figures.map((f) => {
              const body = (
                <>
                  <span className="text-[12.5px] text-neutral-600">{f.label}</span>
                  <span className="num font-heading text-[26px] font-medium leading-none text-ink-heading">{f.value}</span>
                  <span className={`text-xs ${f.tone === "bad" ? "text-danger-ink" : f.tone === "warn" ? "text-gold-dark" : "text-neutral-600"}`}>{f.sub}</span>
                </>
              );
              return f.href ? (
                <Link key={f.label} href={f.href} className="tap flex flex-col gap-1.5 rounded-[18px] border border-line-brand bg-white px-4 py-3.5 hover:border-teal-brand">
                  {body}
                </Link>
              ) : (
                <div key={f.label} className="flex flex-col gap-1.5 rounded-[18px] border border-line-brand bg-white px-4 py-3.5">
                  {body}
                </div>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex flex-col gap-4">
            <Card title="Needs attention">
              {neverHadWork && lines.length === 0 ? (
                <div className="flex flex-col items-start gap-2">
                  <p className="text-[14px] font-semibold text-ink">Keep track of what needs to get done.</p>
                  <p className="text-[13px] text-neutral-600">Write down a job, give it to someone and set when it is needed. It costs nothing.</p>
                  <Link href="/work/board?new=task" className={primaryAction}>
                    <Icon name="plus" size={16} />
                    Create a task
                  </Link>
                </div>
              ) : lines.length === 0 ? (
                <div className="flex flex-col items-start gap-1.5">
                  <p className="text-[14px] font-semibold text-ink">You&apos;re all caught up.</p>
                  <p className="text-[13px] text-neutral-600">Nothing late, nothing due today and no decisions waiting.</p>
                  {m.tasks && (
                    <Link href="/work/board" className="tap flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-dark">
                      View upcoming work
                    </Link>
                  )}
                </div>
              ) : (
                <div className="flex flex-col">
                  {lines.map((p, i) => (
                    <div key={p.id} className={`flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:gap-3 ${i > 0 ? "border-t border-neutral-100" : ""}`}>
                      <span className="flex min-w-0 flex-1 items-start gap-3">
                        <span className={`flex h-[34px] w-[34px] flex-none items-center justify-center rounded-[10px] ${p.tone}`}>
                          <Icon name={p.icon} size={17} />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="text-[14px] font-semibold text-ink">{p.title}</span>
                          <span className="text-[12.5px] leading-snug text-neutral-600">{p.sub}</span>
                        </span>
                      </span>
                      <Link
                        href={p.href}
                        className="tap flex min-h-[44px] flex-none items-center justify-center self-start rounded-[10px] border border-line-brand px-3.5 text-[13px] font-bold text-teal-800 hover:border-teal-brand sm:self-center"
                      >
                        {p.cta}
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {m.projects && jobs.length > 0 && (
              <Card title="Jobs in progress" aside={<Link href="/work/board" className="tap text-[13px] font-semibold text-teal-dark">Open Work</Link>}>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {jobs.map((j) => {
                    const total = j.total || j.steps;
                    const done = j.total ? j.done : j.stepsDone;
                    const pct = total ? Math.round((done / total) * 100) : 0;
                    return (
                      <div key={j.id} className="flex flex-col gap-1.5 rounded-panel bg-neutral-100 px-3.5 py-3">
                        <span className="text-[13.5px] font-semibold text-ink">{j.name}</span>
                        <span className="text-xs text-neutral-600">
                          {total ? `${done} of ${total} ${j.total ? "tasks" : "steps"}` : "No steps yet"}
                          {j.dueOn ? ` · due ${shortDay(j.dueOn)}` : ""}
                        </span>
                        <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-white">
                          <span className="block h-full rounded-full bg-teal-600" style={{ width: `${pct}%` }} />
                        </span>
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs text-neutral-600">{j.next ? `Next: ${j.next}` : "Every step reached"}</span>
                          <span className="flex -space-x-1.5">
                            {people(j.id).map((n) => (
                              <span key={n} className="rounded-full ring-2 ring-neutral-100">
                                <Avatar name={n} size={24} />
                              </span>
                            ))}
                          </span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </Card>
            )}

            {recent.length > 0 && (
              <Card title="Recently completed">
                <div className="flex flex-col gap-2">
                  {recent.map((t) => (
                    <span key={t.id} className="flex items-baseline justify-between gap-3 text-[13px]">
                      <span className="min-w-0 truncate text-ink">{t.title}</span>
                      <span className="flex-none text-xs text-neutral-600">
                        {t.assigneeName ? `${t.assigneeName} · ` : ""}
                        {shortDay(t.doneAt!)}
                      </span>
                    </span>
                  ))}
                </div>
              </Card>
            )}
          </div>

          <div className="flex flex-col gap-4">
            {attendance && (
              <Card title="Team today" aside={<Link href="/team" className="tap text-[13px] font-semibold text-teal-dark">View team</Link>}>
                <div className="flex flex-col gap-2.5">
                  {members.slice(0, 8).map((p) => {
                    const a = attendance.get(p.membershipId);
                    // No schedule is kept yet, so a missing check-in is only
                    // that. It is never called absent or late (spec v1.0, 8.2).
                    const st: { text: string; tone: Tone } = a?.inSince
                      ? { text: `Checked in ${clock(a.inSince)}`, tone: "ok" }
                      : a?.onLeaveUntil
                        ? { text: `On leave until ${shortDay(a.onLeaveUntil)}`, tone: "info" }
                        : { text: "Not checked in", tone: "mute" };
                    return (
                      <div key={p.membershipId} className="flex items-center gap-2.5">
                        <Avatar name={p.name} size={30} />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-[13px] font-semibold text-ink">{p.name}</span>
                          <span className="truncate text-xs text-neutral-600">
                            {ROLE_LABEL[p.roleKey] ?? p.roleKey}
                            {a?.inAt ? ` · ${a.inAt}` : ""}
                          </span>
                        </span>
                        <StatusPill tone={st.tone}>{st.text}</StatusPill>
                      </div>
                    );
                  })}
                  {members.length > 8 && <span className="text-xs text-neutral-600">And {members.length - 8} more on Team</span>}
                </div>
              </Card>
            )}

            {m.attendance && (
              <Card title="Your attendance">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13.5px] text-ink">{meIn ? `Checked in at ${clock(meIn)}.` : "You have not checked in today."}</span>
                  <AttendanceButton checkedIn={Boolean(meIn)} compact />
                </div>
              </Card>
            )}

            {m.schedule && todaysSchedule.length > 0 && (
              <Card title="On today">
                <div className="flex flex-col gap-2">
                  {todaysSchedule.slice(0, 8).map((e) => (
                    <div key={e.id} className="flex items-baseline gap-2.5 text-[13px]">
                      <strong className="num w-11 flex-none text-ink">{e.timed ? clock(e.at) : "Day"}</strong>
                      <span className="min-w-0 flex-1 text-ink">
                        {e.title}
                        {e.who && <span className="text-neutral-600"> · {e.who}</span>}
                      </span>
                      {e.kind === "booking" && <Tag>Services</Tag>}
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {centre && (
              <Card title="The last 7 days">
                <div className="grid grid-cols-3 gap-2">
                  <Pulse label="Tasks done" value={String(centre.pulse.tasksDone7d)} />
                  <Pulse label="Hours worked" value={String(centre.pulse.hoursWorked7d)} />
                  <Pulse label="Spent" value={formatGHS(centre.pulse.spend7d)} />
                </div>
              </Card>
            )}

            <Shortcuts modules={m} runsThePlace team={team} skipTask />
          </div>
        </div>
      </div>
    </ModulePage>
  );
}

// ------------------------------------------------------------- one person --

async function StaffToday({ ctx }: { ctx: OfficeContext }) {
  const m = ctx.modules;
  const [tasks, approvals, attendance, hours] = await Promise.all([
    m.tasks ? loadTasks(ctx) : Promise.resolve([] as BoardTask[]),
    m.approvals || m.leave || m.expenses || m.purchases ? loadApprovals(ctx) : Promise.resolve([]),
    m.attendance ? loadAttendance(ctx.businessId) : Promise.resolve(null),
    m.attendance ? loadMyHours(ctx).catch(() => null) : Promise.resolve(null),
  ]);
  const today = accraDay(new Date());
  const mine = tasks.filter((t) => t.status !== "done");
  // Hours fixes are listed under Your hours, beside the times they change.
  const myRequests = approvals.filter((a) => a.isOwnRequest && a.kind !== "attendance").slice(0, 8);
  const me = attendance?.get(ctx.membershipId);
  const first = ctx.personName.split(/\s+/)[0] || ctx.personName;

  return (
    <ModulePage identity={MODULES.office} title="Overview" tabs={officeTabs(ctx.capabilities, "/work", { runsThePlace: false })}>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex flex-col gap-4">
          <h2 className="font-heading text-[22px] font-medium leading-tight text-ink-heading">
            {greeting()}, {first}.
          </h2>
          {m.attendance && (
            <Card title="Your hours">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-[13.5px] text-ink">
                  {me?.inSince ? `Checked in at ${clock(me.inSince)}` : "You have not checked in today."}
                  {me && me.daysThisWeek > 0 && <span className="text-neutral-600"> · {me.daysThisWeek} day{me.daysThisWeek === 1 ? "" : "s"} this week</span>}
                </span>
                <AttendanceButton checkedIn={Boolean(me?.inSince)} />
              </div>
              {hours && (
                <div className="border-t border-neutral-100 pt-3">
                  <MyHours hours={hours} />
                </div>
              )}
            </Card>
          )}
          {m.tasks && (
            <Card title="Your work" aside={<Link href="/work/board" className="tap text-[13px] font-semibold text-teal-dark">Open Work</Link>}>
              {mine.length === 0 ? (
                <p className="text-sm text-neutral-600">Nothing on your list. You&apos;re all caught up.</p>
              ) : (
                <div className="flex flex-col">
                  {mine.slice(0, 10).map((t, i) => {
                    const late = t.dueAt && accraDay(new Date(t.dueAt)) < today;
                    return (
                      <div key={t.id} className={`flex items-center gap-3 py-2.5 ${i > 0 ? "border-t border-neutral-100" : ""}`}>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="text-[13.5px] font-semibold text-ink">{t.title}</span>
                          <span className="text-xs text-neutral-600">
                            {t.assigneeId ? "Yours" : "Anyone can pick this up"}
                            {t.dueAt ? ` · due ${shortDay(t.dueAt)}` : ""}
                          </span>
                        </span>
                        {late && <StatusPill tone="bad">Overdue</StatusPill>}
                        <Link href={`/work/board?task=${t.id}`} className="tap flex min-h-[44px] flex-none items-center text-[13px] font-bold text-teal-dark">
                          Open
                        </Link>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          )}
        </div>
        <div className="flex flex-col gap-4">
          {myRequests.length > 0 && (
            <Card title="What you asked for">
              <div className="flex flex-col gap-2.5">
                {myRequests.map((a) => (
                  <div key={a.id} className="flex items-center justify-between gap-2.5 text-[13px]">
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold text-ink">{KIND_LABEL[a.kind] ?? a.kind}</span>
                      {a.amount !== null && <span className="text-neutral-600"> · {formatGHS(a.amount)}</span>}
                      {a.decisionNote && <span className="block text-xs text-neutral-600">&ldquo;{a.decisionNote}&rdquo;</span>}
                    </span>
                    {/* Approved is not done: a refund agreed here is paid at the
                        till (spec v1.0, 9.2). */}
                    <StatusPill tone={a.status === "approved" ? "ok" : a.status === "rejected" ? "bad" : a.status === "cancelled" ? "mute" : "warn"}>
                      {a.status === "approved" ? "Approved" : a.status === "rejected" ? "Turned down" : a.status === "cancelled" ? "Taken back" : "Waiting for a decision"}
                    </StatusPill>
                  </div>
                ))}
              </div>
            </Card>
          )}
          <Shortcuts modules={m} runsThePlace={false} team={[]} />
        </div>
      </div>
    </ModulePage>
  );
}

// ---------------------------------------------------------------- pieces --

function Card({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-[18px] py-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-sans text-base font-semibold text-ink-heading">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Pulse({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="text-xs text-neutral-600">{label}</span>
      <strong className="num truncate font-sans text-[16px] text-ink font-semibold">{value}</strong>
    </span>
  );
}
