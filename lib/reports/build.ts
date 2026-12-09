// Stock Watch and Business Pulse summaries (round 5, K6), and Protect My
// Business (round 8, R7a): a weekly review of refunds, reversed and
// cancelled sales, stock written off or corrected down, and cash
// differences at the close of a shift.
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
import { CAP, setsGiving } from "@/lib/commercial/coverage";

export type ReportKind = "stock_watch" | "business_pulse" | "protect";

/** The capability each summary needs. Any product set that includes it
 *  (its own pass, or Ascend Intelligence from 0179) gets the summary. */
const NEEDS: Record<ReportKind, string> = { stock_watch: CAP.stockWatch, business_pulse: CAP.businessPulse, protect: CAP.protect };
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

export interface ProtectFigures {
  refunds: { count: number; amount: number; countBefore: number; amountBefore: number; byPerson: Array<{ who: string; count: number; amount: number }>; list: Array<{ when: string; amount: number; reason: string; who: string }> };
  reversed: { count: number; amount: number; list: Array<{ when: string; receipt: string; amount: number; status: string; who: string }> };
  losses: { count: number; units: number; value: number; list: Array<{ item: string; units: number; value: number | null; kind: string; who: string }> };
  cash: { closes: number; shortCount: number; short: number; overCount: number; over: number; list: Array<{ when: string; who: string; place: string; difference: number; note: string }> };
  /** Plain sentences on what stands out, worked out by rules. */
  flags: string[];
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

type Named = { person?: { full_name?: string } | Array<{ full_name?: string }> | null } | null;
const nameOf = (m: Named | Named[] | undefined): string => {
  const one = Array.isArray(m) ? m[0] : m;
  const p = one?.person;
  const person = Array.isArray(p) ? p[0] : p;
  return person?.full_name ?? "Someone";
};
const placeOf = (x: { name?: string } | Array<{ name?: string }> | null | undefined) => (Array.isArray(x) ? x[0]?.name : x?.name) ?? "";

async function buildProtect(businessId: string, end: number): Promise<{ figures: ProtectFigures; coverage: Coverage }> {
  const db = supabaseServer();
  const until = new Date(end + DAY).toISOString();
  const since = new Date(end - 6 * DAY).toISOString();
  const before = new Date(end - 13 * DAY).toISOString();
  const [adj, sales, moves, shifts] = await Promise.all([
    db.from("commerce_adjustment").select("amount, reason, occurred_at, actor:actor_membership_id(person:person_id(full_name))").eq("business_id", businessId).eq("kind", "refund").gte("occurred_at", before).lt("occurred_at", until).limit(2000),
    db.from("sale").select("receipt_number, total, status, occurred_at, cashier:cashier_membership_id(person:person_id(full_name))").eq("business_id", businessId).in("status", ["reversed", "cancelled"]).gte("occurred_at", since).lt("occurred_at", until).limit(2000),
    db.from("stock_movement").select("kind, quantity, unit_cost, item:item_id(name, average_cost), actor:actor_membership_id(person:person_id(full_name))").eq("business_id", businessId).in("kind", ["damage_loss", "count_correction"]).lt("quantity", 0).gte("occurred_at", since).lt("occurred_at", until).limit(2000),
    db.from("pos_shift").select("closed_at, cash_difference, difference_note, place:location_id(name), cashier:cashier_membership_id(person:person_id(full_name))").eq("business_id", businessId).not("closed_at", "is", null).gte("closed_at", since).lt("closed_at", until).limit(2000),
  ]);
  const notes: string[] = [];
  const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Accra", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  const refundsAll = (adj.data ?? []) as Array<{ amount: number; reason: string; occurred_at: string; actor: Named }>;
  if (adj.error) notes.push("Refunds could not be read this week.");
  const now = refundsAll.filter((r) => r.occurred_at >= since);
  const prior = refundsAll.filter((r) => r.occurred_at < since);
  const people = new Map<string, { count: number; amount: number }>();
  for (const r of now) {
    const k = nameOf(r.actor);
    const x = people.get(k) ?? { count: 0, amount: 0 };
    x.count += 1;
    x.amount += Number(r.amount);
    people.set(k, x);
  }
  const refunds = {
    count: now.length,
    amount: r2(now.reduce((a, r) => a + Number(r.amount), 0)),
    countBefore: prior.length,
    amountBefore: r2(prior.reduce((a, r) => a + Number(r.amount), 0)),
    byPerson: Array.from(people.entries()).map(([who, v]) => ({ who, count: v.count, amount: r2(v.amount) })).sort((a, b) => b.amount - a.amount).slice(0, 5),
    list: now.sort((a, b) => Number(b.amount) - Number(a.amount)).slice(0, 8).map((r) => ({ when: when(r.occurred_at), amount: r2(Number(r.amount)), reason: r.reason, who: nameOf(r.actor) })),
  };

  const rev = (sales.data ?? []) as Array<{ receipt_number: string; total: number; status: string; occurred_at: string; cashier: Named }>;
  if (sales.error) notes.push("Reversed and cancelled sales could not be read this week.");
  const reversed = {
    count: rev.length,
    amount: r2(rev.reduce((a, r) => a + Number(r.total), 0)),
    list: rev.sort((a, b) => Number(b.total) - Number(a.total)).slice(0, 6).map((r) => ({ when: when(r.occurred_at), receipt: r.receipt_number, amount: r2(Number(r.total)), status: r.status, who: nameOf(r.cashier) })),
  };

  const mv = (moves.data ?? []) as Array<{ kind: string; quantity: number; unit_cost: number | null; item: { name?: string; average_cost?: number | null } | null; actor: Named }>;
  if (moves.error) notes.push("Stock changes could not be read this week.");
  let unpriced = 0;
  const lossRows = mv.map((m) => {
    const units = Math.abs(Number(m.quantity));
    const cost = m.unit_cost ?? m.item?.average_cost ?? null;
    if (cost === null) unpriced += 1;
    return { item: m.item?.name ?? "A product", units, value: cost === null ? null : r2(units * Number(cost)), kind: m.kind === "damage_loss" ? "Written off" : "Counted down", who: nameOf(m.actor) };
  });
  if (unpriced > 0) notes.push(`${unpriced} stock change${unpriced === 1 ? " has" : "s have"} no cost recorded, so ${unpriced === 1 ? "it is" : "they are"} counted in units only.`);
  const losses = {
    count: lossRows.length,
    units: Math.round(lossRows.reduce((a, l) => a + l.units, 0) * 1000) / 1000,
    value: r2(lossRows.reduce((a, l) => a + (l.value ?? 0), 0)),
    list: lossRows.sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, 6),
  };

