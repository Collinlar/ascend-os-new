import type { MetadataRoute } from "next";
import { originFromRequest } from "@/lib/origin";
import { shopPublicOrigin } from "@/lib/shop/public-url";
import { supabaseServer } from "@/lib/supabase";

// The public pages, and every business that chose to appear on Discover. A
// Shop its owner kept off Discover is not advertised here either.

export const dynamic = "force-dynamic";

const PAGE = 1000;

async function listed(): Promise<string[]> {
  const db = supabaseServer();
  const paths = new Set<string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from("discover_supply").select("shop_slug, kind").order("listing_id").range(from, from + PAGE - 1);
    // Better to fail than to tell Google that the businesses are gone.
    if (error) throw new Error("Sitemap: Discover could not be read");
    for (const r of data ?? []) paths.add(`${r.kind === "services" ? "/b/" : "/s/"}${encodeURIComponent(r.shop_slug as string)}`);
    if ((data ?? []).length < PAGE) return Array.from(paths).sort();
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = originFromRequest();
  const shops = shopPublicOrigin();
  return [
    { url: `${origin}/`, priority: 1 },
    { url: `${origin}/discover`, changeFrequency: "daily", priority: 0.8 },
    ...(await listed()).map((path) => ({ url: `${shops}${path}` })),
  ];
}
