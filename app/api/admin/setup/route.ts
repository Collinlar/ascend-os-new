// The setup desk, for Ascend (round 6, S1): write the quote for a request
// (lines, what is and is not included, what the owner provides, an
// estimate for this job), or decline it with a reason the owner reads.
// Only a platform admin (not a moderator) sets a price; the database checks
// it again (write_setup_quote, decline_setup_request, 0159). S2: propose
// which Ascend staff member does the work, for how many days (the owner
// then decides), or withdraw a proposal the owner has not answered (0160).

import { NextRequest, NextResponse } from "next/server";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

export const dynamic = "force-dynamic";

interface Body {
  action?: "write_quote" | "decline" | "propose_operator" | "withdraw_operator" | "mark_ready" | "reopen";
  /** propose_operator and withdraw_operator (round 6, S2). */
  operatorPersonId?: string;
  days?: number;
  note?: string;
  assignmentId?: string;
  requestId?: string;
  title?: string;
  lines?: Array<{ label?: string; amount?: number | string; detail?: string }>;
  included?: string[];
  excluded?: string[];
  ownerProvides?: string[];
  estimate?: string;
  heldDays?: number;
  reason?: string;
}

const strings = (x: unknown, max: number) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string").map((s) => s.trim()).filter(Boolean).slice(0, max) : []);

