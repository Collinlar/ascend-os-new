// The rest of one business, for its Control Center page (Collins, 21 Dec):
// who to contact and when each person last signed in, its Sustainability
// Score, what it sold in the last 30 days and where, what it bought from
// Ascend and paid, what its packs hold, its setup requests, and how it came
// to Ascend. Each part is null when its tables are not there or fail, so
// one missing part never blanks the page.

import { supabaseServer } from "@/lib/supabase";
import { unitsHeld, waitingParts, type UnitsHeld, type WaitingPart } from "@/lib/billing/held";
import { whoSetUp, type SetUpBy } from "@/components/partners/HelpedBy";

const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
const num = (v: unknown) => Number(v ?? 0) || 0;
const safe = async <T,>(f: () => Promise<T>): Promise<T | null> => {
  try {
    return await f();
  } catch {
    return null;
  }
};

export interface Person {
  personId: string;
  name: string;
  role: string;
  phone: string | null;
  status: string;
  lastSignIn: string | null;
  /** Sessions still open (not signed out, not expired), on any phone or computer. */
  openSessions: number;
}

export interface Score {
  score: number;
  trust: number;
  confidence: number;
  readyToPresent: boolean;
  identityVerified: boolean;
  computedAt: string;
  dimensions: Array<{ dimension: string; status: string }>;
  /** What holds it back most, highest priority first. */
  gaps: Array<{ dimension: string; priority: string }>;
}

export interface Channel {
  key: "till" | "shop" | "services" | "documents";
  count: number;
  amount: number;
}

export interface Bought {
  id: string;
  reference: string;
  what: string;
  amount: number;
  status: string;
  paidWith: string | null;
  at: string;
  partPaid: number;
  refunded: number;
}

export interface SetupAsk {
  reference: string;
  sku: string;
  status: string;
  at: string;
  readyAt: string | null;
  deliveredAt: string | null;
}

export interface Joined {
  setUpBy: SetUpBy;
  credited: { name: string; code: string; via: string; at: string } | null;
  source: string | null;
}

export interface BusinessPicture {
  people: Person[] | null;
  score: Score | null;
  sales30: Channel[] | null;
  bought: Bought[] | null;
  units: UnitsHeld[] | null;
  waiting: WaitingPart[] | null;
  setups: SetupAsk[] | null;
  joined: Joined | null;
}

async function people(businessId: string): Promise<Person[]> {
  const db = supabaseServer();
  const { data, error } = await db
    .from("business_membership")
    .select("person_id, status, role:role_id(key), person:person_id(full_name, phone_e164)")
    .eq("business_id", businessId)
    .order("created_at")
    .limit(50);
  if (error) throw error;
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const ids = rows.map((r) => r.person_id as string);
  const last = new Map<string, string>();
  const open = new Map<string, number>();
  if (ids.length) {
    const now = Date.now();
    const { data: s } = await db.from("auth_session").select("person_id, created_at, expires_at, revoked_at").in("person_id", ids).order("created_at", { ascending: false }).limit(1000);
    for (const x of (s ?? []) as Array<{ person_id: string; created_at: string; expires_at: string; revoked_at: string | null }>) {
      if (!last.has(x.person_id)) last.set(x.person_id, x.created_at);
      if (!x.revoked_at && new Date(x.expires_at).getTime() > now) open.set(x.person_id, (open.get(x.person_id) ?? 0) + 1);
    }
  }
  const rank: Record<string, number> = { owner: 0, manager: 1, accountant: 2, cashier: 3, staff: 4, setup_operator: 5 };
  return rows
    .map((r) => {
      const p = one(r.person as { full_name: string | null; phone_e164: string | null } | null);
      return {
        personId: r.person_id as string,
        name: p?.full_name ?? "No name yet",
        role: one(r.role as { key: string } | null)?.key ?? "staff",
        phone: p?.phone_e164 ?? null,
        status: r.status as string,
        lastSignIn: last.get(r.person_id as string) ?? null,
        openSessions: open.get(r.person_id as string) ?? 0,
      };
    })
    .sort((a, b) => (rank[a.role] ?? 9) - (rank[b.role] ?? 9));
}

async function score(businessId: string): Promise<Score | null> {
  const { data, error } = await supabaseServer()
    .from("current_readiness")
    .select("kind, value, dimension_breakdown, recommendations, computed_at")
    .eq("business_id", businessId);
  if (error) throw error;
  const by = new Map(((data ?? []) as Array<Record<string, unknown>>).map((r) => [r.kind as string, r]));
  const s = by.get("sustainability_score");
  if (!s) return null;
  const dims = ((s.dimension_breakdown as { dimensions?: Array<{ dimension: string; status: string }> } | null)?.dimensions ?? []).map((d) => ({ dimension: d.dimension, status: d.status }));
  const pr: Record<string, number> = { high: 0, medium: 1, low: 2 };
  const gaps = ((s.recommendations as Array<{ dimension: string; priority: string }> | null) ?? [])
    .slice()
    .sort((a, b) => (pr[a.priority] ?? 3) - (pr[b.priority] ?? 3))
    .slice(0, 3);
  const trust = by.get("trust_level");
  const funding = by.get("funding_readiness");
  return {
    score: num(s.value),
    trust: num(trust?.value),
    confidence: num(by.get("evidence_confidence")?.value),
    readyToPresent: !!(funding?.dimension_breakdown as { ready_to_present?: boolean } | null)?.ready_to_present,
    identityVerified: !!(trust?.dimension_breakdown as { identity_verified?: boolean } | null)?.identity_verified,
    computedAt: s.computed_at as string,
    dimensions: dims,
    gaps,
  };
}

