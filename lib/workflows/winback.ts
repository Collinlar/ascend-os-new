// Customer Return (round 8, R7b): where a business is with it, from the
// records. No order yet: who it would reach, and the quote. Paid: the
// draft and its choices. Approved: what was sent, who came back, messages
// left, and stop. Before 0176 there is nothing to buy yet.

import "server-only";

import { supabaseServer } from "@/lib/supabase";

export interface WinBackConfig {
  inactive_days: 30 | 60 | 90;
  follow_up: boolean;
  offer: string;
}

export interface Audience {
  inactive: number;
  reachable: number;
}

export interface WinBackRun {
  at: string;
  outcome: "done" | "held" | "failed";
  done: number;
  held: number;
  note: string | null;
}

export interface WinBackData {
  ready: boolean;
  /** The price book entry, when it is on sale. */
  entry: { sku: string; amount: number; lines: Array<{ label: string; amount: number; detail?: string }>; terms: string[] } | null;
  /** Who each choice of days would reach now. */
  audience: Record<30 | 60 | 90, Audience>;
  workflow: {
    id: string;
    status: "draft" | "active" | "paused" | "stopped";
    config: WinBackConfig;
    approvedBy: string | null;
    approvedAt: string | null;
    endsAt: string | null;
    orderReference: string | null;
    orderPaidAt: string | null;
    paidWith: string | null;
  } | null;
  /** An order for it that waits for payment. */
  waiting: { reference: string } | null;
  messagesLeft: number;
  sent: { first: number; followUps: number; back: number };
  runs: WinBackRun[];
  templateApproved: boolean;
}

const DEFAULT: WinBackConfig = { inactive_days: 60, follow_up: true, offer: "" };

function asConfig(v: unknown): WinBackConfig {
  const c = (v ?? {}) as Record<string, unknown>;
  const d = Number(c.inactive_days);
  return {
    inactive_days: d === 30 || d === 90 ? d : 60,
    follow_up: c.follow_up !== false,
    offer: typeof c.offer === "string" ? c.offer : "",
  };
}

export async function loadWinBack(businessId: string): Promise<WinBackData> {
  const db = supabaseServer();
  const [entry, a30, a60, a90, wf, tpl] = await Promise.all([
    db.from("price_book_entry").select("id, sku, amount, quote_lines, terms").eq("sku", "customer_return_90d").eq("country_code", "GH").eq("active", true).maybeSingle(),
    db.rpc("win_back_customers", { p_business: businessId, p_days: 30 }),
    db.rpc("win_back_customers", { p_business: businessId, p_days: 60 }),
    db.rpc("win_back_customers", { p_business: businessId, p_days: 90 }),
    db
      .from("workflow")
      .select("id, status, config, approved_at, ends_at, ascend_order_id, approver:approved_by(person:person_id(full_name)), order:ascend_order_id(reference, recorded_at, paid_with)")
      .eq("business_id", businessId)
      .eq("template_key", "customer.win_back")
      .order("created_at", { ascending: false })
      .limit(1),
    db.from("message_template").select("approval_status").eq("key", "customer.win_back").maybeSingle(),
  ]);
  const ready = !entry.error && !a60.error;
  const count = (r: { data: unknown }): Audience => {
    const rows = (r.data ?? []) as Array<{ reachable: boolean }>;
    return { inactive: rows.length, reachable: rows.filter((x) => x.reachable).length };
  };
  const e = entry.data as { id: string; sku: string; amount: number; quote_lines: unknown; terms: string[] | null } | null;
  const w = ((wf.data ?? []) as Array<Record<string, unknown>>)[0] ?? null;

  let waiting: WinBackData["waiting"] = null;
  if (e && (!w || w.status === "stopped")) {
    const o = await db.from("ascend_order").select("reference").eq("business_id", businessId).eq("price_book_entry_id", e.id).eq("status", "waiting").order("requested_at", { ascending: false }).limit(1);
    const row = ((o.data ?? []) as Array<{ reference: string }>)[0];
    if (row) waiting = { reference: row.reference };
  }

  let sent = { first: 0, followUps: 0, back: 0 };
  let runs: WinBackRun[] = [];
  if (w) {
    const [acts, rr] = await Promise.all([
      db.from("workflow_action").select("action_key").eq("workflow_id", w.id as string).limit(5000),
      db.from("workflow_run").select("ran_at, outcome, done, held, note").eq("workflow_id", w.id as string).order("ran_at", { ascending: false }).limit(10),
    ]);
    const keys = ((acts.data ?? []) as Array<{ action_key: string }>).map((x) => x.action_key);
    sent = {
      first: keys.filter((k) => k.startsWith("first:")).length,
      followUps: keys.filter((k) => k.startsWith("follow:")).length,
      back: keys.filter((k) => k.startsWith("back:")).length,
    };
    runs = ((rr.data ?? []) as Array<Record<string, unknown>>).map((x) => ({
      at: x.ran_at as string,
      outcome: x.outcome as WinBackRun["outcome"],
      done: Number(x.done),
      held: Number(x.held),
      note: (x.note as string) ?? null,
    }));
  }
  const left = ready ? await db.rpc("units_left", { p_business: businessId, p_capability: "win_back_sends" }) : { data: 0 };
  const approver = w?.approver as { person: { full_name: string } | null } | null;
  const order = w?.order as { reference: string; recorded_at: string | null; paid_with: string | null } | null;

  return {
    ready,
    entry: e
      ? {
          sku: e.sku,
          amount: Number(e.amount),
          lines: Array.isArray(e.quote_lines) ? (e.quote_lines as Array<{ label: string; amount: number; detail?: string }>) : [],
          terms: e.terms ?? [],
        }
      : null,
    audience: { 30: count(a30), 60: count(a60), 90: count(a90) },
    workflow: w
      ? {
          id: w.id as string,
          status: w.status as "draft" | "active" | "paused" | "stopped",
          config: asConfig(w.config ?? DEFAULT),
          approvedBy: approver?.person?.full_name ?? null,
          approvedAt: (w.approved_at as string) ?? null,
          endsAt: (w.ends_at as string) ?? null,
          orderReference: order?.reference ?? null,
          orderPaidAt: order?.recorded_at ?? null,
          paidWith: order?.paid_with ?? null,
        }
      : null,
    waiting,
    messagesLeft: Number(left.data ?? 0),
    sent,
    runs,
    templateApproved: (tpl.data as { approval_status?: string } | null)?.approval_status === "approved",
  };
}
