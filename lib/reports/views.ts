// Labels and raw tables for the advanced reports (round 8, R3). The report
// pages and the free raw-data CSV read the same kept figures through these,
// so the file a business downloads matches what it sees.

import { ACTION_LABEL, toSlow, type Run } from "./advanced";

type J = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0) || 0;
const arr = (v: unknown) => (Array.isArray(v) ? (v as J[]) : []);
const opt = (v: unknown) => (v === null || v === undefined ? null : num(v));

export const RESTOCK_LABEL: Record<string, string> = {
  out: "Out: restock now",
  now: "Restock now",
  week: "Restock this week",
  low: "Below its low mark",
};

export const BAND_LABEL: Record<string, string> = {
  not_moving: "Not moving",
  heavy: "Over 180 days of stock",
  steady: "Steady",
  fast: "Selling fast",
  new: "Too new to judge",
};

export const UNSOLD_LABEL: Record<string, string> = {
  not_sold: "In stock, not sold",
  out_now: "Out of stock now",
  new: "Added in the last 90 days",
};

export const BUCKET_LABEL: Record<string, string> = {
  not_yet_due: "Not due yet",
  "1_30": "1 to 30 days late",
  "31_60": "31 to 60 days late",
  "61_90": "61 to 90 days late",
  over_90: "Over 90 days late",
  no_due_date: "No due date",
};
export const BUCKET_ORDER = ["not_yet_due", "1_30", "31_60", "61_90", "over_90", "no_due_date"];

export const OWED_ACTION: Record<string, string> = {
  call: "Call them",
  remind: "Send a reminder",
  set_date: "Add a due date",
  not_due: "Not due yet",
};

export const WEEKDAY = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function hourLabel(h: number): string {
  const end = (h + 1) % 24;
  const f = (x: number) => `${x % 12 === 0 ? 12 : x % 12}${x < 12 ? "am" : "pm"}`;
  return `${f(h)} to ${f(end)}`;
}

/** The raw table of a report: a header row and data rows. */
export function rawTable(run: Run): { name: string; rows: Array<Array<string | number>> } {
  const f = run.figures as J;
  switch (run.reportKey) {
    case "slow_stock": {
      const s = toSlow(f);
      return {
        name: "slow-stock",
        rows: [
          ["Product", "In stock", "Last sold", "Sold, 90 days", "Cost each (GHS)", "At cost (GHS)", "What to check", "Do not reorder"],
          ...s.rows.map((r) => [r.name, r.onHand, r.lastSold ? r.lastSold.slice(0, 10) : "No sale in the last year", r.sold90, r.cost ?? "No cost", r.value ?? "", ACTION_LABEL[r.action], r.doNotReorder ? "Yes" : ""]),
        ],
      };
    }
    case "restock":
      return {
        name: "restock",
        rows: [
          ["Product", "In stock", "On order", "Sold, 30 days", "Sold, 90 days", "Days left", "Suggested", "Cost each (GHS)", "Restock at cost (GHS)", "Ran out in 90 days", "What to do"],
          ...arr(f.rows).map((r) => [String(r.name), num(r.on_hand), num(r.on_order), num(r.sold_30), num(r.sold_90), opt(r.cover) ?? "", num(r.suggest), opt(r.cost) ?? "No cost", opt(r.restock_cost) ?? "", num(r.times_out), r.do_not_reorder ? "Marked do not reorder" : RESTOCK_LABEL[String(r.action)] ?? ""]),
        ],
      };
    case "tied_up":
      return {
        name: "stock-efficiency",
        rows: [
          ["Product", "Category", "In stock", "At cost (GHS)", "Sold, 90 days", "Days of stock", "Sell-through", "Band"],
          ...arr(f.rows).map((r) => [String(r.name), String(r.category), num(r.on_hand), opt(r.value) ?? "", num(r.sold_90), opt(r.days) ?? "", r.sell_through === null || r.sell_through === undefined ? "" : `${Math.round(num(r.sell_through) * 100)}%`, BAND_LABEL[String(r.band)] ?? ""]),
        ],
      };
    case "sales":
      return {
        name: "sales-performance",
        rows: [
          ["Week starting", "Week ending", "Net sales (GHS)"],
          ...arr(f.weeks).map((w) => [String(w.start), String(w.finish), num(w.net)]),
        ],
      };
    case "products":
      return {
        name: "product-performance",
        rows: [
          ["Rank", "Product", "Units", "Sales (GHS)", "Share", "Rank before", "Sales before (GHS)"],
          ...arr(f.top).map((r) => [num(r.rank_now), String(r.name), num(r.units), num(r.amount), r.share === null ? "" : `${Math.round(num(r.share) * 1000) / 10}%`, opt(r.rank_before) ?? "Not sold", num(r.amount_before)]),
        ],
      };
    case "owed":
      return {
        name: "receivables",
        rows: [
          ["Invoice", "Customer", "Owed (GHS)", "Paid so far (GHS)", "Due", "Days late", "What to do"],
          ...arr(f.invoices).map((r) => [String(r.number ?? ""), String(r.name), num(r.outstanding), num(r.paid), String(r.due_date ?? "No due date"), opt(r.days_overdue) ?? "", OWED_ACTION[String(r.action)] ?? ""]),
        ],
      };
    case "review":
      return {
        name: "decision-review",
        rows: [
          ["Priority", "Area", "What to do", "Evidence", "Based on", "Money involved (GHS)"],
          ...arr(f.priorities).map((r, i) => [i + 1, String(r.area), String(r.title), String(r.evidence), String(r.basis), num(r.impact)]),
        ],
      };
    default:
      return { name: "report", rows: [["No rows"]] };
  }
}
