import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { currentPersonId } from "@/lib/auth/session";
import { currentWorkspace } from "@/lib/nav/workspace";
import { canEnterOffice, officeModules, type OfficeModules } from "@/lib/office/access";

// What every Office screen reads first (Modules M2): who is looking, what
// they run, and which parts of Office the business has. Today, Approvals,
// the Work board and People each add their own reads on top, so a screen
// pays only for what it shows.

export interface OfficeContext {
  businessId: string;
  membershipId: string;
  personName: string;
  roleKey: string | null;
  /** Owner or manager: a view of the business. Anyone else: their own day. */
  runsThePlace: boolean;
  modules: OfficeModules;
  capabilities: Set<string>;
  /** What this member may do: role plus live delegations (membership_authority),
   *  the same answer the database's require_permission gives. Used to count
   *  only the requests this person can actually decide. */
  permissions: Set<string>;
  places: Array<{ id: string; name: string }>;
  locationId: string | null;
  locationName: string | null;
}

export type OfficeLoad = OfficeContext | "signed_out" | "unreadable" | "not_included";

export async function officeContext(): Promise<OfficeLoad> {
  try {
    const personId = await currentPersonId();
    if (!personId) return "signed_out";
    const workspace = await currentWorkspace();
    if (!workspace) return "signed_out";
    if (!canEnterOffice(workspace.capabilities)) return "not_included";
    const { data: me } = await supabaseServer()
      .from("business_membership")
      .select("id, role:role_id(key)")
      .eq("person_id", personId)
      .eq("business_id", workspace.businessId)
      .eq("status", "active")
      .maybeSingle();
    if (!me) return "signed_out";
    const roleKey = (me.role as unknown as { key: string } | null)?.key ?? null;
    const authority = await supabaseServer().rpc("membership_authority", { p_membership: me.id });
    const permissions = new Set<string>(((authority.data as { permissions?: string[] } | null)?.permissions) ?? []);
    return {
      businessId: workspace.businessId,
      membershipId: me.id as string,
      personName: workspace.personName,
      roleKey,
      runsThePlace: roleKey === "owner" || roleKey === "manager",
      modules: officeModules(workspace.capabilities),
      capabilities: workspace.capabilities,
      permissions,
      places: workspace.places,
      locationId: workspace.locationId,
      locationName: workspace.locationName,
    };
  } catch {
    return "unreadable";
  }
}

// ------------------------------------------------------------------ people --

export interface Member {
  membershipId: string;
  name: string;
  roleKey: string;
}

/** Everyone active on the team, owner first. Names and roles only. */
export async function loadMembers(businessId: string): Promise<Member[]> {
  const { data } = await supabaseServer()
    .from("business_membership")
    .select("id, person:person_id(full_name), role:role_id(key)")
    .eq("business_id", businessId)
    .eq("status", "active")
    .limit(100);
  const rank: Record<string, number> = { owner: 0, manager: 1, accountant: 2, cashier: 3, staff: 4 };
  return (data ?? [])
    .map((m) => ({
      membershipId: m.id as string,
      name: (m.person as unknown as { full_name: string | null } | null)?.full_name ?? "A team member",
      roleKey: (m.role as unknown as { key: string } | null)?.key ?? "staff",
    }))
    .sort((a, b) => (rank[a.roleKey] ?? 9) - (rank[b.roleKey] ?? 9) || a.name.localeCompare(b.name));
}

// ------------------------------------------------------------------- tasks --

export interface BoardTask {
  id: string;
  title: string;
  detail: string | null;
  status: "open" | "in_progress" | "blocked" | "done";
  dueAt: string | null;
  /** When it was finished, for the Done column. */
  doneAt: string | null;
  sourceType: string | null;
  /** The record it came from, for a link back to it. */
  sourceId: string | null;
  createdAt: string | null;
  /** For update_task's check that nobody changed it meanwhile (0208). */
  updatedAt: string | null;
  projectId: string | null;
  projectName: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
}

