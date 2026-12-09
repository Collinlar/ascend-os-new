// A device becoming a till again.
//
// Each browser makes up one fingerprint the first time it is set up as a
// till and keeps it for good, and device_registration.device_fingerprint is
// unique. So the second pairing of the same phone (a swap to another till,
// "Set this device up as a new till" on a stopped till, a move to another
// place) was refused by the database, and the cashier saw "We could not set
// up this till just now" however often they tapped. Wiping the browser was
// the only way out, and that left the old till "active" on Devices forever.
//
// Now, once the pairing code has proved good, the till this browser was
// before lets go of the fingerprint, so the new till can have it. If that
// old till was still active it is retired: its token went when the device
// was cleared, so nothing can ever sell under it again. The fingerprint is
// a random id that never leaves the device and the server, so only the same
// browser can name it.

import { supabaseServer } from "@/lib/supabase";
import { hashPairingCode } from "@/lib/pos/device-auth";

type Db = ReturnType<typeof supabaseServer>;

/** Whether a pairing code would be accepted right now. */
export async function codeIsGood(db: Db, code: string): Promise<boolean> {
  const { data } = await db
    .from("device_pairing_code")
    .select("id, consumed_at, expires_at")
    .eq("code_hash", hashPairingCode(code))
    .maybeSingle();
  return Boolean(data && !data.consumed_at && Date.parse(data.expires_at) > Date.now());
}

/** Frees this browser's fingerprint from the till it was before, retiring that till if it was still active. */
export async function releaseFingerprint(db: Db, fingerprint: string | undefined): Promise<void> {
  if (!fingerprint) return;
  const { data: before } = await db
    .from("device_registration")
    .select("id, business_id, status, label, device_number")
    .eq("device_fingerprint", fingerprint)
    .maybeSingle();
  if (!before) return;

  const wasWorking = before.status === "active" || before.status === "registered";
  const now = new Date().toISOString();
  const { error } = await db
    .from("device_registration")
    .update(
      wasWorking
        ? { device_fingerprint: null, status: "retired", revoked_at: now, offline_lease_expires_at: now }
        : { device_fingerprint: null }
    )
    .eq("id", before.id);
  if (error) throw new Error(`fingerprint_not_released: ${error.message}`);

  if (wasWorking) {
    await db
      .from("audit_log")
      .insert({
        business_id: before.business_id,
        actor_membership_id: null,
        action: "device.retired",
        entity_type: "device_registration",
        entity_id: before.id,
        detail: { reason: "its device was set up as another till", label: before.label, device_number: before.device_number },
      })
      .then(undefined, () => undefined);
  }
}
