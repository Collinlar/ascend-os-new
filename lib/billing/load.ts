// Plans and billing (round 3, P4): what a business has and why, what it
// could add, what it has asked Ascend for, and what it has paid Ascend.
// Everything comes from the database; before 0149 the page shows what the
// older tables hold.

import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { waitingParts } from "./held";
import { loadBalance } from "@/lib/promote/load";
import { coveredBy, resolveHoldings } from "@/lib/commercial/coverage";
import { loadPresentation, type Presentation } from "@/lib/commercial/presentation";

export type OfferMode = "buy" | "ask" | "coming";
export type Section = "run" | "packs" | "devices" | "grow" | "bundle" | "setup";

export interface Offer {
  id: string;
  sku: string;
  name: string;
  blurb: string;
  kind: string;
  amount: number;
  days: number | null;
  section: Section;
  mode: OfferMode;
  productSet: string | null;
  /** Running on the business now (bought, sponsored or given), or every
   *  part of it already covered by something the business has (0179). */
  active: boolean;
  activeUntil: string | null;
  /** The product set that covers it when that is not its own, e.g. Ascend
   *  Intelligence covering Stock Watch. Null when it is its own or not held. */
  coveredBy: string | null;
  /** Paid for in a package and starting with the setup (0186): never sold
   *  again meanwhile. The package and the latest day it starts. */
  inPackage: { name: string; orderId: string; startBy: string | null; part: string } | null;
  /** Family, visibility and job (0179); contextual before it runs. */
  presentation: Presentation;
}

export interface Holding {
  key: string;
  name: string;
  detail: string;
  /** Free, Paid, Sponsored, From Ascend, Offer */
  kind: string;
  until: string | null;
  endingSoon: boolean;
}

export interface Order {
  id: string;
  reference: string;
  kind: "purchase" | "top_up";
  sku: string | null;
  description: string;
  amount: number;
  status: "waiting" | "paid" | "cancelled";
  requestedAt: string;
  paidWith: string | null;
  recordedAt: string | null;
  /** Paying in the app (P5): started, failed, abandoned, needs_a_person. */
  onlineStatus: string | null;
  providerReference: string | null;
  /** From 0154: the quote it was paid against, and how it is delivered. */
  quoteId: string | null;
  /** awaiting_approval, preparing, running, delivered; null for a top-up or before payment. */
  deliveryStatus: string | null;
  approvedAt: string | null;
  /** 0226: money Ascend already holds towards a waiting order paid in parts. */
  paidSoFar: number;
}

export interface Manager {
  name: string;
  whatsapp: string;
}

export interface BillingData {
  ready: boolean;
  businessName: string;
  free: Holding[];
  paid: Holding[];
  offers: Offer[];
  orders: Order[];
  manager: Manager | null;
  paidThisYear: number;
  balance: Awaited<ReturnType<typeof loadBalance>>;
  plus: boolean;
  counts: { products: number; customers: number; services: number; places: number; people: number; phones: number };
}

const FREE: Record<string, { name: string; detail: (c: BillingData["counts"]) => string }> = {
  pos: { name: "Mobile POS", detail: () => "Selling, receipts and sales history never need payment." },
  shop: { name: "Ascend Shop", detail: (c) => `${c.products} product${c.products === 1 ? "" : "s"} live. Your storefront and orders are free.` },
  documents: { name: "Documents basics", detail: () => "Quotes, invoices and receipts. The documents that build your business evidence stay free." },
  services: { name: "Services basics", detail: (c) => `${c.services} bookable service${c.services === 1 ? "" : "s"}. Booking and schedule.` },
  discover: { name: "Ascend Discover listing", detail: () => "Being found on Discover is free. Promotion is paid from your Balance." },
};

const SOURCE_KIND: Record<string, string> = {
  purchase: "Paid",
  sponsorship: "Sponsored",
  support_grant: "From Ascend",
  promotion: "Offer",
};

const SET_NAME: Record<string, string> = {
  reports_sales_stock: "Sales & Stock Intelligence",
  intelligence: "Ascend Intelligence",
  automation: "Ascend Automation",
  reports_all: "Complete Business Intelligence",
  office: "Office Team Pass",
  advanced_inventory: "Multi-location inventory",
  documents_plus: "Documents Plus",
  stock_watch: "Stock Watch",
  business_pulse: "Business Pulse",
  readiness: "Ascend Readiness",
  protect: "Protect My Business",
};

const DAY = 864e5;
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });

export function ghs(n: number): string {
  return `GHS ${Math.round(n).toLocaleString("en-GB")}`;
}

