// The period Money shows money moving in (Ascend Money spec v1.0, 4.1).
// Accra time, which is UTC all year. Half-open in the queries: from the
// first day's midnight to the midnight after the last day. Amounts owed are
// never read for a period: they are as of today.

export type PeriodKey = "this_month" | "last_month" | "last_30" | "custom";

export interface MoneyPeriod {
  key: PeriodKey;
  from: string;
  to: string;
  /** "This month", "November 2026", "Last 30 days", "3 Dec to 10 Dec 2026". */
  label: string;
  /** Said inside a sentence: "this month", "in November 2026". */
  during: string;
}

export const ACCRA = "Africa/Accra";

export function todayInAccra(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: ACCRA });
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const valid = (s: string | undefined): s is string => !!s && DAY_RE.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`));

export function shortDay(day: string, withYear = true): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });
}

export function resolvePeriod(sp: { period?: string; from?: string; to?: string; month?: string }, today = todayInAccra()): MoneyPeriod {
  const monthStart = `${today.slice(0, 7)}-01`;
  // Links from the old Money page (?month=2026-11) still open that month.
  if (sp.month && /^\d{4}-\d{2}$/.test(sp.month) && sp.month <= today.slice(0, 7)) {
    const last = new Date(Date.UTC(Number(sp.month.slice(0, 4)), Number(sp.month.slice(5, 7)), 0)).toISOString().slice(0, 10);
    sp = { period: "custom", from: `${sp.month}-01`, to: last < today ? last : today };
  }
  if (sp.period === "last_month") {
    const end = addDays(monthStart, -1);
    const label = new Date(`${end}T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
    return { key: "last_month", from: `${end.slice(0, 7)}-01`, to: end, label, during: `in ${label}` };
  }
  if (sp.period === "last_30") {
    return { key: "last_30", from: addDays(today, -29), to: today, label: "Last 30 days", during: "in the last 30 days" };
  }
  if (sp.period === "custom" && valid(sp.from) && valid(sp.to) && sp.from <= sp.to && sp.from >= addDays(today, -731)) {
    const to = sp.to > today ? today : sp.to;
    const from = sp.from > to ? to : sp.from;
    const sameYear = from.slice(0, 4) === to.slice(0, 4);
    const label = from === to ? shortDay(from) : `${shortDay(from, !sameYear)} to ${shortDay(to)}`;
    return { key: "custom", from, to, label, during: from === to ? `on ${label}` : `from ${label}` };
  }
  return { key: "this_month", from: monthStart, to: today, label: "This month", during: "this month" };
}

/** The query string that keeps a period when moving between Money's pages. */
export function periodQuery(p: MoneyPeriod): Record<string, string> {
  if (p.key === "this_month") return {};
  if (p.key === "custom") return { period: "custom", from: p.from, to: p.to };
  return { period: p.key };
}

export function moneyHref(path: string, params: Record<string, string | null | undefined>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) u.set(k, v);
  const s = u.toString();
  return s ? `${path}?${s}` : path;
}
