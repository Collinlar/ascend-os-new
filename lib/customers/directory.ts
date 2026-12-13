import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { marketingStatus, purchasesByCustomer, type CoreAdjustment, type CoreTransaction, type MarketingStatus } from "./metrics";

// The customer directory (Customers spec v1.0, 5): searched, filtered and
// paged in the database through customer_directory() (0210), with the
// figures above it from customer_directory_summary(). Until 0210 has run,
// the same rules are applied here to the rows business_customers() and the
// commerce core return, so the page never shows the old "visits".

export type DirectoryFilter = "everyone" | "returning" | "outstanding" | "followups" | "prospects" | "offers";
export const FILTERS: DirectoryFilter[] = ["everyone", "returning", "outstanding", "followups", "prospects", "offers"];
export const PAGE_SIZE = 50;

export interface DirectoryRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  createdVia: string;
  createdAt: string;
  purchases: number;
  lastPurchaseAt: string | null;
  spent: number;
  owed: number;
  lastActivityAt: string | null;
  lastActivityKind: string | null;
  marketing: MarketingStatus;
  openFollowups: number;
  overdueFollowups: number;
  nextFollowupAt: string | null;
  nextFollowupTitle: string | null;
}

export interface DirectorySummary {
  customers: number;
  buyers: number;
  returningBuyers: number;
  owed: number;
  owingCustomers: number;
  optedIn: number;
  needsChecking: number;
  openFollowups: number;
  overdueFollowups: number;
}

export interface Directory {
  rows: DirectoryRow[];
  total: number;
  summary: DirectorySummary;
  /** False until 0210 has run: follow-ups and notes are not there yet. */
  current: boolean;
}

const num = (v: unknown) => Number(v ?? 0);
const iso = (v: unknown) => (typeof v === "string" && new Date(v).getUTCFullYear() > 2000 ? v : null);

function fromRow(r: Record<string, unknown>): DirectoryRow {
  return {
    id: r.id as string,
    name: r.display_name as string,
    phone: (r.phone_e164 as string | null) ?? null,
    email: (r.email as string | null) ?? null,
    createdVia: (r.created_via as string | null) ?? "manual",
    createdAt: r.created_at as string,
    purchases: num(r.purchases),
    lastPurchaseAt: iso(r.last_purchase_at),
    spent: num(r.spent),
    owed: num(r.owed),
    lastActivityAt: iso(r.last_activity_at),
    lastActivityKind: (r.last_activity_kind as string | null) ?? null,
    marketing: ((r.marketing as MarketingStatus | null) ?? "not_opted_in"),
    openFollowups: num(r.open_followups),
    overdueFollowups: num(r.overdue_followups),
    nextFollowupAt: iso(r.next_followup_at),
    nextFollowupTitle: (r.next_followup_title as string | null) ?? null,
  };
}

const missing = (message: string | undefined) => /customer_directory|could not find the function|does not exist|schema cache/i.test(message ?? "");

export async function loadDirectory(
  businessId: string,
  opts: { query: string; filter: DirectoryFilter; page: number; pageSize?: number }
): Promise<Directory> {
  const db = supabaseServer();
  const size = opts.pageSize ?? PAGE_SIZE;
  const [list, summary] = await Promise.all([
    db.rpc("customer_directory", {
      p_business: businessId,
      p_query: opts.query.trim() || null,
      p_filter: opts.filter,
      p_limit: size,
      p_offset: Math.max(0, opts.page - 1) * size,
    }),
    db.rpc("customer_directory_summary", { p_business: businessId }),
  ]);
  if (!list.error && !summary.error) {
    const rows = ((list.data ?? []) as Array<Record<string, unknown>>);
    const s = ((summary.data ?? []) as Array<Record<string, unknown>>)[0] ?? {};
    return {
      rows: rows.map(fromRow),
      total: rows.length ? num(rows[0].total_count) : 0,
      summary: {
        customers: num(s.customers),
        buyers: num(s.buyers),
        returningBuyers: num(s.returning_buyers),
        owed: num(s.owed),
        owingCustomers: num(s.owing_customers),
        optedIn: num(s.opted_in),
        needsChecking: num(s.needs_checking),
        openFollowups: num(s.open_followups),
        overdueFollowups: num(s.overdue_followups),
      },
      current: true,
    };
  }
  if (!missing(list.error?.message) && !missing(summary.error?.message)) {
    throw new Error(list.error?.message ?? summary.error?.message ?? "directory unreadable");
  }
  return loadBefore0210(businessId, opts.query, opts.filter, opts.page, size);
}

