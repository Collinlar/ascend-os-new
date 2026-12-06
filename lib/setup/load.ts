// What the Products and setup pages read (round 8, R4): Bulk Setup capacity
// and its prices, Smart Setup units, and the recent setup jobs alongside
// the free imports, newest first.

import { supabaseServer } from "@/lib/supabase";
import { PACKS, type Analysis, type Mapping } from "./bulk";

const num = (v: unknown) => Number(v ?? 0) || 0;

export interface SetupAccess {
  bulkLeft: number;
  bulkUntil: string | null;
  smartLeft: number;
  packs: Array<{ sku: string; units: number; price: number | null }>;
  /** 0172 is in: the packs are in the price book and jobs can be kept. */
  ready: boolean;
}

export async function loadSetupAccess(businessId: string): Promise<SetupAccess> {
  const db = supabaseServer();
  const nowIso = new Date().toISOString();
  const [bulk, smart, book, pack] = await Promise.all([
    db.rpc("units_left", { p_business: businessId, p_capability: "bulk_setup" }),
    db.rpc("units_left", { p_business: businessId, p_capability: "smart_setup" }),
    db.from("price_book_entry").select("sku, amount, offer_mode").in("sku", PACKS.map((p) => p.sku)).eq("active", true).eq("country_code", "GH"),
    db.from("usage_pack").select("expires_at").eq("business_id", businessId).eq("capability", "bulk_setup").gt("expires_at", nowIso).order("expires_at", { ascending: true }).limit(1),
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
      detail: `Bulk Setup · ${num(j.rows_found).toLocaleString("en-GB")} rows found · ${num(j.capacity_needed).toLocaleString("en-GB")} to bring in`,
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
      detail: `Free import · ${num(i.created_count).toLocaleString("en-GB")} products added`,
      status: i.status === "undone" ? "undone" : "done",
      at: i.created_at as string,
      href: "/products/import",
    });
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, limit);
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
}

export async function loadJob(businessId: string, id: string): Promise<SetupJob | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const { data, error } = await supabaseServer()
    .from("setup_job")
    .select("id, reference, status, file_name, file_bytes, location_id, headers, mapping, analysis, capacity_needed, created_at")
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
  };
}
