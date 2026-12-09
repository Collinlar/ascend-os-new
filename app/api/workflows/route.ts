// Workflows (round 5, K5): save settings, approve them, pause, resume or
// stop. A workflow runs only what was approved; new settings wait for a new
// approval while the approved ones keep running. R7b: Customer Return's
// win-back is saved and approved with its own actions (0176).

import { NextRequest, NextResponse } from "next/server";
import { deniedByDatabase } from "@/lib/authority/denied";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

export const dynamic = "force-dynamic";

const TEMPLATES = ["invoice.reminders", "booking.reminders", "invoice.recurring_draft"] as const;

interface Body {
  action?: "save" | "approve" | "pause" | "resume" | "stop" | "approve_win_back";
  businessId?: string;
  workflowId?: string;
  templateKey?: (typeof TEMPLATES)[number];
  config?: Record<string, unknown>;
  /** approve: the settings the owner was shown. */
  expectedConfig?: Record<string, unknown>;
}

const SAID: Array<[RegExp, string, number]> = [
  [/inactive_days_invalid/, "Choose 30, 60 or 90 days since their last purchase.", 422],
  [/follow_up_invalid/, "Choose whether to send one follow-up.", 422],
  [/offer_too_long/, "Keep your offer to 120 characters.", 422],
  [/offer_invalid/, "Your offer can be words only: no links, line breaks or curly brackets.", 422],
  [/not_a_draft/, "This workflow is already approved. Refresh the page.", 409],
  [/order_not_awaiting_approval/, "This Customer Return is not waiting for approval. Refresh the page.", 409],
  [/use_customer_return_page/, "Customer Return is approved on its own page.", 409],
  [/timing_needs_documents_plus/, "Choosing the timing comes with Documents Plus. The free weekly timing stays on without it.", 402],
  [/needs_documents_plus/, "Recurring invoice drafts come with Ascend Automation.", 402],
  [/needs_automation/, "Recurring invoice drafts come with Ascend Automation.", 402],
  [/automation_slots_full/, "Ascend Automation is already running as many as it includes. Pause or stop one first.", 409],
  [/every_days_out_of_range/, "Remind every 3 to 30 days.", 422],
  [/max_reminders_out_of_range/, "Send between 1 and 6 reminders.", 422],
  [/before_due_out_of_range/, "A nudge can go up to 3 days before the due date.", 422],
  [/quiet_hour_out_of_range/, "Choose a time between midday and 11pm to stop sending.", 422],
  [/hours_before_out_of_range/, "Remind between 2 and 48 hours before the booking.", 422],
  [/day_out_of_range/, "Choose a day from the 1st to the 28th.", 422],
  [/source_invoice_not_found/, "Choose one of your sent invoices that has a customer.", 422],
  [/settings_changed/, "These settings changed since you opened the page. Refresh and look again before approving.", 409],
  [/cannot_\w+_from_\w+/, "That cannot be done from where this workflow is now. Refresh the page.", 409],
  [/workflow_not_found/, "We could not find that workflow. Refresh the page.", 404],
  [/function .* does not exist|Could not find the function/, "Workflows switch on after this week's update.", 503],
];

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  }
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  const membership = await activeMembership<{ id: string; business_id: string }>(personId, "id, business_id");
  if (!membership || membership.business_id !== body.businessId) {
    return NextResponse.json({ error: "You do not have access to this business." }, { status: 403 });
  }
  const db = supabaseServer();
  const base = { business_id: membership.business_id, actor_membership_id: membership.id };
  const fail = (error: { message: string }) => {
    const denied = deniedByDatabase(error);
    if (denied) return denied;
    const hit = SAID.find(([re]) => re.test(error.message));
    return NextResponse.json({ error: hit?.[1] ?? "That did not go through. Tap again." }, { status: hit?.[2] ?? 500 });
  };

  let workflowId = body.workflowId;
  if (body.action === "save" || (!workflowId && body.templateKey === "invoice.reminders")) {
    if (!body.templateKey || !TEMPLATES.includes(body.templateKey)) {
      return NextResponse.json({ error: "We could not tell which workflow." }, { status: 422 });
    }
    const { data, error } = await db.rpc("save_workflow", {
      p: { ...base, template_key: body.templateKey, workflow_id: workflowId ?? "", config: body.action === "save" ? (body.config ?? {}) : {} },
    });
    if (error) return fail(error);
    workflowId = (data as { workflow_id: string }).workflow_id;
    if (body.action === "save") return NextResponse.json(data);
  }
  if (!workflowId) return NextResponse.json({ error: "We could not tell which workflow." }, { status: 422 });

  if (body.action === "approve_win_back") {
    // What the owner sees on the page is saved, then approved as seen.
    const saved = await db.rpc("save_win_back", { p: { ...base, workflow_id: workflowId, config: body.config ?? {} } });
    if (saved.error && /function .* does not exist|Could not find the function/.test(saved.error.message)) {
      return NextResponse.json({ error: "Customer Return switches on after this week's update." }, { status: 503 });
    }
    if (saved.error) return fail(saved.error);
    const { data, error } = await db.rpc("approve_win_back", { p: { ...base, workflow_id: workflowId, expected_config: body.config ?? {} } });
    if (error) return fail(error);
    return NextResponse.json(data);
  }
  if (body.action === "approve") {
    const { data, error } = await db.rpc("approve_workflow", {
      p: { ...base, workflow_id: workflowId, ...(body.expectedConfig ? { expected_config: body.expectedConfig } : {}) },
    });
    if (error) return fail(error);
    return NextResponse.json(data);
  }
  if (body.action === "pause" || body.action === "resume" || body.action === "stop") {
    const { data, error } = await db.rpc("set_workflow_status", { p: { ...base, workflow_id: workflowId, action: body.action } });
    if (error) return fail(error);
    return NextResponse.json(data);
  }
  return NextResponse.json({ error: "We could not tell what to do." }, { status: 422 });
}

export const POST = withAuthority("workflows", "POST", handlePOST);
