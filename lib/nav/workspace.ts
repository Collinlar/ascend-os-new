// What this person can reach, and where.
//
// One resolver so every surface agrees: the nav, the dashboard and the
// setup path all read the same context rather than each deciding for
// themselves what a business owns.

import { cache } from "react";
import { currentPersonId } from "@/lib/auth/session";
import { currentBusinessChoice } from "@/lib/auth/current-business";
import { ALL_PLACES, currentPlaceChoice } from "@/lib/auth/current-place";
import { effectiveAccess } from "@/lib/domains/entitlements";
import { supabaseServer } from "@/lib/supabase";
import type { ProductSetKey, UUID } from "@/lib/domains/types";
import type { NavItem } from "./routes";
import { OPERATOR_PAGES, OPERATOR_ROLE } from "@/lib/authority/operator";

export type { NavItem } from "./routes";
export { isBareRoute } from "./routes";

export interface Workspace {
  personId: UUID;
  personName: string;
  /** Owner, Manager or Cashier, as the shell shows it. */
  roleName: string | null;
  businessId: UUID;
  businessName: string;
  /** How many businesses this person could be looking at instead. */
  businessCount: number;
  /** The place being looked at: the one chosen in the top bar, else the first.
   *  Always a real place, for screens that need one (a stock count is at a
   *  place). With "All places" chosen it is the first place. */
  locationId: UUID | null;
  locationName: string | null;
  /** What figures and lists are filtered to: a place, or null for the whole
   *  business. Null with one place and nobody limited, or with "All places"
   *  chosen. A member limited to some places is always filtered. */
  placeFilter: UUID | null;
  /** "All places" is chosen. */
  allPlaces: boolean;
  /** Whether "All places" may be offered: two or more places and a
   *  membership that reaches every one of them. */
  canSeeAll: boolean;
  /** Every active place this person's membership reaches, oldest first. */
  places: Array<{ id: UUID; name: string }>;
  productSets: ProductSetKey[];
  /** What this business may actually do. Gates ask this, not the set. */
  capabilities: Set<string>;
  items: NavItem[];
}

// Everything a merchant can reach, each naming the capability that earns
// it. Keyed by capability rather than by product set, so Products appears
// once for a till business and once for a shop and is the same entry either
// way: that is the connected catalogue showing up as one thing rather than
// two that happen to share a URL.
//
// Listed in the order the sidebar shows them, under the business modules
// design's three groups (Modules M1): Sell; Customers and money; Run the
// business. The phone has room for four tabs, and those are picked by
// `rank`, how often a merchant needs the screen, not by where it sits in
// the sidebar: a shop with orders waiting should not have to open a menu to
// find them while its storefront settings sit in a tab.
// `requires` is one capability, or several where a destination is earned
// more than one way. The staff directory is the case that needs it: a till
// business gets cashier accounts as an embedded essential of POS, and Full
// Office gets the same screen through people.core.
const DESTINATIONS: Array<NavItem & { requires: string | string[] }> = [
  { href: "/pos", label: "Sell", short: "Sell", icon: "sell", group: "sell", rank: 1, requires: "pos.sell" },
  {
    href: "/sales",
    label: "Sales",
    short: "Sales",
    icon: "chart",
    group: "sell",
    rank: 2,
    // Every way a business sells lands in one history.
    requires: ["pos.sell", "shop.orders", "services.bookings", "documents.issue"],
  },
  { href: "/orders", label: "Orders", short: "Orders", icon: "inbox", group: "sell", rank: 3, requires: "shop.orders" },
  { href: "/shop", label: "Shop", short: "Shop", icon: "store", group: "sell", rank: 3, requires: "shop.storefront" },
  { href: "/bookings", label: "Bookings", short: "Bookings", icon: "calendar", group: "sell", rank: 4, requires: "services.bookings" },
  {
    href: "/customers",
    label: "Customers",
    short: "Customers",
    icon: "users",
    group: "money",
    rank: 6,
    // Earned by any set that creates customers, because the record is
    // shared and the screen reads all of them at once.
    requires: ["customers.core", "customers.basic"],
  },
  { href: "/documents", label: "Documents", short: "Documents", icon: "file", group: "money", rank: 5, requires: "documents.issue" },
  {
    href: "/money",
    label: "Money",
    short: "Money",
    icon: "money",
    group: "money",
    rank: 7,
    // Read from the Financial Foundation, which every way of selling feeds.
    requires: ["pos.sell", "shop.orders", "services.bookings", "documents.issue"],
  },
  {
    href: "/work",
    label: "Office",
    short: "Office",
    icon: "briefcase",
    group: "run",
    rank: 12,
    // Full Office is paid, but the PRD embeds parts of it in the anchor
    // products (31): POS carries attendance and shifts, Shop carries
    // fulfilment assignment, Services carries provider assignment. A
    // merchant holding any of those has work to see, and gating the whole
    // screen on office.work put every one of them behind a door nobody
    // had a key to. The paid modules are gated inside the page instead.
    requires: [
      "office.work",
      "office.basic_attendance",
      "office.basic_shifts",
      "office.basic_order_assignment",
      "people.provider_assignment",
    ],
  },
  // The staff directory. Inside Office as its People tab whenever Office is
  // there; on its own only for a business that has staff but no Office.
  { href: "/team", label: "Team", short: "Team", icon: "team", group: "run", rank: 11, requires: ["people.cashiers", "people.core"] },
  // Products (Products, Catalogue & Setup spec v1.0, section 4): the
  // catalogue is the permanent destination, before Inventory. Adding
  // products, file imports, photos and setup history open from inside it;
  // "Products and setup" is gone from the menu and its address redirects.
  { href: "/products", label: "Products", short: "Products", icon: "tag", group: "run", rank: 7.5, requires: "catalogue.core" },
  {
    href: "/inventory",
    label: "Inventory",
    short: "Stock",
    icon: "box",
    group: "run",
    rank: 8,
    // POS counts stock itself; Shop reads what a till keeps.
    requires: ["inventory.basic", "inventory.connection"],
  },
  // Reports (round 8, R1): basic reports are free for every business that
  // sells, whatever it sells through. Last of Run the business, as the
  // design draws it.
  {
    href: "/reports",
    label: "Reports",
    short: "Reports",
    icon: "chart",
    group: "run",
    rank: 15,
    requires: ["pos.sell", "shop.orders", "services.bookings", "documents.issue"],
  },
  // Growth (Growth spec v1.0, 4.1): the destination is Growth. It sits with
  // Sell rather than alone under a "Grow" heading that would repeat it.
  { href: "/growth", label: "Growth", short: "Growth", icon: "target", group: "sell", rank: 13, requires: "discover.listing" },
  {
    href: "/readiness",
    label: "Investment readiness",
    short: "Readiness",
    icon: "shield",
    group: "run",
    rank: 14,
    requires: "readiness.score",
  },
  // Set up once, opened rarely: under More.
  {
    href: "/services",
    label: "Service catalogue",
    short: "Services",
    icon: "clipboard",
    more: true,
    requires: "services.bookings",
  },
  {
    href: "/availability",
    label: "Availability",
    short: "Availability",
    icon: "clock",
    more: true,
    requires: "services.basic_availability",
  },
  { href: "/devices", label: "Devices", short: "Devices", icon: "device", more: true, requires: "pos.tills" },
  {
    href: "/sharing",
    label: "Sharing",
    short: "Sharing",
    icon: "share",
    more: true,
    requires: "readiness.score",
  },
];

