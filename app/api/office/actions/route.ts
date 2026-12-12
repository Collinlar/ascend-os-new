// Office actions: complete a task, submit an expense, decide an approval,
// check in or out. One route because they share the same membership
// resolution and each is a single small write.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { supabaseServer } from "@/lib/supabase";
import { effectiveAccess } from "@/lib/domains/entitlements";
import { OFFICE_ACTIONS, actionAllowed } from "@/lib/office/access";
import { withAuthority } from "@/lib/authority/with-authority";
import { deniedByDatabase } from "@/lib/authority/denied";

interface Body {
  action?:
    | "create_task"
    | "complete_task"
    | "move_task"
    | "update_task"
    | "task_history"
    | "correct_attendance"
    | "save_routine"
    | "start_routine"
    | "submit_expense"
    | "decide_approval"
    | "attendance"
    | "request_leave"
    | "create_project"
    | "request_purchase"
    | "change_role"
    | "save_location"
    | "assign_booking";
  taskId?: string;
  /** move_task: the column it goes to. */
  status?: "open" | "in_progress" | "blocked" | "done";
  title?: string;
  assigneeMembershipId?: string;
  dueAt?: string;
  startsAt?: string;
  endsAt?: string;
  name?: string;
  dueOn?: string;
  milestones?: Array<{ title?: string; dueOn?: string }>;
  supplier?: string;
  membershipId?: string;
  roleKey?: string;
  locationId?: string;
  address?: string;
  city?: string;
  bookingId?: string;
  amount?: number;
  category?: string;
  detail?: string;
  approvalId?: string;
  approved?: boolean;
  note?: string;
  /** update_task: null gives it to nobody; undefined leaves it. */
  assignTo?: string | null;
  expectedUpdatedAt?: string;
  /** correct_attendance */
  recordId?: string;
  checkIn?: string;
  checkOut?: string | null;
  reason?: string;
  /** routines */
  routineId?: string;
  steps?: string[];
  active?: boolean;
}

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json(
      { error: "Your session timed out. Verify your WhatsApp number to continue." },
      { status: 401 }
    );
  }

  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }

  const db = supabaseServer();
  const membership = await activeMembership<{ id: string; business_id: string; location_scope: string | null }>(personId, "id, business_id, location_scope");
  if (!membership) {
    return NextResponse.json(
      { error: "You do not have access to a business yet." },
      { status: 403 }
    );
  }

  const businessId = membership.business_id as string;
  const membershipId = membership.id as string;

  // The page is gated the same way, but an endpoint is a door of its own:
  // hiding a link does not stop a request. Each action names the
  // capabilities that earn it (lib/office/access.ts), so a till business can
  // still decide a refund and check in, and a business that never took
  // Office cannot open a project or ask to buy something by calling this
  // directly.
  const action = body.action ?? "";
  if (action in OFFICE_ACTIONS && OFFICE_ACTIONS[action] !== null) {
    const access = await effectiveAccess(businessId).catch(() => null);
    if (!access) {
      return NextResponse.json(
        { error: "We could not check what your business has just now. Tap again in a moment." },
        { status: 503 }
      );
    }
    if (!actionAllowed(access.capabilities, action)) {
      return NextResponse.json(
        { error: "That is part of Office, and your business has not added it yet." },
        { status: 403 }
      );
    }
  }

  // Work has to be able to get into Office. Until now the board could
  // complete a task and nothing anywhere could create one, which is why the
  // table has been empty since it was built.
  if (body.action === "create_task") {
    const title = (body.title ?? "").trim();
    if (title.length < 2) {
      return NextResponse.json(
        { error: "Say what needs doing." },
        { status: 422 }
      );
    }

    // An assignee has to be someone on this team. The service-role client
    // bypasses RLS, so a membership id in a request proves nothing until it
    // has been checked against the business.
    let assignee: string | null = null;
    if (body.assigneeMembershipId) {
      const { data: member } = await db
        .from("business_membership")
        .select("id")
        .eq("id", body.assigneeMembershipId)
        .eq("business_id", businessId)
        .eq("status", "active")
        .maybeSingle();
      if (!member) {
        return NextResponse.json(
          { error: "That person is not on your team." },
          { status: 422 }
        );
      }
      assignee = member.id;
      // Handing work to somebody else is a manager's call (spec v1.0, 10;
      // OE10). Anyone may write a task for themselves or for whoever picks
      // it up; only an owner or a manager gives it to a named colleague.
      if (assignee !== membershipId) {
        const { data: me } = await db.from("business_membership").select("role:role_id(key)").eq("id", membershipId).maybeSingle();
        const roleKey = (me?.role as unknown as { key: string } | null)?.key;
        if (roleKey !== "owner" && roleKey !== "manager") {
          return NextResponse.json(
            { error: "Only an owner or a manager can give work to someone else. Leave it for anyone, or take it yourself." },
            { status: 403 }
          );
        }
      }
    }

    const { data, error } = await db.rpc("create_linked_task", {
      p: {
        business_id: businessId,
        title,
        detail: (body.detail ?? "").trim() || null,
        assigned_membership_id: assignee ?? "",
        due_at: body.dueAt || "",
        created_by: membershipId,
      },
    });

    if (error) {

      const denied = deniedByDatabase(error);

      if (denied) return denied;
      console.error("create_task failed:", error.message);
      return NextResponse.json(
        { error: "We could not save that just now. Tap again in a moment." },
        { status: 500 }
      );
    }

    return NextResponse.json({ taskId: data.task_id, duplicate: data.duplicate });
  }

  if (body.action === "complete_task") {
    if (!body.taskId) {
      return NextResponse.json({ error: "Pick a task." }, { status: 422 });
    }
    // The change and its event in one transaction, and a task from another
    // business is refused in the database, not just here (0071).
    const { data, error } = await db.rpc("complete_task", {
      p: {
        business_id: businessId,
        task_id: body.taskId,
        actor_membership_id: membershipId,
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      if (/task_not_found|invalid input syntax/.test(error.message)) {
        return NextResponse.json({ error: "We could not find that task." }, { status: 404 });
      }
      console.error("complete_task failed:", error.message);
      return NextResponse.json(
        { error: "We could not mark that done just now. Tap again in a moment." },
        { status: 500 }
      );
    }

    return NextResponse.json({ status: "done", unchanged: Boolean(data.unchanged) });
  }

  // Moving work across the Work board (Modules M2, 0139). An owner or a
  // manager moves anything; anyone else moves only work that is theirs or
  // nobody's, the same tasks the board shows them.
  if (body.action === "move_task") {
    if (!body.taskId || !body.status) {
      return NextResponse.json({ error: "Pick a task and where it goes." }, { status: 422 });
    }
    const [{ data: task }, { data: me }] = await Promise.all([
      db.from("task").select("id, assigned_membership_id").eq("id", body.taskId).eq("business_id", businessId).maybeSingle(),
      db.from("business_membership").select("role:role_id(key)").eq("id", membershipId).maybeSingle(),
    ]);
    if (!task) {
      return NextResponse.json({ error: "We could not find that task." }, { status: 404 });
    }
    const roleKey = (me?.role as unknown as { key: string } | null)?.key;
    const runsThePlace = roleKey === "owner" || roleKey === "manager";
    if (!runsThePlace && task.assigned_membership_id && task.assigned_membership_id !== membershipId) {
      return NextResponse.json(
        { error: "That task is someone else's. Ask your manager to move it." },
        { status: 403 }
      );
    }
    const { data, error } = await db.rpc("set_task_status", {
      p: {
        business_id: businessId,
        task_id: task.id,
        status: body.status,
        actor_membership_id: membershipId,
        channel: "business_web",
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      if (/status_invalid/.test(error.message)) {
        return NextResponse.json({ error: "Tasks go to To do, In progress, Waiting or Done." }, { status: 422 });
      }
      if (/task_cancelled/.test(error.message)) {
        return NextResponse.json({ error: "That task was called off with its order or booking, so it stays closed." }, { status: 409 });
      }
      if (/task_not_found/.test(error.message)) {
        return NextResponse.json({ error: "We could not find that task." }, { status: 404 });
      }
      console.error("move_task failed:", error.message);
      return NextResponse.json({ error: "We could not move that just now. Tap again in a moment." }, { status: 500 });
    }
    return NextResponse.json({ status: data.status, unchanged: Boolean(data.unchanged) });
  }

  // Give a task to someone else or change when it is due (Office spec v1.0,
  // 6.1). The database decides who may (owner or manager) and refuses a
  // change made from a screen that is out of date (0208).
  if (body.action === "update_task") {
    if (!body.taskId) return NextResponse.json({ error: "Pick a task." }, { status: 422 });
    const p: Record<string, unknown> = {
      business_id: businessId,
      task_id: body.taskId,
      actor_membership_id: membershipId,
      expected_updated_at: body.expectedUpdatedAt ?? "",
    };
    if (body.assignTo !== undefined) p.assigned_membership_id = body.assignTo ?? "";
    // dueAt null clears the date; absent leaves it.
    if ("dueAt" in body) p.due_at = body.dueAt ?? "";
    const { data, error } = await db.rpc("update_task", { p });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      const said: Record<string, [string, number]> = {
        task_not_found: ["We could not find that task.", 404],
        not_allowed: ["Only an owner or a manager can change who has a task or when it is due.", 403],
        task_closed: ["That task is finished. Reopen it first if it needs more work.", 409],
        task_changed: ["Someone changed this task a moment ago. We have loaded the latest. Check it and try again.", 409],
        not_on_this_team: ["That person is not on your team.", 422],
      };
      const key = Object.keys(said).find((k) => error.message.includes(k));
      if (key) return NextResponse.json({ error: said[key][0] }, { status: said[key][1] });
      console.error("update_task failed:", error.message);
      return NextResponse.json({ error: "We could not save that change just now. Tap again in a moment." }, { status: 500 });
    }
    return NextResponse.json({ unchanged: Boolean(data.unchanged), updatedAt: data.updated_at });
  }

  // What has happened to one task, oldest first: added, moved, given to
  // someone, due date changed, completed (6.2). Read from the events the
  // database writes with each change, so it cannot disagree with the task.
  if (body.action === "task_history") {
    if (!body.taskId) return NextResponse.json({ error: "Pick a task." }, { status: 422 });
    const [{ data: task }, { data: me }] = await Promise.all([
      db.from("task").select("id, created_at, created_by, assigned_membership_id").eq("id", body.taskId).eq("business_id", businessId).maybeSingle(),
      db.from("business_membership").select("role:role_id(key)").eq("id", membershipId).maybeSingle(),
    ]);
    if (!task) return NextResponse.json({ error: "We could not find that task." }, { status: 404 });
    const roleKey = (me?.role as unknown as { key: string } | null)?.key;
    if (roleKey !== "owner" && roleKey !== "manager" && task.assigned_membership_id && task.assigned_membership_id !== membershipId) {
      return NextResponse.json({ error: "That task is someone else's." }, { status: 403 });
    }
    const { data: events } = await db
      .from("event_outbox")
      .select("event_type, actor_membership_id, payload, occurred_at")
      .eq("business_id", businessId)
      .eq("entity_type", "task")
      .eq("entity_id", task.id)
      .order("occurred_at", { ascending: true })
      .limit(100);
    const ids = new Set<string>();
    if (task.created_by) ids.add(task.created_by as string);
    for (const e of events ?? []) {
      if (e.actor_membership_id) ids.add(e.actor_membership_id as string);
      const a = (e.payload as { assignee?: { from?: string | null; to?: string | null } } | null)?.assignee;
      if (a?.from) ids.add(a.from);
      if (a?.to) ids.add(a.to);
    }
    const names = new Map<string, string>();
    if (ids.size > 0) {
      const { data: people } = await db
        .from("business_membership")
        .select("id, person:person_id(full_name)")
        .eq("business_id", businessId)
        .in("id", Array.from(ids));
      for (const m of people ?? []) {
        const n = (m.person as unknown as { full_name: string | null } | null)?.full_name;
        if (n) names.set(m.id as string, n);
      }
    }
    const who = (id: unknown) => (typeof id === "string" ? names.get(id) ?? "A team member" : null);
    const day = (iso: unknown) =>
      typeof iso === "string"
        ? new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
        : null;
    const STATE: Record<string, string> = { open: "To do", in_progress: "In progress", blocked: "Waiting", done: "Completed" };
    const entries: Array<{ at: string; text: string }> = [
      { at: task.created_at as string, text: `${who(task.created_by)} added it` },
    ];
    if (!task.created_by) entries[0].text = "Added from a booking, order or routine";
    for (const e of events ?? []) {
      const actor = who(e.actor_membership_id) ?? "Someone, not recorded";
      const p = (e.payload ?? {}) as {
        from?: string;
        to?: string;
        assignee?: { from?: string | null; to?: string | null };
        due?: { from?: string | null; to?: string | null };
      };
      const lines: string[] = [];
      if (e.event_type === "office.task.completed") lines.push(`${actor} completed it`);
      else if (e.event_type === "office.task.moved")
        lines.push(p.to === "open" && p.from === "done" ? `${actor} reopened it` : `${actor} moved it to ${STATE[p.to ?? ""] ?? p.to}`);
      else if (e.event_type === "office.task.updated") {
        if (p.assignee) {
          const from = p.assignee.from ? `, from ${who(p.assignee.from)}` : "";
          lines.push(
            p.assignee.to && p.assignee.to === e.actor_membership_id
              ? `${actor} took it on${from}`
              : `${actor} gave it to ${who(p.assignee.to) ?? "anyone on the team"}${from}`
          );
        }
        if (p.due) lines.push(`${actor} changed when it is due to ${day(p.due.to) ?? "no date"}${p.due.from ? `, from ${day(p.due.from)}` : ""}`);
      }
      for (const text of lines) entries.push({ at: e.occurred_at as string, text });
    }
    return NextResponse.json({ entries });
  }

  // Fix a forgotten check-out or add hours nothing recorded (8.2). The
  // database keeps the times as first recorded beside the correction.
  if (body.action === "correct_attendance") {
    const { data, error } = await db.rpc("correct_attendance", {
      p: {
        business_id: businessId,
        actor_membership_id: membershipId,
        record_id: body.recordId ?? "",
        membership_id: body.membershipId ?? "",
        check_in: body.checkIn ?? "",
        check_out: body.checkOut ?? "",
        reason: body.reason ?? "",
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      const said: Record<string, [string, number]> = {
        not_allowed: ["Only an owner or a manager can correct hours.", 403],
        reason_needed: ["Say why the hours are being corrected. It stays with the record.", 422],
        check_in_needed: ["Say when they started.", 422],
        out_before_in: ["The finish time has to be after the start.", 422],
        in_the_future: ["Those times have not happened yet.", 422],
        record_not_found: ["We could not find that record.", 404],
        not_on_this_team: ["That person is not on your team.", 422],
        not_your_own: ["Someone else has to correct your own hours. Ask the owner.", 403],
        attendance_overlaps: ["Those times overlap hours already recorded for them. Correct that record instead.", 409],
      };
      const key = Object.keys(said).find((k) => error.message.includes(k));
      if (key) return NextResponse.json({ error: said[key][0] }, { status: said[key][1] });
      console.error("correct_attendance failed:", error.message);
      return NextResponse.json({ error: "We could not save that correction just now. Tap again in a moment." }, { status: 500 });
    }
    return NextResponse.json({ recordId: data.record_id, correctionId: data.correction_id });
  }

  // Routines (7): write the checklist once, start it each day.
  if (body.action === "save_routine" || body.action === "start_routine") {
    const fn = body.action;
    const p =
      fn === "save_routine"
        ? {
            business_id: businessId,
            actor_membership_id: membershipId,
            routine_id: body.routineId ?? "",
            name: body.name ?? "",
            steps: body.steps ?? [],
            location_id: body.locationId ?? "",
            assigned_membership_id: body.assigneeMembershipId ?? "",
            ...(typeof body.active === "boolean" ? { active: body.active } : {}),
          }
        : { business_id: businessId, actor_membership_id: membershipId, routine_id: body.routineId ?? "" };
    const { data, error } = await db.rpc(fn, { p });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      const said: Record<string, [string, number]> = {
        not_allowed: [fn === "save_routine" ? "Only an owner or a manager can set up a routine." : "You are not on this team.", 403],
        routine_needs_a_name: ["Give the routine a name, like Daily opening.", 422],
        routine_needs_steps: ["Add at least one step, one per line.", 422],
        routine_too_long: ["Keep a routine to 30 steps or fewer. Split a long one in two.", 422],
        routine_steps_repeat: ["Two steps say the same thing. Make each one different.", 422],
        not_on_this_team: ["That person is not on your team.", 422],
        location_not_found: ["Pick one of your places.", 422],
        routine_not_found: ["We could not find that routine.", 404],
        routine_paused: ["This routine is paused. Turn it back on to start it.", 409],
      };
      const key = Object.keys(said).find((k) => error.message.includes(k));
      if (key) return NextResponse.json({ error: said[key][0] }, { status: said[key][1] });
      console.error(`${fn} failed:`, error.message);
      return NextResponse.json({ error: "We could not save that just now. Tap again in a moment." }, { status: 500 });
    }
    return NextResponse.json(fn === "save_routine" ? { routineId: data.routine_id } : { runId: data.run_id, duplicate: Boolean(data.duplicate) });
  }

  if (body.action === "submit_expense") {
    if (!(Number(body.amount) > 0)) {
      return NextResponse.json(
        { error: "Enter how much was spent." },
        { status: 422 }
      );
    }
    if (!(body.detail ?? "").trim()) {
      return NextResponse.json(
        { error: "Say what the money was for." },
        { status: 422 }
      );
    }

    const { data, error } = await db.rpc("submit_expense", {
      p: {
        business_id: businessId,
        membership_id: membershipId,
        amount: body.amount,
        category: body.category ?? null,
        detail: body.detail,
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      return NextResponse.json(
        { error: "We could not record that just now. Tap again in a moment." },
        { status: 500 }
      );
    }
    return NextResponse.json({
      expenseId: data.expense_id,
      needsApproval: data.needs_approval,
    });
  }

  if (body.action === "decide_approval") {
    if (!body.approvalId) {
      return NextResponse.json({ error: "Pick a request." }, { status: 422 });
    }
    const { data: approval } = await db
      .from("approval_request")
      .select("id, business_id")
      .eq("id", body.approvalId)
      .maybeSingle();
    if (!approval || approval.business_id !== businessId) {
      return NextResponse.json({ error: "We could not find that request." }, { status: 404 });
    }

    // Turning something down says why, so the person who asked is not left
    // guessing (Modules M2).
    const decisionNote = (body.note ?? "").trim();
    if (!body.approved && decisionNote.length < 2) {
      return NextResponse.json(
        { error: "Say why you are turning it down. They see your note." },
        { status: 422 }
      );
    }
    // No note to decide_approval: it would write over the reason the person
    // gave when they asked. The decider's words go in their own column (0139).
    const { data, error } = await db.rpc("decide_approval", {
      p: {
        approval_id: approval.id,
        decider_membership_id: membershipId,
        approved: body.approved ?? false,
        note: null,
      },
    });

    if (error) {

      const denied = deniedByDatabase(error);

      if (denied) return denied;
      if (/cannot_approve_own_request/.test(error.message)) {
        return NextResponse.json(
          { error: "You cannot approve your own request. Someone else must." },
          { status: 403 }
        );
      }
      if (/already_decided/.test(error.message)) {
        return NextResponse.json(
          { error: "Someone already decided this one." },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: "We could not save that decision. Tap again in a moment." },
        { status: 500 }
      );
    }

    if (decisionNote) {
      // Read on its own terms: a database without 0139 still decides, it
      // only keeps no note.
      const { error: noteError } = await db
        .from("approval_request")
        .update({ decision_note: decisionNote.slice(0, 500) })
        .eq("id", approval.id)
        .eq("business_id", businessId);
      if (noteError) console.error("decision_note not saved:", noteError.message);
    }

    return NextResponse.json({ approved: data.approved });
  }

  if (body.action === "attendance") {
    const { data, error } = await db.rpc("record_attendance", {
      p: {
        business_id: businessId,
        membership_id: membershipId,
        client_ref: `att:${membershipId}:${Date.now()}`,
        source: "mobile",
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      return NextResponse.json(
        { error: "We could not record that. Tap again in a moment." },
        { status: 500 }
      );
    }

    // The event is written by record_attendance, in the same transaction as
    // the check-in itself (0071).
    return NextResponse.json({ action: data.action });
  }

  // Asking for time off. The record and its approval are made together in
  // the database, so a request can never exist without the decision that
  // governs it.
  if (body.action === "request_leave") {
    if (!body.startsAt || !body.endsAt) {
      return NextResponse.json(
        { error: "Say which days you need off." },
        { status: 422 }
      );
    }
    const { data, error } = await db.rpc("request_time_off", {
      p: {
        business_id: businessId,
        membership_id: membershipId,
        starts_at: body.startsAt,
        ends_at: body.endsAt,
        reason: body.detail ?? "",
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      if (/leave_overlaps_existing/.test(error.message)) {
        return NextResponse.json(
          { error: "You already have time off booked over those days." },
          { status: 409 }
        );
      }
      if (/leave_ends_before_it_starts/.test(error.message)) {
        return NextResponse.json(
          { error: "The last day cannot be before the first." },
          { status: 422 }
        );
      }
      console.error("request_leave failed:", error.message);
      return NextResponse.json(
        { error: "We could not send that request. Tap again in a moment." },
        { status: 500 }
      );
    }
    return NextResponse.json({ timeOffId: data.time_off_id });
  }

  if (body.action === "create_project") {
    const { data, error } = await db.rpc("create_project", {
      p: {
        business_id: businessId,
        name: body.name ?? "",
        detail: body.detail ?? "",
        due_on: body.dueOn ?? "",
        created_by: membershipId,
        milestones: (body.milestones ?? [])
          .filter((m) => (m.title ?? "").trim())
          .map((m) => ({ title: m.title, due_on: m.dueOn ?? "" })),
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      if (/project_needs_a_name/.test(error.message)) {
        return NextResponse.json({ error: "Give the job a name." }, { status: 422 });
      }
      console.error("create_project failed:", error.message);
      return NextResponse.json(
        { error: "We could not save that job. Tap again in a moment." },
        { status: 500 }
      );
    }
    return NextResponse.json({ projectId: data.project_id, milestones: data.milestones });
  }

  if (body.action === "request_purchase") {
    const { data, error } = await db.rpc("request_purchase", {
      p: {
        business_id: businessId,
        membership_id: membershipId,
        detail: body.detail ?? "",
        amount: body.amount ?? "",
        supplier: body.supplier ?? "",
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      if (/purchase_needs_a_description/.test(error.message)) {
        return NextResponse.json({ error: "Say what you need to buy." }, { status: 422 });
      }
      if (/purchase_needs_an_amount/.test(error.message)) {
        return NextResponse.json({ error: "Say roughly what it costs." }, { status: 422 });
      }
      console.error("request_purchase failed:", error.message);
      return NextResponse.json(
        { error: "We could not send that request. Tap again in a moment." },
        { status: 500 }
      );
    }
    return NextResponse.json({ approvalId: data.approval_id });
  }

  // Who may change a role is decided in the database, because the rule
  // (only an owner makes managers, nobody changes the owner) has to hold
  // whichever screen is asking.
  if (body.action === "change_role") {
    const { error } = await db.rpc("change_member_role", {
      p: {
        membership_id: body.membershipId ?? "",
        actor_membership_id: membershipId,
        role_key: body.roleKey ?? "",
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      const said: Record<string, string> = {
        cannot_change_the_owner: "The owner's own role cannot be changed.",
        cannot_make_another_owner: "A business has one owner.",
        only_the_owner_makes_managers: "Only the owner can make somebody a manager.",
        not_allowed: "Only the owner or a manager can change roles.",
        not_your_business: "That person is not on your team.",
        unknown_role: "Pick one of the roles listed.",
        // Round 6, S2 (0160): an Ascend operator's access comes only from
        // the owner's approval, and is never turned into a team role.
        operator_role_is_fixed: "Someone from Ascend keeps their setup access until it ends or you remove it under Ascend access. It cannot become a team role.",
        operator_role_only_by_approval: "Setup access for Ascend is given only by approving their proposal, not as a team role.",
      };
      const key = Object.keys(said).find((k) => error.message.includes(k));
      return NextResponse.json(
        { error: key ? said[key] : "We could not change that role. Tap again." },
        { status: key ? 422 : 500 }
      );
    }
    return NextResponse.json({ changed: true });
  }

  if (body.action === "save_location") {
    const { data, error } = await db.rpc("save_location", {
      p: {
        business_id: businessId,
        // Who is changing it, so the database can check (0079).
        actor_membership_id: membershipId,
        location_id: body.locationId ?? "",
        name: body.name ?? "",
        address: body.address ?? "",
        city: body.city ?? "",
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      if (/location_needs_a_name/.test(error.message)) {
        return NextResponse.json({ error: "Give this place a name." }, { status: 422 });
      }
      if (/cannot_close_the_last_location/.test(error.message)) {
        return NextResponse.json(
          { error: "You need somewhere to trade from. Add another before closing this one." },
          { status: 422 }
        );
      }
      console.error("save_location failed:", error.message);
      return NextResponse.json(
        { error: "We could not save that. Tap again in a moment." },
        { status: 500 }
      );
    }
    return NextResponse.json({ locationId: data.location_id });
  }

  if (body.action === "assign_booking") {
    const { data, error } = await db.rpc("assign_booking", {
      p: {
        booking_id: body.bookingId ?? "",
        membership_id: body.membershipId ?? "",
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      if (/provider_is_on_leave/.test(error.message)) {
        return NextResponse.json(
          { error: "They have time off agreed over that booking." },
          { status: 409 }
        );
      }
      if (/not_on_this_team/.test(error.message)) {
        return NextResponse.json({ error: "That person is not on your team." }, { status: 422 });
      }
      console.error("assign_booking failed:", error.message);
      return NextResponse.json(
        { error: "We could not assign that booking. Tap again in a moment." },
        { status: 500 }
      );
    }
    return NextResponse.json({ assignedTo: data.assigned_to });
  }

  return NextResponse.json({ error: "That is not an action we handle." }, { status: 422 });
}

export const POST = withAuthority("office/actions", "POST", handlePOST);
