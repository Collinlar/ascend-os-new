import { oldLinks } from "./lib/old-links.mjs";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Old "New invoice" links (/documents?new=invoice) open the New document
  // page (round 2, R1). Done here because the list page streams, and a
  // redirect from a streamed page arrives too late to be a real one.
  async redirects() {
    return [
      {
        source: "/documents",
        has: [{ type: "query", key: "new", value: "(?<kind>[a-z_]+)" }],
        destination: "/documents/new?type=:kind",
        permanent: false,
      },
      // Billing became two tabs (Commercial Simplification, section 5).
      // Old links, in WhatsApp messages and bookmarks, still land somewhere
      // that makes sense. Not permanent, so the routes can change again.
      // Shop links from the older Ascend, already shared on WhatsApp:
      // /shop/<name> is /s/<name> here (0230 keeps the names). The names left
      // out are this app's own pages under /shop: a new page there must be
      // added, or customers' links would swallow it.
      { source: "/shop/:slug((?!(?:settings|setup|storefront)$)[a-z0-9][a-z0-9-]*)", destination: "/s/:slug", permanent: true },
      { source: "/shop/:slug((?!(?:settings|setup|storefront)$)[a-z0-9][a-z0-9-]*)/checkout", destination: "/s/:slug", permanent: true },
      // Everything else the older Ascend had on ascendsme.africa.
      ...oldLinks,
      { source: "/billing/usage", destination: "/billing/payments", permanent: false },
      { source: "/billing/bundles", destination: "/explore", permanent: false },
      { source: "/billing/workflows", destination: "/automation", permanent: false },
    ];
  },
  // Links sent to one person: a document, an order, a booking, a report
  // shared with a partner. If one is ever posted in public, search engines
  // must still not list it.
  async headers() {
    return ["/d/:path*", "/o/:path*", "/bk/:path*", "/booked/:path*", "/partner/:path*", "/pay/:path*"].map((source) => ({
      source,
      headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
    }));
  },
  // A field partner's link (round 7, F2): /start?agent=AG-XXXXX remembers
  // who brought the merchant, then opens sign-up. The work is a route
  // handler under /api, so the authority check covers it.
  async rewrites() {
    return [{ source: "/start", destination: "/api/start" }];
  },
};

export default nextConfig;
