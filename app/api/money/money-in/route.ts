// Record money in that is not a sale (Ascend Money spec v1.0, 7.1; 0216):
// money the owner put in, a loan received, other income, money paid back.
// Recorded money in, never revenue. No money moves and no provider is
// called. One idempotency key per tap, so a retry returns the first record.

import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { purchasingActor, readBody } from "@/lib/inventory/purchasing-route";
import { AMOUNT_RE, moneyError } from "@/lib/money-route";

interface Body {
  businessId?: string;
  idempotencyKey?: string;
  amount?: string | number;
  category?: string;
  receivedOn?: string;
  method?: string;
  locationId?: string | null;
  fromName?: string;
  reference?: string;
  note?: string;
  confirmDuplicate?: boolean;
}

async function handlePOST(request: NextRequest) {
  const body = await readBody<Body>(request);
  if (!body) return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  const who = await purchasingActor(body.businessId);
  if (who.error) return who.error;
  const amount = String(body.amount ?? "").trim();
  if (!AMOUNT_RE.test(amount) || Number(amount) <= 0) {
    return NextResponse.json({ error: "Enter the amount in cedis and pesewas, like 500 or 500.50." }, { status: 422 });
  }

  const { data, error } = await supabaseServer().rpc("record_money_in", {
    p: {
      business_id: body.businessId,
      actor_membership_id: who.membershipId,
      idempotency_key: (body.idempotencyKey ?? "").slice(0, 80),
      amount,
      category: body.category ?? "",
      method: body.method ?? "",
      received_on: body.receivedOn ?? "",
      location_id: body.locationId || "",
      from_name: body.fromName ?? "",
      reference: body.reference ?? "",
      note: body.note ?? "",
      confirm_duplicate: body.confirmDuplicate === true,
    },
  });
  if (error) {
    if (/possible_duplicate/.test(error.message)) {
      return NextResponse.json(
        { error: "You already recorded this amount, from the same place, on that day.", duplicate: "money_in" },
        { status: 409 }
      );
    }
    return moneyError(error, "record_money_in");
  }
  return NextResponse.json({ moneyInId: data.money_in_id, already: Boolean(data.already) });
}

export const POST = withAuthority("money/money-in", "POST", handlePOST);
