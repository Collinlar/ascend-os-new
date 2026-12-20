// Usage packs (round 5, K4): what a business has left of each, in units a
// person understands. A pack pauses at zero and never charges; under 20%
// left it is running low. Before 0156 there are no packs.

import "server-only";

import { supabaseServer } from "@/lib/supabase";

export type PackCapability = "smart_setup" | "whatsapp_sends" | "sms_sends" | "report_run" | "review_run" | "bulk_setup" | "win_back_sends" | "barcode_codes";

export interface PackSummary {
  id?: string;
  capability: PackCapability;
  name: string;
  units: number;
  left: number;
  source: string;
  expiresAt: string | null;
}

export const PACK_UNIT: Record<PackCapability, [string, string]> = {
  smart_setup: ["product from photos", "products from photos"],
  whatsapp_sends: ["WhatsApp message", "WhatsApp messages"],
  sms_sends: ["SMS message", "SMS messages"],
  report_run: ["advanced report", "advanced reports"],
  review_run: ["Business Decision Review", "Business Decision Reviews"],
  bulk_setup: ["product to set up", "products to set up"],
  win_back_sends: ["Customer Return message", "Customer Return messages"],
  barcode_codes: ["barcode made by Ascend", "barcodes made by Ascend"],
};

/** The words for a pack's units; a capability added later reads as units, never breaks the page. */
export function packUnit(capability: string): [string, string] {
  return PACK_UNIT[capability as PackCapability] ?? ["unit", "units"];
}

export function packState(p: { units: number; left: number; expiresAt: string | null }): "active" | "running_low" | "ended" {
  if (p.left <= 0 || (p.expiresAt && new Date(p.expiresAt).getTime() <= Date.now())) return "ended";
  if (p.left / p.units < 0.2) return "running_low";
  return "active";
}

export async function loadPacks(businessId: string): Promise<PackSummary[]> {
  const db = supabaseServer();
  const { data: packs, error } = await db
    .from("usage_pack")
    .select("id, capability, units, source, name, expires_at, created_at")
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error || !packs || packs.length === 0) return [];
  const { data: used } = await db.from("usage_entry").select("pack_id, units").in("pack_id", packs.map((p) => p.id as string));
  const net = new Map<string, number>();
  for (const u of (used ?? []) as Array<{ pack_id: string; units: number }>) net.set(u.pack_id, (net.get(u.pack_id) ?? 0) + Number(u.units));
  return (packs as Array<Record<string, unknown>>).map((p) => ({
    id: p.id as string,
    capability: p.capability as PackCapability,
    name: p.name as string,
    units: Number(p.units),
    left: Math.max(0, Number(p.units) + (net.get(p.id as string) ?? 0)),
    source: p.source as string,
    expiresAt: (p.expires_at as string) ?? null,
  }));
}

/**
 * Smart Setup units left, giving the business its free first few (0223) the first
 * time it is asked. Null before 0156: photo naming works as it always did.
 */
export async function smartSetupLeft(businessId: string): Promise<number | null> {
  const db = supabaseServer();
  const { data, error } = await db.rpc("ensure_smart_setup_trial", { p_business: businessId });
  if (error) return null;
  return Number(data ?? 0);
}
