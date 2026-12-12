import { notFound } from "next/navigation";
import { openShop } from "@/lib/shop/openShop";
import { movedShopSlug } from "@/lib/shop/appearance";
import { supabaseServer } from "@/lib/supabase";

// A layout runs before its own segment's loading screen streams, so a link
// to a shop that does not exist answers 404 here, not 200 with a "could not
// be found" page that search engines and WhatsApp previews treat as real.
export default async function ShopLayout({ children, params }: { children: React.ReactNode; params: { slug: string } }) {
  // An old address is let through: each page sends it on to the new one,
  // keeping its own path (0209).
  if (!(await openShop(params.slug)) && !(await movedShopSlug(supabaseServer(), params.slug).catch(() => null))) notFound();
  return children;
}
