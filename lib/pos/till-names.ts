// What a new till is called.
//
// Devices used to name a new till "Till" plus one more than the number of
// tills the whole business had ever set up, stopped ones included. So a
// second shop's first till was "Till 4", and a shop that replaced a broken
// phone went from "Till 1" to "Till 2" with only one till on the counter.
//
// The name is now numbered within the place: the lowest number no working
// till there, and no code still waiting to be typed in there, is using. A
// shop that replaces its only till gets "Till 1" again; a second shop starts
// at "Till 1" too. The owner can rename any of them.
//
// This is only the name. Receipts are numbered by the till's number for the
// whole business (device_registration.device_number, T01, T02...), which
// must stay unique across every place because receipt numbers are, and it
// is not touched here.

import { supabaseServer } from "@/lib/supabase";

type Db = ReturnType<typeof supabaseServer>;

const NUMBERED = /^till\s+(\d+)$/i;

export function lowestFree(names: Array<string | null | undefined>): string {
  const used = new Set<number>();
  for (const name of names) {
    const match = NUMBERED.exec(String(name ?? "").trim());
    if (match) used.add(Number(match[1]));
  }
  let n = 1;
  while (used.has(n)) n += 1;
  return `Till ${n}`;
}

export async function nextTillName(db: Db, businessId: string, locationId: string): Promise<string> {
  const { data: tills } = await db
    .from("device_registration")
    .select("label, status")
    .eq("business_id", businessId)
    .eq("location_id", locationId);
  const { data: codes } = await db
    .from("device_pairing_code")
    .select("label, consumed_at, expires_at")
    .eq("business_id", businessId)
    .eq("location_id", locationId);
  const now = Date.now();
  return lowestFree([
    ...(tills ?? []).filter((t) => t.status === "active" || t.status === "registered").map((t) => t.label as string),
    ...(codes ?? []).filter((c) => !c.consumed_at && Date.parse(c.expires_at as string) > now).map((c) => c.label as string),
  ]);
}