/**
 * The board's tasks: everything open, and what was finished in the last 7
 * days. A manager sees the whole board; anyone else sees what is theirs and
 * what nobody has picked up, which is what the server lets them move.
 */
export async function loadTasks(ctx: OfficeContext): Promise<BoardTask[]> {
  const db = supabaseServer();
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
  const cols =
    "id, title, detail, status, due_at, created_at, updated_at, source_entity_type, source_entity_id, project_id, assigned_membership_id, project:project_id(name), assignee:assigned_membership_id(person:person_id(full_name))";
  const scope = <T extends { or: (f: string) => T }>(q: T) =>
    ctx.runsThePlace ? q : q.or(`assigned_membership_id.eq.${ctx.membershipId},assigned_membership_id.is.null`);
  const [open, done] = await Promise.all([
    scope(
      db.from("task").select(cols).eq("business_id", ctx.businessId).in("status", ["open", "in_progress", "blocked"])
    )
      .order("due_at", { ascending: true, nullsFirst: false })
      .limit(200),
    scope(db.from("task").select(cols).eq("business_id", ctx.businessId).eq("status", "done").gte("updated_at", weekAgo))
      .order("updated_at", { ascending: false })
      .limit(60),
  ]);
  // A routine's steps are tasks too (0208), but they are worked from the
  // routine's own checklist, not the task list: five ticks every morning
  // would bury the work that needs a decision (spec v1.0, 7).
  return [...(open.data ?? []), ...(done.data ?? [])].filter((t) => t.source_entity_type !== "routine_run").map((t) => ({
    id: t.id as string,
    title: t.title as string,
    detail: (t.detail as string | null) ?? null,
    status: t.status as BoardTask["status"],
    dueAt: (t.due_at as string | null) ?? null,
    doneAt: t.status === "done" ? (t.updated_at as string) : null,
    sourceType: (t.source_entity_type as string | null) ?? null,
    sourceId: (t.source_entity_id as string | null) ?? null,
    createdAt: (t.created_at as string | null) ?? null,
    updatedAt: (t.updated_at as string | null) ?? null,
    projectId: (t.project_id as string | null) ?? null,
    projectName: (t.project as unknown as { name: string } | null)?.name ?? null,
    assigneeId: (t.assigned_membership_id as string | null) ?? null,
    assigneeName:
      (t.assignee as unknown as { person: { full_name: string | null } | null } | null)?.person?.full_name ?? null,
  }));
}

// --------------------------------------------------------------- approvals --

export interface ApprovalItem {
  id: string;
  kind: string;
  amount: number | null;
  status: "requested" | "approved" | "rejected" | string;
  createdAt: string;
  decidedAt: string | null;
  requesterName: string;
  requesterId: string | null;
  requesterRole: string | null;
  reason: string | null;
  decisionNote: string | null;
  deciderName: string | null;
  /** The receipt of the sale a refund or discount is for. */
  receipt: string | null;
  /** What came back with a refund, as the cashier said (0128). */
  returned: "restock" | "damaged" | "not_returned" | null;
  isOwnRequest: boolean;
  /** Waiting, not this person's own, and they hold the permission the
   *  database asks for on this kind. "Needs your approval" counts these. */
  canDecide: boolean;
  /** The business's own threshold for this kind, if it set one. */
  ruleAbove: number | null;
  /** For time off: the days asked for. */
  days: { from: string; to: string } | null;
}

