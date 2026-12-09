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
      { source: "/billing/usage", destination: "/billing/payments", permanent: false },
      { source: "/billing/bundles", destination: "/explore", permanent: false },
      { source: "/billing/workflows", destination: "/automation", permanent: false },
    ];
  },
  // A field partner's link (round 7, F2): /start?agent=AG-XXXXX remembers
  // who brought the merchant, then opens sign-up. The work is a route
  // handler under /api, so the authority check covers it.
  async rewrites() {
    return [{ source: "/start", destination: "/api/start" }];
  },
};

export default nextConfig;
