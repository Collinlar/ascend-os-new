// A till that belongs to a different business from the one signed in here.
//
// A till keeps its own registration on the device, apart from the web
// session, so it sells offline and a cashier never needs the owner's login.
// Signing out on the web therefore leaves the device the till it was. An
// owner who then signs in to (or creates) another business saw the old
// business's PIN screen and products with nothing to say so: their new PIN
// failed, the old business's PINs worked, and Devices told them "This
// device is connected" (investigated 17 December 2026).
//
// This finds that case and moves the device over the safe way: nothing
// left to send, no shift open, the old till retired on the server, then
// set up for the business signed in here exactly as "Sell from this phone"
// does.

import { waitingCounts, waitingTotal, type WaitingCounts } from "./outbox";
import {
  getDeviceContext,
  isRegistered,
  isStopped,
  leaveThisTill,
  pairThisPhone,
  pullCatalogue,
  type DeviceContext,
} from "./registration";

export interface SignedInBusiness {
  businessId: string;
  businessName: string | null;
  locationId: string;
}

export interface OtherBusiness {
  till: DeviceContext;
  signedIn: SignedInBusiness;
}

/**
 * The till and the business signed in on this browser, when they differ.
 * Null when this is not a till, the till was stopped, nobody who may set up
 * a till is signed in here, or they are the same business.
 */
export async function tillForOtherBusiness(): Promise<OtherBusiness | null> {
  if (!(await isRegistered()) || (await isStopped())) return null;
  const till = await getDeviceContext();
  if (!till) return null;
  try {
    const response = await fetch("/api/devices/this-phone", { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    const data = (await response.json()) as { canUse?: boolean; businessId?: string; businessName?: string | null; locationId?: string };
    if (!data.canUse || !data.businessId || !data.locationId) return null;
    if (data.businessId === till.businessId) return null;
    return { till, signedIn: { businessId: data.businessId, businessName: data.businessName ?? null, locationId: data.locationId } };
  } catch {
    // No network or no session: the till carries on as it is.
    return null;
  }
}

export type MoveResult =
  | { ok: true }
  | { ok: false; reason: "unsent"; waiting: WaitingCounts }
  | { ok: false; reason: "shift_open" | "no_network" }
  | { ok: false; reason: "pair_failed"; error: string };

/** Makes this device a till of the business signed in here. */
export async function moveTillTo(signedIn: SignedInBusiness, cashierMembershipId?: string): Promise<MoveResult> {
  // Sales the old till has not sent can only go under its own token.
  const waiting = await waitingCounts().catch(() => null);
  if (waiting && waitingTotal(waiting) > 0) return { ok: false, reason: "unsent", waiting };
  const left = await leaveThisTill(cashierMembershipId);
  if (!left.ok) return { ok: false, reason: left.reason };
  const paired = await pairThisPhone(signedIn.businessId, signedIn.locationId);
  if (!paired.ok) return { ok: false, reason: "pair_failed", error: paired.error };
  await pullCatalogue().catch(() => undefined);
  return { ok: true };
}

const KEEP_KEY = "ascend:keepTillFor";

/** "Keep it as it is", remembered for this browser tab only. */
export function keptAsIs(other: OtherBusiness): boolean {
  try {
    return sessionStorage.getItem(KEEP_KEY) === `${other.till.deviceId}:${other.signedIn.businessId}`;
  } catch {
    return false;
  }
}

export function keepAsIs(other: OtherBusiness): void {
  try {
    sessionStorage.setItem(KEEP_KEY, `${other.till.deviceId}:${other.signedIn.businessId}`);
  } catch {
    // Private mode: asked again next time, which is harmless.
  }
}