// A screen that lives inside another module once that module is there:
// Team is Office's People tab. Products is no longer folded into Inventory:
// what you sell and what you have are separate destinations (spec v1.0).
const FOLDED_INTO: Record<string, string> = {
  "/team": "/work",
  // Orders are Shop's Orders tab (Modules M6a).
  "/orders": "/shop",
};

/** Whether a business with these capabilities earns a destination, folded
 *  into a module or not. Module tabs ask this, so a tab never leads to a
 *  screen the sidebar would not have offered. */
export function earns(capabilities: Set<string>, href: string): boolean {
  const destination = DESTINATIONS.find((d) => d.href === href);
  if (!destination) return false;
  const needed = Array.isArray(destination.requires) ? destination.requires : [destination.requires];
  return needed.some((capability) => capabilities.has(capability));
}

// The one room where the business gets bigger. Not a capability, because
// nothing grants it: it is the door to the sets a business has not taken
// on, and it stays last so it never competes with today's work.
const GROW: NavItem = {
  href: "/grow",
  label: "Add to your business",
  short: "Add",
  icon: "plus",
  more: true,
};

// The sets a merchant can take on themselves, mirroring what the product
// set endpoint will accept.
const SELF_SERVE: ProductSetKey[] = ["pos", "shop", "services", "documents"];

const SETTINGS: NavItem = {
  href: "/settings",
  label: "Business settings",
  short: "Settings",
  icon: "pin",
  more: true,
};

const BILLING: NavItem = {
  href: "/billing",
  label: "Billing",
  short: "Billing",
  icon: "grid",
  group: "account",
};

const HOME: NavItem = { href: "/dashboard", label: "Home", short: "Home", icon: "home" };

const ROLE_NAME: Record<string, string> = {
  owner: "Owner",
  manager: "Manager",
  cashier: "Cashier",
  setup_operator: "Ascend operator",
};

// Once per request. The shell, the page and the module band all ask, and
// the answer cannot change halfway through drawing one page.
export const currentWorkspace = cache(resolveWorkspace);

