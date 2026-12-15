import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { effectiveAccess } from "@/lib/domains/entitlements";

// Opening a Shop (Onboarding spec v1.0, 5.2; ONB-28, ONB-29).
//
// A Shop is open when customers can see at least one product on it: an
// active product, with a price, shown on the Shop. There is no stored
// "open" flag. It is worked out from those records, the way the setup
// checklist is, so the two can never disagree.
//
// The first product to go on a closed Shop is held back until the owner
// confirms, on a sheet that shows the link, what goes on it and how
// customers receive and pay. Every way of putting a product on the Shop
// asks this question first: Show on Shop from the Products list, the
// product's own page, and saving a product from photos.

/** True when this business has a Shop that customers cannot see yet. A
 *  business without the Shop has nothing to open; a failed check answers
 *  false, so it never blocks a save. */
export async function shopNeedsOpening(db: SupabaseClient, businessId: string): Promise<boolean> {
  try {
    const access = await effectiveAccess(businessId);
    if (!access.capabilities.has("shop.storefront")) return false;
    const { count, error } = await db
      .from("catalogue_item")
      .select("id, channel_listing!inner(channel, visible)", { count: "exact", head: true })
      .eq("business_id", businessId)
      .eq("active", true)
      .not("base_price", "is", null)
      .eq("channel_listing.channel", "shop")
      .eq("channel_listing.visible", true);
    if (error) return false;
    return (count ?? 0) === 0;
  } catch {
    return false;
  }
}

/** The answer a save gives when it held a product back. */
export const NEEDS_OPENING = "shop_not_open";
