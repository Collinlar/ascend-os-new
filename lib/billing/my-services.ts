import "server-only";

// My Services (Commercial Simplification PRD, section 5): one compact list
// of what a business has bought from Ascend and where each thing stands.
// Billing manages purchases; the product that owns each service runs it,
// so every row's action opens that product, not a sales page.
//
// It reads what loadBilling, loadPacks and loadSetupRequests already load,
// plus the passes that ended in the last year for Previous purchases.

import { supabaseServer } from "@/lib/supabase";
import { ghs, type BillingData } from "@/lib/billing/load";
import { packState, packUnit, type PackSummary } from "@/lib/billing/packs";
import { requestState, type SetupRequest } from "@/lib/billing/setup";
import { packageSummary, type BusinessPackage } from "@/lib/billing/package";

export type RowState =
  | "active_pass"
  | "active_capacity"
  | "pending_funding"
  | "preparing"
  | "awaiting_approval"
  | "expiring"
  | "requested"
  | "package"
  | "expired";

export interface ServiceRow {
  key: string;
  name: string;
  /** The status line, in the PRD 5.2 wording. */
  line: string;
  state: RowState;
  /** Short chip text, never colour alone. */
  chip: string;
  tone: "ok" | "warn" | "info" | "mute" | "teal";
  action: { label: string; href: string } | null;
  /** For an order still waiting on the owner's approval. */
  orderId?: string;
  sku?: string | null;
}

export interface MyServices {
  active: ServiceRow[];
  previous: ServiceRow[];
}

const DAY = 864e5;
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });

/** Where each bought service is used. The product runs it; Billing only lists it. */
export const USE: Record<string, { label: string; href: string }> = {
  intelligence: { label: "Open Reports", href: "/reports" },
  reports_all: { label: "Open Reports", href: "/reports" },
  reports_sales_stock: { label: "Open Reports", href: "/reports" },
  stock_watch: { label: "See your summaries", href: "/reports/summaries" },
  business_pulse: { label: "See your summaries", href: "/reports/summaries" },
  protect: { label: "See your summaries", href: "/reports/summaries" },
  documents_plus: { label: "Open your document look", href: "/documents/settings/appearance" },
  advanced_inventory: { label: "Open Inventory", href: "/inventory" },
  office: { label: "Open your team", href: "/team" },
  customer_return: { label: "Open Customer Return", href: "/billing/customer-return" },
  automation: { label: "Open Automation", href: "/automation" },
  readiness: { label: "Open Readiness", href: "/readiness" },
};

export const PACK_USE: Record<string, { label: string; href: string }> = {
  smart_setup: { label: "Add products from photos", href: "/products/add/photos" },
  bulk_setup: { label: "Upload a product list", href: "/products/add/list" },
  report_run: { label: "Open Reports", href: "/reports" },
  review_run: { label: "Open Reports", href: "/reports" },
  win_back_sends: { label: "Open Customer Return", href: "/billing/customer-return" },
  whatsapp_sends: { label: "Open Customers", href: "/customers" },
  sms_sends: { label: "Open Customers", href: "/customers" },
  barcode_codes: { label: "Make barcodes", href: "/products/barcodes" },
};

/** Days left, rounded up, so the last afternoon still reads as 1 day. */
const daysLeft = (iso: string, now: number) => Math.max(0, Math.ceil((new Date(iso).getTime() - now) / DAY));

/** A yearly service is "ending" in its last month; anything shorter, or of
 *  unknown length (report passes are not in Billing's offer list), in its
 *  last week, so a 30-day pass does not read as ending from its first day. */
function ending(until: string, days: number | null, now: number): boolean {
  const left = daysLeft(until, now);
  return left <= (days !== null && days > 31 ? 30 : 7);
}

