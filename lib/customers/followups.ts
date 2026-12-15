import "server-only";

import { supabaseServer } from "@/lib/supabase";

// Follow-ups (Customers spec v1.0, 8): ordinary tasks from the Work Core
// that point at a customer (source_entity_type 'customer', 0210). Office's
// Work board shows the very same rows, so finishing one in either place
// finishes it in both.

export type Outcome = "reached" | "no_response" | "next_step_agreed" | "resolved" | "not_needed";

export const OUTCOME_LABEL: Record<Outcome, string> = {
  reached: "Spoke to them",
  no_response: "No answer yet",
  next_step_agreed: "Agreed a next step",
  resolved: "Sorted out",
  not_needed: "No longer needed",
};

export interface FollowUp {
  id: string;
  title: string;
  detail: string | null;
  status: "open" | "in_progress" | "blocked" | "done" | "cancelled";
  dueAt: string | null;
  customerId: string;
  customerName: string;
  assigneeId: string | null;
  assigneeName: string | null;
  outcome: Outcome | null;
  outcomeNote: string | null;
  doneAt: string | null;
  createdAt: string;
  createdBy: string | null;
  /** For the stale-change check when moving its day. */
  updatedAt: string;
}

export interface FollowUpLoad {
  /** False until 0210 has run. */
  available: boolean;
  items: FollowUp[];
}

const COLS =
  "id, title, detail, status, due_at, source_entity_id, assigned_membership_id, outcome, outcome_note, created_at, updated_at, created_by, assignee:assigned_membership_id(person:person_id(full_name))";

/** Open follow-ups and those finished in the last 30 days. For one customer
 *  when customerId is given; only the viewer's own and unassigned ones when
 *  mine is set (staff always see only those, 14). */
export async function loadFollowups(
  businessId: string,
  opts: { customerId?: string; onlyFor?: string | null } = {}
): Promise<FollowUpLoad> {
  const db = supabaseServer();
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const base = () => {
    let q = db.from("task").select(COLS).eq("business_id", businessId).eq("source_entity_type", "customer");
    if (opts.customerId) q = q.eq("source_entity_id", opts.customerId);
    if (opts.onlyFor) q = q.or(`assigned_membership_id.eq.${opts.onlyFor},assigned_membership_id.is.null`);
    return q;
  };
  const [open, done] = await Promise.all([
    base().in("status", ["open", "in_progress", "blocked"]).order("due_at", { ascending: true, nullsFirst: false }).limit(300),
    base().eq("status", "done").gte("updated_at", since).order("updated_at", { ascending: false }).limit(100),
  ]);
  if (open.error || done.error) {
    const msg = open.error?.message ?? done.error?.message ?? "";
    if (/outcome/.test(msg)) return { available: false, items: [] };
    throw new Error(msg);
  }
  const rows = [...(open.data ?? []), ...(done.data ?? [])] as Array<Record<string, unknown>>;
  const ids = Array.from(new Set(rows.map((r) => r.source_entity_id as string)));
  const names = new Map<string, string>();
  if (ids.length) {
    const { data } = await db.from("customer").select("id, display_name").eq("business_id", businessId).in("id", ids);
    for (const c of data ?? []) names.set(c.id as string, c.display_name as string);
  }
  return {
    available: true,
    items: rows
      .filter((r) => names.has(r.source_entity_id as string))
      .map((r) => ({
        id: r.id as string,
        title: r.title as string,
        detail: (r.detail as string | null) ?? null,
        status: r.status as FollowUp["status"],
        dueAt: (r.due_at as string | null) ?? null,
        customerId: r.source_entity_id as string,
        customerName: names.get(r.source_entity_id as string) ?? "A customer",
        assigneeId: (r.assigned_membership_id as string | null) ?? null,
        assigneeName: (r.assignee as { person: { full_name: string | null } | null } | null)?.person?.full_name ?? null,
        outcome: (r.outcome as Outcome | null) ?? null,
        outcomeNote: (r.outcome_note as string | null) ?? null,
        doneAt: r.status === "done" ? (r.updated_at as string) : null,
        createdAt: r.created_at as string,
        createdBy: (r.created_by as string | null) ?? null,
        updatedAt: r.updated_at as string,
      })),
  };
}

/** The team, for giving a follow-up to someone (owners and managers). */
export async function loadTeam(businessId: string): Promise<Array<{ id: string; name: string }>> {
  const { data } = await supabaseServer()
    .from("business_membership")
    .select("id, person:person_id(full_name)")
    .eq("business_id", businessId)
    .eq("status", "active")
    .limit(200);
  return (data ?? [])
    .map((m) => ({ id: m.id as string, name: (m.person as unknown as { full_name: string | null } | null)?.full_name ?? "A team member" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
