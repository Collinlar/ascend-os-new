import "server-only";

// Checkout settings (Devices spec v1.0, 13): what every till offers. The one
// setting that exists today is whether services show at the till (0198). It
// used to sit on Devices, but it is a selling rule for the whole business,
// not a fact about any one device.

import { supabaseServer } from "@/lib/supabase";
import { kindLabel, tillShowsServices } from "@/lib/pos/till-services";

export interface TillServicesState {
  choice: boolean | null;
  shows: boolean;
  kind: string | null;
  archetype: string | null;
  services: number;
  canChange: boolean;
}

export async function loadTillServices(businessId: string, canChange: boolean): Promise<TillServicesState | null> {
  const db = supabaseServer();
  const [biz, svc] = await Promise.all([
    db.from("business").select("archetype, till_shows_services").eq("id", businessId).maybeSingle(),
    db
      .from("catalogue_item")
      .select("id", { count: "exact", head: true })
      .eq("business_id", businessId)
      .eq("kind", "service")
      .eq("active", true)
      .not("base_price", "is", null),
  ]);
  const row = biz.data as { archetype: string | null; till_shows_services: boolean | null } | null;
  if (biz.error || !row) return null;
  return {
    choice: row.till_shows_services,
    shows: tillShowsServices(row.till_shows_services, row.archetype),
    kind: kindLabel(row.archetype),
    archetype: row.archetype,
    services: svc.count ?? 0,
    canChange,
  };
}
