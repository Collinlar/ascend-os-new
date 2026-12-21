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

/** Started by Ascend and being paid in parts (0226): shown until paid in full. */
export interface PayingInParts {
  orderId: string;
  name: string;
  amount: number;
  paid: number;
  sku: string;
}

/** Packages Ascend started that are waiting for the rest of their price. */
export async function ascendPayingInParts(businessId: string): Promise<PayingInParts[]> {
  const db = supabaseServer();
  const { data, error } = await db
    .from("package_assignment_business")
    .select("order_id, assignment:assignment_id(version:version_id(template:template_key(name))), order:order_id(amount, status, entry:price_book_entry_id(sku))")
    .eq("business_id", businessId)
    .eq("status", "part_paid")
    .not("order_id", "is", null)
    .limit(5);
  if (error || !data?.length) return [];
  const rows = (data as unknown as Array<{
    order_id: string;
    assignment: { version: { template: { name: string } | null } | null } | null;
    order: { amount: number; status: string; entry: { sku: string } | null } | null;
  }>).filter((r) => r.order?.status === "waiting");
  if (!rows.length) return [];
  const { data: parts } = await db.from("ascend_order_part_payment").select("order_id, amount").in("order_id", rows.map((r) => r.order_id));
  const paidOf = (id: string) => ((parts ?? []) as Array<{ order_id: string; amount: number }>).filter((x) => x.order_id === id).reduce((n, x) => n + Number(x.amount), 0);
  return rows.map((r) => ({
    orderId: r.order_id,
    name: r.assignment?.version?.template?.name ?? "A package",
    amount: Number(r.order?.amount ?? 0),
    paid: Math.round(paidOf(r.order_id) * 100) / 100,
    sku: r.order?.entry?.sku ?? "managed_package",
  }));
}

/** Setups Ascend has marked ready that the owner has not accepted (0161). */
export async function setupsReadyToCheck(businessId: string): Promise<Array<{ requestId: string; sku: string; reference: string; readyAt: string }>> {
  const db = supabaseServer();
  const { data, error } = await db
    .from("setup_request")
    .select("id, sku, reference, ready_at")
    .eq("business_id", businessId)
    .not("ready_at", "is", null)
    .is("delivered_at", null)
    .limit(3);
  if (error || !data) return [];
  return (data as Array<{ id: string; sku: string; reference: string; ready_at: string }>).map((r) => ({ requestId: r.id, sku: r.sku, reference: r.reference, readyAt: r.ready_at }));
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
