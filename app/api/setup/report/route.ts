// A Bulk Setup import report, free (round 8, R5; design screen 24): every
// row of the file and what happened to it, as a CSV. With kind=update, a
// supplier update (R6, screen 26): every cost change, applied or by hand.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { resolveAuthority } from "@/lib/authority/context";
import { withAuthority } from "@/lib/authority/with-authority";
import { loadJob, loadOutcome, loadUpdate } from "@/lib/setup/load";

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
  if (!ctx.active || !ctx.permissions.has("catalogue.manage")) {
    return NextResponse.json({ error: "Bulk Setup is for whoever manages your products." }, { status: 403 });
  }
  const id = request.nextUrl.searchParams.get("id") ?? "";
  const job = await loadJob(membership.business_id, id);
  const csv = (rows: Array<Array<string | number | null>>, name: string) =>
    new NextResponse("\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n", {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
    });
  if (request.nextUrl.searchParams.get("kind") === "update") {
    const up = job ? await loadUpdate(membership.business_id, id) : null;
    if (!job || !up) return NextResponse.json({ error: "We could not find that supplier update." }, { status: 404 });
    const rows: Array<Array<string | number | null>> = [["Line", "Product", "What happened", "Cost before (GHS)", "Supplier cost (GHS)", "Selling price before (GHS)", "Selling price now (GHS)"]];
    for (const c of up.changes) {
      rows.push([c.line, c.name, c.status === "applied" ? "Applied" : "Change by hand", c.oldCost, c.newCost, c.oldPrice, c.status === "applied" ? c.newPrice ?? c.oldPrice : c.oldPrice]);
    }
    for (const c of up.report.conflicts ?? []) rows.push([c.line, c.name, `Conflict: ${c.why}`, null, null, null, null]);
    return csv(rows, `ascend-supplier-update-${job.reference}.csv`);
  }
  const out = job && job.status === "done" ? await loadOutcome(membership.business_id, id) : null;
  if (!job || !out) return NextResponse.json({ error: "We could not find that import report." }, { status: 404 });

  const failed = new Map((out.report.failed_rows ?? []).map((f) => [Number(f.line), f.why]));
  const rows: Array<Array<string | number>> = [["Line", "Product", "What happened", "SKU", "Barcode", "Selling price (GHS)", "Opening stock"]];
  const all: Array<[number, Array<string | number>]> = [];
  for (const m of out.manifest) {
    const why = failed.get(Number(m.line));
    all.push([m.line, [m.line, m.name, why ? `Failed: ${why}` : "Created", m.sku, m.barcode, m.price, why ? "" : m.stock]]);
  }
  for (const [list, label] of [
    [out.summary.skipped, "Skipped"],
    [out.summary.alreadyHere, "Skipped"],
    [out.summary.problemRows, "Not brought in"],
    [out.summary.heldRows, "Held"],
  ] as const) {
    for (const r of list ?? []) all.push([r.line, [r.line, r.name, `${label}: ${r.why}`, "", "", "", ""]]);
  }
  all.sort((a, b) => a[0] - b[0]);
  for (const [, r] of all) rows.push(r);
  const name = `ascend-import-${job.reference}.csv`;
  return new NextResponse("﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n", {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
  });
}

export const GET = withAuthority("setup/report", "GET", handleGET);
