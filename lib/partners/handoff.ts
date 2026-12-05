// Handing a business to Merchant Success when its 30-day window ends (round
// 7, F6). The partner who brought it stays its originator forever (0165);
// only the handoff time is set, which the attribution record allows. The
// relay runs this every tick; the Control Center can run it too.

import "server-only";

import { supabaseServer } from "@/lib/supabase";

export async function handOffEnded(limit = 100): Promise<{ handedOff: number }> {
  const db = supabaseServer();
  const { data, error } = await db
    .from("business_attribution")
    .select("business_id, partner:partner_id(agent_code)")
    .is("handed_off_at", null)
    .lt("window_ends_at", new Date().toISOString())
    .order("window_ends_at")
    .limit(limit);
  if (error || !data?.length) return { handedOff: 0 };
  const rows = data as unknown as Array<{ business_id: string; partner: { agent_code: string } | null }>;
  const ids = rows.map((r) => r.business_id);
  const { data: managers } = await db.from("account_manager").select("business_id, name").in("business_id", ids);
  const manager = new Map(((managers ?? []) as Array<{ business_id: string; name: string }>).map((m) => [m.business_id, m.name]));
  let handedOff = 0;
  for (const r of rows) {
    // Only rows still not handed off, so two ticks never both record it.
    const { data: done } = await db
      .from("business_attribution")
      .update({ handed_off_at: new Date().toISOString() })
      .eq("business_id", r.business_id)
      .is("handed_off_at", null)
      .select("business_id");
    if (!done?.length) continue;
    handedOff += 1;
    await db.from("audit_log").insert({
      business_id: r.business_id,
      action: "business.handed_off",
      entity_type: "business_attribution",
      entity_id: r.business_id,
      detail: { agent_code: r.partner?.agent_code ?? null, account_manager: manager.get(r.business_id) ?? null },
    });
  }
  return { handedOff };
}
