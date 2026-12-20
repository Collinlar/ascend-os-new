// Expiry dates and batches (Advanced Inventory A5, 0137): switch a product
// on or off ("track"), or write off what is left of an expired batch
// ("write_off"), or give dates to stock already on the shelf ("date", 0222).
// Owners and managers.

import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { purchasingActor, readBody } from "@/lib/inventory/purchasing-route";
import { deniedByDatabase } from "@/lib/authority/denied";

type Body = {
  businessId?: string;
  action?: string;
  itemId?: string;
  on?: boolean;
  batchId?: string;
  note?: string;
  locationId?: string;
  lines?: { quantity?: number | string; expiresOn?: string; batchCode?: string }[];
};

async function handlePOST(request: NextRequest) {
  const body = await readBody<Body>(request);
  if (!body) return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  const who = await purchasingActor(body.businessId);
  if (who.error) return who.error;
  const db = supabaseServer();

  const { data, error } =
    body.action === "track" && body.itemId
      ? await db.rpc("set_expiry_tracking", { p: { business_id: body.businessId, actor_membership_id: who.membershipId, item_id: body.itemId, on: body.on === true } })
      : body.action === "write_off" && body.batchId
        ? await db.rpc("write_off_expired", { p: { business_id: body.businessId, actor_membership_id: who.membershipId, batch_id: body.batchId, note: body.note ?? "" } })
        : body.action === "date" && body.itemId && body.locationId && Array.isArray(body.lines)
          ? await db.rpc("date_shelf_stock", {
              p: {
                business_id: body.businessId,
                actor_membership_id: who.membershipId,
                item_id: body.itemId,
                location_id: body.locationId,
                lines: body.lines.slice(0, 21).map((l) => ({ quantity: Number(l.quantity), expires_on: l.expiresOn ?? "", batch_code: (l.batchCode ?? "").trim() })),
              },
            })
          : { data: null, error: { message: "bad_request" } };

  if (error) {
    const denied = deniedByDatabase(error);
    if (denied) return denied;
    if (/bad_request/.test(error.message))
      return NextResponse.json(
        { error: body.action === "date" ? "Each line needs how many and the date on the box." : "That did not go through. Refresh and try again." },
        { status: 422 }
      );
    if (/not_entitled/.test(error.message)) return NextResponse.json({ error: "Expiry dates come with Advanced Inventory. Talk to us to switch it on." }, { status: 403 });
    if (/function .*date_shelf_stock|Could not find the function/.test(error.message))
      return NextResponse.json({ error: "Dating stock on the shelf switches on after migration 0222 is run." }, { status: 503 });
    const over = /more_than_undated: ([\d.]+)/.exec(error.message);
    if (over) return NextResponse.json({ error: `Only ${Number(over[1]).toLocaleString("en-GB")} here have no date. Lower the numbers and save again.` }, { status: 422 });
    if (/nothing_undated/.test(error.message)) return NextResponse.json({ error: "Everything here already has a date. Refresh to see it." }, { status: 409 });
    if (/not_tracking_expiry/.test(error.message)) return NextResponse.json({ error: "Switch on Has expiry dates for this product first." }, { status: 409 });
    if (/item_not_found|batch_not_found|place_not_found/.test(error.message)) return NextResponse.json({ error: "We could not find that. Refresh and try again." }, { status: 404 });
    return NextResponse.json({ error: "We could not save that just now. Tap again in a moment." }, { status: 500 });
  }
  return NextResponse.json(data);
}

export const POST = withAuthority("inventory/expiry", "POST", handlePOST);
