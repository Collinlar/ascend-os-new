// A report's raw data, free (round 8, R2; design screen 74): the rows of a
// report already made, as a CSV. Anyone who can see reports can take the
// table they are looking at; a member limited to some places only gets the
// reports made for those places.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { resolveAuthority } from "@/lib/authority/context";
import { withAuthority } from "@/lib/authority/with-authority";
import { ACTION_LABEL, loadRun, toSlow } from "@/lib/reports/advanced";

export const dynamic = "force-dynamic";

const cell = (v: string | number | null | undefined) => {
  const s = v === null || v === undefined ? "" : String(v);
  const safe = /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

async function handleGET(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  const membership = await activeMembership<{ business_id: string }>(personId, "business_id");
  if (!membership) return NextResponse.json({ error: "You do not have access to a business yet." }, { status: 403 });
  const ctx = await resolveAuthority(personId, membership.business_id);
  if (!ctx.active || !ctx.permissions.has("reports.view")) {
    return NextResponse.json({ error: "Reports are for the owner, managers and the accountant." }, { status: 403 });
  }
  const run = await loadRun(membership.business_id, request.nextUrl.searchParams.get("id") ?? "");
  const scope = ctx.locationScope && ctx.locationScope.length > 0 ? ctx.locationScope : null;
  if (!run || (scope && (!run.placeId || !scope.includes(run.placeId)))) {
    return NextResponse.json({ error: "We could not find that report." }, { status: 404 });
  }
  const f = toSlow(run.figures);
  const rows = [["Product", "In stock", "Last sold", "Sold, 90 days", "Cost each (GHS)", "At cost (GHS)", "What to check", "Do not reorder"].join(",")];
  for (const r of f.rows) {
    rows.push(
      [r.name, r.onHand, r.lastSold ? r.lastSold.slice(0, 10) : "No sale in the last year", r.sold90, r.cost ?? "No cost", r.value ?? "", ACTION_LABEL[r.action], r.doNotReorder ? "Yes" : ""]
        .map(cell)
        .join(",")
    );
  }
  const name = `ascend-slow-stock-${run.from}-to-${run.to}.csv`;
  return new NextResponse("﻿" + rows.join("\r\n") + "\r\n", {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
  });
}

export const GET = withAuthority("reports/advanced/raw", "GET", handleGET);