async function resolveWorkspace(): Promise<Workspace | null> {
  const personId = await currentPersonId();
  if (!personId) return null;

  const db = supabaseServer();
  // Every membership, oldest first. The old query took one with no ordering
  // at all, so a person who held two businesses landed on whichever the
  // database happened to return, and could land somewhere different on the
  // next request. Ordering makes the fallback stable; the cookie makes it
  // theirs.
  const { data: person } = await db
    .from("person")
    .select("full_name")
    .eq("id", personId)
    .maybeSingle();

  const { data: memberships } = await db
    .from("business_membership")
    .select("business_id, created_at, location_scope, business:business_id(name), role:role_id(key)")
    .eq("person_id", personId)
    .eq("status", "active")
    // An expired membership does not open the business (Phase 1, step 1e).
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
    .order("created_at", { ascending: true });

  if (!memberships || memberships.length === 0) return null;

  const chosen = currentBusinessChoice();
  const membership =
    memberships.find((m) => m.business_id === chosen) ?? memberships[0];

  const businessId = membership.business_id as UUID;

  // The places this membership reaches. A member limited to some places
  // (location_scope) is offered only those; null means every place.
  const { data: placeRows } = await db
    .from("location")
    .select("id, name, created_at")
    .eq("business_id", businessId)
    .eq("active", true)
    .order("created_at", { ascending: true });
  const scope = (membership as unknown as { location_scope: string[] | null }).location_scope;
  const places = (placeRows ?? [])
    .filter((p) => !scope || scope.length === 0 || scope.includes(p.id as string))
    .map((p) => ({ id: p.id as UUID, name: (p.name as string | null) ?? "Main place" }));
  const chosenPlace = currentPlaceChoice();
  const limited = !!scope && scope.length > 0;
  const canSeeAll = places.length > 1 && !limited;
  // The owner of two shops opens on everything; the switcher narrows it.
  const allPlaces = canSeeAll && (chosenPlace === ALL_PLACES || !places.some((p) => p.id === chosenPlace));
  const location = (allPlaces ? null : places.find((p) => p.id === chosenPlace)) ?? places[0] ?? null;
  const placeFilter: UUID | null = allPlaces || (!limited && places.length <= 1) ? null : location?.id ?? null;

  let productSets: ProductSetKey[] = [];
  let capabilities = new Set<string>();
  try {
    const access = await effectiveAccess(businessId);
    productSets = access.productSets;
    capabilities = access.capabilities;
  } catch {
    // A business that cannot be read for entitlements still needs to reach
    // its own dashboard, so navigation degrades rather than disappearing.
    productSets = [];
  }

  const seen = new Set<string>();
  const items: NavItem[] = [HOME];
  for (const destination of DESTINATIONS) {
    const needed = Array.isArray(destination.requires)
      ? destination.requires
      : [destination.requires];
    if (!needed.some((capability) => capabilities.has(capability))) continue;
    if (seen.has(destination.href)) continue;
    seen.add(destination.href);
    const { requires: _requires, ...item } = destination;
    items.push(item);
  }
  // Fold a screen into its module when the module is there, so the sidebar
  // names Office once rather than Office and Team side by side.
  const present = new Set(items.map((i) => i.href));
  for (const [href, into] of Object.entries(FOLDED_INTO)) {
    if (present.has(href) && present.has(into)) {
      items.splice(items.findIndex((i) => i.href === href), 1);
    }
  }

  // Only while there is something left to add. A business already running
  // everything does not need a door to nothing.
  if (SELF_SERVE.some((key) => !productSets.includes(key))) items.push(GROW);

  // Business settings (Office spec v1.0, 4.1): places and the activity
  // history, for whoever runs the place. The page checks the permission for
  // each part; this only decides whether to offer the door.
  const runsIt = ["owner", "manager"].includes((membership.role as unknown as { key: string } | null)?.key ?? "");
  if (runsIt) items.push(SETTINGS);

  // Every business can see what it pays for, whatever it runs. Last,
  // because nobody opens it before serving a customer.
  items.push(BILLING);

  // An Ascend operator (round 6, S2) sees only the pages they may open.
  const roleKey = (membership.role as unknown as { key: string } | null)?.key ?? "";
  if (roleKey === OPERATOR_ROLE) {
    const keep = items.filter((i) => OPERATOR_PAGES.has(i.href));
    items.splice(0, items.length, ...keep);
    // A field partner setting up a business (round 7, F3) keeps a way back
    // to their own partner area.
    const { data: partner } = await db.from("field_partner").select("id").eq("person_id", personId).maybeSingle();
    if (partner) items.push({ href: "/field", label: "Your partner area", short: "Partner", icon: "target", group: "account" });
  }

  return {
    personId,
    personName: (person?.full_name as string | null) ?? "You",
    roleName: ROLE_NAME[(membership.role as unknown as { key: string } | null)?.key ?? ""] ?? null,
    businessId,
    businessName:
      (membership.business as unknown as { name: string } | null)?.name ?? "Your business",
    businessCount: memberships.length,
    locationId: location?.id ?? null,
    locationName: location?.name ?? null,
    placeFilter,
    allPlaces,
    canSeeAll,
    places,
    productSets,
    capabilities,
    items,
  };
}
