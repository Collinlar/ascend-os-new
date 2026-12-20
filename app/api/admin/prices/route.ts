// Prices and free allowances (0223): a platform admin changes a price book
// entry or a free allowance, with a reason. The database checks the admin
// again and keeps every change.

import { NextRequest, NextResponse } from "next/server";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

export const dynamic = "force-dynamic";

interface Body {
  action?: "set_price" | "set_allowance";
  entryId?: string;
  amount?: number | string;
  name?: string;
  blurb?: string;
  active?: boolean;
  key?: string;
  value?: number | string;
  reason?: string;
}

const ERRORS: [RegExp, string, number][] = [
  [/admin_only/, "Only a platform admin can change prices.", 403],
  [/reason_needed|10 characters/, "Say why it is changing, in a full sentence.", 422],
  [/amount_out_of_range/, "A price is from GHS 0 to GHS 1,000,000, in cedis and pesewas.", 422],
  [/buy_needs_a_price/, "Something people buy at once needs a price above GHS 0. Take it off sale instead.", 422],
  [/name_invalid/, "A name is 3 to 80 characters.", 422],
  [/blurb_too_long/, "Keep the short description to 160 characters.", 422],
  [/priced_by_each_package/, "Package quotes carry each package's own price, so this one is not set here.", 422],
  [/nothing_changed/, "That is what it is already.", 409],
  [/entry_not_found/, "We could not find that price. Refresh the page.", 404],
  [/whole number|0 to 100/, "An allowance is a whole number from 0 to 100.", 422],
  [/setting_unknown/, "That allowance is not one Ascend knows.", 422],
];

async function handlePOST(request: NextRequest) {
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: "Not found." }, { status: 404 });
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  const db = supabaseServer();
  const reason = (body.reason ?? "").trim();

  let result;
  if (body.action === "set_price" && body.entryId) {
    const p: Record<string, unknown> = { admin_person_id: admin.personId, entry_id: body.entryId, reason };
    if (body.amount !== undefined && body.amount !== "") p.amount = Number(body.amount);
    if (typeof body.name === "string") p.name = body.name;
    if (typeof body.blurb === "string") p.blurb = body.blurb;
    if (typeof body.active === "boolean") p.active = body.active;
    result = await db.rpc("set_price_book_entry", { p });
  } else if (body.action === "set_allowance" && body.key) {
    const value = Number(body.value);
    if (!Number.isInteger(value)) return NextResponse.json({ error: "An allowance is a whole number from 0 to 100." }, { status: 422 });
    result = await db.rpc("set_free_allowance", { p: { admin_person_id: admin.personId, key: body.key, value, reason } });
  } else {
    return NextResponse.json({ error: "That did not go through. Refresh and try again." }, { status: 400 });
  }

  if (result.error) {
    const msg = result.error.message ?? "";
    if (/function .* does not exist|Could not find the function/.test(msg))
      return NextResponse.json({ error: "Changing prices here switches on after migration 0223 is run." }, { status: 503 });
    const hit = ERRORS.find(([re]) => re.test(msg));
    if (hit) return NextResponse.json({ error: hit[1] }, { status: hit[2] });
    return NextResponse.json({ error: "We could not save that just now. Try again in a moment." }, { status: 500 });
  }
  return NextResponse.json(result.data);
}

export const POST = withAuthority("admin/prices", "POST", handlePOST);
