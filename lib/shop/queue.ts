import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { OPEN, isStale, paymentDue, queueOf, type Queue } from "@/lib/shop/order-state";

// The order queues, counted once (Shop spec v1.0, 4 and 8.1; SHX-31).
//
// Before this, Overview counted orders waiting for confirmation from the
// last 60 days and the Orders page counted all of them, so an order 110 days
// old showed on one and not the other. Both now read these counts, which
// look at every open order however old, and every handed-over order with
// money still owed.

type Db = ReturnType<typeof supabaseServer>;

/** What has been paid against each order (pay links and money taken on the
 *  day, 0141), less refunds. */
export async function paidByOrder(db: Db, businessId: string, ids: string[]): Promise<Map<string, number>> {
  const paid = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await db
      .from("payment")
      .select("source_entity_id, amount, status, reversal_of")
      .eq("business_id", businessId)
      .eq("source_entity_type", "shop_order")
      .in("source_entity_id", ids.slice(i, i + 300))
      .in("status", ["confirmed", "refunded"]);
    for (const p of data ?? []) {
      const sign = p.status === "confirmed" && !p.reversal_of ? 1 : p.status === "refunded" && p.reversal_of ? -1 : 0;
      paid.set(p.source_entity_id as string, (paid.get(p.source_entity_id as string) ?? 0) + sign * Number(p.amount));
    }
  }
  return paid;
}

export interface OrderCounts {
  new: number;
  progress: number;
  ready: number;
  /** Handed over with money still owed. */
  paymentDue: number;
  paymentDueAmount: number;
  /** Waiting for confirmation three days or more. */
  stale: number;
  newValue: number;
  /** When these were read, for "as of". */
  at: string;
}

/** Everything that needs the merchant now, whatever its age. */
export async function loadOrderCounts(businessId: string, db: Db = supabaseServer()): Promise<OrderCounts> {
  const now = Date.now();
  const [open, done] = await Promise.all([
    db.from("shop_order").select("id, status, total, placed_at").eq("business_id", businessId).in("status", OPEN as unknown as string[]).limit(5000),
    db.from("shop_order").select("id, status, total, placed_at").eq("business_id", businessId).eq("status", "fulfilled").order("placed_at", { ascending: false }).limit(2000),
  ]);
  if (open.error) throw open.error;
  const fulfilled = done.data ?? [];
  const paid = await paidByOrder(db, businessId, fulfilled.map((o) => o.id as string));
  const due = fulfilled
    .map((o) => ({ status: "fulfilled", total: Number(o.total ?? 0), paid: paid.get(o.id as string) ?? 0 }))
    .filter(paymentDue);
  const rows = open.data ?? [];
  const q = (k: Queue) => rows.filter((o) => queueOf(o.status as string) === k);
  return {
    new: q("new").length,
    progress: q("progress").length,
    ready: q("ready").length,
    paymentDue: due.length,
    paymentDueAmount: due.reduce((n, o) => n + (o.total - o.paid), 0),
    stale: q("new").filter((o) => isStale({ status: "pending", placedAt: o.placed_at as string }, now)).length,
    newValue: q("new").reduce((n, o) => n + Number(o.total ?? 0), 0),
    at: new Date(now).toISOString(),
  };
}

/** The Orders badge: orders waiting for the merchant's decision. */
export async function waitingCount(businessId: string): Promise<number> {
  const { count } = await supabaseServer().from("shop_order").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("status", "pending");
  return count ?? 0;
}