/** What is waiting, and what was decided in the last 30 days. */
export async function loadApprovals(ctx: OfficeContext): Promise<ApprovalItem[]> {
  const db = supabaseServer();
  const monthAgo = new Date(Date.now() - 30 * 864e5).toISOString();
  const cols =
    "id, kind, amount, status, created_at, decided_at, note, requested_by, source_entity_type, source_entity_id, requester:requested_by(person:person_id(full_name), role:role_id(key)), decider:decided_by(person:person_id(full_name))";
  const [waiting, decided, rules] = await Promise.all([
    db.from("approval_request").select(cols).eq("business_id", ctx.businessId).eq("status", "requested").order("created_at", { ascending: true }).limit(60),
    db
      .from("approval_request")
      .select(cols)
      .eq("business_id", ctx.businessId)
      .neq("status", "requested")
      .gte("decided_at", monthAgo)
      .order("decided_at", { ascending: false })
      .limit(60),
    db.from("approval_rule").select("kind, threshold_amount").eq("business_id", ctx.businessId).eq("active", true),
  ]);
  const rows = [...(waiting.data ?? []), ...(decided.data ?? [])];

  // Which sale a refund is for, by its receipt number, so nobody decides blind.
  const saleIds = rows.filter((a) => a.source_entity_type === "sale" && a.source_entity_id).map((a) => a.source_entity_id as string);
  const receipts = new Map<string, string>();
  if (saleIds.length > 0) {
    const { data: sales } = await db.from("sale").select("id, receipt_number").eq("business_id", ctx.businessId).in("id", saleIds);
    for (const s of sales ?? []) receipts.set(s.id as string, s.receipt_number as string);
  }
  // Read on their own, so Approvals still opens on a database without them:
  // what came back with a refund (0128) and the decider's note (0139).
  const extra = new Map<string, { return_condition?: string | null; decision_note?: string | null }>();
  if (rows.length > 0) {
    const ids = rows.map((r) => r.id as string);
    const { data: withNotes, error } = await db.from("approval_request").select("id, return_condition, decision_note").in("id", ids);
    if (!error) for (const r of withNotes ?? []) extra.set(r.id as string, r);
    else {
      const { data: conds } = await db.from("approval_request").select("id, return_condition").in("id", ids);
      for (const r of conds ?? []) extra.set(r.id as string, r);
    }
  }
  // Money spent keeps its "what for" on the expense, not the request.
  const spentOn = new Map<string, string>();
  const expenseIds = rows.filter((a) => a.kind === "expense").map((a) => a.id as string);
  if (expenseIds.length > 0) {
    const { data: spent } = await db.from("expense").select("approval_id, detail").in("approval_id", expenseIds);
    for (const x of spent ?? []) if (x.detail) spentOn.set(x.approval_id as string, x.detail as string);
  }
  // Time off keeps its days on the absence it will become (0061).
  const daysOff = new Map<string, { from: string; to: string }>();
  const leaveIds = rows.filter((a) => a.kind === "leave").map((a) => a.id as string);
  if (leaveIds.length > 0) {
    const { data: off } = await db.from("staff_time_off").select("approval_id, starts_at, ends_at").in("approval_id", leaveIds);
    for (const o of off ?? []) daysOff.set(o.approval_id as string, { from: o.starts_at as string, to: o.ends_at as string });
  }
  const ruleFor = new Map<string, number>();
  for (const r of rules.data ?? []) ruleFor.set(r.kind as string, Number(r.threshold_amount));

  return rows.map((a) => {
    const requester = a.requester as unknown as { person: { full_name: string } | null; role: { key: string } | null } | null;
    const decider = a.decider as unknown as { person: { full_name: string } | null } | null;
    const more = extra.get(a.id as string);
    return {
      id: a.id as string,
      kind: a.kind as string,
      amount: a.amount === null ? null : Number(a.amount),
      status: a.status as string,
      createdAt: a.created_at as string,
      decidedAt: (a.decided_at as string | null) ?? null,
      requesterName: requester?.person?.full_name ?? "A team member",
      requesterId: (a.requested_by as string | null) ?? null,
      requesterRole: requester?.role?.key ?? null,
      reason: (a.note as string | null) ?? spentOn.get(a.id as string) ?? null,
      decisionNote: more?.decision_note ?? null,
      deciderName: decider?.person?.full_name ?? null,
      receipt: a.source_entity_id ? (receipts.get(a.source_entity_id as string) ?? null) : null,
      returned: (more?.return_condition as ApprovalItem["returned"]) ?? null,
      isOwnRequest: a.requested_by === ctx.membershipId,
      canDecide:
        a.status === "requested" &&
        a.requested_by !== ctx.membershipId &&
        ctx.permissions.has(decidePermission(a.kind as string)),
      ruleAbove: ruleFor.get(a.kind as string) ?? null,
      days: daysOff.get(a.id as string) ?? null,
    };
  });
}

