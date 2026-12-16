// Bills to pay beyond suppliers (Ascend Money spec v1.0, section 9; 0216).
//
//   action "record"   write down a bill the business owes. No money moves
//                     and nothing is counted as money out (MO24).
//   action "pay"      write down a payment already made against a bill, in
//                     full or in part. Money out once, as an expense in the
//                     bill's category. It does not send money.
//   action "dispute" | "undispute" | "cancel"   the bill's state. Cancel is
//                     for the owner or a manager, with a reason; what was
//                     already paid stays paid.
//
// Every action is checked again in the database (payments.view, or
// approvals.decide to cancel, and the member's places).

import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { purchasingActor, readBody } from "@/lib/inventory/purchasing-route";
import { AMOUNT_RE, moneyError } from "@/lib/money-route";

interface Body {
  action?: string;
  businessId?: string;
  billId?: string;
  idempotencyKey?: string;
  amount?: string | number;
  payee?: string;
  category?: string;
  issuedOn?: string;
  dueOn?: string;
  locationId?: string | null;
  reference?: string;
  note?: string;
  method?: string;
  paidOn?: string;
  confirmDuplicate?: boolean;
}

async function handlePOST(request: NextRequest) {
  const body = await readBody<Body>(request);
  if (!body) return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  const who = await purchasingActor(body.businessId);
  if (who.error) return who.error;
  const db = supabaseServer();
  const amount = String(body.amount ?? "").trim();
  const amountOk = AMOUNT_RE.test(amount) && Number(amount) > 0;

  if (body.action === "record") {
    if (!amountOk) return NextResponse.json({ error: "Enter how much the bill is for, like 300 or 300.50." }, { status: 422 });
    const { data, error } = await db.rpc("record_bill", {
      p: {
        business_id: body.businessId,
        actor_membership_id: who.membershipId,
        idempotency_key: (body.idempotencyKey ?? "").slice(0, 80),
        amount,
        payee: body.payee ?? "",
        category: body.category ?? "",
        issued_on: body.issuedOn ?? "",
        due_on: body.dueOn ?? "",
        location_id: body.locationId || "",
        reference: body.reference ?? "",
        note: body.note ?? "",
        confirm_duplicate: body.confirmDuplicate === true,
      },
    });
    if (error) {
      if (/possible_duplicate: stock_delivery/.test(error.message)) {
        return NextResponse.json(
          { error: "A stock delivery from this supplier for this amount is not paid yet. If this bill is for that delivery, pay it in Bills to pay under the supplier instead.", duplicate: "stock_delivery" },
          { status: 409 }
        );
      }
      if (/possible_duplicate/.test(error.message)) {
        return NextResponse.json({ error: "A bill from this payee for this amount is already waiting to be paid.", duplicate: "bill" }, { status: 409 });
      }
      return moneyError(error, "record_bill");
    }
    return NextResponse.json({ billId: data.bill_id, already: Boolean(data.already) });
  }

  if (body.action === "pay") {
    if (!amountOk) return NextResponse.json({ error: "Enter how much you paid, like 150 or 150.50." }, { status: 422 });
    const { data, error } = await db.rpc("record_bill_payment", {
      p: {
        business_id: body.businessId,
        actor_membership_id: who.membershipId,
        bill_id: body.billId ?? "",
        idempotency_key: (body.idempotencyKey ?? "").slice(0, 80),
        amount,
        method: body.method ?? "",
        paid_on: body.paidOn ?? "",
        reference: body.reference ?? "",
      },
    });
    if (error) return moneyError(error, "record_bill_payment");
    return NextResponse.json({ billPaymentId: data.bill_payment_id, leftToPay: Number(data.left_to_pay ?? 0), already: Boolean(data.already) });
  }

  if (body.action === "dispute" || body.action === "undispute" || body.action === "cancel") {
    const { data, error } = await db.rpc("set_bill_state", {
      p: { business_id: body.businessId, actor_membership_id: who.membershipId, bill_id: body.billId ?? "", action: body.action, note: body.note ?? "" },
    });
    if (error) return moneyError(error, "set_bill_state");
    return NextResponse.json({ billId: data.bill_id, state: data.state });
  }

  return NextResponse.json({ error: "That did not go through. Refresh and try again." }, { status: 422 });
}

export const POST = withAuthority("money/bills", "POST", handlePOST);