  const sh = (shifts.data ?? []) as Array<{ closed_at: string; cash_difference: number | null; difference_note: string | null; place: { name?: string } | null; cashier: Named }>;
  if (shifts.error) notes.push("Shift closes could not be read this week.");
  const counted = sh.filter((s) => s.cash_difference !== null);
  if (sh.length > counted.length) notes.push(`${sh.length - counted.length} shift${sh.length - counted.length === 1 ? " was" : "s were"} closed without a cash count, so ${sh.length - counted.length === 1 ? "it is" : "they are"} not in the cash figures.`);
  const shortRows = counted.filter((s) => Number(s.cash_difference) < 0);
  const overRows = counted.filter((s) => Number(s.cash_difference) > 0);
  const cash = {
    closes: sh.length,
    shortCount: shortRows.length,
    short: r2(Math.abs(shortRows.reduce((a, s) => a + Number(s.cash_difference), 0))),
    overCount: overRows.length,
    over: r2(overRows.reduce((a, s) => a + Number(s.cash_difference), 0)),
    list: counted
      .filter((s) => Number(s.cash_difference) !== 0)
      .sort((a, b) => Math.abs(Number(b.cash_difference)) - Math.abs(Number(a.cash_difference)))
      .slice(0, 6)
      .map((s) => ({ when: when(s.closed_at), who: nameOf(s.cashier), place: placeOf(s.place), difference: r2(Number(s.cash_difference)), note: s.difference_note ?? "" })),
  };

