// The business modules (business modules design, M1).
//
// Each module opens with the same header band: its icon on a teal tile, the
// module's name over the screen's title, one line on what it is for, and
// its tabs. Said once here so Documents, Office, Customers and Bookings
// introduce themselves the same way, and so a tab only ever leads to a
// screen the business has earned (the same test the sidebar uses).

import type { IconName } from "@/components/shell/icons";
import { officeModules } from "@/lib/office/access";
import { currentWorkspace, earns } from "./workspace";

export interface ModuleIdentity {
  kicker: string;
  title: string;
  icon: IconName;
  tagline: string;
}

export interface ModuleTab {
  label: string;
  href: string;
  current: boolean;
}

export const MODULES = {
  promotions: {
    kicker: "Ascend Promotions",
    title: "Promote with Ascend",
    icon: "target",
    tagline: "Reach people looking for what you sell on Ascend Discover. Paid from your Ascend Balance, never your sales.",
  },
  growth: {
    kicker: "Ascend Growth",
    title: "Get more customers",
    icon: "target",
    tagline: "Reach new customers and bring existing ones back.",
  },
  automation: {
    kicker: "Ascend Automation",
    title: "Make work easier",
    icon: "clock",
    tagline: "Let Ascend take care of the routine, while you stay in control.",
  },
  billing: {
    kicker: "Ascend services",
    title: "Billing",
    icon: "money",
    tagline: "Manage your Ascend purchases and services.",
  },
  documents: {
    kicker: "Ascend Documents",
    title: "Documents",
    icon: "file",
    tagline: "Create the document. Move the transaction forward. Keep the evidence.",
  },
  office: {
    kicker: "Ascend Office",
    title: "Office",
    icon: "briefcase",
    tagline: "People, work and approvals in one place.",
  },
  customers: {
    kicker: "Ascend CRM",
    title: "Customers",
    icon: "users",
    tagline: "Know your customers. See everything they bought. Bring them back.",
  },
  services: {
    kicker: "Ascend Services",
    title: "Bookings",
    icon: "calendar",
    tagline: "Customers book you and pay deposits. Ascend keeps your schedule, customers and earnings together.",
  },
  inventory: {
    kicker: "Ascend Inventory",
    title: "Inventory",
    icon: "box",
    tagline: "What you have, where it is, and every change that made it.",
  },
  products: {
    kicker: "Ascend Products",
    title: "Products",
    icon: "tag",
    tagline: "One list for your till and your shop: prices, barcodes and counts.",
  },
  // Products and setup (round 8): its own module in the December design.
  setup: {
    kicker: "Ascend Setup",
    title: "Products and setup",
    icon: "clipboard",
    tagline: "Add products your way. Hand over as much of the work as you want, from nothing to everything.",
  },
  sales: {
    kicker: "Ascend Sales",
    title: "Sales",
    icon: "chart",
    tagline: "Every way you sell, in one history.",
  },
  orders: {
    kicker: "Ascend Shop",
    title: "Orders",
    icon: "store",
    tagline: "Your catalogue, online. Create value first, ask for the rest later.",
  },
  shop: {
    kicker: "Ascend Shop",
    title: "Shop",
    icon: "store",
    tagline: "Your catalogue, online. Create value first, ask for the rest later.",
  },
  reports: {
    kicker: "Ascend Reports",
    title: "Reports",
    icon: "chart",
    tagline: "What happened in your business, free. Why it happened and what to do next, when you want it.",
  },
  money: {
    kicker: "Ascend Money",
    title: "Money",
    icon: "money",
    tagline: "Money you recorded, money a provider confirmed, money owed to you and money you owe, kept apart.",
  },
} satisfies Record<string, ModuleIdentity>;

function routeTabs(
  capabilities: Set<string>,
  current: string,
  tabs: Array<{ label: string; href: string }>
): ModuleTab[] {
  return tabs
    .filter((t) => earns(capabilities, t.href))
    .map((t) => ({ ...t, current: t.href === current }));
}

/** Office (Modules M2): Today, Approvals, the Work board, and People (the
 *  staff directory folded in). People is for whoever manages staff. */
export function officeTabs(
  capabilities: Set<string>,
  current: "/work" | "/work/approvals" | "/work/board" | "/team",
  opts: { runsThePlace?: boolean; waiting?: number } = {}
): ModuleTab[] {
  const modules = officeModules(capabilities);
  const tabs: Array<{ label: string; href: string; shown: boolean }> = [
    { label: "Today", href: "/work", shown: earns(capabilities, "/work") },
    {
      label: opts.waiting ? `Approvals (${opts.waiting})` : "Approvals",
      href: "/work/approvals",
      shown: modules.approvals && opts.runsThePlace !== false,
    },
    { label: "Work", href: "/work/board", shown: modules.tasks },
    { label: "People", href: "/team", shown: earns(capabilities, "/team") && opts.runsThePlace !== false },
  ];
  return tabs.filter((t) => t.shown).map(({ label, href }) => ({ label, href, current: href === current }));
}

/** Services: the schedule, what is offered, and when. */
export function servicesTabs(
  capabilities: Set<string>,
  current: "/bookings" | "/services" | "/availability"
): ModuleTab[] {
  return routeTabs(capabilities, current, [
    { label: "Bookings", href: "/bookings" },
    { label: "Services", href: "/services" },
    { label: "Availability", href: "/availability" },
  ]);
}

