// Shared by Money's write routes (0205, 0216): the database's refusals in
// words an owner can act on, and a missing function said plainly while a
// migration waits to be run.

import { NextResponse } from "next/server";
import { deniedByDatabase } from "@/lib/authority/denied";

const SAY: [RegExp, string, number][] = [
  [/invalid_amount/, "Enter the amount in cedis and pesewas, like 45 or 45.50.", 422],
  [/payment_method_required/, "Say how the money moved: cash, MoMo, bank, card or other.", 422],
  [/money_in_category_required/, "Pick where the money came from.", 422],
  [/date_in_future/, "That day cannot be after today.", 422],
  [/date_too_old/, "That day is more than a year ago. Pick a day in the last year.", 422],
  [/invalid_date/, "Pick the day from the calendar.", 422],
  [/invalid_due_date/, "Pick the due day from the calendar, within two years of the bill.", 422],
  [/due_before_issue/, "The due day cannot be before the day the bill came.", 422],
  [/payee_required/, "Say who the bill is from.", 422],
  [/category_required/, "Pick what the bill is for.", 422],
  [/stock_goes_through_inventory/, "Stock you bought to sell is received in Inventory, so your stock and its cost stay right.", 422],
  [/location_not_found/, "We could not find that place. Refresh and try again.", 404],
  [/location_not_allowed/, "Pick one of the places you work at.", 403],
  [/bill_not_found/, "We could not find that bill. Refresh and try again.", 404],
  [/bill_cancelled/, "That bill was cancelled, so nothing more can be paid on it.", 409],
  [/more_than_owed/, "That is more than is left to pay on this bill. Check the amount.", 422],
  [/reason_required/, "Say why you are cancelling this bill, in a few words.", 422],
  [/unknown_action/, "That did not go through. Refresh and try again.", 422],
  [/idempotency_key_reused/, "This form was already used for a different amount. Refresh the page to start a new one.", 409],
  [/idempotency_key_required/, "That did not go through. Refresh the page and try again.", 422],
  [/record_not_found|unknown_record/, "We could not find that record. Refresh and try again.", 404],
  [/receipt_not_found/, "That receipt was already taken off.", 404],
  [/too_many_receipts/, "A record can keep five receipts. Take one off to add another.", 422],
  [/file_too_large/, "That file is too big. Use a photo, or a PDF under 4 MB.", 413],
  [/unsupported_file|invalid_path/, "Use a photo (JPEG, PNG or WebP) or a PDF.", 415],
];

/** A database error as a response. Callers handle "possible_duplicate"
 *  first, because only they know what it matched. */
export function moneyError(error: { message: string; code?: string }, fn: string): NextResponse {
  const denied = deniedByDatabase(error);
  if (denied) return denied;
  if (/function .* does not exist|Could not find the function|relation .* does not exist/.test(error.message)) {
    return NextResponse.json({ error: "This switches on after this week's update. Nothing was saved." }, { status: 503 });
  }
  const hit = SAY.find(([re]) => re.test(error.message));
  if (hit) return NextResponse.json({ error: hit[1] }, { status: hit[2] });
  console.error(`${fn} failed:`, error.message);
  return NextResponse.json({ error: "This record could not be saved. Check its status before trying again." }, { status: 500 });
}

export const AMOUNT_RE = /^\d{1,9}(\.\d{1,2})?$/;
