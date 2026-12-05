import "server-only";

// Basic reports, free for good (round 8, R1). The operational level of the
// Advanced Reporting addendum (section 2): totals, sales by day, top
// products, stock, expiry warnings, money and shifts, for a period and a
// place. Read through basic_report_figures (0169), which works sales out the
// way Home does. Payments are never counted as sales, and a till that has
// not sent its sales yet is said out loud rather than read as zero.

import { supabaseServer } from "@/lib/supabase";
import { expiryRows, type ExpiryRow } from "@/lib/domains/inventory";

export const ACCRA = "Africa/Accra";

export type PeriodKey = "today" | "week" | "month" | "custom";

export interface Period {
  key: PeriodKey;
  from: string; // yyyy-mm-dd, inclusive
  to: string; // yyyy-mm-dd, inclusive
  label: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const parse = (s: string) => new Date(`${s}T00:00:00Z`);
const valid = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s).getTime());

export function todayInAccra(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: ACCRA });
}

export function dayLabel(day: string, withYear = false): string {
  return parse(day).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}) });
}

/** The period asked for, else this month. A custom period is kept within a
 *  year and never runs past today. */
export function resolvePeriod(q: { period?: string; from?: string; to?: string }): Period {
  const today = todayInAccra();
  const t = parse(today);
  if (q.period === "today") return { key: "today", from: today, to: today, label: `Today, ${dayLabel(today)}` };
  if (q.period === "week") {
    // Weeks start on Monday.
    const back = (t.getUTCDay() + 6) % 7;
    const from = iso(new Date(t.getTime() - back * 864e5));
    return { key: "week", from, to: today, label: from === today ? `This week, ${dayLabel(today)}` : `This week, ${dayLabel(from)} to ${dayLabel(today)}` };
  }
  if (q.period === "custom" && valid(q.from) && valid(q.to)) {
    let from = q.from <= q.to ? q.from : q.to;
    let to = q.from <= q.to ? q.to : q.from;
    if (to > today) to = today;
    if (from > to) from = to;
    const yearBack = iso(new Date(parse(to).getTime() - 365 * 864e5));
    if (from < yearBack) from = yearBack;
    return { key: "custom", from, to, label: from === to ? dayLabel(from, true) : `${dayLabel(from)} to ${dayLabel(to, true)}` };
  }
  const from = `${today.slice(0, 7)}-01`;
  const month = t.toLocaleDateString("en-GB", { timeZone: "UTC", month: "long", year: "numeric" });
  return { key: "month", from, to: today, label: month };
}

export interface BasicDay {
  day: string;
  sales: number;
  count: number;
}

export interface BasicReport {
  gross: number;
  takeback: number;
  net: number;
  refundCount: number;
  saleCount: number;
  days: BasicDay[];
  topProducts: Array<{ name: string; quantity: number; amount: number }>;
  paymentMix: Array<{ method: string; amount: number; count: number }>;
  owed: { count: number; amount: number; overdueCount: number; overdueAmount: number };
  stock: { tracked: number; inStock: number; low: number; out: number };
  movements: number;
  shifts: { count: number; withDifference: number; last: { closedAt: string; cashier: string | null; difference: number | null } | null };
}

const num = (v: unknown) => Number(v ?? 0) || 0;

