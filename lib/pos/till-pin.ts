// Setting a till PIN from the browser. Shared by Devices (StaffPinManager)
// and the till itself, where an owner who has just made their phone a till
// gives themselves a PIN without leaving it.
//
// The PIN is turned into a hash here, in the browser, and only the hash
// leaves. Nobody at AscendSME can read a merchant's till PINs, including
// from a database backup.

import { derivePin } from "@/lib/pos/staff";

// Four identical digits, or four in a row either way, are the ones a cashier
// standing behind someone guesses first.
export function tooEasy(pin: string): boolean {
  return /^(\d)\1{3}$/.test(pin) || "0123456789".includes(pin) || "9876543210".includes(pin);
}

// The new PIN derived once against each colleague's salt, so the server can
// tell whether anyone already has it without ever seeing the digits
// (lib/team/pin-clash). Null when the team's salts did not load.
export async function proveAgainstTeam(
  businessId: string,
  pin: string,
  except?: string
): Promise<Array<{ membershipId: string; hash: string }> | null> {
  const query = new URLSearchParams({ businessId, ...(except ? { except } : {}) });
  const res = await fetch(`/api/staff/pin?${query}`, { cache: "no-store" });
  if (!res.ok) return null;
  const { salts } = (await res.json()) as { salts: Array<{ membershipId: string; salt: string }> };
  return Promise.all(
    salts.map(async ({ membershipId, salt }) => ({ membershipId, hash: await derivePin(pin, salt) }))
  );
}

export function randomSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Checks, hashes and saves one person's PIN. The same steps Devices takes. */
export async function saveTillPin(
  businessId: string,
  membershipId: string,
  pin: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^\d{4}$/.test(pin)) return { ok: false, error: "A till PIN is 4 digits." };
  if (tooEasy(pin)) return { ok: false, error: "Pick something harder to guess than that." };
  try {
    const clashProof = await proveAgainstTeam(businessId, pin, membershipId);
    if (!clashProof) {
      return { ok: false, error: "We could not check your team's PINs just now. Tap save again." };
    }
    const pinSalt = randomSalt();
    const pinHash = await derivePin(pin, pinSalt);
    const res = await fetch("/api/staff/pin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ businessId, membershipId, pinHash, pinSalt, clashProof }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.error ?? "We could not save that PIN. Tap again." };
    return { ok: true };
  } catch {
    return { ok: false, error: "We could not reach the network. Tap save again in a moment." };
  }
}