/** The permission decide_approval asks for (0128): money going back or a
 *  sale changing needs refunds.approve, everything else approvals.decide. */
export function decidePermission(kind: string): string {
  return kind === "refund" || kind === "void" || kind === "discount" ? "refunds.approve" : "approvals.decide";
}

/** A member and what they may decide, read through membership_authority so
 *  a delegation counts as much as a role does. */
export interface Decider {
  membershipId: string;
  name: string;
  permissions: Set<string>;
}

/**
 * The team's possible deciders. Asked only when something is waiting on
 * someone other than the viewer, so the screen can say "Amanda can decide
 * it" or, when nobody can, that it is stuck. The members list is owner and
 * managers first, which is who holds these by default; a larger team is
 * asked about its first eight.
 */
export async function loadDeciders(members: Member[]): Promise<Decider[]> {
  const db = supabaseServer();
  return Promise.all(
    members.slice(0, 8).map(async (m) => {
      const { data } = await db.rpc("membership_authority", { p_membership: m.membershipId });
      return {
        membershipId: m.membershipId,
        name: m.name,
        permissions: new Set<string>(((data as { permissions?: string[] } | null)?.permissions) ?? []),
      };
    })
  );
}

/** Who, other than the person who asked, could decide this request. */
export function decidersFor(a: Pick<ApprovalItem, "kind" | "requesterId">, deciders: Decider[]): string[] {
  const need = decidePermission(a.kind);
  return deciders.filter((d) => d.membershipId !== a.requesterId && d.permissions.has(need)).map((d) => d.name);
}

// ------------------------------------------------------------- attendance --

export interface PersonToday {
  membershipId: string;
  /** Checked in and not out yet. */
  inSince: string | null;
  inAt: string | null;
  /** Agreed time off covering today. */
  onLeaveUntil: string | null;
  /** Days with a check-in in the last 7, and closed hours in them. */
  daysThisWeek: number;
  hoursThisWeek: number;
}

/** Who is here, who is away, and the week so far, for every member. */
export async function loadAttendance(businessId: string): Promise<Map<string, PersonToday>> {
  const db = supabaseServer();
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 864e5).toISOString();
  const [records, leave] = await Promise.all([
    db
      .from("attendance_record")
      .select("membership_id, check_in, check_out, location:location_id(name)")
      .eq("business_id", businessId)
      .gte("check_in", weekAgo)
      .order("check_in", { ascending: true })
      .limit(2000),
    db
      .from("staff_time_off")
      .select("membership_id, starts_at, ends_at")
      .eq("business_id", businessId)
      .eq("status", "approved")
      .lte("starts_at", now.toISOString())
      .gte("ends_at", now.toISOString())
      .limit(100),
  ]);
  const out = new Map<string, PersonToday>();
  const get = (id: string) => {
    let p = out.get(id);
    if (!p) {
      p = { membershipId: id, inSince: null, inAt: null, onLeaveUntil: null, daysThisWeek: 0, hoursThisWeek: 0 };
      out.set(id, p);
    }
    return p;
  };
  const days = new Map<string, Set<string>>();
  for (const r of records.data ?? []) {
    const id = r.membership_id as string;
    const p = get(id);
    const day = new Date(r.check_in as string).toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
    if (!days.has(id)) days.set(id, new Set());
    days.get(id)!.add(day);
    if (r.check_out) {
      p.hoursThisWeek += (new Date(r.check_out as string).getTime() - new Date(r.check_in as string).getTime()) / 3600e3;
    } else {
      p.inSince = r.check_in as string;
      p.inAt = (r.location as unknown as { name: string } | null)?.name ?? null;
    }
  }
  days.forEach((set, id) => {
    get(id).daysThisWeek = set.size;
  });
  for (const l of leave.data ?? []) get(l.membership_id as string).onLeaveUntil = l.ends_at as string;
  out.forEach((p) => {
    p.hoursThisWeek = Math.round(p.hoursThisWeek * 10) / 10;
  });
  return out;
}

