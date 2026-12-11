// What the Products and setup pages read (now Products, Add products and
// Setup history) (round 8, R4): Bulk Setup capacity
// and its prices, Smart Setup units, and the recent setup jobs alongside
// the free imports, newest first.

import { supabaseServer } from "@/lib/supabase";
import { PACKS, type Analysis, type Catalogue, type Mapping } from "./bulk";
import type { SupplierItem } from "./supplier";

const num = (v: unknown) => Number(v ?? 0) || 0;

export interface SetupAccess {
  bulkLeft: number;
  bulkUntil: string | null;
  smartLeft: number;
  packs: Array<{ sku: string; units: number; price: number | null }>;
  /** 0172 is in: the packs are in the price book and jobs can be kept. */
  ready: boolean;
  /** The package the Bulk Setup came with, when a paid package holds it (0186). */
  fromPackage: string | null;
}

// The newest package whose Bulk Setup part is on, named as the owner bought it.
async function bulkPackageName(businessId: string): Promise<string | null> {
  const db = supabaseServer();
  const line = await db.from("package_line").select("order_id").eq("business_id", businessId).eq("capability", "bulk_setup").eq("status", "active").order("created_at", { ascending: false }).limit(1);
  const orderId = ((line.data ?? []) as Array<{ order_id: string }>)[0]?.order_id;
  if (line.error || !orderId) return null;
  const order = await db.from("ascend_order").select("description").eq("id", orderId).maybeSingle();
  return ((order.data ?? null) as { description: string | null } | null)?.description ?? null;
}

export async function loadSetupAccess(businessId: string): Promise<SetupAccess> {
  const db = supabaseServer();
  const nowIso = new Date().toISOString();
  const [bulk, smart, book, pack, fromPackage] = await Promise.all([
    db.rpc("units_left", { p_business: businessId, p_capability: "bulk_setup" }),
    db.rpc("units_left", { p_business: businessId, p_capability: "smart_setup" }),
    db.from("price_book_entry").select("sku, amount, offer_mode").in("sku", PACKS.map((p) => p.sku)).eq("active", true).eq("country_code", "GH"),
    db.from("usage_pack").select("expires_at").eq("business_id", businessId).eq("capability", "bulk_setup").gt("expires_at", nowIso).order("expires_at", { ascending: true }).limit(1),
    bulkPackageName(businessId).catch(() => null),
  ]);
  const rows = (book.data ?? []) as Array<{ sku: string; amount: number; offer_mode: string }>;
  return {
    bulkLeft: bulk.error ? 0 : num(bulk.data),
    bulkUntil: ((pack.data ?? []) as Array<{ expires_at: string }>)[0]?.expires_at ?? null,
    smartLeft: smart.error ? 0 : num(smart.data),
    packs: PACKS.map((p) => {
      const r = rows.find((x) => x.sku === p.sku && x.offer_mode === "buy");
      return { ...p, price: r ? num(r.amount) : null };
    }),
    ready: !book.error && rows.length === PACKS.length,
    fromPackage,
  };
}

export interface RecentJob {
  id: string;
  kind: "bulk" | "import";
  name: string;
  detail: string;
  status: string;
  at: string;
  href: string | null;
}

export async function loadRecentJobs(businessId: string, limit = 6): Promise<RecentJob[]> {
  const db = supabaseServer();
  const [jobs, imports] = await Promise.all([
    db.from("setup_job").select("id, file_name, status, rows_found, capacity_needed, created_at").eq("business_id", businessId).neq("status", "cancelled").order("created_at", { ascending: false }).limit(limit),
    db.from("catalogue_import").select("id, reference, file_name, created_at, created_count, status").eq("business_id", businessId).order("created_at", { ascending: false }).limit(limit),
  ]);
  const out: RecentJob[] = [];
  for (const j of (jobs.data ?? []) as Array<Record<string, unknown>>) {
    out.push({
      id: j.id as string,
      kind: "bulk",
      name: (j.file_name as string) || "Your file",
      detail: `Product list · ${num(j.rows_found).toLocaleString("en-GB")} rows found · ${num(j.capacity_needed).toLocaleString("en-GB")} to bring in`,
      status: j.status as string,
      at: j.created_at as string,
      href: `/products/setup/${j.id}`,
    });
  }
  for (const i of (imports.data ?? []) as Array<Record<string, unknown>>) {
    out.push({
      id: i.id as string,
      kind: "import",
      name: (i.file_name as string) || (i.reference as string),
      detail: `Imported yourself, free · ${num(i.created_count).toLocaleString("en-GB")} products added`,
      status: i.status === "undone" ? "undone" : "done",
      at: i.created_at as string,
      href: "/products/import",
    });
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, limit);
}

