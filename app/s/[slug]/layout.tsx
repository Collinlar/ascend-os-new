import { notFound, redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase";
import { otherPublicPage } from "@/lib/shop/other-page";
import { openShop } from "@/lib/shop/openShop";
import { sendOnIfMoved } from "@/lib/shop/appearance";

// A layout runs before its own segment's loading screen streams, so a link
// to a shop that does not exist answers 404 here, not 200 with a "could not
// be found" page that search engines and WhatsApp previews treat as real.
export default async function ShopLayout({ children, params }: { children: React.ReactNode; params: { slug: string } }) {
  if (!(await openShop(params.slug))) {
    // An address the business has since changed (0209). Sent on here, before
    // the loading screen streams, so it is a real 307 and a WhatsApp preview
    // of an old link shows the Shop. A layout cannot see the rest of the
    // path or the query, so it lands on the Shop's front page.
    await sendOnIfMoved(params.slug, "");
    // No Shop, but it takes bookings: open that instead.
    const bookings = await otherPublicPage(supabaseServer(), params.slug, "shop");
    if (bookings) redirect(bookings);
    notFound();
  }
  return children;
}
