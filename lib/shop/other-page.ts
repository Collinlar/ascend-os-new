import "server-only";

// A business can have a Shop, a booking page, or both. A link to the one it
// does not have opens the one it does, so an address shared from the older
// Ascend, where every business had both, still reaches the business.

import type { SupabaseClient } from "@supabase/supabase-js";
import { effectiveAccess } from "@/lib/domains/entitlements";
import { businessStatus } from "@/lib/authority/business-status";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The page to open instead of the one asked for, or null. Never answers
 *  with a page that would send the visitor back here: each side is offered
 *  only when the business lacks the other. */
export async function otherPublicPage(db: SupabaseClient, slug: string, asked: "shop" | "bookings"): Promise<string | null> {
  try {
    const { data } = await db.from("business").select("id").eq("shop_slug", slug).maybeSingle();
    if (!data || (await businessStatus(data.id as string)) !== "active") return null;
    const { capabilities } = await effectiveAccess(data.id as string);
    const shop = capabilities.has("shop.storefront");
    const bookings = capabilities.has("services.bookings");
    if (asked === "shop" && !shop && bookings) return `/b/${slug}`;
    if (asked === "bookings" && !bookings && shop) return `/s/${slug}`;
    return null;
  } catch {
    return null;
  }
}

/** The older Ascend also shared booking links by business id (/b/<id>).
 *  The address of the business that moved here, or null (0230, 0232). */
export async function slugForOldBusiness(db: SupabaseClient, id: string): Promise<string | null> {
  if (!UUID.test(id)) return null;
  for (const table of ["old_platform_import", "old_platform_addition"]) {
    const { data } = await db.from(table).select("business_id").eq("old_business_id", id.toLowerCase()).eq("status", "saved").limit(1).maybeSingle();
    if (!data) continue;
    const { data: b } = await db.from("business").select("shop_slug").eq("id", data.business_id as string).maybeSingle();
    return (b?.shop_slug as string | null) ?? null;
  }
  return null;
}
