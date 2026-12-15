// Client safe navigation facts.
//
// Deliberately free of server imports. The nav bar is a client component,
// and pulling these from the workspace resolver dragged next/headers into
// the browser bundle, which TypeScript cannot see because the client and
// server boundary is not part of the type system.

import type { IconName } from "@/components/shell/icons";

export interface NavItem {
  href: string;
  /** The name in the sidebar (v3 design: plain nouns). */
  label: string;
  /** Short enough for a tab under an icon on a 375px screen. */
  short: string;
  icon: IconName;
  /** Under "More": set up once, opened rarely. */
  more?: boolean;
  /** The sidebar group it sits under (business modules design, M1). */
  group?: NavGroup;
  /** How often a merchant needs it; the phone's four tabs are the lowest. */
  rank?: number;
  /** Other paths that belong to this entry, so it stays lit on them
   *  (Services holds Bookings and Availability, spec v1.0, 3.1). */
  also?: string[];
}

export type NavGroup = "sell" | "money" | "grow" | "run" | "account";

// In the sidebar's order (round 3, P0): Grow sits before Run the business,
// and Account holds Plans and billing, as the design draws them.
export const NAV_GROUP_LABEL: Record<NavGroup, string> = {
  sell: "Sell",
  money: "Customers and money",
  grow: "Grow",
  run: "Run the business",
  account: "Account",
};

// Surfaces that must not carry the workspace nav: the till runs full screen
// on a counter, onboarding is a funnel, and the public pages belong to the
// merchant's customers rather than to the merchant.
const BARE_PREFIXES = [
  "/pos",
  // Discover is the customers' page, with its own header. A merchant who
  // opens it signed in should see what their customers see, not their own
  // business's sidebar around it.
  "/discover",
  // The platform's own desk. An admin is usually a merchant too, and their
  // shop's navigation on a moderation screen would say they are somewhere
  // they are not.
  "/admin",
  "/onboarding",
  // A package Ascend prepared before the business was on Ascend (0194).
  "/claim/",
  "/offline",
  "/b/",
  "/s/",
  "/d/",
  "/partner/",
  "/booked/",
];

export function isBareRoute(pathname: string): boolean {
  if (pathname === "/") return true;
  return BARE_PREFIXES.some((p) => pathname === p || pathname.startsWith(p));
}
