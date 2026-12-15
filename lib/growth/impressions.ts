// Sponsored impressions: one discover_event per promoted result a customer
// was actually shown (Growth spec v1.0, 10.2 "Impression").
//
// Until 15 Dec 2026 only GET /api/discover wrote these, and nothing in
// Ascend calls it: the Discover page reads discover_search straight from
// the database. So no impression was ever recorded on live, and every
// campaign showed zero reach however often it was seen. The page and the
// API now both record through here.
//
// Being shown is free (campaigns are charged per click, 0147), so this
// moves no money. A failure to record never stops the page from showing.

import "server-only";

import { supabaseServer } from "@/lib/supabase";

interface Shown {
  listing_id: string;
  campaign_id: string | null;
  promoted: boolean;
}

export async function recordImpressions(rows: Shown[]): Promise<void> {
  const promoted = rows.filter((r) => r.promoted && r.campaign_id);
  if (promoted.length === 0) return;
  try {
    await supabaseServer()
      .from("discover_event")
      .insert(
        promoted.map((r) => ({
          listing_id: r.listing_id,
          campaign_id: r.campaign_id,
          interaction: "impression",
          was_promoted: true,
        }))
      );
  } catch {
    // Reporting is second to the customer seeing the page.
  }
}
