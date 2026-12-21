import "server-only";

// Advanced reports (round 8, R2), from the December design (Ascend Reports,
// screens 72 to 74) and the Advanced Reporting addendum, section 3. Each
// report answers one business question. What a report can say depends on the
// records behind it, so every report's status comes from real coverage
// (report_coverage, 0170), never from a sales script. Basic reports, raw
// exports and expiry warnings stay free.

import { supabaseServer } from "@/lib/supabase";
import { CAP, holds, loadHoldings } from "@/lib/commercial/coverage";
import { unitsHeld, waitingParts, type PackHeld, type WaitingPart } from "@/lib/billing/held";

export type ReportKey = "restock" | "slow_stock" | "tied_up" | "sales" | "products" | "margin" | "owed" | "repeat" | "review";
export type GroupKey = "stock" | "sales" | "money" | "customers" | "together";

export interface ReportDef {
  key: ReportKey;
  group: GroupKey;
  name: string;
  question: string;
  detail: string;
  /** Built and sold now. The rest say when they come, and are never sold. */
  released: boolean;
  /** In Sales & Stock Intelligence (all released reports are in Complete). */
  salesStock: boolean;
}

export const GROUPS: Array<{ key: GroupKey; name: string }> = [
  { key: "stock", name: "Stock" },
  { key: "sales", name: "Sales" },
  { key: "money", name: "Money" },
  { key: "customers", name: "Customers" },
  { key: "together", name: "All together" },
];

export const REPORTS: ReportDef[] = [
  { key: "restock", group: "stock", name: "Replenishment priorities", question: "What should I restock?", detail: "Fast sellers that will run out soon at your current pace.", released: true, salesStock: true },
  { key: "slow_stock", group: "stock", name: "Slow and non-moving stock", question: "What should I stop buying?", detail: "Products that have not sold in 60 days or more while in stock, sorted by money tied up.", released: true, salesStock: true },
  { key: "tied_up", group: "stock", name: "Stock efficiency", question: "Where is my money tied up?", detail: "Stock value against what each product earns you.", released: true, salesStock: true },
  { key: "sales", group: "sales", name: "Sales performance", question: "How are my sales really moving?", detail: "Sales against the period before, by day, hour and channel.", released: true, salesStock: true },
  { key: "products", group: "sales", name: "Product performance", question: "Which products carry my business?", detail: "Your best and weakest products by money and by units.", released: true, salesStock: true },
  { key: "margin", group: "money", name: "Gross margin by item", question: "What do I really make on each product?", detail: "Selling price against cost, product by product.", released: false, salesStock: false },
  { key: "owed", group: "money", name: "Receivables analysis", question: "Who owes me, and for how long?", detail: "Unpaid invoices by age and by customer.", released: true, salesStock: false },
  { key: "repeat", group: "customers", name: "Customer repeat analysis", question: "Are my customers coming back?", detail: "How many buy again, and how soon.", released: false, salesStock: false },
  { key: "review", group: "together", name: "Business Decision Review", question: "What should I do first this week?", detail: "Three priorities, each with its evidence and one action.", released: true, salesStock: false },
];

export const reportDef = (key: string) => REPORTS.find((r) => r.key === key) ?? null;

/** The Reports workspace's tabs are business areas (Reports amendment).
 *  Each report lives in the area whose question it answers; the Business
 *  Decision Review, which looks across all of them, sits on Overview. */
export type AreaKey = "overview" | "sales" | "inventory" | "customers" | "finance" | "operations";
export const AREA_OF: Record<GroupKey, AreaKey> = { stock: "inventory", sales: "sales", money: "finance", customers: "customers", together: "overview" };
export const areaHref = (a: AreaKey) => (a === "overview" ? "/reports" : `/reports/${a}`);
export const AREA_NAME: Record<AreaKey, string> = { overview: "Overview", sales: "Sales", inventory: "Inventory", customers: "Customers", finance: "Finance", operations: "Operations" };

export interface Coverage {
  from: string;
  to: string;
  sales: number;
  salesWithCustomer: number;
  lines: number;
  linesWithProduct: number;
  firstSaleAt: string | null;
  products: number;
  productsTracked: number;
  productsInStock: number;
  productsWithCost: number;
  trackedWithCost: number;
  movements: number;
  openInvoices: number;
  unsent: Array<{ label: string; count: number }>;
}

const num = (v: unknown) => Number(v ?? 0) || 0;

