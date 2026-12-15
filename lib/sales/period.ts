// The period the Sales workspace shows (Sales spec v1.0, 4.3). Business
// days in Accra, which is UTC all year, so a day runs from its own midnight
// UTC to the next. Half-open in every query.
//
// "All dates" exists only for the Needs attention queue: an unresolved
// payment from November is still unresolved in December, and opening it
// must not hide it behind "This month".

export type SalesPeriodKey = "today" | "yesterday" | "week" | "month" | "last_month" | "custom" | "all";

export interface SalesPeriod {
  key: SalesPeriodKey;
  /** yyyy-mm-dd, inclusive. Null only for "all". */
  from: string | null;
  to: string | null;
  /** "This month", "November 2026", "3 Dec to 10 Dec 2026", "All dates". */
  label: string;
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
const valid = (s: string | undefined | null): s is string => !!s && DAY_RE.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`));

export function shortDay(day: string, withYear = true): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

export const PERIOD_CHOICES: Array<{ key: SalesPeriodKey; label: string }> = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "week", label: "This week" },
  { key: "month", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "custom", label: "Choose dates" },
];

export function resolveSalesPeriod(sp: { period?: string; from?: string; to?: string }, today = todayInAccra()): SalesPeriod {
  const monthStart = `${today.slice(0, 7)}-01`;
  switch (sp.period) {
    case "all":
      return { key: "all", from: null, to: null, label: "All dates" };
    case "today":
      return { key: "today", from: today, to: today, label: "Today" };
    case "yesterday": {
      const y = addDays(today, -1);
      return { key: "yesterday", from: y, to: y, label: `Yesterday, ${shortDay(y, false)}` };
    }
    case "week": {
      // Weeks start on Monday, as Reports has them.
      const back = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
      return { key: "week", from: addDays(today, -back), to: today, label: "This week" };
    }
    case "last_month": {
      const end = addDays(monthStart, -1);
      const label = new Date(`${end}T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
      return { key: "last_month", from: `${end.slice(0, 7)}-01`, to: end, label };
    }
    case "custom":
      if (valid(sp.from) && valid(sp.to)) {
        let from = sp.from <= sp.to ? sp.from : sp.to;
        let to = sp.from <= sp.to ? sp.to : sp.from;
        if (to > today) to = today;
        if (from > to) from = to;
        // A year at most, as Reports allows.
        const yearBack = addDays(to, -365);
        if (from < yearBack) from = yearBack;
        const sameYear = from.slice(0, 4) === to.slice(0, 4);
        return { key: "custom", from, to, label: from === to ? shortDay(from) : `${shortDay(from, !sameYear)} to ${shortDay(to)}` };
      }
      return { key: "custom", from: monthStart, to: today, label: "This month" };
    default:
      return { key: "month", from: monthStart, to: today, label: "This month" };
  }
}

/** The half-open instants a period covers, for earned_at and occurred_at. */
export function periodBounds(p: SalesPeriod): { start: string; end: string } | null {
  if (!p.from || !p.to) return null;
  return { start: `${p.from}T00:00:00Z`, end: `${addDays(p.to, 1)}T00:00:00Z` };
}