// The same four ways of selling Control Center counts (0228), with money.
async function sales30(businessId: string): Promise<Channel[]> {
  const db = supabaseServer();
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const [till, shop, book, docs] = await Promise.all([
    db.from("sale").select("total").eq("business_id", businessId).in("status", ["completed", "reversed"]).is("reversal_of", null).gte("occurred_at", since).limit(10000),
    db.from("shop_order").select("total").eq("business_id", businessId).in("status", ["confirmed", "preparing", "ready", "out_for_delivery", "fulfilled"]).gte("placed_at", since).limit(10000),
    db.from("service_booking").select("price_quoted").eq("business_id", businessId).in("status", ["confirmed", "in_progress", "completed"]).gte("created_at", since).limit(10000),
    db.from("document").select("total").eq("business_id", businessId).in("type", ["invoice", "receipt"]).not("status", "in", "(draft,cancelled,superseded)").or("source_entity_type.is.null,source_entity_type.not.in.(sale,shop_order,service_booking)").gte("issued_at", since).limit(10000),
  ]);
  const sum = (rows: unknown, k: string) => ((rows ?? []) as Array<Record<string, unknown>>).reduce((t, r) => t + num(r[k]), 0);
  const n = (rows: unknown) => ((rows ?? []) as unknown[]).length;
  return [
    { key: "till", count: n(till.data), amount: sum(till.data, "total") },
    { key: "shop", count: n(shop.data), amount: sum(shop.data, "total") },
    { key: "services", count: n(book.data), amount: sum(book.data, "price_quoted") },
    { key: "documents", count: n(docs.data), amount: sum(docs.data, "total") },
  ];
}

async function bought(businessId: string): Promise<Bought[]> {
  const db = supabaseServer();
  const { data, error } = await db
    .from("ascend_order")
    .select("id, reference, description, amount, status, paid_with, requested_at, refunded_amount")
    .eq("business_id", businessId)
    .order("requested_at", { ascending: false })
    .limit(30);
  if (error) throw error;
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const parts = new Map<string, number>();
  if (rows.length) {
    const { data: p } = await db.from("ascend_order_part_payment").select("order_id, amount").in("order_id", rows.map((r) => r.id as string));
    for (const x of (p ?? []) as Array<{ order_id: string; amount: number }>) parts.set(x.order_id, (parts.get(x.order_id) ?? 0) + num(x.amount));
  }
  return rows.map((r) => ({
    id: r.id as string,
    reference: r.reference as string,
    what: (r.description as string | null) ?? "An Ascend order",
    amount: num(r.amount),
    status: r.status as string,
    paidWith: (r.paid_with as string | null) ?? null,
    at: r.requested_at as string,
    partPaid: parts.get(r.id as string) ?? 0,
    refunded: num(r.refunded_amount),
  }));
}

// Every capability the business holds packs for, except the two setup ones
// the page already shows in Setup and photos.
async function units(businessId: string): Promise<UnitsHeld[]> {
  const { data, error } = await supabaseServer().from("usage_pack").select("capability").eq("business_id", businessId).limit(1000);
  if (error) throw error;
  const caps = Array.from(new Set(((data ?? []) as Array<{ capability: string }>).map((r) => r.capability))).filter((c) => c !== "smart_setup" && c !== "bulk_setup");
  if (!caps.length) return [];
  const held = await unitsHeld(businessId, caps);
  return caps.map((c) => held[c]).filter((u): u is UnitsHeld => !!u && u.units > 0);
}

async function setups(businessId: string): Promise<SetupAsk[]> {
  const { data, error } = await supabaseServer()
    .from("setup_request")
    .select("reference, sku, status, created_at, ready_at, delivered_at")
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) throw error;
  return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
    reference: r.reference as string,
    sku: r.sku as string,
    status: r.status as string,
    at: r.created_at as string,
    readyAt: (r.ready_at as string | null) ?? null,
    deliveredAt: (r.delivered_at as string | null) ?? null,
  }));
}

async function joined(businessId: string, source: unknown): Promise<Joined> {
  const db = supabaseServer();
  const [setUpBy, att] = await Promise.all([
    whoSetUp(businessId).catch((): SetUpBy => ({ kind: "nobody" })),
    db.from("business_attribution").select("recorded_via, recorded_at, partner:partner_id(display_name, agent_code)").eq("business_id", businessId).maybeSingle(),
  ]);
  const partner = one((att.data as { partner?: unknown } | null)?.partner as { display_name: string; agent_code: string } | null);
  const src = source && typeof source === "object" ? (source as Record<string, unknown>).source : null;
  return {
    setUpBy,
    credited: att.data && partner
      ? { name: partner.display_name, code: partner.agent_code, via: att.data.recorded_via as string, at: att.data.recorded_at as string }
      : null,
    source: typeof src === "string" ? src : null,
  };
}

export async function loadBusinessPicture(businessId: string, onboardingSource: unknown): Promise<BusinessPicture> {
  const [p, s, sl, b, u, w, st, j] = await Promise.all([
    safe(() => people(businessId)),
    safe(() => score(businessId)),
    safe(() => sales30(businessId)),
    safe(() => bought(businessId)),
    safe(() => units(businessId)),
    safe(() => waitingParts(businessId)),
    safe(() => setups(businessId)),
    safe(() => joined(businessId, onboardingSource)),
  ]);
  return { people: p, score: s, sales30: sl, bought: b, units: u, waiting: w, setups: st, joined: j };
}