function toCoverage(c: Record<string, unknown>): Coverage {
  return {
    from: String(c.from),
    to: String(c.to),
    sales: num(c.sales),
    salesWithCustomer: num(c.sales_with_customer),
    lines: num(c.lines),
    linesWithProduct: num(c.lines_with_product),
    firstSaleAt: (c.first_sale_at as string | null) ?? null,
    products: num(c.products),
    productsTracked: num(c.products_tracked),
    productsInStock: num(c.products_in_stock),
    productsWithCost: num(c.products_with_cost),
    trackedWithCost: num(c.tracked_with_cost),
    movements: num(c.movements),
    openInvoices: num(c.open_invoices),
    unsent: Array.isArray(c.unsent) ? (c.unsent as Array<{ label: string; count: number }>).map((u) => ({ label: String(u.label), count: num(u.count) })) : [],
  };
}

/** Null before 0170 or when the records cannot be read just now. */
export async function loadCoverage(businessId: string, placeId: string | null): Promise<Coverage | null> {
  const { data, error } = await supabaseServer().rpc("report_coverage", { p: { business_id: businessId, location_id: placeId } });
  if (error || !data) return null;
  return toCoverage(data as Record<string, unknown>);
}

export type Status =
  | { kind: "ready"; label: string }
  | { kind: "needs"; label: string; fix: string; href: string }
  | { kind: "thin"; label: string }
  | { kind: "later"; label: string };

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
export const percent = pct;

/** What the records can support for one report. A report that lacks data
 *  says what to add, for free, instead of selling (design screen 72). */
export function statusOf(def: ReportDef, c: Coverage | null): Status {
  if (!c) return { kind: "later", label: "Coverage not read" };
  const daysOfSales = c.firstSaleAt ? Math.floor((Date.now() - new Date(c.firstSaleAt).getTime()) / 864e5) : 0;
  switch (def.key) {
    case "slow_stock":
    case "restock":
    case "tied_up":
      if (c.productsTracked === 0) return { kind: "needs", label: "Needs stock counts", fix: "Count your stock, free", href: "/inventory" };
      if (c.lines === 0 || daysOfSales < 60) return { kind: "thin", label: "Not enough history yet" };
      return { kind: "ready", label: "Ready" };
    case "sales":
    case "products":
      if (c.lines === 0 || daysOfSales < 30) return { kind: "thin", label: "Not enough history yet" };
      return { kind: "ready", label: "Ready" };
    case "margin": {
      const missing = c.products - c.productsWithCost;
      if (c.products > 0 && pct(c.productsWithCost, c.products) < 80) return { kind: "needs", label: `${missing.toLocaleString("en-GB")} product${missing === 1 ? "" : "s"} have no cost`, fix: "Add costs, free", href: "/products" };
      if (c.lines === 0) return { kind: "thin", label: "Not enough data yet" };
      return { kind: "ready", label: "Ready" };
    }
    case "owed":
      if (c.openInvoices === 0) return { kind: "thin", label: "No unpaid invoices to study" };
      return { kind: "ready", label: "Ready" };
    case "repeat":
      if (c.sales === 0 || pct(c.salesWithCustomer, c.sales) < 50) return { kind: "thin", label: "Not enough data yet" };
      return { kind: "ready", label: "Ready" };
    case "review":
      if (c.lines === 0 || daysOfSales < 30) return { kind: "thin", label: "Not enough history yet" };
      return { kind: "ready", label: "Ready" };
  }
}

export interface Access {
  /** A pass in force, the one that covers most first: Ascend Intelligence,
   *  Complete, Sales & Stock, or anything else that gives these reports. */
  pass: { key: string; name: string; until: string | null; covers: { salesStock: boolean; all: boolean; review: boolean } } | null;
  /** Single report units bought and not used. */
  units: number;
  /** Business Decision Review units bought and not used. */
  reviewUnits: number;
  /** One report, one review, and Ascend Intelligence when it is sold.
   *  Sales & Stock and Complete are no longer sold (0181), only held. */
  prices: { single: number | null; review: number | null; intelligence: number | null; intelligenceOnSale: boolean };
  ready: boolean;
  /** No pass here, but one covers other places (0193): their names. */
  elsewhere: { name: string; places: string[] } | null;
  /** Where the report and review units came from (a package, a purchase). */
  unitsFrom: { report: PackHeld[]; review: PackHeld[] };
  /** A reports pass paid for in a package, starting with the setup: never sold meanwhile. */
  passWaiting: (WaitingPart & { name: string }) | null;
}

