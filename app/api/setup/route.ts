// Bulk Setup jobs (round 8, R4). Three actions:
// analyse (a file's cells, counted for free and kept as a job, its mapping
// found from a saved profile or guessed), remap (the owner corrects a
// column; everything is counted again from the kept cells), and cancel.
// Nothing here creates a product or uses capacity. The database checks
// permissions again (save_setup_job, cancel_setup_job, 0172).

import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { deniedByDatabase } from "@/lib/authority/denied";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { resolveAuthority } from "@/lib/authority/context";
import { MAX_BULK_ROWS, MAX_CELL, analyse, cleanMapping, guessMapping, headerKey, type Mapping } from "@/lib/setup/bulk";
import { catalogueOf, supplierItems } from "@/lib/setup/load";
import { buildSupplierUpdate } from "@/lib/setup/supplier";
import { buildReview, cleanDecisions, summaryOf } from "@/lib/setup/review";

export const dynamic = "force-dynamic";

interface Body {
  action?: "analyse" | "remap" | "cancel" | "approve" | "import_batch" | "supplier_update" | "save_draft";
  decisions?: unknown;
  rule?: string;
  partial?: boolean;
  businessId?: string;
  fileName?: string;
  fileBytes?: number;
  fileHash?: string;
  headers?: unknown;
  cells?: unknown;
  mapping?: unknown;
  locationId?: string;
  jobId?: string;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function cleanHeaders(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 60) return null;
  return raw.map((h) => (typeof h === "string" ? h.trim().slice(0, 80) : ""));
}

function cleanCells(raw: unknown, columns: number): string[][] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_BULK_ROWS) return null;
  return raw.map((r) => (Array.isArray(r) ? r.slice(0, columns).map((c) => (typeof c === "string" ? c.slice(0, MAX_CELL) : c === null || c === undefined ? "" : String(c).slice(0, MAX_CELL))) : []));
}