export async function loadBilling(businessId: string): Promise<BillingData> {
  const db = supabaseServer();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const yearStart = `${new Date(now).toLocaleDateString("en-CA", { timeZone: "Africa/Accra" }).slice(0, 4)}-01-01T00:00:00Z`;

  const fullBook = await db
    .from("price_book_entry")
    .select("id, sku, name, blurb, kind, amount, duration_days, section, offer_mode, product_set_key, sort, country_code")
    .eq("active", true)
    .order("sort");
  const ready = !fullBook.error;

  const [biz, grants, orders, manager, products, customers, services, places, people, balance, phones, psc, presentation] = await Promise.all([
    db.from("business").select("name, country_code").eq("id", businessId).maybeSingle(),
    db
      .from("entitlement")
      .select("product_set_key, source, starts_at, expires_at, grace_until, status, grant_reason, purchase:purchase_id(amount, created_at)")
      .eq("business_id", businessId)
      .in("status", ["active", "grace"])
      .not("product_set_key", "is", null)
      .lte("starts_at", nowIso),
    ready
      ? db
          .from("ascend_order")
          .select("id, reference, kind, description, amount, status, requested_at, paid_with, recorded_at, online_status, provider_reference, quote_id, delivery_status, approved_at, entry:price_book_entry_id(sku)")
          .eq("business_id", businessId)
          .order("requested_at", { ascending: false })
          .limit(100)
          .then((r) =>
            // Before 0154 there is no delivery state; before 0153 no online payment.
            r.error
              ? db
                  .from("ascend_order")
                  .select("id, reference, kind, description, amount, status, requested_at, paid_with, recorded_at, online_status, provider_reference, entry:price_book_entry_id(sku)")
                  .eq("business_id", businessId)
                  .order("requested_at", { ascending: false })
                  .limit(100)
                  .then((r2) =>
                    r2.error
                      ? db.from("ascend_order").select("id, reference, kind, description, amount, status, requested_at, paid_with, recorded_at, entry:price_book_entry_id(sku)").eq("business_id", businessId).order("requested_at", { ascending: false }).limit(100)
                      : r2
                  )
              : r
          )
      : Promise.resolve({ data: [] as unknown[] }),
    ready ? db.from("account_manager").select("name, whatsapp").eq("business_id", businessId).maybeSingle() : Promise.resolve({ data: null }),
    db.from("channel_listing").select("item_id, item:item_id!inner(business_id, active)", { count: "exact", head: true }).eq("channel", "shop").eq("visible", true).eq("item.business_id", businessId).eq("item.active", true),
    db.from("customer").select("id", { count: "exact", head: true }).eq("business_id", businessId),
    db.from("catalogue_item").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("kind", "service").eq("active", true),
    db.from("location").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("active", true),
    db.from("business_membership").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("status", "active"),
    loadBalance(businessId),
    db.from("device_registration").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("mode", "business_mobile").in("status", ["registered", "active"]),
    db.from("product_set_capability").select("product_set_key, capability_key"),
    loadPresentation().catch(() => new Map<string, Presentation>()),
  ]);
  // Package parts paid for that start with the setup (0186).
  const waiting = await waitingParts(businessId).catch(() => []);

  const counts = {
    products: products.count ?? 0,
    customers: customers.count ?? 0,
    services: services.count ?? 0,
    places: places.count ?? 0,
    people: people.count ?? 0,
    phones: phones.count ?? 0,
  };

  // In force the way business_entitlements (0069) decides it.
  const live = ((grants.data ?? []) as Array<Record<string, unknown>>).filter((g) => {
    const exp = g.expires_at as string | null;
    const grace = g.grace_until as string | null;
    return !exp || exp > nowIso || (grace !== null && grace > nowIso);
  });

  const free: Holding[] = [];
  const paidMap = new Map<string, Holding>();
  const runningUntil = new Map<string, string | null>();
  for (const g of live) {
    const key = g.product_set_key as string;
    // Drafts kept from Documents Plus (0185) belong to that Documents Plus,
    // which My Services already shows; Automation explains them.
    if (key === "documents_plus_drafts") continue;
    const until = (g.expires_at as string | null) ?? null;
    const prev = runningUntil.get(key);
    if (!runningUntil.has(key) || (prev !== null && (until === null || until > (prev as string)))) runningUntil.set(key, until);
    if (g.source === "free_start") {
      const f = FREE[key];
      if (f && !free.some((x) => x.key === key)) free.push({ key, name: f.name, detail: "", kind: "Free", until: null, endingSoon: false });
      continue;
    }
    const purchase = g.purchase as { amount: number; created_at: string } | null;
    const detail =
      g.source === "purchase" && purchase
        ? `Bought ${dayLabel(purchase.created_at)} for ${ghs(Number(purchase.amount))}. We remind you 30 days before it ends. Nothing renews by itself.`
        : g.source === "sponsorship"
          ? "Paid for by your programme."
          : ((g.grant_reason as string) ?? "Given by the Ascend team.");
    const row: Holding = {
      key,
      name: SET_NAME[key] ?? key,
      detail,
      kind: SOURCE_KIND[g.source as string] ?? "From Ascend",
      until,
      endingSoon: until !== null && new Date(until).getTime() - now < 30 * DAY,
    };
    const had = paidMap.get(key);
    if (!had || (had.until !== null && (row.until === null || row.until > had.until))) paidMap.set(key, row);
  }
  for (const f of free) f.detail = FREE[f.key].detail(counts);

  // What is covered by something else the business has: the one rule in
  // lib/commercial/coverage.ts. Free-start grants are not counted.
  const holdings = resolveHoldings(
    live.filter((g) => g.source !== "free_start") as Array<{ product_set_key: string; expires_at: string | null; grace_until: string | null }>,
    psc.error ? [] : ((psc.data ?? []) as Array<{ product_set_key: string; capability_key: string }>),
    [],
    nowIso,
  );
  // The same rule for what a waiting package part will cover once it starts.
  const waitingHoldings = resolveHoldings(
    waiting.map((w) => ({ product_set_key: w.productSetKey, expires_at: null, grace_until: null })),
    psc.error ? [] : ((psc.data ?? []) as Array<{ product_set_key: string; capability_key: string }>),
    [],
    nowIso,
  );
  free.push({ key: "crm", name: "CRM basics", detail: `${counts.customers.toLocaleString("en-GB")} customer${counts.customers === 1 ? "" : "s"}. Records, history and what they bought.`, kind: "Free", until: null, endingSoon: false });

  const country = (biz.data?.country_code as string) ?? "GH";
  const offers: Offer[] = ready
    ? ((fullBook.data ?? []) as Array<Record<string, unknown>>)
        .filter((o) => o.country_code === country && o.section)
        .map((o) => {
          const set = (o.product_set_key as string) ?? null;
          const own = set !== null && runningUntil.has(set);
          const other = set !== null && !own ? coveredBy(holdings, set) : null;
          const inWaiting = set !== null && !own && !other ? coveredBy(waitingHoldings, set) : null;
          const part = inWaiting ? waiting.find((w) => w.productSetKey === inWaiting.key) ?? null : null;
          return {
            id: o.id as string,
            sku: o.sku as string,
            name: o.name as string,
            blurb: (o.blurb as string) ?? "",
            kind: o.kind as string,
            amount: Number(o.amount),
            days: (o.duration_days as number) ?? null,
            section: o.section as Section,
            mode: o.offer_mode as OfferMode,
            productSet: set,
            active: own || other !== null,
            activeUntil: own ? (runningUntil.get(set as string) ?? null) : (other?.until ?? null),
            coveredBy: other?.key ?? null,
            inPackage: part ? { name: part.packageName, orderId: part.packageOrderId, startBy: part.startBy, part: part.label } : null,
            presentation: presentation.get(o.sku as string) ?? { family: "contextual", visibility: "contextual", job: null },
          };
        })
    : [];

  const orderRows: Order[] = ((orders.data ?? []) as Array<Record<string, unknown>>).map((o) => ({
    id: o.id as string,
    reference: o.reference as string,
    kind: o.kind as "purchase" | "top_up",
    sku: (o.entry as { sku: string } | null)?.sku ?? null,
    description: o.description as string,
    amount: Number(o.amount),
    status: o.status as Order["status"],
    requestedAt: o.requested_at as string,
    paidWith: (o.paid_with as string) ?? null,
    recordedAt: (o.recorded_at as string) ?? null,
    onlineStatus: (o.online_status as string) ?? null,
    providerReference: (o.provider_reference as string) ?? null,
    quoteId: (o.quote_id as string) ?? null,
    // Bought before 0154: a paid purchase switched on when paid.
    deliveryStatus: (o.delivery_status as string) ?? (o.status === "paid" && o.kind === "purchase" ? "running" : null),
    approvedAt: (o.approved_at as string) ?? null,
    paidSoFar: 0,
  }));
  // Part payments on waiting orders (0226); none before the migration.
  const waitingIds = orderRows.filter((o) => o.status === "waiting").map((o) => o.id);
  if (waitingIds.length) {
    const { data: parts } = await supabaseServer().from("ascend_order_part_payment").select("order_id, amount").in("order_id", waitingIds);
    for (const x of (parts ?? []) as Array<{ order_id: string; amount: number }>) {
      const o = orderRows.find((r) => r.id === x.order_id);
      if (o) o.paidSoFar = Math.round((o.paidSoFar + Number(x.amount)) * 100) / 100;
    }
  }
  // Money that came to Ascend: a purchase paid from the Balance was already counted as its top-up.
  const paidThisYear = orderRows.filter((o) => o.status === "paid" && o.paidWith !== "balance" && o.paidWith !== "sponsor" && (o.recordedAt ?? "") >= yearStart).reduce((n, o) => n + o.amount, 0);

  return {
    ready,
    businessName: (biz.data?.name as string) ?? "Your business",
    free,
    paid: Array.from(paidMap.values()).sort((a, b) => Number(b.endingSoon) - Number(a.endingSoon)),
    offers,
    orders: orderRows,
    manager: (manager.data as Manager | null) ?? null,
    paidThisYear,
    balance,
    plus: runningUntil.has("documents_plus"),
    counts,
  };
}

export function ascendWhatsApp(manager: Manager | null, text: string): string | null {
  const number = manager?.whatsapp ?? process.env["ASCEND_SUPPORT_WHATSAPP"] ?? "";
  const digits = number.replace(/[^\d]/g, "");
  return digits.length >= 9 ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : null;
}

export function bankDetails(): string | null {
  const v = process.env["ASCEND_BANK_DETAILS"];
  return v && v.trim() ? v.trim() : null;
}
