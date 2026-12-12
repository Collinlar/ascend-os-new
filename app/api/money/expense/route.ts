// Record expense from Money (Ascend Money spec v1.0, section 7; 0205).
// Writes down money already spent: no money moves and no provider is
// called. One idempotency key per tap of "Record this expense", so a retry
// after a timeout returns the first record (MO22).

import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { deniedByDatabase } from "@/lib/authority/denied";
import { purchasingActor, readBody } from "@/lib/inventory/purchasing-route";

interface Body {
  businessId?: string;
  idempotencyKey?: string;
  amount?: string | number;
  category?: string;
  paidOn?: string;
  method?: string;
  locationId?: string | null;
  payee?: string;
  reference?: string;
  note?: string;
}

const SAY: [RegExp, string, number][] = [
  [/invalid_amount/, "Enter how much you paid, in cedis and pesewas, like 45 or 45.50.", 422],
  [/payment_method_required/, "Say how you paid: cash, MoMo, bank, card or other.", 422],
  [/date_in_future/, "The day you paid cannot be after today.", 422],
  [/date_too_old/, "That day is more than a year ago. Pick a day in the last year.", 422],
  [/invalid_date/, "Pick the day you paid from the calendar.", 422],
  [/location_not_found/, "We could not find that place. Refresh and try again.", 404],
  [/location_not_allowed/, "Pick one of the places you work at.", 403],
  [/idempotency_key_reused/, "This form was already used for a different amount. Refresh the page to record a new expense.", 409],
  [/idempotency_key_required/, "That did not go through. Refresh the page and try again.", 422],
];

async function handlePOST(request: NextRequest) {
  const body = await readBody<Body>(request);
  if (!body) return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  const who = await purchasingActor(body.businessId);
  if (who.error) return who.error;

  const amount = String(body.amount ?? "").trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
    return NextResponse.json({ error: "Enter how much you paid, in cedis and pesewas, like 45 or 45.50." }, { status: 422 });
  }

  const { data, error } = await supabaseServer().rpc("record_money_expense", {
    p: {
      business_id: body.businessId,
      actor_membership_id: who.membershipId,
      idempotency_key: (body.idempotencyKey ?? "").slice(0, 80),
      amount,
      method: body.method ?? "",
      category: body.category ?? "",
      paid_on: body.paidOn ?? "",
      location_id: body.locationId || "",
      payee: body.payee ?? "",
      reference: body.reference ?? "",
      note: body.note ?? "",
    },
  });
  if (error) {
    const denied = deniedByDatabase(error);
    if (denied) return denied;
    if (/function .* does not exist|Could not find the function/.test(error.message)) {
      return NextResponse.json({ error: "Recording expenses in Money switches on after this week's update. Nothing was saved." }, { status: 503 });
    }
    const hit = SAY.find(([re]) => re.test(error.message));
    if (hit) return NextResponse.json({ error: hit[1] }, { status: hit[2] });
    console.error("record_money_expense failed:", error.message);
    return NextResponse.json({ error: "This record could not be saved. Check its status before trying again." }, { status: 500 });
  }
  return NextResponse.json({
    expenseId: data.expense_id,
    needsApproval: Boolean(data.needs_approval),
    already: Boolean(data.already),
  });
}

export const POST = withAuthority("money/expense", "POST", handlePOST);
