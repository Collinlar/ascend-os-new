// What the Control Center sees of a business's setup (20 December 2026):
// its Smart Setup and Bulk Setup units (bought, trial, given, sponsored),
// what used them, its Bulk Setup jobs, and how its customers came in.
// Read only; giving units is give_pack_units (0221).

import { supabaseServer } from "@/lib/supabase";

export interface PackLine {
  id: string;
  capability: "smart_setup" | "bulk_setup";
  name: string;
  source: string;
  units: number;
  left: number;
  expiresAt: string | null;
  createdAt: string;
}

export interface SetupPicture {
  packs: PackLine[];
  left: { smart_setup: number; bulk_setup: number };
  /** Units used, by what used them. */
  used: Array<{ what: string; units: number }>;
  jobs: Array<{ id: string; fileName: string; status: string; rows: number; needed: number; at: string }>;
  importedCustomers: number;
}

const USED_AS: Record<string, string> = {
  "smart_setup:catalogue_item": "Products made from photos",
  "smart_setup:item_photo": "Photos matched by Picture Sync",
  "smart_setup:item_details": "Product details improved",
  "bulk_setup:catalogue_item": "Products brought in by Bulk Setup",
  "barcode_codes:item_barcode": "Barcodes made by Ascend",
  "bulk_setup:supplier_change": "Supplier list changes",
};

export async function loadSetupPicture(businessId: string): Promise<SetupPicture> {
  const db = supabaseServer();
  const now = Date.now();
  const [packs, jobs, customers] = await Promise.all([
    db.from("usage_pack").select("id, capability, name, source, units, expires_at, created_at").eq("business_id", businessId).in("capability", ["smart_setup", "bulk_setup"]).order("created_at", { ascending: false }).limit(100),
    db.from("setup_job").select("id, file_name, status, rows_found, capacity_needed, created_at").eq("business_id", businessId).order("created_at", { ascending: false }).limit(8),
    db.from("customer").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("created_via", "import"),
  ]);
  const rows = (packs.data ?? []) as Array<Record<string, unknown>>;
  const ids = rows.map((r) => r.id as string);
  const entries = ids.length
    ? (((await db.from("usage_entry").select("pack_id, units, reason, entity_type").in("pack_id", ids).limit(50000)).data ?? []) as Array<{ pack_id: string; units: number; reason: string; entity_type: string }>)
    : [];
  const capOf = new Map(rows.map((r) => [r.id as string, r.capability as string]));
  const spent = new Map<string, number>();
  const byWhat = new Map<string, number>();
  for (const e of entries) {
    spent.set(e.pack_id, (spent.get(e.pack_id) ?? 0) + Number(e.units));
    // A return gives a use back, so it counts against the same kind.
    const key = `${capOf.get(e.pack_id)}:${e.entity_type}`;
    byWhat.set(key, (byWhat.get(key) ?? 0) - Number(e.units));
  }
  const lines: PackLine[] = rows.map((r) => ({
    id: r.id as string,
    capability: r.capability as PackLine["capability"],
    name: r.name as string,
    source: r.source as string,
    units: Number(r.units),
    left: Math.max(0, Number(r.units) + (spent.get(r.id as string) ?? 0)),
    expiresAt: (r.expires_at as string) ?? null,
    createdAt: r.created_at as string,
  }));
  const live = (p: PackLine) => !p.expiresAt || new Date(p.expiresAt).getTime() > now;
  const sum = (cap: PackLine["capability"]) => lines.filter((p) => p.capability === cap && live(p)).reduce((t, p) => t + p.left, 0);
  return {
    packs: lines,
    left: { smart_setup: sum("smart_setup"), bulk_setup: sum("bulk_setup") },
    used: Array.from(byWhat.entries())
      .filter(([k, v]) => v > 0 && !k.includes(":zz_"))
      .map(([k, v]) => ({ what: USED_AS[k] ?? k.replace(":", ", ").replace(/_/g, " "), units: v }))
      .sort((a, b) => b.units - a.units),
    jobs: ((jobs.data ?? []) as Array<Record<string, unknown>>).map((j) => ({
      id: j.id as string,
      fileName: (j.file_name as string) || "A file",
      status: j.status as string,
      rows: Number(j.rows_found ?? 0),
      needed: Number(j.capacity_needed ?? 0),
      at: j.created_at as string,
    })),
    importedCustomers: customers.count ?? 0,
  };
}
