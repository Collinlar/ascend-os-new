// Advanced reports (round 8, R2). POST make: makes a report with a pass in
// force or one report unit (make_report_run, 0170); the same report, place
// and day reopens and is never charged twice. POST do_not_reorder: the free
// action from the Slow and non-moving stock report (set_do_not_reorder).
//
// The handler checks permissions and the place scope itself, whatever the
// group setting; the database checks them again.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { resolveAuthority } from "@/lib/authority/context";
import { withAuthority } from "@/lib/authority/with-authority";
import { deniedByDatabase } from "@/lib/authority/denied";
import { supabaseServer } from "@/lib/supabase";
import { reportDef } from "@/lib/reports/advanced";

export const dynamic = "force-dynamic";

interface Body {
  action?: "make" | "do_not_reorder";
  businessId?: string;
  report?: string;
  placeId?: string | null;
  runId?: string;
  itemIds?: string[];
  value?: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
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
  const business = membership.business_id;
  const ctx = await resolveAuthority(personId, business);
  const scope = ctx.locationScope && ctx.locationScope.length > 0 ? ctx.locationScope : null;
  const db = supabaseServer();

  if (body.action === "make") {
    if (!ctx.active || !ctx.permissions.has("reports.view")) {
      return NextResponse.json({ error: "Reports are for the owner, managers and the accountant." }, { status: 403 });
    }
    const def = reportDef(body.report ?? "");
    if (!def || !def.released) return NextResponse.json({ error: "That report is not ready yet. Nothing was charged." }, { status: 400 });
    const placeId = body.placeId && UUID.test(body.placeId) ? body.placeId : null;
    if (body.placeId && !placeId) return NextResponse.json({ error: "Choose one of your places." }, { status: 400 });
    if (scope && (!placeId || !scope.includes(placeId))) {
      return NextResponse.json({ error: "You can make reports only for the places you work at." }, { status: 403 });
    }
    const { data, error } = await db.rpc("make_report_run", {
      p: { business_id: business, actor_membership_id: membership.id, report_key: def.key, location_id: placeId },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      if (/not_covered/.test(error.message)) return NextResponse.json({ error: "This report is not paid for yet. Nothing was charged." }, { status: 402 });
      if (/function .* does not exist|Could not find the function|report_not_available/.test(error.message)) return NextResponse.json({ error: "Advanced reports switch on after this week's update." }, { status: 503 });
      return NextResponse.json({ error: "We could not make your report just now. Nothing was used. Try again in a moment." }, { status: 503 });
    }
    const r = data as { id: string; existing: boolean; paid_by: string };
    return NextResponse.json({ id: r.id, existing: r.existing, paidBy: r.paid_by });
  }

  if (body.action === "do_not_reorder") {
    if (!ctx.active || !ctx.permissions.has("inventory.manage")) {
      return NextResponse.json({ error: "Changing what gets reordered is for whoever manages stock. Ask the owner." }, { status: 403 });
    }
    const ids = Array.isArray(body.itemIds) ? Array.from(new Set(body.itemIds.filter((x) => typeof x === "string" && UUID.test(x)))) : [];
    if (ids.length === 0) return NextResponse.json({ error: "Tick at least one product first." }, { status: 400 });
    if (ids.length > 500) return NextResponse.json({ error: "Mark up to 500 products at a time." }, { status: 400 });
    const { data, error } = await db.rpc("set_do_not_reorder", {
      p: { business_id: business, actor_membership_id: membership.id, item_ids: ids, value: body.value !== false, report_run_id: body.runId && UUID.test(body.runId) ? body.runId : null },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      if (/not part of this business/.test(error.message)) return NextResponse.json({ error: "One of those products is not in your business." }, { status: 400 });
      return NextResponse.json({ error: "That did not save. Tap again in a moment." }, { status: 503 });
    }
    const r = data as { changed: number; asked: number };
    return NextResponse.json({ changed: r.changed, asked: r.asked });
  }

  return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
}

export const POST = withAuthority("reports/advanced", "POST", handlePOST);