  // What stands out, by plain rules.
  const g = (n: number) => `GHS ${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })}`;
  const flags: string[] = [];
  const top = refunds.byPerson[0];
  if (top && refunds.count >= 3 && top.count / refunds.count >= 0.6) flags.push(`${top.who} made ${top.count} of the ${refunds.count} refunds, ${g(top.amount)} in all.`);
  if (refunds.amount > 0 && refunds.amountBefore > 0 && refunds.amount >= refunds.amountBefore * 1.5 && refunds.amount - refunds.amountBefore >= 50) flags.push(`Refunds rose from ${g(refunds.amountBefore)} the week before to ${g(refunds.amount)}.`);
  if (cash.shortCount >= 2) flags.push(`Cash was short at ${cash.shortCount} closes, ${g(cash.short)} in all.`);
  const shortBy = new Map<string, number>();
  for (const s of shortRows) shortBy.set(nameOf(s.cashier), (shortBy.get(nameOf(s.cashier)) ?? 0) + 1);
  shortBy.forEach((n, who) => {
    if (n >= 2) flags.push(`${who} was short at ${n} closes.`);
  });
  if (reversed.count >= 3) flags.push(`${reversed.count} sales were reversed or cancelled, ${g(reversed.amount)} in all.`);
  if (losses.value >= 100) flags.push(`Stock worth ${g(losses.value)} was written off or counted down.`);
  return { figures: { refunds, reversed, losses, cash, flags }, coverage: { notes } };
}

/** Builds one summary now, for the week ending yesterday (Accra). */
export async function buildReport(businessId: string, kind: ReportKind): Promise<boolean> {
  const end = Date.now() - DAY;
  const built = kind === "stock_watch" ? await buildStockWatch(businessId) : kind === "protect" ? await buildProtect(businessId, end) : await buildPulse(businessId, end);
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
  // Which product sets give which summaries; each kind's own set always
  // counts, even if the registry cannot be read just now.
  const giving = await setsGiving(Object.values(NEEDS));
  const kindsOf = new Map<string, ReportKind[]>();
  for (const kind of Object.keys(NEEDS) as ReportKind[]) {
    const sets = new Set([kind as string, ...Array.from(giving.entries()).filter(([, caps]) => caps.includes(NEEDS[kind])).map(([set]) => set)]);
    for (const set of Array.from(sets)) kindsOf.set(set, [...(kindsOf.get(set) ?? []), kind]);
  }
  let query = db
    .from("entitlement")
    .select("business_id, product_set_key, expires_at, status")
    .in("product_set_key", Array.from(kindsOf.keys()))
    .in("status", ["active", "grace"])
    // A minute of slack: a pass bought a moment ago is not "in the future"
    // because the app's clock and the database's differ by a second.
    .lte("starts_at", new Date(Date.now() + 60e3).toISOString());
  // The owner opening their reports builds their own due summary at once.
  if (onlyBusiness) query = query.eq("business_id", onlyBusiness);
  const { data: ents, error } = await query;
  if (error || !ents) return 0;
  // A summary stops at the end date; a grace period does not send more.
  const live = (ents as Array<{ business_id: string; product_set_key: string; expires_at: string | null }>).filter((e) => !e.expires_at || e.expires_at > nowIso);
  const pairs = Array.from(new Set(live.flatMap((e) => (kindsOf.get(e.product_set_key) ?? []).map((kind) => `${e.business_id}|${kind}`)))).map(
    (s) => s.split("|") as [string, ReportKind],
  );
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