const PASS_NAME: Record<string, string> = {
  intelligence: "Ascend Intelligence",
  reports_all: "Complete Business Intelligence",
  reports_sales_stock: "Sales & Stock Intelligence",
};

/** What covers reports, at `at` when given (the place a report is made for). */
export async function loadAccess(businessId: string, at?: string | null): Promise<Access> {
  const db = supabaseServer();
  const [held, units, reviewUnits, book, packs, waiting] = await Promise.all([
    loadHoldings(businessId, at),
    db.rpc("units_left", { p_business: businessId, p_capability: "report_run" }),
    db.rpc("units_left", { p_business: businessId, p_capability: "review_run" }),
    db.from("price_book_entry").select("sku, amount, offer_mode").in("sku", ["report_single", "review_single", "intelligence_30d"]).eq("active", true).eq("country_code", "GH"),
    unitsHeld(businessId, ["report_run", "review_run"]).catch(() => null),
    waitingParts(businessId).catch(() => [] as WaitingPart[]),
  ]);
  const w = waiting.find((x) => x.productSetKey in PASS_NAME) ?? null;
  // The same rule make_report_run uses (0179): a set that includes the
  // capability covers it. The set that covers every report wins.
  const best = holds(held, CAP.reportsAll) ?? holds(held, CAP.reportsSalesStock);
  const gives = (cap: string) => !!best && (held.capsOf.get(best.key) ?? []).includes(cap);
  // A pass limited to other places: say where, so nobody pays twice by mistake.
  let elsewhere: Access["elsewhere"] = null;
  if (!best && at) {
    const all = await loadHoldings(businessId);
    const other = holds(all, CAP.reportsAll) ?? holds(all, CAP.reportsSalesStock);
    if (other) {
      const { data: ents } = await db
        .from("entitlement")
        .select("location_ids")
        .eq("business_id", businessId)
        .eq("product_set_key", other.key)
        .in("status", ["active", "grace"])
        .not("location_ids", "is", null);
      const ids = Array.from(new Set(((ents ?? []) as Array<{ location_ids: string[] | null }>).flatMap((e) => e.location_ids ?? [])));
      const { data: places } = ids.length ? await db.from("location").select("name").in("id", ids).order("created_at") : { data: [] as Array<{ name: string }> };
      elsewhere = { name: PASS_NAME[other.key] ?? other.name, places: ((places ?? []) as Array<{ name: string }>).map((p) => p.name) };
    }
  }
  const entry = (sku: string) => ((book.data ?? []) as Array<{ sku: string; amount: number; offer_mode: string }>).find((b) => b.sku === sku) ?? null;
  return {
    pass: best
      ? {
          key: best.key,
          name: PASS_NAME[best.key] ?? best.name,
          until: best.until,
          covers: { salesStock: gives(CAP.reportsSalesStock), all: gives(CAP.reportsAll), review: gives(CAP.decisionReview) },
        }
      : null,
    units: units.error ? 0 : num(units.data),
    reviewUnits: reviewUnits.error ? 0 : num(reviewUnits.data),
    prices: {
      single: entry("report_single") ? num(entry("report_single")!.amount) : null,
      review: entry("review_single") ? num(entry("review_single")!.amount) : null,
      intelligence: entry("intelligence_30d") ? num(entry("intelligence_30d")!.amount) : null,
      // Not for sale while a package holds a reports pass that has not started.
      intelligenceOnSale: entry("intelligence_30d")?.offer_mode === "buy" && !w,
    },
    ready: !book.error && !!entry("report_single"),
    elsewhere,
    unitsFrom: { report: (packs?.report_run.packs ?? []).filter((p) => p.left > 0), review: (packs?.review_run.packs ?? []).filter((p) => p.left > 0) },
    passWaiting: w ? { ...w, name: PASS_NAME[w.productSetKey] } : null,
  };
}

/** Whether a report is covered right now without paying again. */
export function covered(def: ReportDef, a: Access): "pass" | "unit" | null {
  if (a.pass && (def.key === "review" ? a.pass.covers.review : def.salesStock ? a.pass.covers.salesStock || a.pass.covers.all : a.pass.covers.all)) return "pass";
  if (def.key === "review" ? a.reviewUnits > 0 : a.units > 0) return "unit";
  return null;
}

/** What buying one of this report costs, and its price book entry. */
export function singleOf(def: ReportDef, a: Access): { sku: string; price: number | null; label: string } {
  return def.key === "review"
    ? { sku: "review_single", price: a.prices.review, label: "One review" }
    : { sku: "report_single", price: a.prices.single, label: "One report" };
}