async function handlePOST(request: NextRequest) {
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (admin.role !== "admin") return NextResponse.json({ error: "Only a platform admin can quote or decline." }, { status: 403 });
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through." }, { status: 400 });
  }
  const db = supabaseServer();

  if (body.action === "withdraw_operator") {
    if (!body.assignmentId) return NextResponse.json({ error: "We could not tell which proposal." }, { status: 422 });
    const { error } = await db.rpc("withdraw_setup_operator", { p: { admin_person_id: admin.personId, assignment_id: body.assignmentId } });
    if (error) {
      if (/assignment_not_proposed/.test(error.message)) return NextResponse.json({ error: "The owner has already answered. Refresh the page." }, { status: 409 });
      return NextResponse.json({ error: "That did not go through." }, { status: 500 });
    }
    return NextResponse.json({ withdrawn: true });
  }

  if (!body.requestId) return NextResponse.json({ error: "We could not tell which request." }, { status: 422 });

  if (body.action === "mark_ready") {
    const { error } = await db.rpc("mark_setup_ready", { p: { admin_person_id: admin.personId, request_id: body.requestId, note: (body.note ?? "").trim().slice(0, 600) } });
    if (error) {
      const said: Array<[RegExp, string, number]> = [
        [/already_delivered/, "The owner has already accepted this.", 409],
        [/not_being_prepared|request_not_accepted/, "This is not paid and being prepared.", 409],
        [/admin_only/, "Only a platform admin can mark it ready.", 403],
        [/function .* does not exist|Could not find the function/, "This needs this week's update (0161).", 503],
      ];
      const hit = said.find(([re]) => re.test(error.message));
      return NextResponse.json({ error: hit?.[1] ?? "That did not go through." }, { status: hit?.[2] ?? 500 });
    }
    return NextResponse.json({ ready: true });
  }

  if (body.action === "propose_operator") {
    if (!body.operatorPersonId) return NextResponse.json({ error: "Choose who does the work." }, { status: 422 });
    const { data, error } = await db.rpc("propose_setup_operator", {
      p: {
        admin_person_id: admin.personId,
        request_id: body.requestId,
        operator_person_id: body.operatorPersonId,
        days: String(Number.isInteger(body.days) ? body.days : 7),
        note: (body.note ?? "").trim().slice(0, 300),
      },
    });
    if (error) {
      const said: Array<[RegExp, string, number]> = [
        [/not_paid_yet|request_not_accepted/, "The owner has not paid for this yet.", 409],
        [/not_being_prepared/, "This order is not being prepared any more.", 409],
        [/operator_not_ascend_staff|operator_not_staff_or_partner/, "Only Ascend staff or an active field partner can do the work.", 422],
        [/operator_partner_not_active/, "That partner is not active. Activate them first, or choose someone else.", 422],
        [/operator_already_in_this_business/, "That person is already in this business another way. Choose someone else.", 409],
        [/operator_already_working/, "Someone is already working in this business for this request.", 409],
        [/days_out_of_range/, "Between 1 and 14 days.", 422],
        [/admin_only/, "Only a platform admin can propose an operator.", 403],
      ];
      const hit = said.find(([re]) => re.test(error.message));
      return NextResponse.json({ error: hit?.[1] ?? "That did not go through." }, { status: hit?.[2] ?? 500 });
    }
    return NextResponse.json({ assignment: (data as { id: string }).id });
  }

  if (body.action === "write_quote") {
    const lines = (Array.isArray(body.lines) ? body.lines : []).slice(0, 8).map((l) => ({
      label: String(l.label ?? "").trim(),
      amount: String(Number(l.amount)),
      detail: String(l.detail ?? "").trim(),
    }));
    const { data, error } = await db.rpc("write_setup_quote", {
      p: {
        admin_person_id: admin.personId,
        request_id: body.requestId,
        title: (body.title ?? "").trim().slice(0, 80),
        lines,
        included: strings(body.included, 12),
        excluded: strings(body.excluded, 12),
        owner_provides: strings(body.ownerProvides, 8),
        estimate: (body.estimate ?? "").trim().slice(0, 120),
        held_days: String(Number.isInteger(body.heldDays) ? body.heldDays : 7),
      },
    });
    if (error) {
      const said: Array<[RegExp, string, number]> = [
        [/quote_needs_lines/, "Add at least one line, and no more than eight.", 422],
        [/quote_line_invalid/, "Each line needs a name of 2 to 80 letters and an amount of zero or more.", 422],
        [/quote_total_zero/, "The total must be more than zero.", 422],
        [/quote_scope_invalid/, "Say what is included (1 to 12 lines), an estimate for this job, and hold it 1 to 14 days.", 422],
        [/request_not_open/, "This request has moved on. Refresh the page.", 409],
        [/request_not_found/, "We could not find that request.", 404],
        [/admin_only/, "Only a platform admin can quote.", 403],
      ];
      const hit = said.find(([re]) => re.test(error.message));
      return NextResponse.json({ error: hit?.[1] ?? "That did not go through." }, { status: hit?.[2] ?? 500 });
    }
    return NextResponse.json({ quote: (data as { reference: string }).reference });
  }

  // Replacing an accepted quote that has not been paid (0187): its order and
  // quote are cancelled with a reason, and the request is open for a new one.
  if (body.action === "reopen") {
    const { error } = await db.rpc("reopen_setup_quote", {
      p: { admin_person_id: admin.personId, request_id: body.requestId, reason: (body.reason ?? "").trim().slice(0, 300) },
    });
    if (error) {
      const said: Array<[RegExp, string, number]> = [
        [/say_why/, "Tell the owner why in 10 to 300 letters. They read it.", 422],
        [/payment_in_progress/, "The owner started paying in the app less than 30 minutes ago. Wait, then refresh.", 409],
        [/order_not_waiting: paid/, "The owner has already paid this quote. It cannot be replaced.", 409],
        [/order_not_waiting|request_not_accepted|quote_not_found/, "This request has moved on. Refresh the page.", 409],
        [/admin_only/, "Only a platform admin can replace a quote.", 403],
        [/function .* does not exist|Could not find the function/, "This needs this week's update (0187).", 503],
      ];
      const hit = said.find(([re]) => re.test(error.message));
      return NextResponse.json({ error: hit?.[1] ?? "That did not go through." }, { status: hit?.[2] ?? 500 });
    }
    return NextResponse.json({ reopened: true });
  }

  if (body.action === "decline") {
    const { error } = await db.rpc("decline_setup_request", {
      p: { admin_person_id: admin.personId, request_id: body.requestId, reason: (body.reason ?? "").trim().slice(0, 300) },
    });
    if (error) {
      if (/say_why/.test(error.message)) return NextResponse.json({ error: "Tell the owner why in 10 to 300 letters. They read it." }, { status: 422 });
      if (/request_not_open/.test(error.message)) return NextResponse.json({ error: "This request has moved on. Refresh the page." }, { status: 409 });
      if (/admin_only/.test(error.message)) return NextResponse.json({ error: "Only a platform admin can decline." }, { status: 403 });
      return NextResponse.json({ error: "That did not go through." }, { status: 500 });
    }
    return NextResponse.json({ declined: true });
  }

  return NextResponse.json({ error: "We could not tell what to do." }, { status: 422 });
}

export const POST = withAuthority("admin/setup", "POST", handlePOST);
