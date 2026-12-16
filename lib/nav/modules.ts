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
  // Growth (Growth, Promotions & Discover Experience spec v1.0, 4.1): one
  // workspace for getting more business. Promotions are one way it helps.
  growth: {
    kicker: "Ascend",
    title: "Growth",
    icon: "target",
    tagline: "Reach more customers. Bring them back.",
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
    tagline: "Keep your people, work and business running together.",
  },
  settings: {
    kicker: "Your business",
    title: "Business settings",
    icon: "pin",
    tagline: "Where you trade from, and a record of who did what.",
  },
  customers: {
    kicker: "Ascend CRM",
    title: "Customers",
    icon: "users",
    tagline: "Know your customers. Build relationships. Keep them coming back.",
  },
  // Services spec v1.0, 19: the merchant-facing promise.
  services: {
    kicker: "Ascend Services",
    title: "Services",
    icon: "calendar",
    tagline: "Let customers book you. Manage your work. Get paid.",
  },
  inventory: {
    kicker: "Ascend Inventory",
    title: "Inventory",
    icon: "box",
    tagline: "Know what you have. Know what you need.",
  },
  products: {
    kicker: "Ascend Products",
    title: "Products",
    icon: "tag",
    tagline: "Manage what your business sells.",
  },
  sales: {
    kicker: "Ascend Sales",
    title: "Sales",
    icon: "chart",
    tagline: "Every sale. Every channel. All in one place.",
  },
  orders: {
    kicker: "Ascend Shop",
    title: "Orders",
    icon: "store",
    tagline: "Your business, open to customers everywhere.",
  },
  shop: {
    kicker: "Ascend Shop",
    title: "Shop",
    icon: "store",
    tagline: "Your business, open to customers everywhere.",
  },
  reports: {
    kicker: "Ascend Reports",
    title: "Reports",
    icon: "chart",
    tagline: "What happened in your business, free. Why it happened and what to do next, when you want it.",
  },
  // Devices spec v1.0, 5.1: the merchant's selling infrastructure.
  devices: {
    kicker: "Ascend Devices",
    title: "Devices",
    icon: "device",
    tagline: "Manage every device that keeps your business running.",
  },
  money: {
    kicker: "Ascend Money",
    title: "Money",
    icon: "money",
    tagline: "Know where your money comes from and where it goes.",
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

/** Office (Office, People & Operations spec v1.0, 4.1): four destinations,
 *  in the order an owner thinks about them. Overview, Work, Team, Approvals.
 *  The routes are the ones Office has always had, so old links still land:
 *  /work is the Overview, /work/board is Work, /team is Team. Team is for
 *  whoever manages staff; Approvals shows anyone their own requests, and a
 *  decider what waits on them. `waiting` is what this person can decide. */
export function officeTabs(
  capabilities: Set<string>,
  current: "/work" | "/work/approvals" | "/work/board" | "/team",
  opts: { runsThePlace?: boolean; waiting?: number } = {}
): ModuleTab[] {
  const modules = officeModules(capabilities);
  // Someone who does not run the place still has a Team of their own when
  // the business plans shifts or takes time off through Office: their
  // shifts and their requests (spec v1.0, 8.3; 10, Staff). It opens on
  // their schedule, or their time off when there is no schedule.
  const ownTeam = modules.schedule ? "/team/schedule" : modules.leave ? "/team/time-off" : null;
  const teamHref = opts.runsThePlace === false ? ownTeam : "/team";
  const tabs: Array<{ label: string; href: string; shown: boolean }> = [
    { label: "Overview", href: "/work", shown: earns(capabilities, "/work") },
    { label: "Work", href: "/work/board", shown: modules.tasks },
    {
      label: "Team",
      href: teamHref ?? "/team",
      shown: opts.runsThePlace === false ? ownTeam !== null : earns(capabilities, "/team"),
    },
    {
      label: opts.waiting ? `Approvals (${opts.waiting})` : "Approvals",
      href: "/work/approvals",
      shown: modules.approvals,
    },
  ];
  // Every Team view is the Team tab, whichever address it opened on.
  const isTeam = (href: string) => href === "/team" || href.startsWith("/team/");
  return tabs
    .filter((t) => t.shown)
    .map(({ label, href }) => ({ label, href, current: href === current || (isTeam(href) && current === "/team") }));
}

/** Services (Services spec v1.0, 3.1): four destinations. Overview is
 *  /services; Bookings and Availability keep the addresses they always had,
 *  so bookmarks and shared links still land; the catalogue moved to
 *  /services/catalogue. Settings is an action, not a tab. `waiting` is the
 *  requests this person can answer. A page that is not a tab passes null. */
export function servicesTabs(
  capabilities: Set<string>,
  current: "/services" | "/bookings" | "/services/catalogue" | "/availability" | null,
  opts: { waiting?: number; catalogue?: boolean } = {}
): ModuleTab[] {
  if (!capabilities.has("services.bookings")) return [];
  const tabs: Array<{ label: string; href: string; shown: boolean }> = [
    { label: "Overview", href: "/services", shown: true },
    { label: opts.waiting ? `Bookings (${opts.waiting})` : "Bookings", href: "/bookings", shown: true },
    { label: "Services", href: "/services/catalogue", shown: opts.catalogue !== false },
    { label: "Availability", href: "/availability", shown: capabilities.has("services.basic_availability") },
  ];
  return tabs.filter((t) => t.shown).map(({ label, href }) => ({ label, href, current: href === current }));
}

/** What the business may do, for a page that only needs its tabs. */
export async function currentCapabilities(): Promise<Set<string>> {
  const workspace = await currentWorkspace().catch(() => null);
  return workspace?.capabilities ?? new Set<string>();
}

export type InventoryTab = "overview" | "stock" | "purchasing" | "activity" | "suppliers";

/** Inventory's five destinations (Inventory Experience spec, section 4.1):
 *  Overview, Stock and Activity for every business that counts stock;
 *  Purchasing and Suppliers where the business buys through Ascend (they
 *  come with Advanced Inventory, as Orders and Suppliers did). The old nine
 *  tabs are views inside these, and their links redirect. The page may pass
 *  labels that carry counts ("Activity (1 count waiting)"). */
export function inventoryTabs(
  capabilities: Set<string>,
  current: InventoryTab | null,
  labels: Partial<Record<InventoryTab, string>> = {}
): ModuleTab[] {
  const views: Array<[InventoryTab, string, boolean]> = [
    ["overview", "Overview", true],
    ["stock", "Stock", true],
    ["purchasing", "Purchasing", capabilities.has("inventory.purchasing")],
    ["activity", "Activity", true],
    ["suppliers", "Suppliers", capabilities.has("inventory.purchasing")],
  ];
  return views
    .filter(([, , shown]) => shown)
    .map(([key, label]) => ({
      label: labels[key] ?? label,
      href: key === "overview" ? "/inventory" : `/inventory?tab=${key}`,
      current: key === current,
    }));
}

export type ProductsTab = "all" | "categories" | "history";

/** Products (Products, Catalogue & Setup spec v1.0, section 4.1): the
 *  catalogue by default, and Setup history once the business has a setup
 *  job to come back to. A business with none sees no tabs at all. Counter
 *  setup is no longer here: it lives on Devices. Categories come once there
 *  are products to put in them. */
export function productsTabs(current: ProductsTab | null, hasHistory: boolean, hasProducts = true): ModuleTab[] {
  if (!hasHistory && !hasProducts) return [];
  return [
    { label: "All products", href: "/products", current: current === "all" },
    ...(hasProducts ? [{ label: "Categories", href: "/products/categories", current: current === "categories" }] : []),
    ...(hasHistory ? [{ label: "Setup history", href: "/products/setup/history", current: current === "history" }] : []),
  ];
}

/** Shop (Modules M6a): the overview, its orders, and the products on it. */
export function shopTabs(capabilities: Set<string>, current: "/shop" | "/orders" | "/shop/storefront" | "/shop/settings", waiting = 0): ModuleTab[] {
  // Shop spec v1.0, 4: Storefront replaces Products. What a product is stays
  // in the shared Products workspace; Storefront is what customers see. The
  // Orders count is orders waiting for a decision, the same number Overview
  // shows (lib/shop/queue.ts).
  const tabs: Array<{ label: string; href: string; shown: boolean }> = [
    { label: "Overview", href: "/shop", shown: earns(capabilities, "/shop") },
    { label: waiting ? `Orders (${waiting})` : "Orders", href: "/orders", shown: earns(capabilities, "/orders") },
    { label: "Storefront", href: "/shop/storefront", shown: earns(capabilities, "/shop") },
    { label: "Settings", href: "/shop/settings", shown: earns(capabilities, "/shop") },
  ];
  return tabs.filter((t) => t.shown).map(({ label, href }) => ({ label, href, current: href === current }));
}

/** Customers (Customers spec v1.0, 4): the directory and Follow-ups.
 *  Opportunities is the third destination once it is released; until then
 *  it is not shown at all, rather than shown locked. */
export function customersTabs(current: "/customers" | "/customers/follow-ups" | null, due = 0): ModuleTab[] {
  return [
    { label: "Customers", href: "/customers" },
    { label: due ? `Follow-ups (${due})` : "Follow-ups", href: "/customers/follow-ups" },
  ].map((t) => ({ ...t, current: t.href === current }));
}

/** Growth (Growth spec v1.0, 4.1): three tabs. Creating a campaign is the
 *  page's primary action, not a tab; the Balance lives in Billing. A page
 *  that is not a tab (a campaign, Create campaign) underlines its parent. */
export function growthTabs(current: "/growth" | "/growth/campaigns" | "/growth/visibility" | null): ModuleTab[] {
  return [
    { label: "Overview", href: "/growth" },
    { label: "Campaigns", href: "/growth/campaigns" },
    { label: "Visibility", href: "/growth/visibility" },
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
