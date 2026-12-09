import "server-only";

// Reports reaching into the products (Reports & Intelligence amendment,
// section 7): Home answers "What needs my attention today?" from the
// business's latest Business Decision Review, and Inventory points to the
// stock questions Reports can answer. Home never sells, so its card exists
// only for a business that already holds the review; nobody who may not see
// reports is shown either.

import { supabaseServer } from "@/lib/supabase";
import { resolveAuthority } from "@/lib/authority/context";
import { CAP, holds, loadHoldings } from "@/lib/commercial/coverage";

export interface Priority {
  title: string;
  evidence: string;
  href: string | null;
  action: string;
}

export interface ReviewAttention {
  /** Null when no review has been made yet. */
  madeOn: string | null;
  /** The review is more than a week old. */
  stale: boolean;
  priorities: Priority[];
}

async function mayView(personId: string, businessId: string): Promise<{ scope: string[] | null } | null> {
  const ctx = await resolveAuthority(personId, businessId).catch(() => null);
  if (!ctx || !ctx.permissions.has("reports.view")) return null;
  return { scope: ctx.locationScope && ctx.locationScope.length > 0 ? ctx.locationScope : null };
}

/** The latest review's priorities for Home, or null when the card should not show. */
export async function reviewAttention(personId: string, businessId: string, placeFilter: string | null): Promise<ReviewAttention | null> {
  const [who, held] = await Promise.all([mayView(personId, businessId), loadHoldings(businessId).catch(() => null)]);
  if (!who || !held || !holds(held, CAP.decisionReview)) return null;
  let q = supabaseServer()
    .from("report_run")
    .select("period_end, created_at, figures")
    .eq("business_id", businessId)
    .eq("report_key", "review")
    .order("created_at", { ascending: false })
    .limit(1);
  if (placeFilter) q = q.eq("location_id", placeFilter);
  else if (who.scope) q = q.in("location_id", who.scope);
  const { data, error } = await q;
  if (error) return null;
  const run = (data ?? [])[0] as { period_end: string; created_at: string; figures: { priorities?: Array<Record<string, unknown>> } | null } | undefined;
  if (!run) return { madeOn: null, stale: false, priorities: [] };
  const priorities = (run.figures?.priorities ?? []).slice(0, 3).map((p) => ({
    title: String(p.title ?? ""),
    evidence: String(p.evidence ?? ""),
    href: typeof p.href === "string" ? p.href : null,
    action: String(p.action ?? "Open"),
  }));
  return { madeOn: run.period_end, stale: Date.now() - new Date(run.created_at).getTime() > 7 * 864e5, priorities };
}

/** Whether Inventory may point to Reports, and whether its stock reports are held. */
export async function stockInsight(personId: string, businessId: string): Promise<{ held: boolean } | null> {
  const [who, held] = await Promise.all([mayView(personId, businessId), loadHoldings(businessId).catch(() => null)]);
  if (!who) return null;
  return { held: !!held && !!holds(held, CAP.reportsSalesStock) };
}