/** The newest setup job still waiting on the merchant (counted, being
 *  reviewed or importing), so Products can say "Continue your product
 *  setup" instead of inviting a second job for the same file. */
export async function unfinishedJob(businessId: string): Promise<{ id: string; name: string; status: string } | null> {
  const { data, error } = await supabaseServer()
    .from("setup_job")
    .select("id, file_name, status")
    .eq("business_id", businessId)
    .in("status", ["analysed", "reviewing", "importing"])
    .order("created_at", { ascending: false })
    .limit(1);
  const row = ((data ?? []) as Array<{ id: string; file_name: string | null; status: string }>)[0];
  if (error || !row) return null;
  return { id: row.id, name: row.file_name || "Your file", status: row.status };
}

export interface SetupJob {
  id: string;
  reference: string;
  status: string;
  fileName: string | null;
  fileBytes: number;
  locationId: string | null;
  headers: string[];
  mapping: Mapping;
  analysis: Analysis | null;
  capacityNeeded: number;
  createdAt: string;
  /** The review choices saved before approval (phone or computer), raw. */
  draft: unknown;
}

export async function loadJob(businessId: string, id: string): Promise<SetupJob | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const { data, error } = await supabaseServer()
    .from("setup_job")
    .select("id, reference, status, file_name, file_bytes, location_id, headers, mapping, analysis, capacity_needed, created_at, decisions")
    .eq("business_id", businessId)
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;
  const a = data.analysis as Analysis | null;
  return {
    id: data.id,
    reference: data.reference,
    status: data.status,
    fileName: data.file_name,
    fileBytes: num(data.file_bytes),
    locationId: data.location_id,
    headers: (data.headers as string[]) ?? [],
    mapping: (data.mapping as Mapping) ?? {},
    analysis: a && typeof a === "object" && "products" in a ? a : null,
    capacityNeeded: num(data.capacity_needed),
    createdAt: data.created_at,
    draft: data.decisions ?? null,
  };
}

/** What the business already has, to tell new products from ones here. */
export async function catalogueOf(businessId: string): Promise<Catalogue> {
  const { data } = await supabaseServer().from("catalogue_item").select("name, sku, barcode, active").eq("business_id", businessId).limit(50000);
  const rows = (data ?? []) as Array<{ name: string; sku: string | null; barcode: string | null; active: boolean }>;
  return {
    skus: new Set(rows.filter((r) => r.active && r.sku).map((r) => r.sku as string)),
    barcodes: new Set(rows.filter((r) => r.barcode).map((r) => r.barcode as string)),
    names: new Set(rows.filter((r) => r.active).map((r) => r.name.toLowerCase())),
  };
}


export interface JobOutcome {
  manifest: Array<{ line: number; name: string; sku: string; barcode: string; price: string; stock: string }>;
  summary: {
    create?: number;
    duplicates?: number;
    already?: number;
    problems?: number;
    held?: number;
    noName?: number;
    stockUnits?: number;
    skipped?: Array<{ line: number; name: string; why: string }>;
    alreadyHere?: Array<{ line: number; name: string; why: string }>;
    problemRows?: Array<{ line: number; name: string; why: string }>;
    heldRows?: Array<{ line: number; name: string; why: string }>;
  };
  report: { accepted?: number; failed?: number; failed_rows?: Array<{ line: string; name: string; why: string }>; stock_units?: number; batches?: number };
  version: number;
  cutoffAt: string | null;
  approvedAt: string | null;
  doneAt: string | null;
  batches: { total: number; done: number };
  /** Opening stock recorded for this job's products. */
  stockRecorded: number;
}

