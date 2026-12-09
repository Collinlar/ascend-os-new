import "server-only";

// Money spent, for the Finance tab in Reports (Commercial Simplification D4).
// Read from the Financial Foundation's money movements (financial_event, cash
// basis): approved spending from Office and stock deliveries paid for
// ('expense'), and cash paid out from the till ('till_expense'). Shown on its
// own, never taken away from money received: there is no profit figure.
//
// Office spending carries no place, so with one place chosen only spending
// recorded at that place counts, and the page says so.

import { supabaseServer } from "@/lib/supabase";
import { loadCategoryLabels } from "@/lib/reporting/money";
import type { Period } from "@/lib/reports/basic";

export interface ExpenseLine {
  key: string;
  label: string;
  amount: number;
  count: number;
}

export interface ExpenseReport {
  total: number;
  count: number;
  /** Spending by category, largest first. Till paid-outs are not in here. */
  categories: ExpenseLine[];
  tillPaidOuts: { amount: number; count: number };
  /** Spending with no place on it, left out because one place is chosen. */
  placeless: boolean;
}

const MAX_ROWS = 5000;
const round2 = (v: number) => Math.round(v * 100) / 100;

function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Null when the records could not be read. */
export async function loadExpenseReport(businessId: string, period: Period, placeId: string | null): Promise<ExpenseReport | null> {
  const db = supabaseServer();
  let q = db
    .from("financial_event")
    .select("kind, category, amount, location_id")
    .eq("business_id", businessId)
    .eq("basis", "cash")
    .eq("direction", "out")
    .in("kind", ["expense", "till_expense"])
    .gte("occurred_at", `${period.from}T00:00:00Z`)
    .lt("occurred_at", `${nextDay(period.to)}T00:00:00Z`)
    .limit(MAX_ROWS);
  if (placeId) q = q.or(`location_id.eq.${placeId},location_id.is.null`);
  const [{ data, error }, labels] = await Promise.all([q, loadCategoryLabels(businessId)]);
  if (error) return null;

  const groups = new Map<string, ExpenseLine>();
  const till = { amount: 0, count: 0 };
  let placeless = false;
  for (const r of data ?? []) {
    if (placeId && r.location_id === null) {
      placeless = true;
      continue;
    }
    const amount = Number(r.amount ?? 0);
    if (r.kind === "till_expense") {
      till.amount += amount;
      till.count += 1;
      continue;
    }
    const key = (r.category as string | null) || "uncategorised";
    const g = groups.get(key) ?? { key, label: labels.get(key) ?? (key === "uncategorised" ? "Not sorted yet" : key), amount: 0, count: 0 };
    g.amount += amount;
    g.count += 1;
    groups.set(key, g);
  }
  const categories = Array.from(groups.values())
    .map((g) => ({ ...g, amount: round2(g.amount) }))
    .sort((a, b) => b.amount - a.amount);
  const total = round2(categories.reduce((n, g) => n + g.amount, 0) + till.amount);
  return {
    total,
    count: categories.reduce((n, g) => n + g.count, 0) + till.count,
    categories,
    tillPaidOuts: { amount: round2(till.amount), count: till.count },
    placeless,
  };
}
