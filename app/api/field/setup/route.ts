import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

export const dynamic = "force-dynamic";

// A field partner asks to do the setup of a business they brought, or
// takes the ask back (round 7, F3). The owner still decides in their app.
// Every rule (theirs, inside the window, paid, nobody else on it, active)
// is checked in the database.

const SAID: Array<[RegExp, string, number]> = [
  [/not_a_partner/, "This number is not an Ascend partner.", 403],
  [/operator_partner_not_active/, "Your work is paused, so you cannot ask for new setups. Talk to your Ascend contact.", 403],
  [/not_your_business/, "This business is not credited to you.", 403],
  [/window_ended/, "This business is with Ascend's team now, so Ascend arranges its setup.", 409],
  [/not_paid_yet|request_not_accepted/, "The owner has not paid for setup yet.", 409],
  [/not_being_prepared/, "This setup is finished or no longer being prepared.", 409],
  [/assignment_already_open/, "Someone is already asked or working on this setup.", 409],
  [/operator_already_in_this_business/, "You are already in this business another way.", 409],
  [/days_out_of_range/, "Between 1 and 14 days.", 422],
  [/assignment_not_proposed/, "The owner has already answered. Refresh the page.", 409],
  [/assignment_not_found|request_not_found/, "We could not find that. Refresh the page.", 404],
];

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Sign in to pick up where you left off." }, { status: 401 });
  let body: { action?: "ask" | "withdraw"; requestId?: string; assignmentId?: string; days?: number; note?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  const db = supabaseServer();
  const { data, error } =
    body.action === "ask"
      ? await db.rpc("partner_ask_setup", {
          p: {
            partner_person_id: personId,
            request_id: body.requestId,
            days: String(Number.isInteger(body.days) ? body.days : 5),
            note: String(body.note ?? "").trim().slice(0, 300),
          },
        })
      : body.action === "withdraw"
        ? await db.rpc("partner_withdraw_setup", { p: { partner_person_id: personId, assignment_id: body.assignmentId } })
        : { data: null, error: { message: "action_unknown", code: "" } };
  if (error) {
    if (error.message === "action_unknown") return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
    if (/function .* does not exist|Could not find the function/i.test(error.message)) {
      return NextResponse.json({ error: "Asking to do a setup switches on after this week's update." }, { status: 503 });
    }
    const hit = SAID.find(([re]) => re.test(error.message));
    return NextResponse.json({ error: hit?.[1] ?? "That did not go through. Tap again." }, { status: hit?.[2] ?? 500 });
  }
  return NextResponse.json({ assignment: (data as { assignment_id?: string; id?: string } | null)?.id ?? (data as { assignment_id?: string } | null)?.assignment_id ?? null });
}

export const POST = withAuthority("field/setup", "POST", handlePOST);