export async function loadOutcome(businessId: string, jobId: string): Promise<JobOutcome | null> {
  const db = supabaseServer();
  const { data, error } = await db
    .from("setup_job")
    .select("reference, manifest, manifest_summary, report, manifest_version, cutoff_at, approved_at, done_at")
    .eq("business_id", businessId)
    .eq("id", jobId)
    .maybeSingle();
  if (error || !data) return null;
  const [batches, items] = await Promise.all([
    db.from("setup_batch").select("status").eq("job_id", jobId).eq("manifest_version", data.manifest_version),
    db.from("catalogue_item").select("id").eq("business_id", businessId).eq("setup_job_id", jobId).limit(10000),
  ]);
  const ids = ((items.data ?? []) as Array<{ id: string }>).map((i) => i.id);
  let stockRecorded = 0;
  for (let i = 0; i < ids.length; i += 300) {
    const { data: mv } = await db.from("stock_movement").select("quantity").eq("business_id", businessId).eq("kind", "opening_balance").eq("reason", `Opening stock from ${data.reference}`).in("item_id", ids.slice(i, i + 300));
    stockRecorded += ((mv ?? []) as Array<{ quantity: number }>).reduce((a, m) => a + num(m.quantity), 0);
  }
  const b = (batches.data ?? []) as Array<{ status: string }>;
  return {
    manifest: (data.manifest as JobOutcome["manifest"]) ?? [],
    summary: (data.manifest_summary as JobOutcome["summary"]) ?? {},
    report: (data.report as JobOutcome["report"]) ?? {},
    version: num(data.manifest_version),
    cutoffAt: data.cutoff_at,
    approvedAt: data.approved_at,
    doneAt: data.done_at,
    batches: { total: b.length, done: b.filter((x) => x.status === "done").length },
    stockRecorded,
  };
}

/** A job's kept cells, for the review. Null once the job is closed or its rows are gone. */
export async function loadJobCells(businessId: string, jobId: string): Promise<string[][] | null> {
  const { data, error } = await supabaseServer().from("setup_job").select("rows").eq("business_id", businessId).eq("id", jobId).maybeSingle();
  if (error || !data || !Array.isArray(data.rows)) return null;
  return (data.rows as unknown[]).map((r) => (Array.isArray(r) ? r.map((c) => (typeof c === "string" ? c : c === null || c === undefined ? "" : String(c))) : []));
}

/** Products a supplier file is matched against. ready is false before 0174. */
export async function supplierItems(businessId: string): Promise<{ items: SupplierItem[]; ready: boolean }> {
  const db = supabaseServer();
  const cols = "id, name, sku, barcode, base_price, average_cost, active";
  const first = await db.from("catalogue_item").select(`${cols}, supplier_cost`).eq("business_id", businessId).eq("kind", "product").limit(50000);
  const ready = !first.error;
  const res: { data: unknown[] | null } = ready ? first : await db.from("catalogue_item").select(cols).eq("business_id", businessId).eq("kind", "product").limit(50000);
  const rows = (res.data ?? []) as Array<Record<string, unknown>>;
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    ready,
    items: rows.map((r) => ({
      id: r.id as string,
      name: r.name as string,
      sku: (r.sku as string | null) ?? null,
      barcode: (r.barcode as string | null) ?? null,
      price: n(r.base_price),
      cost: n(r.supplier_cost) ?? n(r.average_cost),
      active: r.active as boolean,
    })),
  };
}

export interface UpdateOutcome {
  appliedAt: string | null;
  report: { applied?: number; by_hand?: number; unchanged_since?: number; prices_changed?: number; rule?: string; new?: number; unchanged?: number; conflicts?: Array<{ line: number; name: string; why: string }> };
  changes: Array<{ itemId: string; name: string; line: number | null; oldCost: number | null; newCost: number; oldPrice: number | null; newPrice: number | null; status: string }>;
}

/** A job's applied supplier update, or null before one (or before 0174). */
export async function loadUpdate(businessId: string, jobId: string): Promise<UpdateOutcome | null> {
  const db = supabaseServer();
  const { data, error } = await db.from("setup_job").select("update_applied_at, update_report").eq("business_id", businessId).eq("id", jobId).maybeSingle();
  if (error || !data || !data.update_applied_at) return null;
  const { data: ch } = await db.from("supplier_change").select("item_id, line, old_cost, new_cost, old_price, new_price, status, catalogue_item(name)").eq("business_id", businessId).eq("job_id", jobId).order("line", { ascending: true }).limit(10000);
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    appliedAt: data.update_applied_at,
    report: (data.update_report as UpdateOutcome["report"]) ?? {},
    changes: ((ch ?? []) as Array<Record<string, unknown>>).map((c) => ({
      itemId: c.item_id as string,
      name: ((c.catalogue_item as { name?: string } | null)?.name ?? "") as string,
      line: n(c.line),
      oldCost: n(c.old_cost),
      newCost: Number(c.new_cost),
      oldPrice: n(c.old_price),
      newPrice: n(c.new_price),
      status: c.status as string,
    })),
  };
}
