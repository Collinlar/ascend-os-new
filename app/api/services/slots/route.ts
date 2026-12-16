import { fitsWindow, hoursFields } from "@/lib/services/public-hours";
import { businessStatus } from "@/lib/authority/business-status";
// Free slots for a service on a date. Public: a customer choosing a time
// has no account (SRV-005). Returns only future, unbooked slots.

import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase";
import { effectiveAccess } from "@/lib/domains/entitlements";
import { withAuthority } from "@/lib/authority/with-authority";

export const dynamic = "force-dynamic";

interface Slot {
  slot_start: string;
  slot_end: string;
}

async function handleGET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const itemId = params.get("itemId");
  const membershipId = params.get("membershipId");
  const date = params.get("date");

  if (!itemId || !membershipId || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Pick a service and a day." }, { status: 422 });
  }

  const db = supabaseServer();

  // The item names the business, and the business has to be taking
  // bookings at all. Slot times leak a provider's working day, so this is
  // gated like every other door into Services.
  const { data: item } = await db
    .from("catalogue_item")
    .select("business_id, service_attributes")
    .eq("id", itemId)
    .eq("kind", "service")
    .eq("active", true)
    .maybeSingle();

  if (!item || item.service_attributes?.archived || await businessStatus(item.business_id) !== "active") {
    return NextResponse.json({ error: "That service is not available." }, { status: 404 });
  }

  const access = await effectiveAccess(item.business_id as string).catch(() => null);
  if (!access?.capabilities.has("services.bookings")) {
    return NextResponse.json(
      { error: "This business is not taking bookings right now." },
      { status: 404 }
    );
  }

  const location = params.get("locationId") || null;
  const day = new Date(date + "T00:00:00Z");
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date)
    return NextResponse.json({ error: "Choose a valid day." }, { status: 422 });
  if (location) {
    const { data } = await db.from("location").select("id").eq("business_id", item.business_id)
      .eq("active", true).eq("id", location).maybeSingle();
    if (!data) return NextResponse.json({ error: "Choose an available location." }, { status: 422 });
  }
  const attrs = item.service_attributes ?? {};
  const { data: windows, error } = await db.from("staff_availability").select(hoursFields)
    .eq("business_id", item.business_id).eq("member.status", "active").eq("day_of_week", day.getUTCDay());
  if (error) return NextResponse.json({ error: "Could not load the schedule." }, { status: 502 });
  const providers = Array.from(new Set((windows ?? []).map(w => w.membership_id as string)))
    .filter(id => (membershipId === "any" || membershipId === id) &&
      (!attrs.provider_ids?.length || attrs.provider_ids.includes(id)));

  if (providers.length === 0) return NextResponse.json({ slots: [] });

  const results = await Promise.all(
    providers.map(async (id) => {
      const { data, error } = await db.rpc("available_slots", {
        p_item_id: itemId,
        p_membership_id: id,
        p_date: date,
      });
      return { id, slots: error ? [] : ((data ?? []) as Slot[]), failed: Boolean(error) };
    })
  );

  // One provider's calendar failing should not silently look like a fully
  // booked day, so a total failure is reported rather than returned empty.
  if (results.every((r) => r.failed)) {
    return NextResponse.json(
      { error: "We could not load the times just now. Tap again in a moment." },
      { status: 502 }
    );
  }

  const merged = new Map<string, { start: string; end: string; membershipIds: string[] }>();
  for (const result of results) {
    for (const slot of result.slots) {
      if (!windows?.some(w => w.membership_id === result.id && fitsWindow(w, location, slot.slot_start, attrs))) continue;
      const existing = merged.get(slot.slot_start);
      if (existing) {
        if (!existing.membershipIds.includes(result.id)) existing.membershipIds.push(result.id);
      }
      else
        merged.set(slot.slot_start, {
          start: slot.slot_start,
          end: slot.slot_end,
          membershipIds: [result.id],
        });
    }
  }

  return NextResponse.json({
    slots: Array.from(merged.values()).sort((a, b) => a.start.localeCompare(b.start)),
  });
}

export const GET = withAuthority("services/slots", "GET", handleGET);
