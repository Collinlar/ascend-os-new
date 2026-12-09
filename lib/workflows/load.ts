// Workflows (round 5, K5): what each of the business's workflows does,
// when it runs next, who receives it, what it can cost, who approved it and
// how to stop it, with its recent runs. Before 0157 there are none, and
// invoice reminders run as they always have.

import "server-only";

import { supabaseServer } from "@/lib/supabase";

export interface WorkflowRun {
  at: string;
  outcome: "done" | "held" | "failed";
  done: number;
  held: number;
  note: string | null;
}

export interface WorkflowView {
  id: string | null;
  templateKey: "invoice.reminders" | "booking.reminders" | "invoice.recurring_draft";
  status: "draft" | "active" | "paused" | "stopped" | "not_set_up";
  config: Record<string, unknown>;
  approvedConfig: Record<string, unknown> | null;
  /** The saved settings differ from the approved ones: waiting for approval. */
  awaitingApproval: boolean;
  approvedBy: string | null;
  approvedAt: string | null;
  nextRunAt: string | null;
  lastRunAt: string | null;
  runs: WorkflowRun[];
  /** Recurring drafts: the invoice it copies. */
  source: { id: string; number: string | null; customer: string | null; total: number } | null;
}

export interface WorkflowsData {
  ready: boolean;
  plus: boolean;
  /** Recurring invoice drafts: Ascend Automation (0182), or Documents Plus
   *  while it still includes them. */
  drafts: boolean;
  /** Ascend Automation from the price book, when it is sold (0184), and the
   *  slots it gives: workflows running at once, of the kinds that take one. */
  automation: { amount: number; days: number; slots: number } | null;
  /** Drafts kept from a Documents Plus held before 0185: no limit until it
   *  ends. Before 0185 any Documents Plus counts. */
  kept: boolean;
  invoiceReminders: WorkflowView;
  bookingReminders: WorkflowView;
  recurring: WorkflowView[];
  invoices: Array<{ id: string; number: string; customer: string; total: number }>;
}

const INVOICE_DEFAULT = { every_days: 7, max_reminders: 6, before_due_days: 0, quiet_after_hour: null };

