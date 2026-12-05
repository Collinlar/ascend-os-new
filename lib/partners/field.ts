// The partner area (round 7, F2): a field partner's own view of the
// businesses credited to them and where each one is. Read for the signed-in
// person only; a partner sees business names and steps, never money or
// customers.

import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { queryAssignments } from "@/lib/billing/setup";

/** The setup a partner may do for a business they brought (round 7, F3). */
export interface FieldSetup {
  requestId: string;
  /** Their own ask or assignment, open or last; null if none. */
  mine: { id: string; state: string; endsAt: string | null; askedBy: "ascend" | "partner" } | null;
  /** Someone else is proposed or working (Ascend's team, or another partner). */
  someoneElse: boolean;
}

export interface FieldBusiness {
  businessId: string;
  name: string;
  recordedAt: string;
  windowEndsAt: string;
  handedOff: boolean;
  firstSale: boolean;
  setupPaid: boolean;
  setupAccepted: boolean;
  /** A paid setup being prepared, when there is one (null before 0166). */
  setup: FieldSetup | null;
}

export interface FieldView {
  partnerId: string;
  agentCode: string;
  displayName: string;
  territory: string;
  status: string;
  statusReason: string | null;
  businesses: FieldBusiness[] | null;
}

// Paid setups being prepared for these businesses, and who is on each.
async function setupsFor(ids: string[], personId: string): Promise<Map<string, FieldSetup>> {
  const out = new Map<string, FieldSetup>();
  if (ids.length === 0) return out;
  const db = supabaseServer();
  const { data: reqs } = await db.from("setup_request").select("id, business_id").in("business_id", ids).eq("status", "accepted").is("delivered_at", null).limit(500);
  const reqRows = (reqs ?? []) as Array<{ id: string; business_id: string }>;
  if (reqRows.length === 0) return out;
  const { data: quotes } = await db
    .from("ascend_quote")
    .select("setup_request_id, order:order_id(status, delivery_status)")
    .in("setup_request_id", reqRows.map((r) => r.id))
    .eq("status", "accepted")
    .limit(500);
  const preparing = new Set(
    ((quotes ?? []) as unknown as Array<{ setup_request_id: string; order: { status: string; delivery_status: string | null } | null }>)
      .filter((q) => q.order?.status === "paid" && q.order.delivery_status === "preparing")
      .map((q) => q.setup_request_id),
  );
  const open = reqRows.filter((r) => preparing.has(r.id));
  if (open.length === 0) return out;
  const assignments = await queryAssignments({ requestIds: open.map((r) => r.id) }, 500);
  if (assignments === null) return out;
  for (const r of open) {
    const list = assignments.filter((a) => a.requestId === r.id);
    const isOpen = (s: string) => s === "proposed" || s === "active";
    // Theirs: the signed-in person is the operator.
    const mineList = list.filter((a) => a.operatorPersonId === personId);
    const mine = mineList.find((a) => isOpen(a.state)) ?? mineList[0] ?? null;
    out.set(r.business_id, {
      requestId: r.id,
      mine: mine ? { id: mine.id, state: mine.state, endsAt: mine.endsAt, askedBy: mine.askedBy } : null,
      someoneElse: list.some((a) => a.operatorPersonId !== personId && isOpen(a.state)),
    });
  }
  return out;
}

export async function loadFieldView(personId: string): Promise<FieldView | null> {
  const db = supabaseServer();
  const { data: p, error } = await db.from("field_partner").select("id, agent_code, display_name, territory, status, status_reason").eq("person_id", personId).maybeSingle();
  if (error || !p) return null;
  const { data: rows, error: aErr } = await db
    .from("business_attribution")
    .select("business_id, recorded_at, window_ends_at, handed_off_at, business:business_id(name)")
    .eq("partner_id", p.id)
    .order("recorded_at", { ascending: false })
    .limit(200);
  let businesses: FieldBusiness[] | null = null;
  if (!aErr) {
    const ids = ((rows ?? []) as Array<{ business_id: string }>).map((r) => r.business_id);
    const [sales, orders, setups] = ids.length
      ? await Promise.all([
          db.from("sale").select("business_id").in("business_id", ids).eq("status", "completed").limit(5000),
          db.from("ascend_order").select("business_id, entry:price_book_entry_id(section)").in("business_id", ids).eq("status", "paid").limit(5000),
          db.from("setup_request").select("business_id, delivered_at").in("business_id", ids).not("delivered_at", "is", null).limit(5000),
        ])
      : [{ data: [] }, { data: [] }, { data: [] }];
    const sold = new Set(((sales.data ?? []) as Array<{ business_id: string }>).map((x) => x.business_id));
    const paid = new Set(
      ((orders.data ?? []) as unknown as Array<{ business_id: string; entry: { section: string } | null }>).filter((x) => x.entry?.section === "setup").map((x) => x.business_id),
    );
    const prepared = await setupsFor(ids, personId);
    const accepted = new Set(((setups.data ?? []) as Array<{ business_id: string }>).map((x) => x.business_id));
    businesses = ((rows ?? []) as unknown as Array<{ business_id: string; recorded_at: string; window_ends_at: string; handed_off_at: string | null; business: { name: string } | null }>).map((r) => ({
      businessId: r.business_id,
      name: r.business?.name ?? "A business",
      recordedAt: r.recorded_at,
      windowEndsAt: r.window_ends_at,
      handedOff: !!r.handed_off_at || new Date(r.window_ends_at).getTime() < Date.now(),
      firstSale: sold.has(r.business_id),
      setupPaid: paid.has(r.business_id),
      setupAccepted: accepted.has(r.business_id),
      setup: prepared.get(r.business_id) ?? null,
    }));
  }
  return {
    partnerId: p.id as string,
    agentCode: p.agent_code as string,
    displayName: p.display_name as string,
    territory: p.territory as string,
    status: p.status as string,
    statusReason: (p.status_reason as string) ?? null,
    businesses,
  };
}
