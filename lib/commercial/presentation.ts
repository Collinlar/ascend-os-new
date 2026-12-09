import "server-only";

// How offers are presented to a merchant (Commercial Simplification PRD,
// sections 3 and 8.2). The price book and the offer rules keep the full
// internal catalogue; this says which family an offer belongs to, where it
// may be found, and which merchant job it serves, so two offers for the
// same job never compete on one screen. Visibility is not authority: a
// hidden offer can still be quoted, renewed or granted where agreed.
//
// The database (0179) is the source. Until 0179 runs, the same mapping
// comes from here, so nothing changes on the day the code ships first.

import { supabaseServer } from "@/lib/supabase";

export type Family = "growth" | "intelligence" | "automation" | "contextual" | "managed";
export type Visibility = "contextual" | "intentional_browse" | "managed_only" | "legacy_owned_only" | "disabled";

export interface Presentation {
  family: Family;
  visibility: Visibility;
  job: string | null;
}

/** The offer rules' jobs, as 0179 seeds them. */
export const RULE_JOB: Record<string, { family: Family; job: string }> = {
  T01: { family: "contextual", job: "add_products" },
  T02: { family: "contextual", job: "move_records" },
  T03: { family: "contextual", job: "get_started" },
  T04: { family: "growth", job: "reach_new" },
  T05: { family: "contextual", job: "accept_payments" },
  T06: { family: "contextual", job: "checkout_setup" },
  T07: { family: "contextual", job: "checkout_setup" },
  T08: { family: "contextual", job: "get_started" },
  T09: { family: "growth", job: "reach_new" },
  T10: { family: "growth", job: "reach_new" },
  T11: { family: "intelligence", job: "watch_stock" },
  T12: { family: "intelligence", job: "watch_stock" },
  T13: { family: "automation", job: "chase_invoices" },
  T14: { family: "automation", job: "remind_bookings" },
  T15: { family: "growth", job: "bring_back" },
  T16: { family: "intelligence", job: "business_summary" },
  T17: { family: "contextual", job: "repeat_assistant_task" },
  T18: { family: "automation", job: "repeat_team_work" },
  T19: { family: "intelligence", job: "watch_exceptions" },
  T20: { family: "contextual", job: "checkout_setup" },
  T21: { family: "contextual", job: "professional_help" },
  T22: { family: "contextual", job: "get_ready" },
  T23: { family: "growth", job: "plan_growth" },
  T24: { family: "contextual", job: "add_products" },
  A01: { family: "contextual", job: "branded_documents" },
  A02: { family: "contextual", job: "multi_location_stock" },
  A03: { family: "contextual", job: "run_team" },
};

/** A rule's job: the registry's when 0179 is in, else the mapping above. */
export async function loadRuleJobs(): Promise<Record<string, string>> {
  const out: Record<string, string> = Object.fromEntries(Object.entries(RULE_JOB).map(([id, r]) => [id, r.job]));
  const { data, error } = await supabaseServer().from("offer_rule").select("id, merchant_job_key");
  if (error) return out;
  for (const r of (data ?? []) as Array<{ id: string; merchant_job_key: string | null }>) {
    if (r.merchant_job_key) out[r.id] = r.merchant_job_key;
  }
  return out;
}

/** The price book's presentation, by SKU. Empty before 0179. */
export async function loadPresentation(country = "GH"): Promise<Map<string, Presentation>> {
  const out = new Map<string, Presentation>();
  const { data, error } = await supabaseServer()
    .from("price_book_entry")
    .select("sku, presentation_family, visibility_mode, merchant_job_key")
    .eq("country_code", country)
    .eq("active", true);
  if (error) return out;
  for (const r of (data ?? []) as Array<{ sku: string; presentation_family: Family | null; visibility_mode: Visibility | null; merchant_job_key: string | null }>) {
    out.set(r.sku, { family: r.presentation_family ?? "contextual", visibility: r.visibility_mode ?? "contextual", job: r.merchant_job_key });
  }
  return out;
}

/** Whether an offer may be sold to a business that does not already own it. */
export function sellable(p: Presentation | undefined): boolean {
  return !p || (p.visibility !== "legacy_owned_only" && p.visibility !== "disabled" && p.visibility !== "managed_only");
}