// Before 0210: everyone through business_customers() (money from the core,
// 0090), purchases from the commerce core, consent from its records. Fine
// for the businesses on Ascend today; 0210 moves it into the database.
async function loadBefore0210(businessId: string, query: string, filter: DirectoryFilter, page: number, size: number): Promise<Directory> {
  const db = supabaseServer();
  const [people, tx, adj, consent, extra] = await Promise.all([
    db.rpc("business_customers", { p_business: businessId, p_query: null }),
    db.from("commercial_transaction").select("id, customer_id, total, status, earned_at").eq("business_id", businessId).not("customer_id", "is", null).not("earned_at", "is", null).limit(20000),
    db.from("commerce_adjustment").select("transaction_id, kind, amount").eq("business_id", businessId).limit(20000),
    db.from("consent_record").select("customer_id, withdrawn_at, source, evidence, granted_at").eq("business_id", businessId).eq("purpose", "marketing").order("granted_at", { ascending: false }).limit(20000),
    db.from("customer").select("id, created_at, marketing_opt_out_at").eq("business_id", businessId).limit(20000),
  ]);
  if (people.error) throw new Error(people.error.message);
  const bought = purchasesByCustomer((tx.data ?? []) as CoreTransaction[], (adj.data ?? []) as CoreAdjustment[]);
  const latest = new Map<string, { withdrawn_at: string | null; source: string | null; evidence: Record<string, unknown> | null }>();
  for (const c of consent.data ?? []) {
    const prior = latest.get(c.customer_id as string);
    // A standing grant wins over an older withdrawal, as in 0210.
    if (!prior || (prior.withdrawn_at && !c.withdrawn_at)) latest.set(c.customer_id as string, c as never);
  }
  const more = new Map((extra.data ?? []).map((c) => [c.id as string, c]));

  const all: DirectoryRow[] = ((people.data ?? []) as Array<Record<string, unknown>>).map((c) => {
    const dates = bought.get(c.id as string) ?? [];
    const x = more.get(c.id as string);
    return {
      id: c.id as string,
      name: c.display_name as string,
      phone: (c.phone_e164 as string | null) ?? null,
      email: (c.email as string | null) ?? null,
      createdVia: (c.created_via as string | null) ?? "manual",
      createdAt: (x?.created_at as string | undefined) ?? new Date(0).toISOString(),
      purchases: dates.length,
      lastPurchaseAt: dates[dates.length - 1] ?? null,
      spent: num(c.spent),
      owed: num(c.owed),
      lastActivityAt: iso(c.last_seen),
      lastActivityKind: null,
      marketing: marketingStatus(Boolean(c.marketing_consent), (x?.marketing_opt_out_at as string | null) ?? null, latest.get(c.id as string) ?? null),
      openFollowups: 0,
      overdueFollowups: 0,
      nextFollowupAt: null,
      nextFollowupTitle: null,
    };
  });

  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, "").replace(/^0/, "");
  const searched = q
    ? all.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.email ?? "").toLowerCase().includes(q) ||
          (digits.length >= 3 && (c.phone ?? "").replace(/\D/g, "").includes(digits))
      )
    : all;
  const kept = searched.filter((c) =>
    filter === "returning" ? c.purchases >= 2
    : filter === "outstanding" ? c.owed > 0.005
    : filter === "followups" ? c.openFollowups > 0
    : filter === "prospects" ? c.purchases === 0
    : filter === "offers" ? c.marketing === "opted_in"
    : true
  );
  return {
    rows: kept.slice((page - 1) * size, page * size),
    total: kept.length,
    summary: {
      customers: all.length,
      buyers: all.filter((c) => c.purchases >= 1).length,
      returningBuyers: all.filter((c) => c.purchases >= 2).length,
      owed: Math.round(all.reduce((n, c) => n + (c.owed > 0.005 ? c.owed : 0), 0) * 100) / 100,
      owingCustomers: all.filter((c) => c.owed > 0.005).length,
      optedIn: all.filter((c) => c.marketing === "opted_in").length,
      needsChecking: all.filter((c) => c.marketing === "needs_checking").length,
      openFollowups: 0,
      overdueFollowups: 0,
    },
    current: false,
  };
}
