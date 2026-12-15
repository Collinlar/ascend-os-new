import "server-only";

import { supabaseServer } from "@/lib/supabase";

// What wave 2 adds to one booking's page (0212): the terms it was made
// under, the money decision after a cancellation or no-show, the payment
// plan and where each part stands, and refunds sent through the payment
// provider with their own state. Every read tolerates a database without
// 0212: the page then shows what it showed before.

export interface BookingTermsSnapshot {
  version: number;
  changeWindowHours: number;
  lateCancel: "return" | "keep" | "decide";
  noShow: "return" | "keep" | "decide";
  note: string | null;
  takenAt: string | null;
}

export interface PlanPart {
  id: string;
  kind: "deposit" | "instalment" | "balance" | "full";
  amountDue: number;
  paid: number;
  outstanding: number;
  dueDate: string | null;
  status: string;
}

export interface ProviderRefund {
  id: string;
  amount: number;
  status: "requested" | "pending" | "completed" | "failed";
  reason: string;
  at: string;
}

export interface BookingMoneyExtras {
  ready: boolean;
  updatedAt: string | null;
  terms: BookingTermsSnapshot | null;
  moneyDecision: "return" | "keep" | null;
  moneyNote: string | null;
  parts: PlanPart[];
  refunds: ProviderRefund[];
}

const rule = (v: unknown) => (v === "return" || v === "keep" ? v : "decide") as BookingTermsSnapshot["lateCancel"];

export async function loadBookingMoney(businessId: string, bookingId: string, paymentIds: string[]): Promise<BookingMoneyExtras> {
  const db = supabaseServer();
  const [row, tx, refunds] = await Promise.all([
    db
      .from("service_booking")
      .select("updated_at, policy_snapshot, money_decision, money_decision_note")
      .eq("id", bookingId)
      .eq("business_id", businessId)
      .maybeSingle(),
    db.from("commercial_transaction").select("id").eq("origin_type", "service_booking").eq("origin_id", bookingId).maybeSingle(),
    paymentIds.length
      ? db.from("refund_request").select("id, amount, status, reason, created_at").in("payment_id", paymentIds).order("created_at")
      : Promise.resolve({ data: [], error: null }),
  ]);

  const ready = !row.error;
  const r = (row.data ?? {}) as Record<string, unknown>;
  const snap = (r.policy_snapshot as Record<string, unknown> | null) ?? null;

  let parts: PlanPart[] = [];
  if (tx.data?.id) {
    const { data } = await db
      .from("obligation_balance")
      .select("obligation_id, kind, status, amount_due, amount_paid, outstanding")
      .eq("transaction_id", tx.data.id);
    const dues = await db.from("payment_obligation").select("id, due_date, created_at").eq("transaction_id", tx.data.id);
    const due = new Map(((dues.data ?? []) as Array<{ id: string; due_date: string | null; created_at: string }>).map((d) => [d.id, d]));
    parts = ((data ?? []) as Array<Record<string, unknown>>)
      .filter((o) => !["cancelled", "written_off"].includes(o.status as string))
      .map((o) => ({
        id: o.obligation_id as string,
        kind: o.kind as PlanPart["kind"],
        amountDue: Number(o.amount_due),
        paid: Number(o.amount_paid),
        outstanding: Number(o.outstanding),
        dueDate: due.get(o.obligation_id as string)?.due_date ?? null,
        status: o.status as string,
      }))
      .sort((a, b) => {
        const order = { deposit: 0, instalment: 1, full: 2, balance: 3 } as const;
        return order[a.kind] - order[b.kind] || (a.dueDate ?? "").localeCompare(b.dueDate ?? "");
      });
  }

  return {
    ready,
    updatedAt: (r.updated_at as string | null) ?? null,
    terms: snap
      ? {
          version: Number(snap.version ?? 0),
          changeWindowHours: Number(snap.change_window_hours ?? 24),
          lateCancel: rule(snap.late_cancel_deposit),
          noShow: rule(snap.no_show_deposit),
          note: (snap.terms_note as string | null) ?? null,
          takenAt: (snap.taken_at as string | null) ?? null,
        }
      : null,
    moneyDecision: (r.money_decision as "return" | "keep" | null) ?? null,
    moneyNote: (r.money_decision_note as string | null) ?? null,
    parts,
    refunds: ((refunds.data ?? []) as Array<Record<string, unknown>>).map((x) => ({
      id: x.id as string,
      amount: Number(x.amount),
      status: x.status as ProviderRefund["status"],
      reason: x.reason as string,
      at: x.created_at as string,
    })),
  };
}