function saidFor(message: string): [string, number] {
  const said: Array<[RegExp, string, number]> = [
    [/too_many_rows/, `Bulk Setup reads up to ${MAX_BULK_ROWS.toLocaleString("en-GB")} rows in one file. Split it in two, or ask Ascend to do it.`, 422],
    [/no_rows/, "That file has a header row but no products under it.", 422],
    [/not part of this business/, "Choose one of your places for the stock.", 422],
    [/job_not_found/, "We could not find that setup job.", 404],
    [/job_not_open/, "That setup job is already closed.", 409],
    [/job_not_importing/, "That setup job is not importing.", 409],
    [/choose_a_place_for_stock/, "Choose the place this stock is at.", 422],
    [/cutoff_in_future/, "The stock cut-off cannot be in the future.", 422],
    [/cutoff_too_old/, "The stock cut-off must be within the last 60 days.", 422],
    [/rows_invalid/, "Some rows changed since the review. Open the review again.", 409],
    [/nothing_to_import/, "Nothing would come in. Every row is left out.", 422],
    [/update_already_applied/, "This supplier update was already applied.", 409],
    [/nothing_to_update/, "No cost in this file differs from what you have.", 422],
    [/item_not_found/, "A product changed since you opened this. Open the update again.", 409],
    [/rule_invalid/, "Choose how your selling prices should move.", 422],
    [/function .* does not exist|Could not find the function|relation .* does not exist/, "Bulk Setup switches on after this week's update.", 503],
  ];
  const hit = said.find(([re]) => re.test(message));
  return hit ? [hit[1], hit[2]] : ["We could not keep your file just now. Tap again in a moment.", 500];
}

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That file did not reach us. Choose it again." }, { status: 400 });
  }
  const membership = await activeMembership<{ id: string; business_id: string }>(personId, "id, business_id");
  if (!membership || membership.business_id !== body.businessId) {
    return NextResponse.json({ error: "You do not have access to this business." }, { status: 403 });
  }
  const db = supabaseServer();
  const business = membership.business_id;
  const ctx = await resolveAuthority(personId, business).catch(() => null);
  if (!ctx || !ctx.permissions.has("catalogue.manage")) {
    return NextResponse.json({ error: "Bulk Setup is for whoever manages your products. Ask the owner." }, { status: 403 });
  }

  if (body.action === "cancel") {
    if (!body.jobId) return NextResponse.json({ error: "We could not tell which setup job." }, { status: 422 });
    const { error } = await db.rpc("cancel_setup_job", { p: { business_id: business, actor_membership_id: membership.id, job_id: body.jobId } });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      const [msg, status] = saidFor(error.message);
      return NextResponse.json({ error: msg }, { status });
    }
    return NextResponse.json({ cancelled: true });
  }

  if (body.action === "import_batch") {
    if (!body.jobId) return NextResponse.json({ error: "We could not tell which setup job." }, { status: 422 });
    const { data, error } = await db.rpc("import_setup_batch", { p: { business_id: business, actor_membership_id: membership.id, job_id: body.jobId } });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      const cap = /no_capacity: (\d+) (\d+)/.exec(error.message);
      if (cap) return NextResponse.json({ error: `Your Bulk Setup capacity ran out: the next batch needs ${cap[1]} and ${cap[2]} are left. Get more from your product list, then pick up where it stopped.`, capacity: true }, { status: 402 });
      const [msg, status] = saidFor(error.message);
      return NextResponse.json({ error: msg === "We could not keep your file just now. Tap again in a moment." ? "That batch did not finish. Nothing from it was kept. Pick up where it stopped." : msg }, { status });
    }
    return NextResponse.json(data);
  }

  if (body.action === "supplier_update") {
    if (!body.jobId) return NextResponse.json({ error: "We could not tell which setup job." }, { status: 422 });
    const rule = body.rule === "margin" ? "margin" : "keep";
    if (rule === "margin" && !ctx.permissions.has("prices.change")) {
      return NextResponse.json({ error: "Moving selling prices needs someone who can change prices. Keep your prices, or ask the owner." }, { status: 403 });
    }
    const { data: job, error: jerr } = await db.from("setup_job").select("status, headers, rows, mapping").eq("business_id", business).eq("id", body.jobId).maybeSingle();
    if (jerr || !job) return NextResponse.json({ error: "We could not find that setup job." }, { status: 404 });
    if (job.status !== "analysed" && job.status !== "done") return NextResponse.json({ error: "That setup job cannot take a supplier update now." }, { status: 409 });
    const { data: applied } = await db.from("setup_job").select("update_applied_at").eq("id", body.jobId).maybeSingle();
    if (applied?.update_applied_at) return NextResponse.json({ error: "This supplier update was already applied." }, { status: 409 });
    const hs = cleanHeaders(job.headers);
    const cs = hs ? cleanCells(job.rows, hs.length) : null;
    if (!hs || !cs) return NextResponse.json({ error: "That setup job has no rows left. Bring the file in again." }, { status: 409 });
    const mapping = cleanMapping(job.mapping, hs.length);
    if (mapping.cost === undefined) return NextResponse.json({ error: "Choose the column with the supplier's cost first." }, { status: 422 });
    const { items, ready } = await supplierItems(business);
    if (!ready) return NextResponse.json({ error: "Supplier updates switch on after this week's update." }, { status: 503 });
    const up = buildSupplierUpdate(cs, mapping, items);
    if (up.changes.length === 0) return NextResponse.json({ error: "No cost in this file differs from what you have." }, { status: 422 });
    const { data, error } = await db.rpc("apply_supplier_update", {
      p: {
        business_id: business,
        actor_membership_id: membership.id,
        job_id: body.jobId,
        rule,
        partial: body.partial === true,
        changes: up.changes.map((c) => ({ item_id: c.itemId, new_cost: String(c.newCost), line: c.line })),
        summary: { new: up.fresh.length, unchanged: up.unchanged + up.noCost, conflicts: up.conflicts.slice(0, 500) },
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      const cap = /no_capacity: (\d+) (\d+)/.exec(error.message);
      if (cap) return NextResponse.json({ error: `These ${Number(cap[1]).toLocaleString("en-GB")} changes need capacity and ${Number(cap[2]).toLocaleString("en-GB")} is left. Add more, or apply what it covers and do the rest by hand.`, capacity: true }, { status: 402 });
      const [msg, status] = saidFor(error.message);
      return NextResponse.json({ error: msg === "Bulk Setup switches on after this week's update." ? "Supplier updates switch on after this week's update." : msg }, { status });
    }
    return NextResponse.json(data);
  }

  // Saving the review part-way (round 8, phone): the prices and choices so
  // far, so the phone and the computer carry on from the same place. Only
  // before approval; approving writes its own decisions.
  if (body.action === "save_draft") {
    if (!body.jobId) return NextResponse.json({ error: "We could not tell which setup job." }, { status: 422 });
    const decisions = cleanDecisions(body.decisions);
    const { data: saved, error: serr } = await db
      .from("setup_job")
      .update({ decisions })
      .eq("business_id", business)
      .eq("id", body.jobId)
      .eq("status", "analysed")
      .select("id");
    if (serr) return NextResponse.json({ error: "We could not save that just now. Your prices are still on this screen. Tap again." }, { status: 500 });
    if (!saved || saved.length === 0) return NextResponse.json({ error: "That setup job was already approved." }, { status: 409 });
    return NextResponse.json({ saved: Object.keys(decisions.prices).length });
  }

  if (body.action === "approve") {
    if (!body.jobId) return NextResponse.json({ error: "We could not tell which setup job." }, { status: 422 });
    const { data: job, error: jerr } = await db.from("setup_job").select("status, headers, rows, mapping, location_id").eq("business_id", business).eq("id", body.jobId).maybeSingle();
    if (jerr || !job) return NextResponse.json({ error: "We could not find that setup job." }, { status: 404 });
    if (job.status !== "analysed") return NextResponse.json({ error: "That setup job was already approved." }, { status: 409 });
    const hs = cleanHeaders(job.headers);
    const cs = hs ? cleanCells(job.rows, hs.length) : null;
    if (!hs || !cs) return NextResponse.json({ error: "That setup job has no rows left. Bring the file in again." }, { status: 409 });
    const decisions = cleanDecisions(body.decisions);
    const rv = buildReview(hs, cs, cleanMapping(job.mapping, hs.length), await catalogueOf(business), decisions);
    if (!rv.ready) return NextResponse.json({ error: `Not yet: ${rv.blockers.join(". ")}.` }, { status: 422 });
    const place = typeof body.locationId === "string" && body.locationId ? body.locationId : job.location_id ?? "";
    const { data, error } = await db.rpc("approve_setup_job", {
      p: {
        business_id: business,
        actor_membership_id: membership.id,
        job_id: body.jobId,
        rows: rv.rows,
        location_id: place,
        cutoff_at: decisions.cutoff ?? "",
        decisions,
        summary: summaryOf(rv, decisions),
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      const cap = /no_capacity: (\d+) (\d+)/.exec(error.message);
      if (cap) return NextResponse.json({ error: `This import needs ${Number(cap[1]).toLocaleString("en-GB")} of your Bulk Setup capacity and ${Number(cap[2]).toLocaleString("en-GB")} is left. Get more first.`, capacity: true }, { status: 402 });
      const [msg, status] = saidFor(error.message);
      return NextResponse.json({ error: msg }, { status });
    }
    return NextResponse.json(data);
  }

  let headers: string[] | null;
  let cells: string[][] | null;
  let mapping: Mapping;
  let fileName = "";
  let fileBytes = 0;
  let fileHash = "";
  let locationId = "";

  if (body.action === "remap") {
    if (!body.jobId) return NextResponse.json({ error: "We could not tell which setup job." }, { status: 422 });
    const { data: job, error } = await db.from("setup_job").select("status, headers, rows, file_name, file_bytes, file_hash, location_id").eq("business_id", business).eq("id", body.jobId).maybeSingle();
    if (error || !job) return NextResponse.json({ error: "We could not find that setup job." }, { status: 404 });
    if (job.status !== "analysed") return NextResponse.json({ error: "That setup job is already closed." }, { status: 409 });
    headers = cleanHeaders(job.headers);
    cells = cleanCells(job.rows, headers?.length ?? 0);
    if (!headers || !cells) return NextResponse.json({ error: "That setup job has no rows left. Bring the file in again." }, { status: 409 });
    mapping = cleanMapping(body.mapping, headers.length);
    fileName = job.file_name ?? "";
    fileBytes = Number(job.file_bytes ?? 0);
    fileHash = job.file_hash;
    locationId = typeof body.locationId === "string" ? body.locationId : job.location_id ?? "";
  } else if (body.action === "analyse") {
    headers = cleanHeaders(body.headers);
    if (!headers) return NextResponse.json({ error: "We could not find a header row. The first row should name each column." }, { status: 422 });
    cells = cleanCells(body.cells, headers.length);
    if (!cells) return NextResponse.json({ error: `A file needs 1 to ${MAX_BULK_ROWS.toLocaleString("en-GB")} product rows under its header.` }, { status: 422 });
    if (typeof body.fileHash !== "string" || !/^[0-9a-f]{64}$/.test(body.fileHash)) return NextResponse.json({ error: "That file did not reach us. Choose it again." }, { status: 400 });
    fileHash = body.fileHash;
    fileName = typeof body.fileName === "string" ? body.fileName.trim().slice(0, 120) : "";
    fileBytes = Number.isFinite(body.fileBytes) ? Math.max(0, Math.round(body.fileBytes as number)) : 0;
    locationId = typeof body.locationId === "string" ? body.locationId : "";
    // A mapping saved for files with these headers comes first, then a guess.
    const { data: prof } = await db.from("mapping_profile").select("mapping").eq("business_id", business).eq("signature", sha(headerKey(headers))).maybeSingle();
    mapping = prof ? cleanMapping(prof.mapping, headers.length) : guessMapping(headers);
  } else {
    return NextResponse.json({ error: "We could not tell what to do." }, { status: 422 });
  }

  const analysis = analyse(headers, cells, mapping, await catalogueOf(business));
  const { data, error } = await db.rpc("save_setup_job", {
    p: {
      business_id: business,
      actor_membership_id: membership.id,
      file_name: fileName,
      file_hash: fileHash,
      file_bytes: fileBytes,
      location_id: locationId,
      headers,
      mapping,
      rows: cells,
      analysis,
      capacity_needed: analysis.capacityNeeded,
      // A mapping is only worth saving once it names the product.
      signature: mapping.name !== undefined ? sha(headerKey(headers)) : "",
      profile_name: fileName ? `Columns from ${fileName}`.slice(0, 120) : "Saved columns",
    },
  });
  if (error) {
    const denied = deniedByDatabase(error);
    if (denied) return denied;
    const [msg, status] = saidFor(error.message);
    return NextResponse.json({ error: msg }, { status });
  }
  const saved = data as { id: string; reference: string; existing: boolean; status: string };
  return NextResponse.json({ id: saved.id, reference: saved.reference, existing: saved.existing, status: saved.status, capacityNeeded: analysis.capacityNeeded });
}

export const POST = withAuthority("setup", "POST", handlePOST);