/** What the business may do, for a page that only needs its tabs. */
export async function currentCapabilities(): Promise<Set<string>> {
  const workspace = await currentWorkspace().catch(() => null);
  return workspace?.capabilities ?? new Set<string>();
}

export type InventoryView = "stock" | "products" | "moves" | "counts" | "transfers" | "orders" | "suppliers" | "value" | "expiry";

/** Inventory: its views, with Products folded in beside Stock. The page may
 *  pass labels that carry counts ("Counts (2 waiting)"). */
export function inventoryTabs(
  capabilities: Set<string>,
  current: InventoryView,
  labels: Partial<Record<InventoryView, string>> = {}
): ModuleTab[] {
  const views: Array<[InventoryView, string, boolean]> = [
    ["stock", "Stock", true],
    ["products", "Products", earns(capabilities, "/products")],
    ["moves", "Movements", true],
    ["counts", "Counts", true],
    ["transfers", "Transfers", capabilities.has("inventory.transfers")],
    ["orders", "Orders", capabilities.has("inventory.purchasing")],
    ["suppliers", "Suppliers", capabilities.has("inventory.purchasing")],
    ["value", "Value", capabilities.has("inventory.valuation")],
    ["expiry", "Expiry", capabilities.has("inventory.expiry")],
  ];
  return views
    .filter(([, , shown]) => shown)
    .map(([key, label]) => ({
      label: labels[key] ?? label,
      href: key === "products" ? "/products" : key === "stock" ? "/inventory" : `/inventory?tab=${key}`,
      current: key === current,
    }));
}

export type SetupView = "add" | "counter";

/** Products and setup (round 8): the design's own module tabs. Add products
 *  is the five routes; a Bulk Setup job, its review, report and supplier
 *  update open from there; Counter setup is the Devices page. */
export function setupTabs(capabilities: Set<string>, current: SetupView | null): ModuleTab[] {
  const tabs: Array<[SetupView, string, string, boolean]> = [
    ["add", "Add products", "/products/setup", true],
    ["counter", "Counter setup", "/devices", earns(capabilities, "/devices")],
  ];
  return tabs.filter(([, , , shown]) => shown).map(([key, label, href]) => ({ label, href, current: key === current }));
}

/** Shop (Modules M6a): the overview, its orders, and the products on it. */
export function shopTabs(capabilities: Set<string>, current: "/shop" | "/orders" | "/products" | "/shop/settings", waiting = 0): ModuleTab[] {
  const tabs: Array<{ label: string; href: string; shown: boolean }> = [
    { label: "Overview", href: "/shop", shown: earns(capabilities, "/shop") },
    { label: waiting ? `Orders (${waiting})` : "Orders", href: "/orders", shown: earns(capabilities, "/orders") },
    { label: "Products", href: "/products", shown: earns(capabilities, "/products") },
    // Pickup, delivery and fees, returns and the promotion (round 2, R3).
    { label: "Settings", href: "/shop/settings", shown: earns(capabilities, "/shop") },
  ];
  return tabs.filter((t) => t.shown).map(({ label, href }) => ({ label, href, current: href === current }));
}

/** Promotions (round 3): the overview, each campaign's results, and the Balance. */
export function promotionsTabs(current: "/promote" | "/promote/new" | "/promote/review" | "/promote/balance"): ModuleTab[] {
  return [
    { label: "Overview", href: "/promote" },
    { label: "New campaign", href: "/promote/new" },
    { label: "Review and reports", href: "/promote/review" },
    { label: "Ascend Balance", href: "/promote/balance" },
  ].map((t) => ({ ...t, current: t.href === current }));
}

/** Reports (round 8, R1). The summaries a business bought sit beside the
 *  free reports; advanced reports join in R2. */
/** Reports (Reports & Intelligence amendment): one workspace whose tabs are
 *  business areas, not access levels. Inventory shows only to a business
 *  that counts stock, Operations only with tills or two places or more. A
 *  page that is not a tab (a report, a summary) passes its own path. */
export function reportsTabs(current: string, show: { inventory: boolean; operations: boolean } = { inventory: true, operations: true }): ModuleTab[] {
  return [
    { label: "Overview", href: "/reports" },
    { label: "Sales", href: "/reports/sales" },
    ...(show.inventory ? [{ label: "Inventory", href: "/reports/inventory" }] : []),
    { label: "Customers", href: "/reports/customers" },
    { label: "Finance", href: "/reports/finance" },
    ...(show.operations ? [{ label: "Operations", href: "/reports/operations" }] : []),
  ].map((t) => ({ ...t, current: t.href === current }));
}

/** Billing (Commercial Simplification PRD, section 5): two tabs. Billing
 *  manages purchases; finding new services is Explore, and each service is
 *  run from the product it belongs to. Pages reached from Billing that are
 *  not tabs (a quote, a request, workflows) pass their own path and no tab
 *  is underlined. */
export function billingTabs(current: string): ModuleTab[] {
  return [
    { label: "My Services", href: "/billing" },
    { label: "Balance & Payments", href: "/billing/payments" },
  ].map((t) => ({ ...t, current: t.href === current }));
}
