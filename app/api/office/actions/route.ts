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
