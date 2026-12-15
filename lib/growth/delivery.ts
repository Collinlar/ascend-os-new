// Whether Discover's figures can be trusted right now, and which live
// campaigns are not delivering (Growth, Promotions & Discover Experience
// spec v1.0, sections 9.1 and 15.3).
//
// Every view, click and order on Discover writes a discover_event. When
// nothing at all has been written anywhere for longer than the delivery
// check, a campaign's zero is not evidence of anything: either nobody is
// using Discover or events are not being recorded. Merchants then see
// "Reporting delayed" instead of "No impressions recorded yet", and
// Control Center sees the same warning above the campaigns it lists.

import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { DELIVERY_CHECK_HOURS } from "@/lib/growth/campaigns";

export interface Freshness {
  /** When Discover last recorded anything, for any business. */
  lastEventAt: string | null;
  /** True when that is older than the delivery check, or unknown. */
  stale: boolean;
}

export async function discoverFreshness(): Promise<Freshness> {
  // The newest row by its identity key: one indexed read, whatever the size.
  const { data, error } = await supabaseServer().from("discover_event").select("occurred_at").order("id", { ascending: false }).limit(1).maybeSingle();
  if (error) return { lastEventAt: null, stale: true };
  const at = (data?.occurred_at as string | undefined) ?? null;
  const stale = !at || Date.now() - new Date(at).getTime() > DELIVERY_CHECK_HOURS * 36e5;
  return { lastEventAt: at, stale };
}

export interface UndeliveredCampaign {
  id: string;
  businessId: string;
  businessName: string;
  what: string;
  startsAt: string;
  endsAt: string | null;
  budget: number;
  spent: number;
  city: string | null;
}

/**
 * Running, approved campaigns with a listing still on Discover that have
 * had at least the delivery check's time since they started and have
 * recorded no sponsored impression. For Control Center; never filtered to
 * one business.
 */
export async function undeliveredCampaigns(): Promise<UndeliveredCampaign[]> {
  const db = supabaseServer();
  const before = new Date(Date.now() - DELIVERY_CHECK_HOURS * 36e5).toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
  const { data, error } = await db
    .from("discover_campaign")
    .select("id, business_id, starts_at, ends_at, budget, spent, business:business_id(name), listing:listing_id(status, city, item:item_id(name))")
    .eq("status", "running")
    .eq("review_status", "approved")
    .lte("starts_at", before)
    // Past its last day a campaign is finished, whatever its status says:
    // nothing yet moves a running campaign to ended (seen 15 Dec 2026).
    .or(`ends_at.is.null,ends_at.gte.${today}`)
    .order("starts_at")
    .limit(200);
  if (error || !data) return [];
  const live = (data as Array<Record<string, unknown>>).filter((c) => (c.listing as { status: string } | null)?.status === "eligible");
  const counted = await Promise.all(
    live.map(async (c) => {
      const { count } = await db
        .from("discover_event")
        .select("id", { count: "exact", head: true })
        .eq("campaign_id", c.id as string)
        .eq("interaction", "impression")
        .eq("was_promoted", true);
      return { c, seen: count ?? 0 };
    })
  );
  return counted
    .filter((x) => x.seen === 0)
    .map(({ c }) => {
      const l = c.listing as { city: string | null; item: { name: string } | null } | null;
      return {
        id: c.id as string,
        businessId: c.business_id as string,
        businessName: (c.business as { name: string } | null)?.name ?? "A business",
        what: l?.item?.name ?? "The whole Shop",
        startsAt: c.starts_at as string,
        endsAt: (c.ends_at as string) ?? null,
        budget: Number(c.budget ?? 0),
        spent: Number(c.spent ?? 0),
        city: l?.city ?? null,
      };
    });
}
