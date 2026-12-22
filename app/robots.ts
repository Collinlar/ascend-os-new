import type { MetadataRoute } from "next";
import { originFromRequest } from "@/lib/origin";

// What search engines may read. Pages that need a sign-in are left out to
// save their time, not to protect anything: the pages guard themselves.
// Customer links (/d, /bk, /pay) are not listed here, because a page that is
// blocked can still be indexed by its address; they say noindex themselves.

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const origin = originFromRequest();
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/admin", "/dashboard", "/billing"] },
    ...(origin ? { sitemap: `${origin}/sitemap.xml` } : {}),
  };
}
