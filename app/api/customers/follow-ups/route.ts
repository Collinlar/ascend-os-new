// Follow-ups (Customers spec v1.0, 8; 0210): tasks from the Work Core that
// point at a customer. Create one, finish one with how it went, or (owners
// and managers) change who has it and when it is due through Office's own
// update_task, so both places keep one history.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { deniedByDatabase } from "@/lib/authority/denied";

export const dynamic = "force-dynamic";

interface Body {
  action?: "create" | "complete" | "update" | "move";
  /** create: what the follow-up is about (a suggestion), so it is never added twice. */
  aboutType?: string;
  aboutId?: string;
  customerId?: string;
  title?: string;
  detail?: string;
  dueAt?: string | null;
  /** create: "" for anyone on the team; absent for the writer. update: null for nobody. */
  assignTo?: string | null;
  taskId?: string;
  outcome?: string;
  outcomeNote?: string;
  nextTitle?: string;
  nextDueAt?: string;
  expectedUpdatedAt?: string;
}

const SAID: Record<string, [string, number]> = {
  not_allowed: ["You are not on this team.", 403],
  customer_not_found: ["We could not find that customer.", 404],
  followup_needs_a_reason: ["Say what the follow-up is for, like Ask about the quotation.", 422],
  not_on_this_team: ["That person is not on your team.", 422],
  only_managers_assign: ["Only an owner or a manager can give a follow-up to someone else. Take it yourself, or leave it for anyone.", 403],
  task_not_found: ["We could not find that follow-up.", 404],
  someone_elses: ["That follow-up is someone else's. Ask your manager to finish it.", 403],
  outcome_needed: ["Say how it went before finishing it.", 422],
  task_cancelled: ["That follow-up was called off, so it stays closed.", 409],
  task_closed: ["That follow-up is finished already.", 409],
  about_not_found: ["That invoice or quotation is not this customer's.", 422],
  task_changed: ["Someone changed this follow-up a moment ago. We have loaded the latest. Check it and try again.", 409],
};

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Sign in again to save it." }, { status: 401 });
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  const membership = await activeMembership<{ id: string; business_id: string }>(personId, "id, business_id");
  if (!membership) return NextResponse.json({ error: "You do not have access to a business yet." }, { status: 403 });
  const db = supabaseServer();
  const base = { business_id: membership.business_id, actor_membership_id: membership.id };

  let call;
  if (body.action === "create") {
    const p: Record<string, unknown> = { ...base, customer_id: body.customerId ?? "", title: body.title ?? "", detail: body.detail ?? "", due_at: body.dueAt ?? "" };
    if (body.assignTo !== undefined) p.assigned_membership_id = body.assignTo ?? "";
    if (body.aboutId) {
      p.about_type = body.aboutType ?? "document";
      p.about_id = body.aboutId;
    }
    call = await db.rpc("create_followup", { p });
  } else if (body.action === "complete") {
    call = await db.rpc("complete_followup", {
      p: { ...base, task_id: body.taskId ?? "", outcome: body.outcome ?? "", outcome_note: body.outcomeNote ?? "", next_title: body.nextTitle ?? "", next_due_at: body.nextDueAt ?? "" },
    });
  } else if (body.action === "move") {
    // The person it belongs to moves its day (0212); owners and managers move any.
    call = await db.rpc("move_followup", {
      p: { ...base, task_id: body.taskId ?? "", due_at: body.dueAt ?? "", expected_updated_at: body.expectedUpdatedAt ?? "" },
    });
    if (call.error && /someone_elses/.test(call.error.message)) {
      return NextResponse.json({ error: "That follow-up is someone else's. Ask them or your manager to move it." }, { status: 403 });
    }
    if (call.error && /move_followup|could not find the function|schema cache/.test(call.error.message)) {
      return NextResponse.json({ error: "Changing the day switches on once this week's database update has run." }, { status: 503 });
    }
  } else if (body.action === "update") {
    // Only follow-ups go through here, never another kind of task.
    const { data: task } = await db.from("task").select("id").eq("id", body.taskId ?? "").eq("business_id", membership.business_id).eq("source_entity_type", "customer").maybeSingle();
    if (!task) return NextResponse.json({ error: SAID.task_not_found[0] }, { status: 404 });
    const p: Record<string, unknown> = { ...base, task_id: task.id, expected_updated_at: body.expectedUpdatedAt ?? "" };
    if (body.assignTo !== undefined) p.assigned_membership_id = body.assignTo ?? "";
    if ("dueAt" in body) p.due_at = body.dueAt ?? "";
    call = await db.rpc("update_task", { p });
    if (call.error && /not_allowed/.test(call.error.message)) {
      return NextResponse.json({ error: "Only an owner or a manager can change who has a follow-up or when it is due." }, { status: 403 });
    }
  } else {
    return NextResponse.json({ error: "That is not something Follow-ups does." }, { status: 422 });
  }

  if (call.error) {
    const denied = deniedByDatabase(call.error);
    if (denied) return denied;
    const key = Object.keys(SAID).find((k) => call.error.message.includes(k));
    if (key) return NextResponse.json({ error: SAID[key][0] }, { status: SAID[key][1] });
    if (/create_followup|complete_followup|does not exist|schema cache/.test(call.error.message)) {
      return NextResponse.json({ error: "Follow-ups switch on once this week's database update has run." }, { status: 503 });
    }
    console.error(`follow-up ${body.action} failed:`, call.error.message);
    return NextResponse.json({ error: "We could not save that just now. Nothing was changed. Tap again in a moment." }, { status: 500 });
  }
  return NextResponse.json(call.data);
}

export const POST = withAuthority("customers/follow-ups", "POST", handlePOST);
