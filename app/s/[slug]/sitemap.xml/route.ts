import { loadShop } from "@/lib/shop/public-storefront";
import { shopUrlFor } from "@/lib/shop/public-url";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { slug: string } }) {
  const shop = await loadShop(params.slug);
  const home = shop && shopUrlFor(shop.slug);
  if (!shop || !home || (!shop.products.length && !shop.bookable)) return new Response(null, { status: 404 });

  const urls = [home, ...shop.products.map((p) => `${home}?product=${encodeURIComponent(p.id)}`)];
  const entries = urls.map((url) => {
    const escaped = url.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    return `<url><loc>${escaped}</loc></url>`;
  });
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.join("")}</urlset>`, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
