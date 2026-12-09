// A shift left open on a till the owner stopped.
//
// The drawer is counted on the till it was opened on, and a stopped till
// cannot be used for anything, so its shift used to stay open in the office
// for good: its cash never set against a count, the till forever "selling"
// to anything that asks which shifts are open. The owner now counts that
// drawer from Devices instead (app/api/devices/close-shift).
//
// Sales the till made before the stop can still arrive after that, for up
// to 14 days (app/api/pos/sync-before-stop), and they belong to the shift
// that is now closed. So when one lands on a closed shift, the shift's
// expected cash is worked out again, the same way close_pos_shift works it
// out, and the change goes on the audit trail.

import { supabaseServer } from "@/lib/supabase";

type Db = ReturnType<typeof supabaseServer>;

const sum = (rows: Array<{ amount: unknown }> | null) =>
  (rows ?? []).reduce((total, r) => total + Number(r.amount ?? 0), 0);

/** Opening cash, plus cash taken, less money paid out of the drawer: what close_pos_shift expects. */
export async function cashExpected(db: Db, shift: { id: string; opening_cash: unknown }): Promise<number> {
  const { data: sales } = await db.from("sale").select("id").eq("shift_id", shift.id);
  const ids = (sales ?? []).map((s) => s.id as string);
  let cash = 0;
  if (ids.length > 0) {
    const { data: paid } = await db
      .from("payment")
      .select("amount")
      .eq("source_entity_type", "sale")
      .eq("method", "cash")
      .eq("status", "confirmed")
      .in("source_entity_id", ids);
    cash = sum(paid);
  }
  const { data: expenses } = await db.from("till_expense").select("amount").eq("shift_id", shift.id);
  const { data: refunds } = await db.from("till_refund_payout").select("amount").eq("shift_id", shift.id);
  return round(Number(shift.opening_cash ?? 0) + cash - sum(expenses) - sum(refunds));
}

/** After a late sale: a closed shift's expected cash and difference, worked out again. */
export async function recountClosedShift(db: Db, businessId: string, shiftClientRef: string): Promise<void> {
  const { data: shift } = await db
    .from("pos_shift")
    .select("id, status, opening_cash, expected_cash, declared_cash, cash_difference")
    .eq("business_id", businessId)
    .eq("client_ref", shiftClientRef)
    .maybeSingle();
  if (!shift || shift.status !== "closed") return;

  const expected = await cashExpected(db, shift as { id: string; opening_cash: unknown });
  if (shift.expected_cash !== null && round(Number(shift.expected_cash)) === expected) return;
  const difference = shift.declared_cash === null ? null : round(Number(shift.declared_cash) - expected);

  const { error } = await db
    .from("pos_shift")
    .update({ expected_cash: expected, cash_difference: difference })
    .eq("id", shift.id);
  if (error) return;
  await db
    .from("audit_log")
    .insert({
      business_id: businessId,
      actor_membership_id: null,
      action: "pos.shift.expected_cash.corrected",
      entity_type: "pos_shift",
      entity_id: shift.id,
      detail: {
        reason: "a sale from before the till was stopped arrived after the shift was closed",
        was_expected: shift.expected_cash,
        was_difference: shift.cash_difference,
        expected,
        difference,
      },
    })
    .then(undefined, () => undefined);
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