export async function loadBasicReport(businessId: string, period: Period, placeId: string | null): Promise<BasicReport | null> {
  const { data, error } = await supabaseServer().rpc("basic_report_figures", {
    p: { business_id: businessId, from: period.from, to: period.to, location_id: placeId },
  });
  if (error || !data) return null;
  const r = data as {
    gross: number; takeback: number; refund_count: number; sale_count: number;
    days: Array<{ day: string; sales: number; count: number }>;
    top_products: Array<{ name: string; quantity: number; amount: number }>;
    payment_mix: Array<{ method: string; amount: number; count: number }>;
    owed: { count: number; amount: number; overdue_count: number; overdue_amount: number };
    stock: { tracked: number; in_stock: number; low: number; out: number };
    movements: number;
    shifts: { count: number; with_difference: number; last: { closed_at: string; cashier: string | null; difference: number | null } | null };
  };
  const gross = num(r.gross), takeback = num(r.takeback);
  return {
    gross,
    takeback,
    net: Math.round((gross - takeback) * 100) / 100,
    refundCount: num(r.refund_count),
    saleCount: num(r.sale_count),
    days: (r.days ?? []).map((d) => ({ day: d.day, sales: num(d.sales), count: num(d.count) })),
    topProducts: (r.top_products ?? []).map((p) => ({ name: p.name, quantity: num(p.quantity), amount: num(p.amount) })),
    paymentMix: (r.payment_mix ?? []).map((m) => ({ method: m.method, amount: num(m.amount), count: num(m.count) })),
    owed: { count: num(r.owed?.count), amount: num(r.owed?.amount), overdueCount: num(r.owed?.overdue_count), overdueAmount: num(r.owed?.overdue_amount) },
    stock: { tracked: num(r.stock?.tracked), inStock: num(r.stock?.in_stock), low: num(r.stock?.low), out: num(r.stock?.out) },
    movements: num(r.movements),
    shifts: {
      count: num(r.shifts?.count),
      withDifference: num(r.shifts?.with_difference),
      last: r.shifts?.last ? { closedAt: r.shifts.last.closed_at, cashier: r.shifts.last.cashier, difference: r.shifts.last.difference === null ? null : num(r.shifts.last.difference) } : null,
    },
  };
}

/** The busiest day, said plainly. Over two weeks or more, the weekday with
 *  the highest average; otherwise the single best day. Null when there is
 *  too little to say anything. */
export function busiest(days: BasicDay[]): string | null {
  const selling = days.filter((d) => d.sales > 0);
  if (selling.length < 3) return null;
  if (days.length >= 14) {
    const sums = new Array(7).fill(0), counts = new Array(7).fill(0);
    for (const d of days) {
      const w = parse(d.day).getUTCDay();
      sums[w] += d.sales;
      counts[w] += 1;
    }
    const avg = sums.map((s, i) => (counts[i] ? s / counts[i] : 0));
    const order = avg.map((a, i) => [a, i] as const).sort((a, b) => b[0] - a[0]);
    const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const [first, second] = order;
    // Two days named only when the second is close to the first.
    if (second && second[0] > 0 && second[0] >= first[0] * 0.9) return `${names[first[1]]}s and ${names[second[1]]}s are your busiest days`;
    return `${names[first[1]]} is your busiest day of the week`;
  }
  const best = selling.reduce((a, b) => (b.sales > a.sales ? b : a));
  return `Your busiest day was ${parse(best.day).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" })}`;
}

export interface ExpiryWatch {
  soonProducts: number;
  soonNames: string[];
  expiredProducts: number;
  /** No product here tracks expiry at all. */
  untracked: boolean;
}

/** Expiry warnings are always free (addendum, gate 12). */
export async function loadExpiryWatch(businessId: string, placeId: string | null): Promise<ExpiryWatch | null> {
  try {
    const db = supabaseServer();
    const [rows, tracking] = await Promise.all([
      expiryRows(businessId, 30),
      db.from("catalogue_item").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("active", true).eq("tracks_expiry", true),
    ]);
    const here = rows.filter((r: ExpiryRow) => !placeId || r.placeId === placeId);
    const soon = here.filter((r) => r.daysLeft >= 0 && r.daysLeft <= 30);
    const expired = here.filter((r) => r.daysLeft < 0);
    const names = Array.from(new Set(soon.sort((a, b) => a.daysLeft - b.daysLeft).map((r) => r.item)));
    return {
      soonProducts: new Set(soon.map((r) => r.itemId)).size,
      soonNames: names.slice(0, 2),
      expiredProducts: new Set(expired.map((r) => r.itemId)).size,
      untracked: (tracking.count ?? 0) === 0 && rows.length === 0,
    };
  } catch {
    return null;
  }
}

/** Tills and phones holding sales they have not sent yet, so a quiet day
 *  is never mistaken for one with no sales. */
export async function loadUnsent(businessId: string, placeId: string | null): Promise<Array<{ label: string; count: number }>> {
  let q = supabaseServer()
    .from("device_registration")
    .select("label, pending_transaction_count, location_id")
    .eq("business_id", businessId)
    .eq("status", "active")
    .gt("pending_transaction_count", 0);
  if (placeId) q = q.eq("location_id", placeId);
  const { data } = await q;
  return (data ?? []).map((d) => ({ label: (d.label as string | null) ?? "A till", count: Number(d.pending_transaction_count ?? 0) }));
}