/** The reports added in R3 open once their database update (0171) is in;
 *  its review price is the sign. Before that they read as coming, so
 *  nobody pays for a report that cannot be made yet. */
export function liveDef(def: ReportDef, a: Access): ReportDef {
  return def.released && def.key !== "slow_stock" && a.prices.review === null ? { ...def, released: false } : def;
}

/** Released reports for one area, as this business can buy them now. */
export function reportsFor(area: AreaKey, a: Access): ReportDef[] {
  return REPORTS.filter((r) => AREA_OF[r.group] === area)
    .map((r) => liveDef(r, a))
    .filter((r) => r.released);
}

export interface SlowRow {
  itemId: string;
  name: string;
  onHand: number;
  lastSold: string | null;
  sold90: number;
  cost: number | null;
  value: number | null;
  action: "check_expiry" | "was_out" | "stop" | "price" | "front";
  doNotReorder: boolean;
}

export interface SlowFigures {
  from: string;
  to: string;
  notSold60: number;
  wasOut: number;
  newItems: number;
  inStock: number;
  listed: number;
  tiedUp: number;
  costed: number;
  topN: number;
  topShare: number | null;
  rows: SlowRow[];
}

export function toSlow(f: Record<string, unknown>): SlowFigures {
  return {
    from: String(f.from),
    to: String(f.to),
    notSold60: num(f.not_sold_60),
    wasOut: num(f.was_out),
    newItems: num(f.new_items),
    inStock: num(f.in_stock),
    listed: num(f.listed),
    tiedUp: num(f.tied_up),
    costed: num(f.costed),
    topN: num(f.top_n),
    topShare: f.top_share === null || f.top_share === undefined ? null : num(f.top_share),
    rows: (Array.isArray(f.rows) ? (f.rows as Array<Record<string, unknown>>) : []).map((r) => ({
      itemId: String(r.item_id),
      name: String(r.name),
      onHand: num(r.on_hand),
      lastSold: (r.last_sold as string | null) ?? null,
      sold90: num(r.sold_90),
      cost: r.cost === null || r.cost === undefined ? null : num(r.cost),
      value: r.value === null || r.value === undefined ? null : num(r.value),
      action: r.action as SlowRow["action"],
      doNotReorder: r.do_not_reorder === true,
    })),
  };
}

export const ACTION_LABEL: Record<SlowRow["action"], string> = {
  check_expiry: "Check expiry dates first",
  was_out: "Was out of stock: not slow",
  stop: "Stop reordering",
  price: "Review price",
  front: "Move to the front",
};

export interface Run {
  id: string;
  reportKey: ReportKey;
  version: number;
  placeId: string | null;
  from: string;
  to: string;
  createdAt: string;
  paidBy: "unit" | "pass";
  passKey: string | null;
  figures: Record<string, unknown>;
  coverage: Coverage;
}

function toRun(r: Record<string, unknown>): Run {
  return {
    id: r.id as string,
    reportKey: r.report_key as ReportKey,
    version: num(r.version),
    placeId: (r.location_id as string | null) ?? null,
    from: r.period_start as string,
    to: r.period_end as string,
    createdAt: r.created_at as string,
    paidBy: r.paid_by as "unit" | "pass",
    passKey: (r.pass_key as string | null) ?? null,
    figures: (r.figures as Record<string, unknown>) ?? {},
    coverage: toCoverage((r.coverage as Record<string, unknown>) ?? {}),
  };
}

/** A business's reports, newest first. A member limited to some places sees
 *  only the reports made for those places. */
export async function loadRuns(businessId: string, scope: string[] | null, limit = 20): Promise<Run[]> {
  let q = supabaseServer()
    .from("report_run")
    .select("id, report_key, version, location_id, period_start, period_end, created_at, paid_by, pass_key, figures, coverage")
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (scope) q = q.in("location_id", scope);
  const { data, error } = await q;
  if (error) return [];
  return ((data ?? []) as Array<Record<string, unknown>>).map(toRun);
}

export async function loadRun(businessId: string, id: string): Promise<Run | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const { data, error } = await supabaseServer()
    .from("report_run")
    .select("id, report_key, version, location_id, period_start, period_end, created_at, paid_by, pass_key, figures, coverage")
    .eq("business_id", businessId)
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;
  return toRun(data as Record<string, unknown>);
}

export const PASS_LABEL: Record<string, string> = PASS_NAME;