/** The same settings, whatever order their keys are in. */
export function sameSettings(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  const ka = Object.keys(a as object), kb = Object.keys(b as object);
  return ka.length === kb.length && ka.every((k) => sameSettings((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

function empty(key: WorkflowView["templateKey"]): WorkflowView {
  return {
    id: null,
    templateKey: key,
    status: key === "invoice.reminders" ? "active" : "not_set_up",
    config: key === "invoice.reminders" ? INVOICE_DEFAULT : key === "booking.reminders" ? { hours_before: 24 } : { day_of_month: 1 },
    approvedConfig: key === "invoice.reminders" ? INVOICE_DEFAULT : null,
    awaitingApproval: false,
    approvedBy: null,
    approvedAt: null,
    nextRunAt: null,
    lastRunAt: null,
    runs: [],
    source: null,
  };
}

export async function loadWorkflows(businessId: string): Promise<WorkflowsData> {
  const db = supabaseServer();
  const [rows, plus, drafts, auto, keptRows, keptSet, invoices] = await Promise.all([
    db
      .from("workflow")
      .select("id, template_key, status, config, approved_config, approved_at, next_run_at, last_run_at, approver:approved_by(person:person_id(full_name))")
      .eq("business_id", businessId)
      .order("created_at"),
    db.rpc("has_documents_plus", { p_business: businessId }),
    // Before 0182 runs the function is missing; Documents Plus decides then.
    db.rpc("has_recurring_drafts", { p_business: businessId }),
    db.from("price_book_entry").select("amount, duration_days, capacity, offer_mode").eq("sku", "automation_30d").eq("country_code", "GH").eq("active", true).maybeSingle(),
    db.from("entitlement").select("expires_at, grace_until").eq("business_id", businessId).eq("product_set_key", "documents_plus_drafts").in("status", ["active", "grace"]),
    db.from("product_set").select("key").eq("key", "documents_plus_drafts").maybeSingle(),
    db
      .from("document")
      .select("id, number, total, customer:customer_id(display_name)")
      .eq("business_id", businessId)
      .eq("type", "invoice")
      .not("number", "is", null)
      .not("customer_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(30),
  ]);
  const ready = !rows.error;
  const list = ((rows.data ?? []) as Array<Record<string, unknown>>);
  const ids = list.map((r) => r.id as string);
  const runs = ids.length
    ? ((await db.from("workflow_run").select("workflow_id, ran_at, outcome, done, held, note").in("workflow_id", ids).order("ran_at", { ascending: false }).limit(200)).data ?? [])
    : [];
  const sourceIds = list.map((r) => (r.config as Record<string, unknown>)?.source_document_id).filter(Boolean) as string[];
  const sources = sourceIds.length
    ? ((await db.from("document").select("id, number, total, customer:customer_id(display_name)").in("id", sourceIds)).data ?? [])
    : [];

  const view = (r: Record<string, unknown>): WorkflowView => {
    const config = (r.config as Record<string, unknown>) ?? {};
    const src = (sources as Array<Record<string, unknown>>).find((s) => s.id === config.source_document_id);
    const approver = r.approver as { person: { full_name: string } | null } | null;
    return {
      id: r.id as string,
      templateKey: r.template_key as WorkflowView["templateKey"],
      status: r.status as WorkflowView["status"],
      config,
      approvedConfig: (r.approved_config as Record<string, unknown>) ?? null,
      awaitingApproval: r.approved_config === null || !sameSettings(r.approved_config, config),
      approvedBy: approver?.person?.full_name ?? (r.approved_at ? "Ascend's standard timing" : null),
      approvedAt: (r.approved_at as string) ?? null,
      nextRunAt: (r.next_run_at as string) ?? null,
      lastRunAt: (r.last_run_at as string) ?? null,
      runs: (runs as Array<Record<string, unknown>>)
        .filter((x) => x.workflow_id === r.id)
        .slice(0, 8)
        .map((x) => ({ at: x.ran_at as string, outcome: x.outcome as WorkflowRun["outcome"], done: Number(x.done), held: Number(x.held), note: (x.note as string) ?? null })),
      source: src
        ? { id: src.id as string, number: (src.number as string) ?? null, customer: (src.customer as { display_name: string } | null)?.display_name ?? null, total: Number(src.total) }
        : null,
    };
  };

  const views = list.map(view);
  return {
    ready,
    plus: plus.data === true,
    drafts: drafts.error ? plus.data === true : drafts.data === true,
    kept: keptSet.data
      ? ((keptRows.data ?? []) as Array<{ expires_at: string | null; grace_until: string | null }>).some(
          (k) => !k.expires_at || k.expires_at > new Date().toISOString() || (k.grace_until !== null && k.grace_until > new Date().toISOString()),
        )
      : plus.data === true,
    automation:
      auto.data && (auto.data as { offer_mode: string }).offer_mode === "buy"
        ? {
            amount: Number((auto.data as { amount: number }).amount),
            days: Number((auto.data as { duration_days: number | null }).duration_days ?? 30),
            slots: Number(((auto.data as { capacity: { workflows?: number } | null }).capacity ?? {}).workflows ?? 3),
          }
        : null,
    invoiceReminders: views.find((v) => v.templateKey === "invoice.reminders") ?? empty("invoice.reminders"),
    bookingReminders: views.find((v) => v.templateKey === "booking.reminders") ?? empty("booking.reminders"),
    recurring: views.filter((v) => v.templateKey === "invoice.recurring_draft" && v.status !== "stopped"),
    invoices: ((invoices.data ?? []) as Array<Record<string, unknown>>).map((d) => ({
      id: d.id as string,
      number: d.number as string,
      customer: (d.customer as { display_name: string } | null)?.display_name ?? "A customer",
      total: Number(d.total),
    })),
  };
}
