import "server-only";

// What a business already has (Commercial Simplification, E1). One rule,
// the same as capability_source() in 0179: a business holds a capability
// when any live product set it has includes it. A Sales & Stock pass, a
// Complete pass, Stock Watch and Ascend Intelligence are then all read the
// same way, and nothing is offered to a business that already has it.
//
// The pure part (resolveHoldings) works on rows; loadHoldings reads them.

import { supabaseServer } from "@/lib/supabase";

export const CAP = {
  reportsSalesStock: "intelligence.reports_sales_stock",
  reportsAll: "intelligence.reports_all",
  decisionReview: "intelligence.decision_review",
  stockWatch: "intelligence.stock_watch",
  businessPulse: "intelligence.business_pulse",
  protect: "intelligence.protect",
} as const;

export interface HeldSet {
  key: string;
  name: string;
  /** Null: no end date. */
  until: string | null;
}

export interface Holdings {
  /** Live product sets, longest-running first. */
  sets: HeldSet[];
  /** What each product set includes, as the registry says. */
  capsOf: Map<string, string[]>;
  ready: boolean;
}

/** Rows 0179 adds. Until it runs, the same answer comes from here, so a
 *  Complete pass keeps covering the review either way. */
const BEFORE_0179: Record<string, string[]> = {
  reports_all: [CAP.decisionReview],
};

const SET_NAMES: Record<string, string> = {
  intelligence: "Ascend Intelligence",
  reports_all: "Complete Business Intelligence",
  reports_sales_stock: "Sales & Stock Intelligence",
  stock_watch: "Stock Watch",
  business_pulse: "Business Pulse",
  protect: "Protect My Business",
};

export const setName = (key: string, fromDb?: string | null): string => fromDb ?? SET_NAMES[key] ?? key;

interface EntRow {
  product_set_key: string | null;
  expires_at: string | null;
  grace_until: string | null;
  /** 0193: the places a pass covers; null or missing is the whole business. */
  location_ids?: string[] | null;
}

/** In force the way business_entitlements (0069) decides it. */
export function inForce(e: { expires_at: string | null; grace_until: string | null }, nowIso: string): boolean {
  return !e.expires_at || e.expires_at > nowIso || (e.grace_until !== null && e.grace_until > nowIso);
}

export function resolveHoldings(
  ents: EntRow[],
  psc: Array<{ product_set_key: string; capability_key: string }>,
  names: Array<{ key: string; name: string }>,
  nowIso: string,
): Holdings {
  const capsOf = new Map<string, string[]>();
  for (const r of psc) capsOf.set(r.product_set_key, [...(capsOf.get(r.product_set_key) ?? []), r.capability_key]);
  for (const [set, caps] of Object.entries(BEFORE_0179)) {
    const have = capsOf.get(set) ?? [];
    capsOf.set(set, Array.from(new Set([...have, ...caps])));
  }
  const nameOf = new Map(names.map((n) => [n.key, n.name]));
  const best = new Map<string, HeldSet>();
  for (const e of ents) {
    if (!e.product_set_key || !inForce(e, nowIso)) continue;
    const prev = best.get(e.product_set_key);
    // A grace period counts as in force, but the end date shown is the real end.
    const until = e.expires_at;
    if (!prev || (prev.until !== null && (until === null || until > prev.until))) {
      best.set(e.product_set_key, { key: e.product_set_key, name: setName(e.product_set_key, nameOf.get(e.product_set_key)), until });
    }
  }
  const sets = Array.from(best.values()).sort((a, b) => (a.until === null ? -1 : b.until === null ? 1 : b.until.localeCompare(a.until)));
  return { sets, capsOf, ready: true };
}

/** The live set that gives this capability, longest-running first. */
export function holds(h: Holdings, capability: string): HeldSet | null {
  return h.sets.find((s) => (h.capsOf.get(s.key) ?? []).includes(capability)) ?? null;
}

/**
 * Whether everything a product set gives is already held, and by what.
 * A set with no registered capabilities is covered only by holding it.
 * Used to stop selling Stock Watch to a business with Ascend Intelligence.
 */
export function coveredBy(h: Holdings, productSet: string): HeldSet | null {
  const own = h.sets.find((s) => s.key === productSet);
  if (own) return own;
  const caps = h.capsOf.get(productSet) ?? [];
  if (caps.length === 0) return null;
  const by = caps.map((c) => holds(h, c));
  if (by.some((b) => b === null)) return null;
  // The one that runs out first is the honest end date.
  return (by as HeldSet[]).reduce((a, b) => (a.until === null ? b : b.until === null ? a : a.until < b.until ? a : b));
}

/**
 * What the business holds. With `at`, only what holds at that place: a pass
 * limited to other places (0193) is left out. Without it, the whole business,
 * which is what offers are chosen by.
 */
export async function loadHoldings(businessId: string, at?: string | null): Promise<Holdings> {
  const db = supabaseServer();
  const nowIso = new Date().toISOString();
  const read = (cols: string) =>
    db
      .from("entitlement")
      .select(cols)
      .eq("business_id", businessId)
      .not("product_set_key", "is", null)
      .in("status", ["active", "grace"])
      .lte("starts_at", nowIso);
  const [first, psc, sets] = await Promise.all([
    at ? read("product_set_key, expires_at, grace_until, location_ids") : read("product_set_key, expires_at, grace_until"),
    db.from("product_set_capability").select("product_set_key, capability_key"),
    db.from("product_set").select("key, name"),
  ]);
  // Before 0193 there is no location_ids, and every pass is whole-business.
  const ents = first.error && at ? await read("product_set_key, expires_at, grace_until") : first;
  if (ents.error) return { sets: [], capsOf: new Map(), ready: false };
  const rows = ((ents.data ?? []) as unknown as EntRow[]).filter((e) => !at || !e.location_ids || e.location_ids.includes(at));
  return resolveHoldings(
    rows,
    psc.error ? [] : ((psc.data ?? []) as Array<{ product_set_key: string; capability_key: string }>),
    sets.error ? [] : ((sets.data ?? []) as Array<{ key: string; name: string }>),
    nowIso,
  );
}

/** The product sets that include a capability, for queries over many businesses. */
export async function setsGiving(capabilities: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const { data, error } = await supabaseServer().from("product_set_capability").select("product_set_key, capability_key").in("capability_key", capabilities);
  const rows = error ? [] : ((data ?? []) as Array<{ product_set_key: string; capability_key: string }>);
  for (const r of rows) out.set(r.product_set_key, [...(out.get(r.product_set_key) ?? []), r.capability_key]);
  return out;
}
