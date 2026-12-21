// Packages Ascend switched on for a business without it asking (0225), that
// nobody there has opened yet. Home names each one until the package page
// is opened once; opening it writes package_seen:<order> to
// billing_suggestion_dismissal (0149), so it shows on every device and
// clears on every device too. Empty before 0225.

import "server-only";

import { supabaseServer } from "@/lib/supabase";

export interface SwitchedOn {
  orderId: string;
  name: string;
  at: string;
}

export const seenKey = (orderId: string) => `package_seen:${orderId}`;

export async function ascendSwitchedOn(businessId: string): Promise<SwitchedOn[]> {
  const db = supabaseServer();
  const { data, error } = await db
    .from("package_assignment_business")
    .select("order_id, created_at, assignment:assignment_id(version:version_id(template:template_key(name)))")
    .eq("business_id", businessId)
    .eq("status", "switched_on")
    .not("order_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(10);
  if (error || !data?.length) return [];
  const rows = data as unknown as Array<{ order_id: string; created_at: string; assignment: { version: { template: { name: string } | null } | null } | null }>;
  const { data: seen } = await db
    .from("billing_suggestion_dismissal")
    .select("suggestion_key")
    .eq("business_id", businessId)
    .in("suggestion_key", rows.map((r) => seenKey(r.order_id)));
  const done = new Set(((seen ?? []) as Array<{ suggestion_key: string }>).map((s) => s.suggestion_key));
  return rows
    .filter((r) => !done.has(seenKey(r.order_id)))
    .slice(0, 3)
    .map((r) => ({ orderId: r.order_id, name: r.assignment?.version?.template?.name ?? "A package", at: r.created_at }));
}

/** The package page was opened: Home stops naming it. */
export async function markPackageSeen(businessId: string, orderId: string): Promise<void> {
  await supabaseServer()
    .from("billing_suggestion_dismissal")
    .upsert({ business_id: businessId, suggestion_key: seenKey(orderId) }, { onConflict: "business_id,suggestion_key", ignoreDuplicates: true });
}
