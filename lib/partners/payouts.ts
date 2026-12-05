// Payouts and complaints (round 7, F5): read for the Control Center and the
// partner area. Payouts carry the MoMo number only for admins.

import "server-only";

import { supabaseServer } from "@/lib/supabase";

export interface Payout {
  id: string;
  reference: string;
  partnerId: string;
  amount: number;
  entries: number;
  payTo: string;
  status: "prepared" | "approved" | "paid" | "cancelled";
  preparedBy: string;
  preparedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
  paidAt: string | null;
  momoReference: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
}

export interface Complaint {
  id: string;
  partnerId: string;
  category: string;
  serious: boolean;
  detail: string;
  businessName: string | null;
  fromAccount: boolean;
  reporterPhone: string | null;
  pausedPartner: boolean;
  status: "open" | "upheld" | "not_upheld";
  outcomeNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

/** Payouts, newest first; null before 0168. */
export async function loadPayouts(partnerIds?: string[], limit = 200): Promise<Payout[] | null> {
  const db = supabaseServer();
  let q = db
    .from("commission_payout")
    .select("id, reference, partner_id, amount, entries, pay_to, status, prepared_by, prepared_at, approved_by, approved_at, paid_at, momo_reference, cancelled_at, cancel_reason")
    .order("prepared_at", { ascending: false })
    .limit(limit);
  if (partnerIds) q = q.in("partner_id", partnerIds.length ? partnerIds : ["00000000-0000-0000-0000-000000000000"]);
  const { data, error } = await q;
  if (error) return null;
  return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
    id: r.id as string,
    reference: r.reference as string,
    partnerId: r.partner_id as string,
    amount: Number(r.amount),
    entries: r.entries as number,
    payTo: r.pay_to as string,
    status: r.status as Payout["status"],
    preparedBy: r.prepared_by as string,
    preparedAt: r.prepared_at as string,
    approvedBy: (r.approved_by as string | null) ?? null,
    approvedAt: (r.approved_at as string | null) ?? null,
    paidAt: (r.paid_at as string | null) ?? null,
    momoReference: (r.momo_reference as string | null) ?? null,
    cancelledAt: (r.cancelled_at as string | null) ?? null,
    cancelReason: (r.cancel_reason as string | null) ?? null,
  }));
}

/** What a payout would take for each partner right now (only those above nothing). */
export async function payableNow(partnerIds: string[]): Promise<Map<string, { amount: number; entries: number }>> {
  const db = supabaseServer();
  const out = new Map<string, { amount: number; entries: number }>();
  await Promise.all(
    partnerIds.map(async (id) => {
      const { data, error } = await db.rpc("commission_payable_entries", { p_partner: id });
      if (error || !Array.isArray(data) || data.length === 0) return;
      const amount = Math.round((data as Array<{ amount: number | string }>).reduce((s, e) => s + Number(e.amount), 0) * 100) / 100;
      if (amount > 0) out.set(id, { amount, entries: data.length });
    })
  );
  return out;
}

/** Complaints, open and serious first; null before 0168. */
export async function loadComplaints(limit = 300): Promise<Complaint[] | null> {
  const db = supabaseServer();
  const { data, error } = await db
    .from("partner_complaint")
    .select("id, partner_id, category, serious, detail, reporter_person_id, reporter_phone_e164, paused_partner, status, outcome_note, decided_at, created_at, business:business_id(name)")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return null;
  const rows = ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
    id: r.id as string,
    partnerId: r.partner_id as string,
    category: r.category as string,
    serious: !!r.serious,
    detail: r.detail as string,
    businessName: (r.business as { name: string } | null)?.name ?? null,
    fromAccount: !!r.reporter_person_id,
    reporterPhone: (r.reporter_phone_e164 as string | null) ?? null,
    pausedPartner: !!r.paused_partner,
    status: r.status as Complaint["status"],
    outcomeNote: (r.outcome_note as string | null) ?? null,
    decidedAt: (r.decided_at as string | null) ?? null,
    createdAt: r.created_at as string,
  }));
  const rank = (c: Complaint) => (c.status === "open" ? (c.serious ? 0 : 1) : 2);
  return rows.sort((a, b) => rank(a) - rank(b));
}
