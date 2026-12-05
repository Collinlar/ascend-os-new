// Stock Watch and Business Pulse summaries (round 5, K6).
//
// Built on the relay tick for businesses that bought them, from the same
// readers the Stock, Sales and Home pages use, so a summary and a page never
// disagree. Each summary carries its period, when it was worked out, and what
// it could not see: unknown is never zero. One a week per business and kind.

import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { expiryRows, expirySummary, isLow, isOut, stockLevels } from "@/lib/domains/inventory";
import { coreDashboardFigures, coreSettlementFigures } from "@/lib/reporting/core-readers";
import { repeatedLows } from "@/lib/offers/signals";

export type ReportKind = "stock_watch" | "business_pulse";

const SET: Record<ReportKind, string> = { stock_watch: "stock_watch", business_pulse: "business_pulse" };
const DAY = 864e5;
const accraDay = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface StockWatchFigures {
  expired: Array<{ item: string; place: string; expiresOn: string; quantity: number; value: number }>;
  expiredCount: number;
  soon: Array<{ item: string; place: string; expiresOn: string; daysLeft: number; quantity: number; value: number }>;
  soonCount: number;
  soonValue: number;
  low: Array<{ item: string; available: number; lowAt: number | null }>;
  lowCount: number;
  out: Array<{ item: string }>;
  outCount: number;
  slow: Array<{ item: string; available: number; lastMovedAt: string | null }>;
  slowCount: number;
  /** Round 6, S6 (T12): ran low at least twice in 30 days. Missing from
   *  summaries built before it. */
  repeated?: Array<{ item: string; times: number; lowAt: number }>;
  repeatedCount?: number;
}

export interface PulseFigures {
  sales: number | null;
  saleCount: number | null;
  salesBefore: number | null;
  received: number | null;
  receivedBefore: number | null;
  owed: number | null;
  owedCustomers: number | null;
  overdueCount: number | null;
  overdueAmount: number | null;
  onItsWay: number | null;
  bookingsAhead: number | null;
  daysRead: number;
}

export interface Coverage {
  notes: string[];
}

async function buildStockWatch(businessId: string): Promise<{ figures: StockWatchFigures; coverage: Coverage }> {
  const [levels, rows, summary, repeated] = await Promise.all([stockLevels(businessId), expiryRows(businessId, 30), expirySummary(businessId), repeatedLows(businessId, 30).catch(() => null)]);
  const lines = levels.lines;
  const expired = rows.filter((r) => r.daysLeft < 0);
  const soon = rows.filter((r) => r.daysLeft >= 0 && r.daysLeft <= 14);
  const low = lines.filter(isLow);
  const out = lines.filter(isOut);
  const thirty = Date.now() - 30 * DAY;
  const slow = lines.filter((l) => l.tracked && l.available > 0 && (!l.lastMovedAt || new Date(l.lastMovedAt).getTime() < thirty));
  const untracked = lines.filter((l) => !l.tracked).length;
  const notes: string[] = [];
  if (summary === null) notes.push("Expiry dates could not be read this time, so expiry is unknown, not clear.");
  else if (summary.unknownQuantity > 0) notes.push(`${summary.unknownQuantity} units of products that track expiry have no expiry date recorded. They are not counted as safe.`);
  if (untracked > 0) notes.push(`${untracked} product${untracked === 1 ? " is" : "s are"} not stock-counted, so low and slow stock leave ${untracked === 1 ? "it" : "them"} out.`);
  notes.push("Slow stock means no stock movement recorded in the last 30 days.");
  if (repeated === null) notes.push("What keeps running low could not be read this time.");
  else notes.push("Running low again and again counts products with a low mark set, from your stock history. Products without a low mark are left out.");
  return {
    figures: {
      expired: expired.slice(0, 10).map((r) => ({ item: r.item, place: r.place, expiresOn: r.expiresOn, quantity: r.quantity, value: r.value })),
      expiredCount: expired.length,
      soon: soon.slice(0, 10).map((r) => ({ item: r.item, place: r.place, expiresOn: r.expiresOn, daysLeft: r.daysLeft, quantity: r.quantity, value: r.value })),
      soonCount: soon.length,
      soonValue: r2(soon.reduce((n, r) => n + r.value, 0)),
      low: low.slice(0, 10).map((l) => ({ item: l.name, available: l.available, lowAt: l.lowAt })),
      lowCount: low.length,
      out: out.slice(0, 10).map((l) => ({ item: l.name })),
      outCount: out.length,
      slow: slow.slice(0, 10).map((l) => ({ item: l.name, available: l.available, lastMovedAt: l.lastMovedAt })),
      slowCount: slow.length,
      repeated: (repeated ?? []).slice(0, 10).map((r) => ({ item: r.name, times: r.times, lowAt: r.lowAt })),
      repeatedCount: repeated?.length ?? 0,
    },
    coverage: { notes },
  };
}

