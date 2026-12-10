// The products a stock sheet picks from (Receive, Adjust, Transfer, Order),
// fetched when a sheet opens rather than built into every Inventory page:
// a shop with 5,000 products would otherwise carry them all on each visit.
// Owners and managers only, as the sheets are; average cost comes with it
// because the same people see it in Receive stock today.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { readAll, stockLevels } from "@/lib/domains/inventory";

export const dynamic = "force-dynamic";

async function handleGET(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  }
  const businessId = request.nextUrl.searchParams.get("businessId") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(businessId)) {
    return NextResponse.json({ error: "Open Inventory again and pick the sheet once more." }, { status: 422 });
  }
  const db = supabaseServer();
  const { data: membership } = await db
    .from("business_membership")
    .select("id, role:role_id(key)")
    .eq("business_id", businessId)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  const role = (membership?.role as { key?: string } | null)?.key ?? "";
  if (!membership || !["owner", "manager", "setup_operator"].includes(role)) {
    return NextResponse.json({ error: "Your role does not allow this." }, { status: 403 });
  }

  try {
    const [levels, costs, dated] = await Promise.all([
      stockLevels(businessId),
      readAll<{ id: string; average_cost: number | string }>((a, b) =>
        db.from("catalogue_item").select("id, average_cost").eq("business_id", businessId).not("average_cost", "is", null).order("id").range(a, b)
      ),
      readAll<{ id: string }>((a, b) => db.from("catalogue_item").select("id").eq("business_id", businessId).eq("tracks_expiry", true).order("id").range(a, b)),
    ]);
    const cost = new Map(costs.data.map((r) => [r.id, Number(r.average_cost)]));
    const expiring = new Set(dated.error ? [] : dated.data.map((r) => r.id));
    const items = levels.lines
      .filter((l) => l.tracked || l.kind !== "service")
      .map((l) => ({
        id: l.itemId,
        name: l.name,
        averageCost: cost.get(l.itemId) ?? null,
        tracksExpiry: expiring.has(l.itemId),
        onHand: Object.fromEntries(levels.places.map((p, i) => [p.id, l.at[i]?.onHand ?? 0])),
      }));
    return NextResponse.json({ items }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "We could not fetch your products just now. Close the sheet and open it again." }, { status: 503 });
  }
}

export const GET = withAuthority("inventory/items", "GET", handleGET);