// ------------------------------------------------------------------ labels --

export const KIND_LABEL: Record<string, string> = {
  expense: "Money spent",
  refund: "Refund",
  discount: "Discount",
  purchase: "Purchase",
  leave: "Time off",
  void: "Cancelled sale",
};

export const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  manager: "Manager",
  cashier: "Cashier",
  accountant: "Accountant",
  staff: "Staff",
};

// ---------------------------------------------------------------- routines --

export interface RoutineStep {
  taskId: string;
  title: string;
  done: boolean;
  doneAt: string | null;
}

export interface RoutineRun {
  id: string;
  runDate: string;
  steps: RoutineStep[];
}

export interface Routine {
  id: string;
  name: string;
  steps: string[];
  active: boolean;
  revision: number;
  locationId: string | null;
  locationName: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  today: RoutineRun | null;
  /** Earlier runs in the last 14 days, newest first. */
  recent: Array<{ runDate: string; done: number; total: number }>;
}

/** The business's routines, each with today's run and the last two weeks. */
export async function loadRoutines(ctx: OfficeContext): Promise<Routine[]> {
  const db = supabaseServer();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
  const since = new Date(Date.now() - 14 * 864e5).toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
  const [{ data: routines, error }, { data: runs }] = await Promise.all([
    db
      .from("routine")
      .select("id, name, steps, active, revision, location_id, assigned_membership_id, location:location_id(name), assignee:assigned_membership_id(person:person_id(full_name))")
      .eq("business_id", ctx.businessId)
      .order("created_at", { ascending: true })
      .limit(50),
    db.from("routine_run").select("id, routine_id, run_date").eq("business_id", ctx.businessId).gte("run_date", since).order("run_date", { ascending: false }).limit(500),
  ]);
  if (error) throw new Error(error.message);
  const runIds = (runs ?? []).map((r) => r.id as string);
  const stepsByRun = new Map<string, RoutineStep[]>();
  if (runIds.length > 0) {
    const { data: tasks } = await db
      .from("task")
      .select("id, title, status, updated_at, source_entity_id, created_at")
      .eq("business_id", ctx.businessId)
      .eq("source_entity_type", "routine_run")
      .in("source_entity_id", runIds)
      .neq("status", "cancelled")
      .limit(2000);
    for (const t of tasks ?? []) {
      const list = stepsByRun.get(t.source_entity_id as string) ?? [];
      list.push({ taskId: t.id as string, title: t.title as string, done: t.status === "done", doneAt: t.status === "done" ? (t.updated_at as string) : null });
      stepsByRun.set(t.source_entity_id as string, list);
    }
  }
  return (routines ?? []).map((r) => {
    const steps = ((r.steps as string[] | null) ?? []).map(String);
    const mine = (runs ?? []).filter((x) => x.routine_id === r.id);
    const todayRun = mine.find((x) => x.run_date === today);
    // Steps in the order the routine lists them; a step dropped from the
    // routine since keeps its place at the end of an old run.
    const order = (list: RoutineStep[]) =>
      [...list].sort((a, b) => {
        const ia = steps.indexOf(a.title), ib = steps.indexOf(b.title);
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
      });
    return {
      id: r.id as string,
      name: r.name as string,
      steps,
      active: Boolean(r.active),
      revision: Number(r.revision ?? 1),
      locationId: (r.location_id as string | null) ?? null,
      locationName: (r.location as unknown as { name: string } | null)?.name ?? null,
      assigneeId: (r.assigned_membership_id as string | null) ?? null,
      assigneeName: (r.assignee as unknown as { person: { full_name: string | null } | null } | null)?.person?.full_name ?? null,
      today: todayRun ? { id: todayRun.id as string, runDate: todayRun.run_date as string, steps: order(stepsByRun.get(todayRun.id as string) ?? []) } : null,
      recent: mine
        .filter((x) => x.run_date !== today)
        .map((x) => {
          const list = stepsByRun.get(x.id as string) ?? [];
          return { runDate: x.run_date as string, done: list.filter((s) => s.done).length, total: list.length };
        }),
    };
  });
}