async function buildPulse(businessId: string, end: number): Promise<{ figures: PulseFigures; coverage: Coverage }> {
  const days = (from: number) => Array.from({ length: 7 }, (_, i) => accraDay(from - i * DAY));
  const week = days(end);
  const before = days(end - 7 * DAY);
  const read = await Promise.all([...week, ...before].map((d) => coreDashboardFigures(businessId, d)));
  const thisWeek = read.slice(0, 7);
  const lastWeek = read.slice(7);
  const sum = (xs: typeof read, k: "salesToday" | "receivedToday" | "saleCount") =>
    xs.every((x) => x === null) ? null : r2(xs.reduce((n, x) => n + (x ? x[k] : 0), 0));
  const daysRead = thisWeek.filter((x) => x !== null).length;
  const now = await coreDashboardFigures(businessId, accraDay(Date.now()));
  const settle = await coreSettlementFigures(businessId, accraDay(Date.now()));
  const db = supabaseServer();
  const ahead = await db
    .from("service_booking")
    .select("id", { count: "exact", head: true })
    .eq("business_id", businessId)
    .eq("status", "confirmed")
    .gte("scheduled_start", new Date().toISOString())
    .lte("scheduled_start", new Date(Date.now() + 7 * DAY).toISOString());
  const notes: string[] = ["Only sales recorded on Ascend are counted. Money received counts confirmed payments only."];
  if (daysRead < 7) notes.push(`${7 - daysRead} of the 7 days could not be read, so the week's figures are partial.`);
  if (lastWeek.some((x) => x === null)) notes.push("Some days of the week before could not be read, so the comparison is partial.");
  return {
    figures: {
      sales: sum(thisWeek, "salesToday"),
      saleCount: sum(thisWeek, "saleCount"),
      salesBefore: sum(lastWeek, "salesToday"),
      received: sum(thisWeek, "receivedToday"),
      receivedBefore: sum(lastWeek, "receivedToday"),
      owed: now ? now.owed : null,
      owedCustomers: now ? now.owedCustomers : null,
      overdueCount: now ? now.overdueCount : null,
      overdueAmount: now ? now.overdueAmount : null,
      onItsWay: settle ? settle.onItsWay : null,
      bookingsAhead: ahead.error ? null : (ahead.count ?? 0),
      daysRead,
    },
    coverage: { notes },
  };
}

/** Builds one summary now, for the week ending yesterday (Accra). */
export async function buildReport(businessId: string, kind: ReportKind): Promise<boolean> {
  const end = Date.now() - DAY;
  const built = kind === "stock_watch" ? await buildStockWatch(businessId) : await buildPulse(businessId, end);
  const { error } = await supabaseServer()
    .from("report_snapshot")
    .insert({
      business_id: businessId,
      kind,
      period_start: accraDay(end - 6 * DAY),
      period_end: accraDay(end),
      figures: built.figures,
      coverage: built.coverage,
    });
  return !error;
}

/**
 * The relay's job: every business with Stock Watch or Business Pulse running
 * gets one summary a week, the first as soon as it is bought. A few per tick,
 * so the tick stays short. Before 0158 there is nothing to do.
 */
export async function buildDueReports(limit = 5, onlyBusiness?: string): Promise<number> {
  const db = supabaseServer();
  const nowIso = new Date().toISOString();
  let query = db
    .from("entitlement")
    .select("business_id, product_set_key, expires_at, status")
    .in("product_set_key", Object.values(SET))
    .in("status", ["active", "grace"])
    // A minute of slack: a pass bought a moment ago is not "in the future"
    // because the app's clock and the database's differ by a second.
    .lte("starts_at", new Date(Date.now() + 60e3).toISOString());
  // The owner opening their reports builds their own due summary at once.
  if (onlyBusiness) query = query.eq("business_id", onlyBusiness);
  const { data: ents, error } = await query;
  if (error || !ents) return 0;
  const live = (ents as Array<{ business_id: string; product_set_key: string; expires_at: string | null }>).filter((e) => !e.expires_at || e.expires_at > nowIso);
  const pairs = Array.from(new Set(live.map((e) => `${e.business_id}|${e.product_set_key}`))).map((s) => s.split("|") as [string, ReportKind]);
  if (pairs.length === 0) return 0;
  const weekAgo = accraDay(Date.now() - 7 * DAY);
  const { data: recent } = await db
    .from("report_snapshot")
    .select("business_id, kind")
    .in("business_id", Array.from(new Set(pairs.map((p) => p[0]))))
    .gt("period_end", weekAgo);
  const have = new Set(((recent ?? []) as Array<{ business_id: string; kind: string }>).map((r) => `${r.business_id}|${r.kind}`));
  let built = 0;
  for (const [businessId, kind] of pairs) {
    if (built >= limit) break;
    if (have.has(`${businessId}|${kind}`)) continue;
    if (await buildReport(businessId, kind).catch(() => false)) built += 1;
  }
  return built;
}
