// A stopped till sending the sales it made before the owner stopped it.
//
// Stopping a till used to throw away whatever it had not sent yet: a till
// that sold all morning offline and was stopped at noon held real sales,
// with real cash in its drawer, that could never reach the books. Every
// other till route still refuses a stopped till (that is how it learns it
// was stopped); this one alone lets it hand over sales and the shifts they
// belong to, made between being set up and being stopped
// (lib/pos/apply-sync, refusedAfterStop). Anything later is refused for
// good and stays on the device, marked not sent.
//
// Only a till the owner stopped (revoked), not one retired because its
// device became another till, and only for as long as a till could have
// gone on selling offline anyway: the 14 day lease after the stop.
//
// Device-authenticated with the stopped till's own token, looked up here
// because authenticate_device answers null for any stopped till.

import { NextRequest, NextResponse } from "next/server";
import { hashToken, LEASE_DAYS, type DeviceContext } from "@/lib/pos/device-auth";
import { applySyncItems, type SyncItem } from "@/lib/pos/apply-sync";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { recountClosedShift } from "@/lib/pos/shift-left-open";

const NO_STORE = { "Cache-Control": "no-store" };
const DAY_MS = 24 * 60 * 60 * 1000;

function refused(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

async function handlePOST(request: NextRequest) {
  const header = request.headers.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return refused("This till is not set up.", 401);

  const db = supabaseServer();
  const { data: row, error } = await db
    .from("device_registration")
    .select("id, business_id, location_id, mode, label, device_number, status, revoked_at, paired_at, offline_lease_expires_at")
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  if (error) return refused("We could not reach the office just now. Tap again in a moment.", 500);
  if (!row) return refused("This till is not set up.", 401);

  // A till still working sends through the ordinary route.
  if (row.status !== "revoked") {
    return refused(
      row.status === "retired"
        ? "This till was set aside for another device. Its sales cannot be sent now."
        : "This till is still working. Its sales send on their own.",
      409
    );
  }
  if (!row.revoked_at) return refused("This till was stopped, but the office has no time for it.", 409);
  if (Date.now() > Date.parse(row.revoked_at) + LEASE_DAYS * DAY_MS) {
    return refused(`This till was stopped more than ${LEASE_DAYS} days ago. Its sales can no longer be sent.`, 410);
  }

  let batch: { items?: SyncItem[] };
  try {
    batch = await request.json();
  } catch {
    return refused("That did not go through. Tap again.", 400);
  }

  const device: DeviceContext = {
    deviceId: row.id,
    businessId: row.business_id,
    locationId: row.location_id,
    mode: row.mode,
    label: row.label ?? null,
    deviceNumber: row.device_number ?? null,
    leaseExpiresAt: row.offline_lease_expires_at,
  };
  const results = await applySyncItems(device, batch.items ?? [], {
    stoppedAt: row.revoked_at,
    pairedAt: row.paired_at ?? null,
  });

  // A sale that lands on a shift the owner already closed from Devices
  // changes what that drawer should have held (lib/pos/shift-left-open).
  const landed = new Set(results.filter((r) => r.status === "accepted").map((r) => r.clientRef));
  const shifts = new Set(
    (batch.items ?? [])
      .filter((i) => i.kind === "sale.completed" && landed.has(i.payload.clientRef) && i.payload.shiftClientRef)
      .map((i) => (i.payload as { shiftClientRef?: string }).shiftClientRef as string)
  );
  for (const ref of Array.from(shifts)) {
    await recountClosedShift(db, row.business_id, ref).catch(() => undefined);
  }

  // The owner sees on the audit trail that a stopped till still sent sales,
  // and how many it was refused.
  const accepted = results.filter((r) => r.status === "accepted").length;
  const turnedAway = results.filter((r) => r.status === "rejected_permanent").length;
  if (accepted > 0 || turnedAway > 0) {
    // A note about the sales, never a condition of keeping them.
    await db
      .from("audit_log")
      .insert({
        business_id: row.business_id,
        actor_membership_id: null,
        action: "device.sent_before_stop",
        entity_type: "device_registration",
        entity_id: row.id,
        detail: { accepted, refused: turnedAway, stopped_at: row.revoked_at },
      })
      .then(undefined, () => undefined);
  }

  return NextResponse.json({ results, stoppedAt: row.revoked_at }, { headers: NO_STORE });
}

export const POST = withAuthority("pos/sync-before-stop", "POST", handlePOST);
