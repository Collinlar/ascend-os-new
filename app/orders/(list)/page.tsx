import { ModulePage } from "@/components/shell/Module";
import { MODULES, currentCapabilities, shopTabs } from "@/lib/nav/modules";
import { supabaseServer } from "@/lib/supabase";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import OrderList, { type OwnerOrder, type OrdersQuery } from "@/components/shop/OrderList";
import { EmptyState } from "@/components/shell/Page";
import { checkPageAccess } from "@/lib/authority/page";
import { loadOrderCounts, paidByOrder, type OrderCounts } from "@/lib/shop/queue";
import { paymentDue } from "@/lib/shop/order-state";

export const dynamic = "force-dynamic";

// Orders (Shop spec v1.0, section 8). Queues follow the order's journey:
// New, In progress, Ready, Completed, All, with Payment due beside them for
// orders handed over and still owed. Filtering, searching and paging happen
// here on the server, so a shop with thousands of orders sends one page.

const PAGE = 25;
const VIEWS = ["new", "progress", "ready", "completed", "due", "closed", "all"] as const;
type View = (typeof VIEWS)[number];
const STATUSES: Record<Exclude<View, "due" | "all">, string[]> = {
  new: ["pending"],
  progress: ["confirmed", "preparing"],
  ready: ["ready", "out_for_delivery"],
  completed: ["fulfilled"],
  closed: ["cancelled", "refunded"],
};

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parse(sp: Params, counts: OrderCounts): OrdersQuery {
  const v = one(sp.view) as View;
  const how = one(sp.how);
  return {
    // Open on what needs deciding; on everything once nothing does.
    view: VIEWS.includes(v) ? v : counts.new > 0 ? "new" : "all",
    q: one(sp.q).trim().slice(0, 60),
    how: how === "pickup" || how === "delivery" ? how : "",
    place: UUID.test(one(sp.place)) ? one(sp.place) : "",
    sort: one(sp.sort) === "newest" ? "newest" : one(sp.sort) === "oldest" ? "oldest" : "",
    page: Math.max(1, Math.min(400, Number(one(sp.page)) || 1)),
  };
}

// The customer join is inner only while searching, so an order without a
// customer record still lists.
const select = (searching: boolean) =>
  `id, status, fulfilment, total, placed_at, delivery_detail, location:location_id(name), customer:customer_id${searching ? "!inner" : ""}(display_name, phone_e164), shop_order_line(description, quantity)`;

async function load(businessId: string, f: OrdersQuery): Promise<{ orders: OwnerOrder[]; total: number }> {
  const db = supabaseServer();
  // New work is oldest first, so the longest wait is at the top; history is newest first.
  const oldestFirst = f.sort ? f.sort === "oldest" : f.view === "new" || f.view === "progress" || f.view === "ready";

  let query = db.from("shop_order").select(select(Boolean(f.q)), { count: "exact" }).eq("business_id", businessId);
  if (f.view === "due") query = query.eq("status", "fulfilled");
  else if (f.view !== "all") query = query.in("status", STATUSES[f.view]);
  if (f.how === "pickup") query = query.eq("fulfilment", "pickup");
  if (f.how === "delivery") query = query.neq("fulfilment", "pickup");
  // The business_id filter above keeps another business's place id harmless.
  if (f.place) query = query.eq("location_id", f.place);
  if (f.q) {
    const safe = f.q.replace(/[%,()*]/g, " ");
    query = query.or(`display_name.ilike.%${safe}%,phone_e164.ilike.%${safe.replace(/\D/g, "") || "~"}%`, { referencedTable: "customer" });
  }
  query = query.order("placed_at", { ascending: oldestFirst });

  // Payment due is read from payments, so it is narrowed after the query:
  // the most recent 1,000 handed-over orders are checked.
  const ranged = f.view === "due" ? query.limit(1000) : query.range((f.page - 1) * PAGE, f.page * PAGE - 1);
  const { data, count, error } = await ranged;
  if (error) throw error;

  // The select is built at run time, so its rows are not typed for us.
  const rows = (data ?? []) as unknown as Array<Record<string, unknown>>;
  const paid = await paidByOrder(db, businessId, rows.map((o) => o.id as string));
  let orders: OwnerOrder[] = rows.map((o) => {
    const customer = o.customer as unknown as { display_name: string | null; phone_e164: string | null } | null;
    const lines = (o.shop_order_line ?? []) as unknown as Array<{ description: string; quantity: number }>;
    const delivery = o.delivery_detail as { address?: string; area?: string } | null;
    return {
      id: o.id as string,
      status: o.status as string,
      fulfilment: o.fulfilment as string,
      total: Number(o.total),
      placedAt: o.placed_at as string,
      paid: paid.get(o.id as string) ?? 0,
      customerName: customer?.display_name ?? "Customer",
      customerPhone: customer?.phone_e164 ?? null,
      deliveryAddress: delivery?.address ?? delivery?.area ?? null,
      place: ((o.location as unknown as { name: string } | null)?.name as string) ?? null,
      lines: lines.map((l) => ({ description: l.description, quantity: Number(l.quantity) })),
    };
  });
  if (f.view !== "due") return { orders, total: count ?? orders.length };
  orders = orders.filter(paymentDue);
  return { orders: orders.slice((f.page - 1) * PAGE, f.page * PAGE), total: orders.length };
}

export default async function Orders({ searchParams = {} }: { searchParams?: Params }) {
  // Phase 1 authority check: records what it decides here, and acts on it
  // only once this page's group is enforced (lib/authority/enforce.ts).
  await checkPageAccess("/orders");

  const personId = await currentPersonId().catch(() => null);
  const membership = personId ? await activeMembership<{ business_id: string }>(personId).catch(() => null) : null;
  const caps = await currentCapabilities();
  if (!membership) {
    return (
      <ModulePage identity={MODULES.orders} tabs={shopTabs(caps, "/orders")}>
        <EmptyState title="Sign in to see your orders." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }

  const counts = await loadOrderCounts(membership.business_id).catch(() => null);
  if (!counts) {
    return (
      <ModulePage identity={MODULES.orders} tabs={shopTabs(caps, "/orders")}>
        <EmptyState title="We could not load your orders just now." detail="Refresh in a moment. Nothing has changed on any order." />
      </ModulePage>
    );
  }
  const f = parse(searchParams, counts);
  const page = await load(membership.business_id, f).catch(() => null);
  const [{ count: everOrdered }, { data: placeRows }] = await Promise.all([
    supabaseServer().from("shop_order").select("id", { count: "exact", head: true }).eq("business_id", membership.business_id),
    supabaseServer().from("location").select("id, name").eq("business_id", membership.business_id).eq("active", true).order("created_at"),
  ]);

  return (
    <ModulePage identity={MODULES.orders} tabs={shopTabs(caps, "/orders", counts.new)}>
      {!everOrdered ? (
        <EmptyState title="No orders yet." detail="Share your Shop to start receiving orders. Your Shop link is on the Shop Overview." />
      ) : page === null ? (
        <EmptyState title="We could not load these orders just now." detail="Refresh in a moment. Nothing has changed on any order." />
      ) : (
        <OrderList orders={page.orders} total={page.total} pageSize={PAGE} counts={counts} query={f} places={(placeRows ?? []).map((p) => ({ id: p.id as string, name: p.name as string }))} />
      )}
    </ModulePage>
  );
}
