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
import { MAX_BULK_ROWS, MAX_CELL, analyse, cleanMapping, guessMapping, headerKey, type Catalogue, type Mapping } from "@/lib/setup/bulk";

export const dynamic = "force-dynamic";

interface Body {
  action?: "analyse" | "remap" | "cancel";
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

async function catalogueOf(businessId: string): Promise<Catalogue> {
  const { data } = await supabaseServer().from("catalogue_item").select("sku, barcode, active").eq("business_id", businessId).limit(50000);
  const rows = (data ?? []) as Array<{ sku: string | null; barcode: string | null; active: boolean }>;
  return {
    skus: new Set(rows.filter((r) => r.active && r.sku).map((r) => r.sku as string)),
    barcodes: new Set(rows.filter((r) => r.barcode).map((r) => r.barcode as string)),
  };
}

function saidFor(message: string): [string, number] {
  const said: Array<[RegExp, string, number]> = [
    [/too_many_rows/, `Bulk Setup reads up to ${MAX_BULK_ROWS.toLocaleString("en-GB")} rows in one file. Split it in two, or ask Ascend to do it.`, 422],
    [/no_rows/, "That file has a header row but no products under it.", 422],
    [/not part of this business/, "Choose one of your places for the stock.", 422],
    [/job_not_found/, "We could not find that setup job.", 404],
    [/job_not_open/, "That setup job is already closed.", 409],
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