export async function loadMyServices(
  businessId: string,
  d: BillingData,
  packs: PackSummary[],
  requests: SetupRequest[],
  pkgs: BusinessPackage[] = [],
): Promise<MyServices> {
  const now = Date.now();
  const active: ServiceRow[] = [];

  // A business solution (Package Builder, Phase 3) first: one row for the
  // whole package, and its parts are not listed again below.
  const pkgOrders = new Set(pkgs.map((p) => p.orderId));
  const pkgSets = new Set(pkgs.flatMap((p) => p.setsOn));
  const pkgPacks = new Set(pkgs.flatMap((p) => p.packIds));
  for (const p of pkgs) {
    const s = packageSummary(p);
    if (s.chip === "Ended") continue;
    active.push({
      key: `package-${p.orderId}`,
      name: `Your business solution · ${p.name}`,
      line: s.line,
      state: "package",
      chip: s.chip,
      tone: s.tone,
      action: { label: "View package", href: `/billing/package/${p.orderId}` },
    });
  }
  // Sales & Stock and Complete are no longer sold (0181): an ending one is
  // renewed as Ascend Intelligence, which covers everything they did.
  const RENEW_AS: Record<string, string> = { reports_all: "intelligence", reports_sales_stock: "intelligence" };
  const skuOf = (set: string) => d.offers.find((o) => o.productSet === set && o.mode === "buy")?.sku ?? null;
  const daysOf = (set: string) => d.offers.find((o) => o.productSet === set)?.days ?? null;

  // Paid, and nothing runs until the owner approves it.
  for (const o of d.orders.filter((x) => x.kind === "purchase" && x.status === "paid" && x.deliveryStatus === "awaiting_approval")) {
    active.push({
      key: `approve-${o.id}`,
      name: o.description,
      line: "Your purchase is confirmed. Nothing runs until you approve it.",
      state: "awaiting_approval",
      chip: "Waiting for you",
      tone: "warn",
      action: o.sku === "customer_return_90d" ? { label: "Review the draft and approve", href: "/billing/customer-return" } : null,
      orderId: o.id,
      sku: o.sku,
    });
  }

  // Waiting for the money to arrive. Top-ups live in Balance & Payments.
  for (const o of d.orders.filter((x) => x.kind === "purchase" && x.status === "waiting")) {
    active.push({
      key: `waiting-${o.id}`,
      name: o.description,
      line: "Payment confirmation pending. We will show your service when payment is confirmed.",
      state: "pending_funding",
      chip: "Payment pending",
      tone: "info",
      // A package quote is paid on its setup request, not on an offer page.
      action: o.sku && o.sku !== "managed_package" ? { label: "Check payment status", href: `/billing/get/${o.sku}` } : null,
      sku: o.sku,
    });
  }

  // Paid and being set up by Ascend.
  for (const o of d.orders.filter((x) => x.kind === "purchase" && x.status === "paid" && x.deliveryStatus === "preparing" && !pkgOrders.has(x.id))) {
    active.push({
      key: `preparing-${o.id}`,
      name: o.description,
      line: "Your purchase is confirmed. Setup is in progress.",
      state: "preparing",
      chip: "Being set up",
      tone: "info",
      action: o.sku ? { label: "View progress", href: `/billing/get/${o.sku}` } : null,
      sku: o.sku,
    });
  }

  // Passes and yearly services in force: the soonest to end first.
  const held = [...d.paid].sort((a, b) => (a.until ?? "9999").localeCompare(b.until ?? "9999"));
  for (const p of held) {
    if (pkgSets.has(p.key)) continue;
    const use = USE[p.key] ?? null;
    if (p.until && ending(p.until, daysOf(p.key), now)) {
      const sku = skuOf(RENEW_AS[p.key] ?? p.key);
      active.push({
        key: `held-${p.key}`,
        name: p.name,
        line: `Ends on ${dayLabel(p.until)}. Your everyday business tools will remain available.`,
        state: "expiring",
        chip: daysLeft(p.until, now) <= 1 ? "Last day" : `${daysLeft(p.until, now)} days left`,
        tone: "warn",
        action: sku ? { label: RENEW_AS[p.key] ? "Review Ascend Intelligence" : "Review renewal", href: `/billing/get/${sku}?from=my_services` } : use,
      });
      continue;
    }
    const left = p.until ? daysLeft(p.until, now) : null;
    active.push({
      key: `held-${p.key}`,
      name: p.name,
      line: left === null ? "Active, no end date" : `${left} day${left === 1 ? "" : "s"} remaining`,
      state: "active_pass",
      chip: p.kind === "Sponsored" ? "Sponsored" : p.kind === "From Ascend" ? "From Ascend" : "Active",
      tone: p.kind === "Sponsored" ? "info" : "ok",
      action: use ? { label: "Manage", href: use.href } : null,
    });
  }

  // Counted capacity with units left. The free first ten shows while it has any.
  for (const [i, p] of packs.map((x, n) => [n, x] as const)) {
    if (p.left <= 0) continue;
    if (p.id && pkgPacks.has(p.id)) continue;
    if (p.expiresAt && new Date(p.expiresAt).getTime() <= now) continue;
    const [one, many] = packUnit(p.capability);
    const st = packState(p);
    active.push({
      key: `pack-${p.capability}-${i}`,
      name: p.name,
      line: `${p.left.toLocaleString("en-GB")} of ${p.units.toLocaleString("en-GB")} ${p.units === 1 ? one : many} left${p.expiresAt ? `, until ${dayLabel(p.expiresAt)}` : ""}`,
      state: "active_capacity",
      chip: p.source === "trial" ? "Free to try" : st === "running_low" ? "Running low" : "Active",
      tone: p.source === "trial" ? "teal" : st === "running_low" ? "warn" : "ok",
      action: PACK_USE[p.capability] ? { label: "View details", href: PACK_USE[p.capability].href } : null,
    });
  }

  // Sponsored Discover credit is a service too: it can only buy promotion.
  if (d.balance.sponsored > 0) {
    active.push({
      key: "discover-credit",
      name: "Discover credit",
      line: `${ghs(d.balance.sponsored)} left${d.balance.sponsor?.name ? `, from ${d.balance.sponsor.name}` : ""}${d.balance.sponsor?.until ? `, until ${dayLabel(d.balance.sponsor.until)}` : ""}`,
      state: "active_capacity",
      chip: "Sponsored",
      tone: "info",
      action: { label: "Plan a campaign", href: "/growth/campaigns/new" },
    });
  }

  // Requests to Ascend still moving: open, or accepted and not delivered.
  const nameOfSku = (sku: string) => d.offers.find((o) => o.sku === sku)?.name ?? "Your request";
  for (const r of requests.filter(
    (x) => x.status === "new" || x.status === "quoted" || (x.status === "accepted" && x.order?.status !== "cancelled" && x.order?.deliveryStatus !== "delivered" && !(x.order && pkgOrders.has(x.order.id))),
  )) {
    const st = requestState(r);
    active.push({
      key: `request-${r.id}`,
      name: nameOfSku(r.sku),
      // 0225: a request Ascend made for the owner, without them asking.
      line: `${r.note?.startsWith("Arranged by Ascend") ? "Arranged by Ascend for you" : "Asked from Ascend"}, reference ${r.reference}`,
      state: "requested",
      chip: st.label,
      tone: st.tone,
      action: { label: "View request", href: `/billing/ask/${r.sku}` },
    });
  }

  // Previous purchases: passes that ended in the last year and are not
  // running again, and packs used up.
  const previous: ServiceRow[] = [];
  const { data } = await supabaseServer()
    .from("entitlement")
    .select("product_set_key, expires_at, source")
    .eq("business_id", businessId)
    .not("product_set_key", "is", null)
    .neq("source", "free_start")
    .lt("expires_at", new Date(now).toISOString())
    .gt("expires_at", new Date(now - 365 * DAY).toISOString())
    .order("expires_at", { ascending: false })
    .limit(40);
  const running = new Set(d.paid.map((p) => p.key));
  const seen = new Set<string>();
  for (const e of (data ?? []) as Array<{ product_set_key: string; expires_at: string }>) {
    if (running.has(e.product_set_key) || seen.has(e.product_set_key)) continue;
    seen.add(e.product_set_key);
    const name = d.offers.find((o) => o.productSet === e.product_set_key)?.name.replace(/, \d+ (days|months)$/, "") ?? e.product_set_key;
    previous.push({
      key: `ended-${e.product_set_key}`,
      name,
      line: `This service ended on ${dayLabel(e.expires_at)}. Your business records remain available.`,
      state: "expired",
      chip: "Ended",
      tone: "mute",
      action: USE[e.product_set_key] ? { label: "View details", href: USE[e.product_set_key].href } : null,
    });
  }
  for (const [i, p] of packs.map((x, n) => [n, x] as const)) {
    if (p.source === "trial") continue;
    const ended = p.expiresAt !== null && new Date(p.expiresAt).getTime() <= now;
    if (p.left > 0 && !ended) continue;
    const [, many] = packUnit(p.capability);
    previous.push({
      key: `used-${p.capability}-${i}`,
      name: p.name,
      line: ended ? `Ended on ${dayLabel(p.expiresAt as string)}. Your business records remain available.` : `All ${p.units.toLocaleString("en-GB")} ${many} used.`,
      state: "expired",
      chip: ended ? "Ended" : "Used up",
      tone: "mute",
      action: null,
    });
  }

  return { active, previous };
}
