// Which partner brought a business (round 7, F2). Recorded once by
// attribute_business (0165): from the partner's sign-up link when the
// business is created, or by the owner in its first 14 days.

import "server-only";

import { supabaseServer } from "@/lib/supabase";

export const AGENT_COOKIE = "ascend_agent";

export type CreditResult =
  | { ok: true; agentCode: string; displayName: string }
  | { ok: false; why: "already" | "too_late" | "not_found" | "not_active" | "member" | "denied" | "not_ready" | "failed" };

export async function creditPartner(businessId: string, membershipId: string, agentCode: string, via: "signup_link" | "owner_entered"): Promise<CreditResult> {
  const { data, error } = await supabaseServer().rpc("attribute_business", {
    p: { business_id: businessId, actor_membership_id: membershipId, agent_code: agentCode, via },
  });
  if (error) {
    const m = error.message;
    if (/already_credited/.test(m)) return { ok: false, why: "already" };
    if (/too_late_to_credit/.test(m)) return { ok: false, why: "too_late" };
    if (/agent_not_found/.test(m)) return { ok: false, why: "not_found" };
    if (/agent_not_active/.test(m)) return { ok: false, why: "not_active" };
    if (/agent_is_a_member/.test(m)) return { ok: false, why: "member" };
    if (/permission_denied/.test(m)) return { ok: false, why: "denied" };
    if (/function .* does not exist|Could not find the function/.test(m)) return { ok: false, why: "not_ready" };
    return { ok: false, why: "failed" };
  }
  const d = data as { agent_code: string; display_name: string };
  return { ok: true, agentCode: d.agent_code, displayName: d.display_name };
}

export interface Credit {
  agentCode: string;
  displayName: string;
  recordedAt: string;
  windowEndsAt: string;
}

/** Who a business is credited to, if anyone. Null before 0165 or when
 *  nobody is credited. */
export async function creditFor(businessId: string): Promise<Credit | null> {
  const { data, error } = await supabaseServer()
    .from("business_attribution")
    .select("recorded_at, window_ends_at, partner:partner_id(agent_code, display_name)")
    .eq("business_id", businessId)
    .maybeSingle();
  if (error || !data) return null;
  const p = (data as unknown as { partner: { agent_code: string; display_name: string } | null }).partner;
  if (!p) return null;
  return { agentCode: p.agent_code, displayName: p.display_name, recordedAt: data.recorded_at as string, windowEndsAt: data.window_ends_at as string };
}