// ----------------------------------------------------- attendance, by day --

export interface AttendanceSession {
  id: string;
  membershipId: string;
  checkIn: string;
  checkOut: string | null;
  source: string;
  locationName: string | null;
  corrections: Array<{ at: string; by: string; reason: string; was: { in: string | null; out: string | null } }>;
}

export interface TillShift {
  id: string;
  membershipId: string;
  openedAt: string;
  closedAt: string | null;
  locationName: string | null;
}

/**
 * One business day in Accra: every attendance session that touches it, the
 * till shifts opened that day, and approved leave covering it. Kept as
 * three lists on purpose (spec v1.0, 8.2): a till shift is cash handling,
 * attendance is the person's working time, and neither stands in for the
 * other.
 */
export async function loadAttendanceDay(businessId: string, day: string) {
  const db = supabaseServer();
  // Accra is UTC all year, so the business day is the UTC day.
  const start = `${day}T00:00:00Z`;
  const end = new Date(new Date(start).getTime() + 864e5).toISOString();
  const [sessions, shifts, leave] = await Promise.all([
    db
      .from("attendance_record")
      .select("id, membership_id, check_in, check_out, source, location:location_id(name)")
      .eq("business_id", businessId)
      .lt("check_in", end)
      .or(`check_out.is.null,check_out.gte.${start}`)
      .order("check_in", { ascending: true })
      .limit(500),
    db
      .from("pos_shift")
      .select("id, cashier_membership_id, opened_at, closed_at, location:location_id(name)")
      .eq("business_id", businessId)
      .gte("opened_at", start)
      .lt("opened_at", end)
      .order("opened_at", { ascending: true })
      .limit(200),
    db
      .from("staff_time_off")
      .select("membership_id, starts_at, ends_at")
      .eq("business_id", businessId)
      .eq("status", "approved")
      .lt("starts_at", end)
      .gte("ends_at", start)
      .limit(200),
  ]);
  const ids = (sessions.data ?? []).map((s) => s.id as string);
  const corrections = new Map<string, AttendanceSession["corrections"]>();
  if (ids.length > 0) {
    const { data } = await db
      .from("attendance_correction")
      .select("record_id, created_at, reason, original_check_in, original_check_out, by:corrected_by(person:person_id(full_name))")
      .eq("business_id", businessId)
      .in("record_id", ids)
      .order("created_at", { ascending: true });
    for (const c of data ?? []) {
      const list = corrections.get(c.record_id as string) ?? [];
      list.push({
        at: c.created_at as string,
        by: (c.by as unknown as { person: { full_name: string | null } | null } | null)?.person?.full_name ?? "A manager",
        reason: c.reason as string,
        was: { in: (c.original_check_in as string | null) ?? null, out: (c.original_check_out as string | null) ?? null },
      });
      corrections.set(c.record_id as string, list);
    }
  }
  return {
    sessions: (sessions.data ?? []).map(
      (s): AttendanceSession => ({
        id: s.id as string,
        membershipId: s.membership_id as string,
        checkIn: s.check_in as string,
        checkOut: (s.check_out as string | null) ?? null,
        source: (s.source as string) ?? "manual",
        locationName: (s.location as unknown as { name: string } | null)?.name ?? null,
        corrections: corrections.get(s.id as string) ?? [],
      })
    ),
    shifts: (shifts.data ?? []).map(
      (s): TillShift => ({
        id: s.id as string,
        membershipId: s.cashier_membership_id as string,
        openedAt: s.opened_at as string,
        closedAt: (s.closed_at as string | null) ?? null,
        locationName: (s.location as unknown as { name: string } | null)?.name ?? null,
      })
    ),
    onLeave: new Set((leave.data ?? []).map((l) => l.membership_id as string)),
  };
}
