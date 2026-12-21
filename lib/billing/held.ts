// What a business holds, for the pages where it is used (Collins, 21 Dec):
// whatever is paid for shows what it gave, what is used and what is left,
// where the owner uses it, and nothing already held is sold to them again.
//
// Two kinds of holding:
// - units (usage packs, 0156): products to set up, products from photos,
//   reports, reviews, messages, barcodes. Each pack is named for where it
//   came from: a package, a purchase, a free allowance, or Ascend.
// - package parts waiting for the setup (0186): passes such as Ascend
//   Intelligence or Documents Plus, paid for and starting when the owner
//   accepts the setup, or on their start-by day at the latest.

import { supabaseServer } from "@/lib/supabase";

export interface PackHeld {
  id: string;
  /** Where it came from, in the owner's words: "Counter Enterprise", "Your first 10 products from photos, free". */
  from: string;
  /** The package it came with, for a link to it. */
  packageOrderId: string | null;
  source: "package" | "purchase" | "free" | "ascend";
  units: number;
  used: number;
  left: number;
  until: string | null;
}

export interface UnitsHeld {
  capability: string;
  units: number;
  used: number;
  left: number;
  /** Packs still in force, the ones a use comes from first (oldest end date first). */
  packs: PackHeld[];
}

export interface WaitingPart {
  productSetKey: string;
  label: string;
  packageName: string;
  packageOrderId: string;
  startBy: string | null;
}

const num = (v: unknown) => Number(v ?? 0) || 0;

/** Units held per capability, with each pack's story. Empty before 0156. */
export async function unitsHeld(businessId: string, capabilities: string[]): Promise<Record<string, UnitsHeld>> {
  const db = supabaseServer();
  const out: Record<string, UnitsHeld> = {};
  for (const c of capabilities) out[c] = { capability: c, units: 0, used: 0, left: 0, packs: [] };
  const { data: packs, error } = await db
    .from("usage_pack")
    .select("id, capability, units, source, name, expires_at, ascend_order_id, created_at")
    .eq("business_id", businessId)
    .in("capability", capabilities)
    .order("created_at");
  if (error || !packs?.length) return out;
  const ids = packs.map((p) => p.id as string);
  const [used, lines] = await Promise.all([
    db.from("usage_entry").select("pack_id, units").in("pack_id", ids),
    db.from("package_line").select("usage_pack_id, order_id, package_order_id").in("usage_pack_id", ids).then((r) => (r.error ? db.from("package_line").select("usage_pack_id, order_id").in("usage_pack_id", ids) : r)),
  ]);
  const usedBy = new Map<string, number>();
  for (const u of (used.data ?? []) as Array<{ pack_id: string; units: number }>) usedBy.set(u.pack_id, (usedBy.get(u.pack_id) ?? 0) - num(u.units));
  const lineOf = new Map(((lines.data ?? []) as Array<{ usage_pack_id: string; order_id: string; package_order_id?: string | null }>).map((l) => [l.usage_pack_id, l.package_order_id ?? l.order_id]));
  const orderIds = Array.from(new Set(Array.from(lineOf.values())));
  const { data: orders } = orderIds.length ? await db.from("ascend_order").select("id, description").in("id", orderIds) : { data: [] as Array<{ id: string; description: string }> };
  const nameOf = new Map(((orders ?? []) as Array<{ id: string; description: string | null }>).map((o) => [o.id, o.description ?? "Your package"]));
  const now = Date.now();
  for (const p of packs as Array<Record<string, unknown>>) {
    const until = (p.expires_at as string) ?? null;
    if (until && new Date(until).getTime() <= now) continue;
    const units = num(p.units);
    const usedN = Math.max(0, usedBy.get(p.id as string) ?? 0);
    const left = Math.max(0, units - usedN);
    const pkg = lineOf.get(p.id as string) ?? null;
    const source: PackHeld["source"] = pkg ? "package" : p.source === "trial" ? "free" : p.source === "purchase" ? "purchase" : "ascend";
    const h = out[p.capability as string];
    h.packs.push({ id: p.id as string, from: pkg ? (nameOf.get(pkg) ?? "Your package") : (p.name as string), packageOrderId: pkg, source, units, used: usedN, left, until });
    h.units += units;
    h.used += usedN;
    h.left += left;
  }
  for (const h of Object.values(out)) h.packs.sort((a, b) => (a.until ?? "9999").localeCompare(b.until ?? "9999"));
  return out;
}

/** Package parts paid for that start with the setup. Empty before 0186. */
export async function waitingParts(businessId: string): Promise<WaitingPart[]> {
  const db = supabaseServer();
  const read = (withPackage: boolean) =>
    db
      .from("package_line")
      .select(withPackage ? "label, product_set_key, start_by, order_id, package_order_id" : "label, product_set_key, start_by, order_id")
      .eq("business_id", businessId)
      .eq("kind", "pass")
      .eq("status", "waiting")
      .not("product_set_key", "is", null);
  let res = await read(true);
  if (res.error) res = await read(false);
  const rows = (res.error ? [] : res.data ?? []) as unknown as Array<{ label: string; product_set_key: string; start_by: string | null; order_id: string; package_order_id?: string | null }>;
  if (!rows.length) return [];
  const ids = Array.from(new Set(rows.map((r) => r.package_order_id ?? r.order_id)));
  const { data: orders } = await db.from("ascend_order").select("id, description, status").in("id", ids);
  const paid = new Map(((orders ?? []) as Array<{ id: string; description: string | null; status: string }>).filter((o) => o.status === "paid").map((o) => [o.id, o.description ?? "Your package"]));
  return rows
    .filter((r) => paid.has(r.package_order_id ?? r.order_id))
    .map((r) => ({ productSetKey: r.product_set_key, label: r.label, packageName: paid.get(r.package_order_id ?? r.order_id)!, packageOrderId: r.package_order_id ?? r.order_id, startBy: r.start_by }));
}

export const dayWords = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });

/** "It starts when you accept your setup, or on 19 Feb 2027 at the latest." */
export function startsWords(w: Pick<WaitingPart, "startBy">): string {
  return `It starts when you accept your setup${w.startBy ? `, or on ${dayWords(w.startBy)} at the latest` : ""}.`;
}
