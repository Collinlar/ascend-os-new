// No two people on a team share a till PIN.
//
// The till signs in whoever's PIN matches first, so two people with the same
// four digits meant the second could never sign in as themselves and every
// sale they made carried the other person's name. The server never sees a
// PIN (0032), so it cannot compare digits. What it can do is hand out the
// salts, which are not secret, and have the browser setting a new PIN derive
// it once against each colleague's salt. The server compares those against
// the stored hashes. It never says whose PIN matched: that would tell a
// manager a colleague's digits.

import { supabaseServer } from "@/lib/supabase";

export interface PinProof {
  membershipId: string;
  hash: string;
}

export type ClashResult = "ok" | "clash" | "stale";

/** The salts of everyone in the business with a PIN, but one. */
export async function teamPinSalts(
  businessId: string,
  exceptMembershipId?: string | null
): Promise<Array<{ membershipId: string; salt: string; hash: string }>> {
  const { data, error } = await supabaseServer()
    .from("business_membership")
    .select("id, pin_salt, staff_pin_hash")
    .eq("business_id", businessId)
    .eq("status", "active")
    .not("staff_pin_hash", "is", null);
  if (error) throw new Error(`pin_salts_unavailable: ${error.message}`);
  return (data ?? [])
    .filter((m) => m.id !== exceptMembershipId && m.pin_salt)
    .map((m) => ({
      membershipId: m.id as string,
      salt: m.pin_salt as string,
      hash: m.staff_pin_hash as string,
    }));
}

/**
 * Whether a new PIN, proven against each colleague's salt, matches any of
 * theirs. "stale" when the proof does not cover everyone who has a PIN now
 * (someone was given one since the browser asked): ask again, then retry.
 */
export async function checkPinClash(
  businessId: string,
  exceptMembershipId: string | null,
  proof: PinProof[] | undefined
): Promise<ClashResult> {
  const team = await teamPinSalts(businessId, exceptMembershipId);
  const given = new Map((proof ?? []).map((p) => [p.membershipId, p.hash]));
  for (const member of team) {
    const hash = given.get(member.membershipId);
    if (hash === undefined) return "stale";
    if (hash === member.hash) return "clash";
  }
  return "ok";
}

export const PIN_CLASH_MESSAGE = "Someone on your team already uses that PIN. Pick a different one.";
export const PIN_STALE_MESSAGE = "Your team's PINs changed while you were typing. Tap save again.";
