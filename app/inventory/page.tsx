import Link from "next/link";
import { redirect } from "next/navigation";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { checkPageAccess } from "@/lib/authority/page";
import { currentWorkspace } from "@/lib/nav/workspace";
import { EmptyState, FigureRow, Panel } from "@/components/shell/Page";
import { ModulePage } from "@/components/shell/Module";
import { MODULES, inventoryTabs, type InventoryTab } from "@/lib/nav/modules";
import AdjustStock from "@/components/inventory/AdjustStock";
import ReceiveStock from "@/components/inventory/ReceiveStock";
import StockActions from "@/components/inventory/StockActions";
import { MENU_ITEM } from "@/components/inventory/menu";
import { supabaseServer } from "@/lib/supabase";
import StockRule from "@/components/inventory/StockRule";
import CountDecision from "@/components/inventory/CountDecision";
import { formatGHS } from "@/lib/money";
import SendTransfer from "@/components/inventory/SendTransfer";
import TransferCancel from "@/components/inventory/TransferCancel";
import { effectiveAccess } from "@/lib/domains/entitlements";
import PlaceOrder from "@/components/inventory/PlaceOrder";
import SupplierForm from "@/components/inventory/SupplierForm";
import OrderClose from "@/components/inventory/OrderClose";
import PayDelivery from "@/components/inventory/PayDelivery";
import ReorderRule from "@/components/inventory/ReorderRule";
import PlaceLowMarks from "@/components/inventory/PlaceLowMarks";
import ExpirySwitch from "@/components/inventory/ExpirySwitch";
import DateShelfStock from "@/components/inventory/DateShelfStock";
import WriteOffExpired from "@/components/inventory/WriteOffExpired";
import { orderMessage, whatsappLink } from "@/lib/inventory/order-message";
import {
  KIND_LABEL,
  stockCounts,
  stockOrders,
  stockTransfers,
  suppliers as loadSuppliers,
  reorderGroups,
  expiryRows,
  expirySummary,
  undatedStock,
  stockValue,
  productMargins,
  recentMovements,
  stockLevels,
  stockPage,
  memoryStockPage,
  readAll,
  type StockPage as StockPageData,
  type StockPageRow,
  type ExpiryRow,
  type UndatedRow,
  type ExpirySummary,
  type Movement,
  type PlaceValue,
  type ProductMargin,
  type ReorderGroup,
  type StockCountView,
  type StockLine,
  type StockOrderView,
  type StockTransferView,
  type SupplierView,
} from "@/lib/domains/inventory";
import { OfferSlot } from "@/components/commercial/OfferSlot";
import { stockInsight } from "@/lib/reports/attention";
import {
  AttentionList,
  IntelligenceEntry,
  PAGE_SIZE,
  Pager,
  SectionTitle,
  StatusPill,
  ViewSwitch,
  day,
  invHref,
  qty,
  when,
  type ActivityView,
  type AttentionItem,
  type InvQuery,
  type Show,
  type Sort,
  type StockView,
} from "@/components/inventory/workspace/parts";

export const dynamic = "force-dynamic";

// Inventory (Inventory Core plan, decision 10; Inventory Experience &
// Commercial Integration spec v1.0).
//
// Five destinations instead of nine tabs: Overview (what needs you), Stock
// (what you have: levels, by place, expiry, value, and each product),
// Purchasing (what to buy), Activity (what changed: movements, counts,
// transfers) and Suppliers. Purchasing and Suppliers come with Advanced
// Inventory, as Orders and Suppliers did; nothing that was free moves
// behind a pass. One primary action, Receive stock; the rest sit in Stock
// actions. Every figure follows the place chosen in the top bar.

type Params = {
  tab?: string;
  view?: string;
  show?: string;
  item?: string;
  q?: string;
  cat?: string;
  sort?: string;
  page?: string;
  attention?: string;
};

/** The nine old tabs, and where each lives now (spec section 12). Old
 *  bookmarks and links from Reports and offers land in the right place. */
function legacyTarget(p: Params): string | null {
  const item = /^[0-9a-f-]{36}$/i.test(p.item ?? "") ? p.item : undefined;
  switch (p.tab) {
    case "moves":
      return invHref({ tab: "activity", item });
    case "counts":
      return invHref({ tab: "activity", view: "counts" });
    case "transfers":
      return invHref({ tab: "activity", view: "transfers" });
    case "orders":
      return invHref({ tab: "purchasing" });
    case "value":
      return invHref({ tab: "stock", view: "value" });
    case "expiry":
      return invHref({ tab: "stock", view: "expiry" });
    case "products":
      return invHref({ tab: "stock" });
  }
  // The old default page took ?show=low and ?show=out with no tab.
  if (!p.tab && (p.show === "low" || p.show === "out")) return invHref({ tab: "stock", show: p.show });
  return null;
}

export default async function Inventory({ searchParams }: { searchParams: Params }) {
  await checkPageAccess("/inventory");

  const legacy = legacyTarget(searchParams);
  if (legacy) redirect(legacy);

  const personId = await currentPersonId();
  if (!personId) {
    return (
      <ModulePage identity={MODULES.inventory}>
        <EmptyState title="Sign in to see your stock." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const membership = await activeMembership<{ id: string; business_id: string; role: { key: string } | null }>(personId, "id, business_id, role:role_id(key)");
  if (!membership) {
    return (
      <ModulePage identity={MODULES.inventory}>
        <EmptyState title="Set up your business first." detail="Your stock lives here once it exists." />
      </ModulePage>
    );
  }
  const businessId = membership.business_id;
  const membershipId = membership.id;
  const canAdjust = ["owner", "manager"].includes(membership.role?.key ?? "");
  const workspace = await currentWorkspace().catch(() => null);

  const caps = await effectiveAccess(businessId)
    .then((a) => a.capabilities)
    .catch(() => new Set<string>());
  const canMove = caps.has("inventory.transfers");
  const canBuy = caps.has("inventory.purchasing");
  const canExpiry = caps.has("inventory.expiry");
  const canValue = caps.has("inventory.valuation");

  // Where we are. Anything unknown or not earned falls back to the Overview.
  const askedTab = searchParams.tab;
  let tab: InventoryTab =
    askedTab === "stock" || askedTab === "purchasing" || askedTab === "activity" || askedTab === "suppliers" ? askedTab : "overview";
  if ((tab === "purchasing" || tab === "suppliers") && !canBuy) tab = "overview";
  const stockView: StockView =
    searchParams.view === "places" || (searchParams.view === "expiry" && canExpiry) || (searchParams.view === "value" && canValue)
      ? (searchParams.view as StockView)
      : "levels";
  const activityView: ActivityView =
    searchParams.view === "counts" || (searchParams.view === "transfers" && canMove) ? (searchParams.view as ActivityView) : "moves";
  const show: Show =
    searchParams.show === "low" || searchParams.show === "out" || searchParams.show === "held" || searchParams.show === "untracked"
      ? searchParams.show
      : "all";
  const sort: Sort = searchParams.sort === "available" || searchParams.sort === "recent" ? searchParams.sort : "name";
  const q = (searchParams.q ?? "").trim().slice(0, 80);
  const cat = (searchParams.cat ?? "").trim().slice(0, 80);
  const page = Math.max(1, Math.floor(Number(searchParams.page) || 1));
  const itemId = /^[0-9a-f-]{36}$/i.test(searchParams.item ?? "") ? searchParams.item : undefined;
  const attentionAll = searchParams.attention === "all";

  let moves: Movement[] = [];
  let counts: StockCountView[] = [];
  let transfers: StockTransferView[] = [];
  let orders: StockOrderView[] = [];
  let supplierList: SupplierView[] = [];
  let reorder: ReorderGroup[] = [];
  let values: PlaceValue[] = [];
  let margins: ProductMargin[] = [];
  let expiry: ExpiryRow[] = [];
  let expirySum: ExpirySummary | null = null;
  let undated: UndatedRow[] = [];
  // The last 30 days, Accra time, for margins (0138).
  const valueTo = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
  const valueFrom = new Date(Date.now() - 29 * 86400000).toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
  const placeFilter = workspace?.placeFilter ?? null;
  const showsDetail = tab === "stock" && !!itemId;
  const db = supabaseServer();

  // ---- Scope: the place chosen in the top bar, or every place this
  // membership reaches. Summary, attention, tables and links all use it
  // (spec INV-A04), so the selector and the table can no longer disagree.
  let reachable: { id: string; name: string }[] = workspace?.places ?? [];
  if (!reachable.length) {
    const { data } = await db.from("location").select("id, name").eq("business_id", businessId).eq("active", true).order("created_at");
    reachable = (data ?? []).map((l) => ({ id: l.id as string, name: (l.name as string | null) ?? "Main place" }));
  }
  const places = placeFilter ? reachable.filter((p) => p.id === placeFilter) : reachable;
  const placeIds = new Set(places.map((p) => p.id));
  const placeNames = new Set(places.map((p) => p.name));
  const placeName = new Map(places.map((p) => [p.id, p.name]));
  const scoped = placeFilter !== null;
  const multi = places.length > 1;
  const scopeName = places.length === 1 ? places[0].name : `all ${places.length} places`;

  // ---- Stock, a page at a time, worked out in the database (0199). Before
  // 0199 runs, the same answer is worked out from a full read.
  let fullRead: Promise<{ places: { id: string; name: string }[]; lines: StockLine[] }> | null = null;
  let marksRead: Promise<Map<string, number>> | null = null;
  const stock = async (o: Omit<Parameters<typeof stockPage>[0], "businessId" | "placeIds" | "placeMarks">): Promise<StockPageData> => {
    const fast = await stockPage({ businessId, placeIds: places.map((p) => p.id), placeMarks: canBuy, ...o });
    if (fast) return fast;
    fullRead ??= stockLevels(businessId);
    marksRead ??= canBuy
      ? readAll<{ location_id: string; item_id: string; low_at: number | string }>((a, b) =>
          db.from("place_low_mark").select("location_id, item_id, low_at").eq("business_id", businessId).order("location_id").order("item_id").range(a, b)
        ).then((r) => new Map(r.data.map((m) => [`${m.location_id}|${m.item_id}`, Number(m.low_at)])))
      : Promise.resolve(new Map());
    return memoryStockPage(await fullRead, { placeIds: places.map((p) => p.id), ...o }, await marksRead);
  };

  let summary: StockPageData | null = null;
  let list: StockPageData | null = null;
  let detail: StockPageRow | null = null;
  let detailPlaceIds: string[] = [];
  let hasProducts = false;
  let anyExpiring = false;
  let itemCost: number | null = null;
  let itemExpiring = false;
  const listPage = page;

  try {
    const [{ data: anyItem }] = await Promise.all([
      db.from("catalogue_item").select("id").eq("business_id", businessId).eq("active", true).or("track_stock.eq.true,kind.neq.service").limit(1),
    ]);
    hasProducts = (anyItem ?? []).length > 0;
    counts = await stockCounts(businessId);
    if (canMove && (tab === "overview" || tab === "activity")) transfers = await stockTransfers(businessId);
    if (canBuy) supplierList = await loadSuppliers(businessId);
    if (canBuy && (tab === "overview" || tab === "purchasing")) [orders, reorder] = await Promise.all([stockOrders(businessId), reorderGroups(businessId)]);
    if (canValue && tab === "overview") values = await stockValue(businessId);
    if (canValue && tab === "stock" && stockView === "value") [values, margins] = await Promise.all([stockValue(businessId), productMargins(businessId, valueFrom, valueTo)]);
    if (canExpiry && (tab === "overview" || (tab === "stock" && stockView === "expiry"))) {
      [expiry, expirySum, undated] = await Promise.all([
        expiryRows(businessId, 30),
        expirySummary(businessId),
        stockView === "expiry" && tab === "stock" ? undatedStock(businessId) : Promise.resolve([] as UndatedRow[]),
      ]);
      const { data: ex } = await db.from("catalogue_item").select("id").eq("business_id", businessId).eq("tracks_expiry", true).limit(1);
      anyExpiring = (ex ?? []).length > 0;
    }
    if (hasProducts && tab === "overview") summary = await stock({ sort: "urgency", limit: 6 });
    if (hasProducts && tab === "stock" && !showsDetail && (stockView === "levels" || stockView === "places")) {
      list = await stock({ q, category: cat, show, sort, limit: PAGE_SIZE, offset: (listPage - 1) * PAGE_SIZE });
      // A page past the end shows the last one.
      if (list.rows.length === 0 && list.total > 0) list = await stock({ q, category: cat, show, sort, limit: PAGE_SIZE, offset: Math.floor((list.total - 1) / PAGE_SIZE) * PAGE_SIZE });
    }
    if (itemId && (showsDetail || tab === "activity")) {
      const d = await stock({ itemId, limit: 1 });
      detail = d.rows[0] ?? null;
      detailPlaceIds = d.placeIds;
      if (showsDetail && detail) {
        const { data: one } = await db.from("catalogue_item").select("average_cost, tracks_expiry").eq("id", detail.itemId).maybeSingle();
        itemCost = canAdjust && one?.average_cost !== null && one?.average_cost !== undefined ? Number(one.average_cost) : null;
        itemExpiring = Boolean(one?.tracks_expiry);
      }
    }
    if (tab === "activity" && activityView === "moves") moves = await recentMovements(businessId, { itemId, placeId: placeFilter ?? undefined, limit: 150 });
    if (showsDetail) moves = await recentMovements(businessId, { itemId, placeId: placeFilter ?? undefined, limit: 12 });
  } catch {
    return (
      <ModulePage identity={MODULES.inventory}>
        <EmptyState title="We could not load your stock just now." detail="Refresh in a moment. Nothing has changed on your shelf." />
      </ModulePage>
    );
  }

  if (scoped) {
    counts = counts.filter((c) => placeNames.has(c.place));
    transfers = transfers.filter((t) => placeIds.has(t.fromId) || placeIds.has(t.toId));
    orders = orders.filter((o) => placeIds.has(o.placeId));
    reorder = reorder.filter((g) => placeIds.has(g.placeId));
    expiry = expiry.filter((r) => placeIds.has(r.placeId));
    undated = undated.filter((u) => placeIds.has(u.placeId));
    values = values.filter((v) => placeIds.has(v.placeId));
  }

  // The sheets: places this person may act at, the one being looked at
  // first. Their product lists are fetched when a sheet opens.
  const actPlaces = placeFilter ? [...reachable.filter((p) => p.id === placeFilter), ...reachable.filter((p) => p.id !== placeFilter)] : reachable;

  const businessName = canBuy
    ? (((await db.from("business").select("name").eq("id", businessId).maybeSingle()).data?.name as string | undefined) ?? "")
    : "";

  const waiting = counts.filter((c) => c.status === "waiting");
  const onTheWay = transfers.filter((t) => t.status === "sent");
  const openOrders = orders.filter((o) => o.status === "open");
  const today = new Date().toISOString().slice(0, 10);
  const lateOrders = openOrders.filter((o) => o.expectedOn !== null && o.expectedOn < today);
  // Products, not product-and-place pairs: rice due at two places is one product.
  const dueCount = new Set(reorder.flatMap((g) => g.lines.map((l) => l.itemId))).size;
  const owedTotal = supplierList.reduce((n, s) => n + s.owed, 0);
  const expiredRows = expiry.filter((r) => r.daysLeft < 0);
  const soonRows = expiry.filter((r) => r.daysLeft >= 0);
  const expiredValue = expiredRows.reduce((n, r) => n + r.value, 0);
  const supplierChoices = supplierList.map((s) => ({ id: s.id, name: s.name, phone: s.phone }));

  // ---- The header: one primary action and one menu (spec 4.2). Only what
  // this person may do; a cashier sees neither.
  const headerAction =
    canAdjust && hasProducts ? (
      <>
        <StockActions>
          <Link href="/inventory/count" role="menuitem" className={MENU_ITEM}>
            Count stock
          </Link>
          {canMove && actPlaces.length > 1 && <SendTransfer businessId={businessId} places={actPlaces} menu="Transfer stock" />}
          <AdjustStock businessId={businessId} places={actPlaces} startWith={showsDetail ? itemId : undefined} menu="Adjust stock" />
          {canBuy && <PlaceOrder businessId={businessId} businessName={businessName} places={actPlaces} suppliers={supplierChoices} menu="Create purchase order" />}
        </StockActions>
        <ReceiveStock businessId={businessId} places={actPlaces} supplierNames={canBuy ? supplierList.map((s) => s.name) : undefined} />
      </>
    ) : null;

  // The Stock list's own state, kept on every link out of it and back.
  const listState: InvQuery = { tab: "stock", view: stockView === "places" ? "places" : undefined, q: q || undefined, show, cat: cat || undefined, sort, page };

  const insight = tab === "overview" && canAdjust ? await stockInsight(personId, businessId).catch(() => null) : null;

  return (
    <ModulePage identity={MODULES.inventory} tabs={inventoryTabs(caps, tab)} action={headerAction}>
      {!hasProducts ? (
        <EmptyState
          title="Add your products first."
          detail="Stock is counted against the products you sell."
          action={
            <Link href="/products/add" className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal-700 px-4 text-[14px] font-bold text-white hover:bg-teal-800">
              Add my products
            </Link>
          }
        />
      ) : (
        <>
          {(reachable.length > 1 || scoped) && (
            <p className="-mt-1 mb-3 text-[12.5px] text-neutral-600">
              Showing <strong className="font-semibold text-ink">{scopeName}</strong>
              {workspace?.canSeeAll ? ". Change the place at the top of the page." : "."}
            </p>
          )}

          {tab === "overview" && (
            <Overview />
          )}
          {tab === "stock" && (showsDetail ? <ItemDetail /> : <StockWorkspace />)}
          {tab === "activity" && <Activity />}
          {tab === "purchasing" && <Purchasing />}
          {tab === "suppliers" && <Suppliers />}
        </>
      )}
    </ModulePage>
  );

  // ===================================================================
  // Overview: the business first, then the actions (spec section 5).
  function Overview() {
    const c = summary?.counts;
    if (!summary || !c) return null;
    const recorded = values.reduce((n, v) => n + v.atCost, 0);
    const uncosted = values.reduce((n, v) => n + v.uncosted, 0);
    const showValue = canValue && canAdjust && values.length > 0 && recorded > 0;

    const attention: AttentionItem[] = [];
    if (c.belowZero)
      attention.push({
        key: "below",
        severity: "now",
        title: c.belowZero === 1 ? `${c.firstBelow} sold more than Ascend had on record.` : `${c.belowZero} products sold more than Ascend had on record.`,
        detail: "A till sold offline, or goods came in that were never received. Count them so the figure is true again.",
        action: canAdjust ? { label: "Count stock", href: "/inventory/count" } : { label: "Review stock", href: invHref({ tab: "stock", show: "out" }) },
      });
    if (expiredRows.length)
      attention.push({
        key: "expired",
        severity: "now",
        title: "Recorded stock has passed its expiry date.",
        detail: `${expiredRows.length} ${expiredRows.length === 1 ? "batch" : "batches"}${expiredValue > 0 && canAdjust ? `, ${formatGHS(expiredValue)} at cost` : ""}, still on the shelf.`,
        action: { label: "Review batches", href: invHref({ tab: "stock", view: "expiry" }) },
      });
    if (waiting.length && canAdjust)
      attention.push({
        key: "counts",
        severity: "review",
        title: waiting.length === 1 ? "A stock count is waiting for approval." : `${waiting.length} stock counts are waiting for approval.`,
        detail: "Check what was counted against the record before it changes your stock.",
        action: { label: "Review count", href: invHref({ tab: "activity", view: "counts" }) },
      });
    if (c.out)
      attention.push({
        key: "out",
        severity: "review",
        title: c.out === 1 ? `${c.firstOut} is out of stock.` : `${c.out} products are out of stock.`,
        detail: "Nothing left to sell. Customers asking for them leave without buying.",
        action: { label: "See what is out", href: invHref({ tab: "stock", show: "out" }) },
      });
    if (canBuy && canAdjust && dueCount)
      attention.push({
        key: "reorder",
        severity: "review",
        title: dueCount === 1 ? `${reorder[0].lines[0].item} is at its reorder level.` : `${dueCount} products are at their reorder levels.`,
        detail: "Ascend has drafted what to order from each supplier.",
        action: { label: "Review what to order", href: invHref({ tab: "purchasing" }) },
      });
    else if (c.low)
      attention.push({
        key: "low",
        severity: "review",
        title: c.low === 1 ? `${c.firstLow} is running low.` : `${c.low} products are running low.`,
        detail: "At or under the low mark you set.",
        action: { label: "Review stock", href: invHref({ tab: "stock", show: "low" }) },
      });
    if (lateOrders.length && canAdjust)
      attention.push({
        key: "late",
        severity: "review",
        title: lateOrders.length === 1 ? `${lateOrders[0].number ?? "A stock order"} from ${lateOrders[0].supplier} is late.` : `${lateOrders.length} stock orders are late.`,
        detail: "Past the day the supplier said it would arrive.",
        action: { label: "See orders", href: invHref({ tab: "purchasing" }) },
      });
    if (soonRows.length)
      attention.push({
        key: "soon",
        severity: "note",
        title: soonRows.length === 1 ? "1 batch expires in the next 30 days." : `${soonRows.length} batches expire in the next 30 days.`,
        detail: "Sell or move them in time.",
        action: { label: "Review batches", href: invHref({ tab: "stock", view: "expiry" }) },
      });
    if (onTheWay.length)
      attention.push({
        key: "transfer",
        severity: "note",
        title: onTheWay.length === 1 ? `Stock is on its way to ${onTheWay[0].to}.` : `${onTheWay.length} transfers are on the way between your places.`,
        detail: "It counts at the other place once someone there receives it.",
        action: { label: onTheWay.length === 1 ? "View transfer" : "View transfers", href: invHref({ tab: "activity", view: "transfers" }) },
      });
    if (c.untracked && c.counted)
      attention.push({
        key: "untracked",
        severity: "note",
        title: c.untracked === 1 ? "1 product is not counted yet." : `${c.untracked} products are not counted yet.`,
        detail: "Ascend does not know how many you have. Receive stock for one and it is counted from then on.",
        action: { label: "Set up stock", href: invHref({ tab: "stock", show: "untracked" }) },
      });

    // A short list, not a second table: what needs you first, then the
    // latest changes (stock_page's urgency order).
    const preview = summary.rows;

    return (
      <>
        <FigureRow
          figures={[
            {
              label: "Tracked products",
              value: qty(c.counted),
              sub: c.untracked ? `${qty(c.untracked)} not counted yet` : multi ? `Across ${places.length} places` : "Every product is counted",
            },
            showValue
              ? {
                  label: "Recorded stock value",
                  value: formatGHS(recorded),
                  sub: uncosted ? `At cost. ${uncosted} ${uncosted === 1 ? "product has" : "products have"} no cost yet` : "At the cost you recorded",
                }
              : { label: "Held for Shop orders", value: qty(c.heldUnits), sub: c.heldUnits ? `Units across ${c.held} ${c.held === 1 ? "product" : "products"}` : "Nothing set aside right now" },
            { label: "Low stock", value: qty(c.low), sub: c.low ? "Products need review" : "Nothing running low", tone: c.low ? "warn" : undefined },
            {
              label: "Out of stock",
              value: qty(c.out),
              sub: c.outSomewhere ? `${c.outSomewhere} more out at one place` : c.out ? "Products with nothing to sell" : "Everything has stock",
              tone: c.out ? "bad" : undefined,
            },
          ]}
        />

        <AttentionList items={attention} all={attentionAll} moreHref={invHref({ attention: "all" })} lessHref={invHref({})} />

        <section aria-labelledby="preview-h">
          <SectionTitle
            aside={
              <Link href={invHref({ tab: "stock" })} className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-800">
                View all stock ›
              </Link>
            }
          >
            <span id="preview-h">Stock overview</span>
          </SectionTitle>
          <form action="/inventory" role="search" className="mb-2.5 flex gap-2">
            <input type="hidden" name="tab" value="stock" />
            <label className="flex h-11 min-w-0 flex-1 items-center rounded-control border-[1.5px] border-line-brand bg-white px-3.5 focus-within:border-teal">
              <span className="sr-only">Find a product</span>
              <input
                name="q"
                type="search"
                placeholder="Product name, SKU or barcode"
                className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-neutral-500 sm:text-[14px]"
              />
            </label>
            <button type="submit" className="tap min-h-[44px] flex-none rounded-control border-[1.5px] border-line-brand bg-white px-4 text-[13.5px] font-bold text-teal-800 hover:border-teal-brand">
              Find it
            </button>
          </form>
          {c.counted === 0 ? (
            <EmptyState title="You are not counting any products yet." detail="Tap Receive stock when goods come in. From then on every sale takes from the count." />
          ) : (
            <Panel>
              <div aria-hidden className="grid grid-cols-[minmax(0,1fr)_84px_96px] gap-3 bg-neutral-50 px-5 py-2 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-neutral-500">
                <span>Product</span>
                <span className="text-right">Available</span>
                <span className="text-right">Status</span>
              </div>
              {preview.map((l) => (
                <Link
                  key={l.itemId}
                  href={invHref({ tab: "stock", item: l.itemId })}
                  className="grid grid-cols-[minmax(0,1fr)_84px_96px] items-center gap-3 border-t border-neutral-100 px-5 py-3 hover:bg-neutral-50"
                >
                  <span className="truncate text-[14px] font-semibold text-ink">{l.name}</span>
                  <span className="num text-right font-heading text-[16px] font-extrabold text-ink-heading">{qty(l.available)}</span>
                  <span className="flex justify-end">
                    <StatusPill line={l} low={l.isLow} />
                  </span>
                </Link>
              ))}
              <p className="border-t border-neutral-100 px-5 py-2.5 text-[12px] text-neutral-600">
                Products that need you first, then the latest changes. Available is what you can sell after Shop holds.
              </p>
            </Panel>
          )}
        </section>

        {/* One commercial entry per view, after the useful information
            (spec 9.1 and 9.3). When Intelligence is offered here, the offer
            slot stays empty; when it is already held, the slot may speak. */}
        {insight && c.counted > 0 && <IntelligenceEntry held={insight.held} />}
        {canAdjust && (!insight || insight.held) && <OfferSlot surface="inventory" className="mt-6" />}
      </>
    );
  }

  // ===================================================================
  // Stock: what you have, in four views (spec section 6).
  function StockWorkspace() {
    const views = [
      { key: "levels", label: "Stock levels", shown: true },
      { key: "places", label: "By place", shown: multi },
      { key: "expiry", label: "Expiry", shown: canExpiry },
      { key: "value", label: "Value", shown: canValue && canAdjust },
    ].filter((v) => v.shown);
    return (
      <>
        <ViewSwitch
          label="Stock views"
          views={views.map((v) => ({
            label: v.label,
            href: invHref({ tab: "stock", view: v.key === "levels" ? undefined : v.key, ...(v.key === "levels" || v.key === "places" ? { q: q || undefined, show, cat: cat || undefined, sort } : {}) }),
            current: (stockView === "places" && !multi ? "levels" : stockView) === v.key,
          }))}
        />
        {stockView === "expiry" ? <ExpiryView /> : stockView === "value" && canAdjust ? <ValueView /> : <StockTable byPlace={stockView === "places" && multi} />}
      </>
    );
  }

  function StockTable({ byPlace }: { byPlace: boolean }) {
    if (!list) return null;
    const c = list.counts;
    const categories = list.categories;
    const rows = list.rows;
    const pages = Math.max(1, Math.ceil(list.total / PAGE_SIZE));
    const at = Math.min(listPage, pages);
    const keep = { ...listState, page: undefined };
    const cols3 = list.placeIds.map((id) => ({ id, name: placeName.get(id) ?? "A place" }));
    const chips: Array<[Show, string, boolean]> = [
      ["all", `Counted ${qty(c.counted)}`, true],
      ["low", `Low ${qty(c.low)}`, true],
      ["out", `Out ${qty(c.out)}`, true],
      ["held", `Held for Shop ${qty(c.held)}`, c.held > 0 || show === "held"],
      ["untracked", `Not counted ${qty(c.untracked)}`, c.untracked > 0 || show === "untracked"],
    ];
    const inShow = show === "untracked" ? c.untracked : show === "low" ? c.low : show === "out" ? c.out : show === "held" ? c.held : c.counted;
    const cols = byPlace ? `minmax(0,1fr) ${cols3.map(() => "minmax(96px,128px)").join(" ")} 100px 96px` : "minmax(0,1fr) 92px 80px 100px 96px";
    const field = "h-11 rounded-control border-[1.5px] border-line-brand bg-white px-3 text-base text-ink focus:border-teal focus:outline-none sm:text-[14px]";

    return (
      <>
        <form action="/inventory" role="search" className="mb-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <input type="hidden" name="tab" value="stock" />
          {byPlace && <input type="hidden" name="view" value="places" />}
          {show !== "all" && <input type="hidden" name="show" value={show} />}
          <label className="min-w-0 sm:flex-1">
            <span className="sr-only">Find a product by name, SKU or barcode</span>
            <input name="q" type="search" defaultValue={q} placeholder="Product name, SKU or scan a barcode" autoComplete="off" className={`${field} w-full`} />
          </label>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            {categories.length > 0 && (
              <label className="min-w-0 sm:flex-none">
                <span className="sr-only">Category</span>
                <select name="cat" defaultValue={cat} className={`${field} w-full sm:w-[180px]`}>
                  <option value="">Every category</option>
                  {categories.map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className={`min-w-0 sm:flex-none ${categories.length > 0 ? "" : "col-span-2"}`}>
              <span className="sr-only">Order by</span>
              <select name="sort" defaultValue={sort} className={`${field} w-full sm:w-[170px]`}>
                <option value="name">Name, A to Z</option>
                <option value="available">Least available first</option>
                <option value="recent">Latest change first</option>
              </select>
            </label>
            <button type="submit" className="tap col-span-2 min-h-[44px] flex-none rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800">
              Find stock
            </button>
          </div>
        </form>

        <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden">
          {chips
            .filter(([, , shown]) => shown)
            .map(([k, label]) => (
              <Link
                key={k}
                href={invHref({ ...keep, show: k })}
                aria-current={show === k ? "page" : undefined}
                className={`tap flex min-h-[40px] flex-none items-center whitespace-nowrap rounded-chip px-3.5 text-[13px] font-semibold ${
                  show === k ? "bg-teal-50 text-teal-800 ring-1 ring-teal" : "border border-line-brand bg-white text-neutral-700"
                }`}
              >
                {label}
              </Link>
            ))}
        </div>

        {inShow === 0 ? (
          show === "all" ? (
            <EmptyState title="You are not counting any products yet." detail="Tap Receive stock when goods come in. From then on every sale takes from the count." />
          ) : (
            <EmptyState
              title={show === "out" ? "Nothing is out of stock." : show === "low" ? "Nothing is running low." : show === "held" ? "Nothing is held for Shop orders." : "Every product is counted."}
              detail="This list fills as things change."
            />
          )
        ) : rows.length === 0 ? (
          <EmptyState
            title="No product matches that."
            detail="Check the spelling, try part of the name, or clear the category."
            action={
              <Link href={invHref({ tab: "stock", view: byPlace ? "places" : undefined, show })} className="tap inline-flex min-h-[44px] items-center rounded-control border-[1.5px] border-line-brand bg-white px-4 text-[13.5px] font-bold text-teal-800">
                Clear the search
              </Link>
            }
          />
        ) : (
          <Panel>
            <div
              aria-hidden
              className="hidden bg-neutral-50 px-5 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-neutral-500 lg:grid lg:items-center lg:gap-4"
              style={{ gridTemplateColumns: cols }}
            >
              <span>Product</span>
              {byPlace ? (
                cols3.map((p) => (
                  <span key={p.id} className="truncate text-right" title={`Available at ${p.name}`}>
                    {p.name}
                  </span>
                ))
              ) : (
                <>
                  <span className="text-right">On hand</span>
                  <span className="text-right">Held</span>
                </>
              )}
              <span className="text-right">{byPlace ? "Total" : "Available"}</span>
              <span className="text-right">Status</span>
            </div>
            {rows.map((l, i) => (
              <Link
                key={l.itemId}
                href={invHref({ ...listState, page: at, item: l.itemId })}
                className={`flex flex-col gap-1 px-5 py-3 hover:bg-neutral-50 lg:grid lg:items-center lg:gap-4 ${i > 0 ? "border-t border-neutral-100" : ""}`}
                style={{ gridTemplateColumns: cols }}
              >
                <span className="flex min-w-0 items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-semibold text-ink">{l.name}</span>
                    <span className="block truncate text-[12px] text-neutral-600">
                      {[l.sku, l.category, l.tracked ? (l.lastMovedAt ? `changed ${when(l.lastMovedAt)}` : "no changes yet") : null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="flex flex-none items-center gap-2 lg:hidden">
                    {l.tracked && <span className="num font-heading text-[18px] font-extrabold text-ink-heading">{qty(l.available)}</span>}
                    <StatusPill line={l} low={l.isLow} />
                  </span>
                </span>
                {!l.tracked ? (
                  <>
                    {(byPlace ? cols3 : [0, 1]).map((_, j) => (
                      <span key={j} className="hidden text-right text-[13px] text-neutral-500 lg:block">
                        Unknown
                      </span>
                    ))}
                    <span className="hidden text-right text-[13px] text-neutral-500 lg:block">Unknown</span>
                  </>
                ) : byPlace ? (
                  cols3.map((p, j) => {
                    const a = l.at[j];
                    const mark = l.lowAtPlace[j];
                    const tone = a.available <= 0 ? "font-semibold text-danger-ink" : mark !== null && a.available <= mark ? "font-semibold text-gold-700" : "text-neutral-700";
                    return (
                      <span key={p.id} className="num flex justify-between text-[13px] lg:block lg:text-right">
                        <span className="text-neutral-600 lg:hidden">{p.name}</span>
                        <span className={tone}>
                          {qty(a.available)}
                          {a.available <= 0 ? " out" : mark !== null && a.available <= mark ? " low" : ""}
                          {a.held > 0 && <span className="block text-[11.5px] font-normal text-neutral-600">+{qty(a.held)} held</span>}
                        </span>
                      </span>
                    );
                  })
                ) : (
                  <>
                    <span className="num text-[13px] text-neutral-700 lg:text-right">
                      <span className="lg:hidden">On hand </span>
                      {qty(l.onHand)}
                      {l.held > 0 && <span className="lg:hidden">, {qty(l.held)} held for Shop orders</span>}
                    </span>
                    <span className="num hidden text-[13px] text-neutral-700 lg:block lg:text-right">{qty(l.held)}</span>
                  </>
                )}
                {l.tracked && <span className="num hidden text-right font-heading text-[16px] font-extrabold text-ink-heading lg:block">{qty(l.available)}</span>}
                <span className="hidden justify-end lg:flex">
                  <StatusPill line={l} low={l.isLow} />
                </span>
              </Link>
            ))}
          </Panel>
        )}
        <Pager page={at} total={list.total} href={(n) => invHref({ ...listState, page: n })} />
        <p className="mt-2 text-[12.5px] leading-[1.6] text-neutral-600">
          {byPlace
            ? "Each place shows what it can sell. Units held for Shop orders are already taken off and shown under the figure."
            : "On hand is what is on the shelf. Held is set aside for Shop orders not yet collected. Available is on hand less held: what you can sell."}
          {multi && !byPlace ? ` Totals across ${places.length} places.` : ""}
        </p>
      </>
    );
  }

  // Each product: its quantities, its rules, its latest changes (spec 6.4).
  async function ItemDetail() {
    const l = detail;
    const back = (
      <Link href={invHref({ ...listState, item: undefined })} className="tap -mt-1 mb-2 inline-flex min-h-[44px] items-center gap-1 text-[13.5px] font-semibold text-teal-800">
        <span aria-hidden>‹</span> Back to stock
      </Link>
    );
    if (!l) {
      return (
        <>
          {back}
          <EmptyState title="That product is not in your stock." detail="It may have been switched off in Products." />
        </>
      );
    }
    const rule =
      canBuy && canAdjust
        ? ((await db.from("catalogue_item").select("reorder_quantity, preferred_supplier_id").eq("id", l.itemId).maybeSingle()).data as {
            reorder_quantity: number | string | null;
            preferred_supplier_id: string | null;
          } | null)
        : null;
    const marks = canBuy && multi ? (await db.from("place_low_mark").select("location_id, low_at").eq("item_id", l.itemId).eq("business_id", businessId)).data ?? [] : [];
    const markAt = new Map(marks.map((m) => [m.location_id as string, Number(m.low_at)]));
    const rowPlaces = detailPlaceIds.map((id) => ({ id, name: placeName.get(id) ?? "A place" }));
    return (
      <>
        {back}
        <Panel className="mb-4 px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-heading text-[20px] font-extrabold leading-[1.2] text-ink-heading">{l.name}</h2>
              <p className="mt-0.5 text-[12.5px] text-neutral-600">
                {[l.sku ? `SKU ${l.sku}` : null, l.barcode ? `Barcode ${l.barcode}` : null, l.category, l.tracked ? "Counted" : "Not counted yet"].filter(Boolean).join(" · ")}
              </p>
            </div>
            <StatusPill line={l} low={l.isLow} />
          </div>
          {l.tracked ? (
            <div className="mt-3 overflow-hidden rounded-control border border-neutral-100">
              <div className="grid grid-cols-[minmax(0,1fr)_repeat(3,72px)] gap-2 bg-neutral-50 px-3 py-2 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-neutral-500 sm:grid-cols-[minmax(0,1fr)_repeat(3,96px)]">
                <span>{multi ? "Place" : "Here"}</span>
                <span className="text-right">On hand</span>
                <span className="text-right">Held</span>
                <span className="text-right">Available</span>
              </div>
              {rowPlaces.map((p, j) => (
                <div key={p.id} className="grid grid-cols-[minmax(0,1fr)_repeat(3,72px)] gap-2 border-t border-neutral-100 px-3 py-2.5 text-[13.5px] sm:grid-cols-[minmax(0,1fr)_repeat(3,96px)]">
                  <span className="truncate text-ink">{p.name}</span>
                  <span className="num text-right text-neutral-700">{qty(l.at[j].onHand)}</span>
                  <span className="num text-right text-neutral-700">{qty(l.at[j].held)}</span>
                  <span className="num text-right font-bold text-ink-heading">{qty(l.at[j].available)}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-[13.5px] text-neutral-700">Ascend does not know how many of these you have. Receive stock for it once and every sale takes from the count after that.</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-neutral-600">
            {itemCost !== null && <span>Average cost {formatGHS(itemCost)}</span>}
            {l.lowAt !== null && <span>Low at {qty(l.lowAt)}</span>}
            <Link href="/products" className="tap inline-flex min-h-[44px] items-center font-semibold text-teal-800">
              Change its name, price or photo in Products
            </Link>
          </div>
          {canAdjust && (
            <div className="mt-2 flex flex-wrap gap-2">
              <AdjustStock businessId={businessId} places={actPlaces} startWith={l.itemId} />
              <Link href="/inventory/count" className="tap inline-flex min-h-[44px] items-center rounded-control px-3 text-[13.5px] font-semibold text-teal-800 hover:bg-teal-50">
                Count stock
              </Link>
            </div>
          )}
        </Panel>

        {canAdjust && l.tracked && <StockRule key={l.itemId} businessId={businessId} itemId={l.itemId} rule={l.rule} />}
        {rule && (
          <ReorderRule
            key={`reorder-${l.itemId}`}
            businessId={businessId}
            itemId={l.itemId}
            itemName={l.name}
            lowAt={l.lowAt}
            reorderQuantity={rule.reorder_quantity === null ? null : Number(rule.reorder_quantity)}
            supplierId={rule.preferred_supplier_id}
            suppliers={supplierList.map((x) => ({ id: x.id, name: x.name }))}
          />
        )}
        {canExpiry && canAdjust && <ExpirySwitch key={`expiry-${l.itemId}`} businessId={businessId} itemId={l.itemId} itemName={l.name} on={itemExpiring} />}
        {rule && multi && (
          <PlaceLowMarks
            key={`marks-${l.itemId}`}
            businessId={businessId}
            itemId={l.itemId}
            itemName={l.name}
            productMark={l.lowAt}
            places={places.map((pl) => ({ id: pl.id, name: pl.name, mark: markAt.get(pl.id) ?? null }))}
          />
        )}

        <SectionTitle
          aside={
            moves.length > 0 ? (
              <Link href={invHref({ tab: "activity", item: l.itemId })} className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-800">
                See its whole history ›
              </Link>
            ) : undefined
          }
        >
          Latest changes
        </SectionTitle>
        <MovementList list={moves} oneItem />
      </>
    );
  }

  function MovementList({ list, oneItem }: { list: Movement[]; oneItem: boolean }) {
    if (list.length === 0) return <EmptyState title="No stock changes yet." detail="Sales, deliveries, write-offs and counts appear here as they happen." />;
    return (
      <Panel>
        {list.map((m, i) => (
          <div key={m.id} className={`flex items-start justify-between gap-4 px-5 py-3 ${i > 0 ? "border-t border-neutral-100" : ""}`}>
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold text-ink">{oneItem ? KIND_LABEL[m.kind] ?? m.kind : m.item}</span>
              <span className="block text-[12.5px] text-neutral-600">
                {[oneItem ? null : KIND_LABEL[m.kind] ?? m.kind, when(m.at), multi ? m.place : null, m.who ? `by ${m.who}` : null, m.till].filter(Boolean).join(" · ")}
              </span>
              {m.reason && <span className="block text-[12.5px] text-neutral-700">&ldquo;{m.reason}&rdquo;</span>}
            </span>
            <span className={`num flex-none font-heading text-[16px] font-extrabold ${m.quantity < 0 ? "text-ink-heading" : "text-teal-800"}`}>
              {m.quantity > 0 ? "+" : m.quantity < 0 ? "−" : ""}
              {qty(Math.abs(m.quantity))}
            </span>
          </div>
        ))}
      </Panel>
    );
  }

  function ExpiryView() {
    return (
      <>
        {expiry.length === 0 ? (
          <EmptyState
            title={!anyExpiring ? "No product keeps expiry dates yet." : "Nothing expires in the next 30 days."}
            detail={
              !anyExpiring
                ? "Open a product from Stock levels and switch on Has expiry dates. From then on Receive stock asks for the date on the box."
                : "Batches that expire within 30 days show here, oldest first, so you can sell them or move them in time."
            }
          />
        ) : (
          <div className="flex flex-col gap-4">
            {(
              [
                ["Expired", expiredRows],
                ["Expiring in the next 30 days", soonRows],
              ] as [string, ExpiryRow[]][]
            ).map(([title, rows]) =>
              rows.length === 0 ? null : (
                <section key={title}>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-eyebrow text-neutral-500">{title}</p>
                  <Panel>
                    {rows.map((r, i) => (
                      <div key={r.batchId} className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3 ${i ? "border-t border-neutral-100" : ""}`}>
                        <span className="min-w-0">
                          <span className="block text-[14px] font-semibold text-ink">{r.item}</span>
                          <span className="block text-[12.5px] text-neutral-600">
                            {[
                              r.daysLeft < 0 ? `Expired ${day(r.expiresOn)}` : r.daysLeft === 0 ? "Expires today" : `Expires ${day(r.expiresOn)}, in ${r.daysLeft} ${r.daysLeft === 1 ? "day" : "days"}`,
                              r.batchCode ? `batch ${r.batchCode}` : null,
                              multi ? r.place : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                        <span className={`num flex-none text-[14px] font-semibold ${r.daysLeft < 0 ? "text-danger-ink" : r.daysLeft <= 7 ? "text-gold-700" : "text-ink"}`}>
                          {qty(r.quantity)} left{r.value > 0 && canAdjust ? `, ${formatGHS(r.value)}` : ""}
                        </span>
                        {r.daysLeft < 0 && canAdjust && <WriteOffExpired businessId={businessId} batchId={r.batchId} label={`${qty(r.quantity)} ${r.item}`} value={r.value} />}
                      </div>
                    ))}
                  </Panel>
                </section>
              )
            )}
          </div>
        )}
        {/* Stock with no date yet (0222): what was on the shelf when dates
            were switched on, or came in without one. Until it is dated it
            can never show as expiring. */}
        {undated.length > 0 && canAdjust ? (
          <section className="mt-4">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-eyebrow text-neutral-500">On the shelf with no date yet</p>
            <p className="mb-2 text-[13px] text-neutral-700">
              Ascend cannot warn you about these until it knows their dates. Check the boxes and add the dates; it takes a minute per product.
            </p>
            <Panel>
              {undated.map((u, i) => (
                <div key={`${u.itemId}-${u.placeId}`} className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3 ${i ? "border-t border-neutral-100" : ""}`}>
                  <span className="min-w-0">
                    <span className="block text-[14px] font-semibold text-ink">{u.item}</span>
                    <span className="block text-[12.5px] text-neutral-600">{[`${qty(u.quantity)} with no date`, multi ? u.place : null].filter(Boolean).join(" · ")}</span>
                  </span>
                  <DateShelfStock businessId={businessId} itemId={u.itemId} item={u.item} placeId={u.placeId} place={multi ? u.place : ""} quantity={u.quantity} />
                </div>
              ))}
            </Panel>
          </section>
        ) : (
          expirySum &&
          expirySum.unknownQuantity > 0 &&
          !scoped && (
            <p className="mt-3 text-[12.5px] text-neutral-600">
              {qty(expirySum.unknownQuantity)} {expirySum.unknownQuantity === 1 ? "item has" : "items have"} no expiry date known yet. The owner or a manager can add their dates here.
            </p>
          )
        )}
      </>
    );
  }

  function ValueView() {
    const uncosted = values.reduce((n, v) => n + v.uncosted, 0);
    return (
      <>
        {values.length > 0 && (
          <>
            <FigureRow
              figures={[
                values.some((v) => v.atCost > 0)
                  ? { label: "Stock at cost", value: formatGHS(values.reduce((n, v) => n + v.atCost, 0)), sub: uncosted ? "What you paid, for the products with a cost" : "What you paid for what is on the shelf" }
                  : { label: "Stock at cost", value: "Not recorded", sub: "No product on the shelf has a cost yet" },
                {
                  label: "At your selling prices",
                  value: formatGHS(values.reduce((n, v) => n + v.atPrice, 0)),
                  sub: uncosted ? "At today's prices, including products with no cost yet" : "If all of it sold at today's prices",
                },
              ]}
            />
            {multi && (
              <Panel className="mb-4">
                {values.map((v, i) => (
                  <div key={v.placeId} className={`flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-3 text-[13.5px] ${i ? "border-t border-neutral-100" : ""}`}>
                    <span className="font-semibold text-ink">{places.find((pl) => pl.id === v.placeId)?.name ?? "A place"}</span>
                    <span className="num text-neutral-700">
                      {formatGHS(v.atCost)} at cost · {formatGHS(v.atPrice)} at prices · {qty(v.units)} items
                    </span>
                  </div>
                ))}
              </Panel>
            )}
            {uncosted > 0 && (
              <p className="-mt-1 mb-4 text-[12.5px] text-neutral-600">
                {uncosted} {uncosted === 1 ? "product on the shelf has" : "products on the shelf have"} no cost yet, so stock at cost leaves {uncosted === 1 ? "it" : "them"} out rather than counting {uncosted === 1 ? "it" : "them"} as free. Add the cost when you next receive {uncosted === 1 ? "it" : "them"}.
              </p>
            )}
          </>
        )}
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-eyebrow text-neutral-500">What each product earned, last 30 days{scoped ? ", whole business" : ""}</p>
        {margins.length === 0 ? (
          <EmptyState title="No sales in the last 30 days." detail="Once products sell, each one shows what it sold for, what it cost you and what you kept." />
        ) : (
          <Panel>
            <div aria-hidden className="hidden bg-neutral-50 px-5 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-neutral-500 lg:grid lg:grid-cols-[minmax(0,1fr)_80px_120px_120px_140px] lg:gap-4">
              <span>Product</span>
              <span className="text-right">Sold</span>
              <span className="text-right">Sales</span>
              <span className="text-right">Cost</span>
              <span className="text-right">You kept</span>
            </div>
            {margins.map((m, i) => (
              <div
                key={m.itemId}
                className={`flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-5 py-3 text-[13.5px] lg:grid lg:grid-cols-[minmax(0,1fr)_80px_120px_120px_140px] lg:gap-4 ${i ? "border-t border-neutral-100" : ""}`}
              >
                <span className="min-w-0 basis-full truncate font-semibold text-ink lg:basis-auto">{m.name}</span>
                <span className="num text-neutral-700 lg:text-right">
                  <span className="lg:hidden">Sold </span>
                  {qty(m.units)}
                </span>
                <span className="num text-neutral-700 lg:text-right">
                  <span className="lg:hidden">for </span>
                  {formatGHS(m.sales)}
                </span>
                <span className="num text-neutral-700 lg:text-right">
                  <span className="lg:hidden">cost </span>
                  {m.cost === null ? "not known" : formatGHS(m.cost)}
                </span>
                <span className={`num font-semibold lg:text-right ${m.margin === null ? "text-neutral-500" : m.margin < 0 ? "text-danger-ink" : "text-teal-800"}`}>
                  {m.margin !== null && <span className="font-normal text-neutral-600 lg:hidden">kept </span>}
                  {m.margin === null ? "Add a cost to see" : `${formatGHS(m.margin)}${m.sales > 0 ? `, ${Math.round((100 * m.margin) / m.sales)}%` : ""}`}
                </span>
              </div>
            ))}
          </Panel>
        )}
        <p className="mt-3 text-[12.5px] text-neutral-600">
          Cost is what you paid on average when each sale was made. Sales are what customers were charged, after discounts. Each product stands on its own; this is not your profit, which also pays rent, wages and transport.
        </p>
      </>
    );
  }

  // ===================================================================
  // Activity: what changed (spec 7.2).
  function Activity() {
    const filtered = detail ?? undefined;
    return (
      <>
        <ViewSwitch
          label="Activity views"
          views={[
            { label: "Movements", href: invHref({ tab: "activity" }), current: activityView === "moves" },
            { label: waiting.length && canAdjust ? `Counts (${waiting.length} to approve)` : "Counts", href: invHref({ tab: "activity", view: "counts" }), current: activityView === "counts" },
            ...(canMove ? [{ label: onTheWay.length ? `Transfers (${onTheWay.length} on the way)` : "Transfers", href: invHref({ tab: "activity", view: "transfers" }), current: activityView === "transfers" }] : []),
          ]}
        />
        {activityView === "moves" && (
          <>
            {filtered && (
              <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px] text-neutral-700">
                <span>
                  Showing <strong className="text-ink">{filtered.name}</strong>
                </span>
                <Link href={invHref({ tab: "stock", item: filtered.itemId })} className="tap flex min-h-[44px] items-center font-semibold text-teal-800">
                  Open the product
                </Link>
                <Link href={invHref({ tab: "activity" })} className="tap flex min-h-[44px] items-center font-semibold text-teal-800">
                  Show every product
                </Link>
              </div>
            )}
            <MovementList list={moves} oneItem={!!filtered} />
            {moves.length === 150 && <p className="mt-3 text-[12.5px] text-neutral-600">The latest 150. Open a product to see its whole history.</p>}
          </>
        )}
        {activityView === "counts" && <Counts />}
        {activityView === "transfers" && <Transfers />}
      </>
    );
  }

  function Counts() {
    if (counts.length === 0)
      return (
        <EmptyState
          title="No stock counts yet."
          detail="Count the shelf on any phone. Anyone on your team can do it, and you approve what they find."
          action={
            <Link href="/inventory/count" className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal-700 px-4 text-[14px] font-bold text-white hover:bg-teal-800">
              Count stock
            </Link>
          }
        />
      );
    return (
      <div className="flex flex-col gap-3">
        {counts.map((c) => (
          <Panel key={c.id} className="px-5 py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className="text-[14.5px] font-semibold text-ink">
                {c.lines} {c.lines === 1 ? "product" : "products"} counted by {c.countedBy}
                {multi ? ` at ${c.place}` : ""}
              </p>
              <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-bold ${c.status === "waiting" ? "bg-gold-100 text-gold-700" : c.status === "posted" ? "bg-teal-50 text-teal-800" : "bg-neutral-100 text-neutral-700"}`}>
                {c.status === "waiting" ? "Waiting for approval" : c.status === "posted" ? "On the shelf" : "Turned down"}
              </span>
            </div>
            <p className="mt-0.5 text-[12.5px] text-neutral-600">
              {when(c.countedAt)}
              {c.decidedBy && c.status !== "waiting" ? ` · ${c.status === "posted" ? "approved" : "turned down"} by ${c.decidedBy}` : ""}
              {c.note ? ` · “${c.note}”` : ""}
            </p>
            <p className="mt-2 text-[13.5px] text-neutral-700">
              {c.differing === 0 ? "Every product matched the record." : `${c.differing} differed: ${formatGHS(c.writeDown)} short${c.writeUp > 0 ? `, ${formatGHS(c.writeUp)} more than recorded` : ""}.`}
            </p>
            {c.differences.length > 0 && (
              <div className="mt-2 overflow-hidden rounded-control border border-neutral-100">
                {c.differences.slice(0, 12).map((d, i) => (
                  <div key={i} className={`flex items-baseline justify-between gap-3 px-3 py-2 text-[13px] ${i ? "border-t border-neutral-100" : ""}`}>
                    <span className="min-w-0 text-ink">
                      {d.item}
                      <span className="text-neutral-600">
                        {" "}
                        · record {qty(d.expected)}, counted {qty(d.counted)}
                      </span>
                    </span>
                    <span className={`num flex-none font-semibold ${d.variance < 0 ? "text-danger-ink" : "text-teal-800"}`}>
                      {d.variance > 0 ? "+" : "−"}
                      {qty(Math.abs(d.variance))}
                      {d.value !== 0 ? ` (${formatGHS(Math.abs(d.value))})` : ""}
                    </span>
                  </div>
                ))}
                {c.differences.length > 12 && <p className="border-t border-neutral-100 px-3 py-2 text-[12.5px] text-neutral-600">And {c.differences.length - 12} more.</p>}
              </div>
            )}
            {c.status === "waiting" && canAdjust && (
              <div className="mt-3">
                {c.needsSecondPerson && <p className="mb-2 text-[12.5px] font-semibold text-gold-700">This writes off more than GHS 500, so it needs someone other than {c.countedBy} to approve it.</p>}
                <CountDecision
                  businessId={businessId}
                  countId={c.id}
                  blocked={c.needsSecondPerson && c.countedById === membershipId ? "You counted this one, so someone else on the team must approve it." : undefined}
                />
              </div>
            )}
          </Panel>
        ))}
      </div>
    );
  }

  function Transfers() {
    if (reachable.length < 2) return <EmptyState title="Moving stock needs a second place." detail="Once your business has two places, send stock between them here. Talk to us to add one." />;
    if (transfers.length === 0) return <EmptyState title="No stock has moved between your places yet." detail="Open Stock actions and choose Transfer stock. Someone at the other place counts the goods in." />;
    return (
      <div className="flex flex-col gap-3">
        {onTheWay.length > 0 && (
          <Link href="/inventory/arrivals" className="tap flex min-h-[44px] items-center justify-between gap-3 rounded-[18px] border border-line-brand bg-white px-5 py-3 text-[13.5px] font-semibold text-teal-800">
            <span>Whoever is at the other place counts the goods in on their phone.</span>
            <span className="flex-none underline">Open goods on the way</span>
          </Link>
        )}
        {transfers.map((t) => (
          <Panel key={t.id} className="px-5 py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className="text-[14.5px] font-semibold text-ink">
                {t.from} to {t.to}
              </p>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[12px] font-bold ${
                  t.status === "sent" ? "bg-gold-100 text-gold-700" : t.status === "received" && t.missingLines > 0 ? "bg-danger-tint text-danger-ink" : t.status === "received" ? "bg-teal-50 text-teal-800" : "bg-neutral-100 text-neutral-700"
                }`}
              >
                {t.status === "sent" ? "On the way" : t.status === "received" ? (t.missingLines > 0 ? "Arrived short" : "Arrived") : "Called back"}
              </span>
            </div>
            <p className="mt-0.5 text-[12.5px] text-neutral-600">
              Sent by {t.sentBy}, {when(t.sentAt)}
              {t.status === "received" && t.receivedAt ? ` · counted in by ${t.receivedBy ?? "a team member"}, ${when(t.receivedAt)}` : ""}
              {t.status === "cancelled" && t.cancelledAt ? ` · called back by ${t.cancelledBy ?? "a team member"}, ${when(t.cancelledAt)}` : ""}
            </p>
            {(t.note || t.receiveNote) && <p className="mt-1 text-[12.5px] text-neutral-700">{[t.note, t.receiveNote].filter(Boolean).map((n) => `“${n}”`).join(" · ")}</p>}
            <div className="mt-2 overflow-hidden rounded-control border border-neutral-100">
              {t.lines.map((l, i) => {
                const short = l.received !== null && l.received < l.sent;
                return (
                  <div key={l.itemId} className={`flex items-baseline justify-between gap-3 px-3 py-2 text-[13px] ${i ? "border-t border-neutral-100" : ""}`}>
                    <span className="min-w-0 text-ink">{l.item}</span>
                    <span className={`num flex-none ${short ? "font-semibold text-danger-ink" : "text-neutral-700"}`}>
                      {l.received === null ? `${qty(l.sent)} sent` : short ? `${qty(l.received)} of ${qty(l.sent)} arrived` : `${qty(l.sent)} arrived`}
                    </span>
                  </div>
                );
              })}
            </div>
            {t.status === "received" && t.missingLines > 0 && (
              <p className="mt-2 text-[13px] text-danger-ink">
                {t.missingValue > 0 ? `${formatGHS(t.missingValue)} written off` : "Written off"} at {t.to} as lost on the way.
              </p>
            )}
            {t.status === "sent" && canAdjust && (
              <div className="mt-2">
                <TransferCancel businessId={businessId} transferId={t.id} from={t.from} />
              </div>
            )}
          </Panel>
        ))}
      </div>
    );
  }

  // ===================================================================
  // Purchasing: what to buy, what is ordered, what came (spec 7.1).
  function Purchasing() {
    return (
      <>
        {reorder.length > 0 && canAdjust && (
          <section aria-label="Reorder queue" className="mb-5">
            <SectionTitle>What to reorder</SectionTitle>
            <div className="flex flex-col gap-3">
              {reorder.map((g) => (
                <Panel key={`${g.supplierId ?? "none"}-${g.placeId}`} className="border-gold-500/40 px-5 py-4">
                  <p className="text-[14.5px] font-semibold text-ink">
                    {g.supplier ? `From ${g.supplier}` : "No usual supplier yet"}
                    {multi ? <span className="font-normal text-neutral-600"> · for {g.place}</span> : null}
                  </p>
                  <div className="mt-2 overflow-hidden rounded-control border border-neutral-100">
                    {g.lines.map((l, i) => (
                      <div key={l.itemId} className={`flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-2 text-[13px] ${i ? "border-t border-neutral-100" : ""}`}>
                        <Link href={invHref({ tab: "stock", item: l.itemId })} className="min-w-0 font-semibold text-ink underline-offset-2 hover:underline">
                          {l.item}
                        </Link>
                        <span className="num text-neutral-700">
                          {qty(l.available)} left, reorder at {qty(l.lowAt)}
                          {l.onOrder > 0 ? `, ${qty(l.onOrder)} on order` : ""}
                          {l.quantity !== null ? ` · order ${qty(l.quantity)}` : ""}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3">
                    <PlaceOrder
                      businessId={businessId}
                      businessName={businessName}
                      places={actPlaces}
                      suppliers={supplierChoices}
                      draft={{ supplierId: g.supplierId, placeId: g.placeId, lines: g.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity, unitCost: l.unitCost })) }}
                    />
                  </div>
                </Panel>
              ))}
            </div>
          </section>
        )}
        <SectionTitle aside={openOrders.length ? <span className="text-[13px] text-neutral-600">{openOrders.length} open</span> : undefined}>Purchase orders</SectionTitle>
        {orders.length === 0 ? (
          <EmptyState
            title="No purchase orders yet."
            detail="Open Stock actions and choose Create purchase order to write up what you want from a supplier and send it on WhatsApp. When it comes, receive it against the order. An order adds nothing to your stock until it arrives."
          />
        ) : (
          <div className="flex flex-col gap-3">
            {orders.map((o) => {
              const anyReceived = o.lines.some((l) => l.received > 0);
              const late = o.status === "open" && o.expectedOn !== null && o.expectedOn < today;
              return (
                <Panel key={o.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <p className="text-[14.5px] font-semibold text-ink">
                      {o.number ?? "Order"} · {o.supplier}
                    </p>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[12px] font-bold ${
                        o.status === "open" ? (late ? "bg-danger-tint text-danger-ink" : anyReceived ? "bg-gold-100 text-gold-700" : "bg-info-light text-info-ink") : o.status === "received" ? "bg-teal-50 text-teal-800" : "bg-neutral-100 text-neutral-700"
                      }`}
                    >
                      {o.status === "open" ? (late ? "Late" : anyReceived ? "Part arrived" : "Waiting") : o.status === "received" ? "All arrived" : o.status === "closed" ? "Closed short" : "Cancelled"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[12.5px] text-neutral-600">
                    {[
                      `Ordered ${day(o.orderedAt)}${o.orderedBy ? ` by ${o.orderedBy}` : ""}`,
                      o.expectedOn && o.status === "open" ? `expected ${day(o.expectedOn)}` : null,
                      multi ? `to ${o.place}` : null,
                      o.total > 0 && canAdjust ? formatGHS(o.total) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {(o.note || o.closeNote) && <p className="mt-1 text-[12.5px] text-neutral-700">{[o.note, o.closeNote].filter(Boolean).map((n) => `“${n}”`).join(" · ")}</p>}
                  <div className="mt-2 overflow-hidden rounded-control border border-neutral-100">
                    {o.lines.map((l, i) => (
                      <div key={l.itemId} className={`flex items-baseline justify-between gap-3 px-3 py-2 text-[13px] ${i ? "border-t border-neutral-100" : ""}`}>
                        <span className="min-w-0 text-ink">{l.item}</span>
                        <span className={`num flex-none ${l.received >= l.ordered ? "text-teal-800" : o.status === "open" ? "text-neutral-700" : "font-semibold text-danger-ink"}`}>
                          {qty(l.received)} of {qty(l.ordered)}
                        </span>
                      </div>
                    ))}
                  </div>
                  {o.status === "open" && canAdjust && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <ReceiveStock
                        businessId={businessId}
                        places={actPlaces}
                        order={{
                          id: o.id,
                          number: o.number,
                          supplier: o.supplier,
                          placeId: o.placeId,
                          place: o.place,
                          lines: o.lines.map((l) => ({ itemId: l.itemId, remaining: Math.max(l.ordered - l.received, 0), unitCost: l.unitCost })),
                        }}
                      />
                      {o.supplierPhone && o.number && (
                        <a
                          href={whatsappLink(
                            o.supplierPhone,
                            orderMessage({
                              businessName,
                              number: o.number,
                              place: o.place,
                              expectedOn: o.expectedOn,
                              lines: o.lines.filter((l) => l.received < l.ordered).map((l) => ({ item: l.item, quantity: l.ordered - l.received })),
                            })
                          )}
                          target="_blank"
                          rel="noreferrer"
                          className="tap flex min-h-[44px] items-center rounded-control px-3 text-[13.5px] font-semibold text-teal-800 hover:bg-teal-50"
                        >
                          Send on WhatsApp
                        </a>
                      )}
                      <a href={`/api/documents/${o.id}/pdf`} target="_blank" rel="noreferrer" className="tap flex min-h-[44px] items-center rounded-control px-3 text-[13.5px] font-semibold text-teal-800 hover:bg-teal-50">
                        Download
                      </a>
                      <OrderClose businessId={businessId} documentId={o.id} anyReceived={anyReceived} />
                    </div>
                  )}
                </Panel>
              );
            })}
          </div>
        )}
      </>
    );
  }

  // ===================================================================
  // Suppliers (spec 7.3).
  function Suppliers() {
    return (
      <>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13.5px] text-neutral-700">
            {owedTotal > 0 && canAdjust ? (
              <>
                You owe suppliers <strong className="num text-ink">{formatGHS(owedTotal)}</strong> for deliveries not paid yet.
              </>
            ) : supplierList.length && canAdjust ? (
              "Every delivery with a cost is paid for."
            ) : null}
          </p>
          {canAdjust && <SupplierForm businessId={businessId} />}
        </div>
        {supplierList.length === 0 ? (
          <EmptyState title="No suppliers yet." detail="Add the people you buy from, with their WhatsApp number and when you pay them. Orders and deliveries then sit under each one." />
        ) : (
          <div className="flex flex-col gap-3">
            {supplierList.map((s) => (
              <Panel key={s.id} className="px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-ink">{s.name}</p>
                    <p className="text-[12.5px] text-neutral-600">{[s.contactName, s.phone, s.paymentTerms ? `Terms: ${s.paymentTerms}` : null].filter(Boolean).join(" · ") || "No contact details yet"}</p>
                  </div>
                  {canAdjust && <SupplierForm businessId={businessId} supplier={s} />}
                </div>
                {canAdjust && (
                  <div className="mt-3 grid grid-cols-3 gap-3 text-[12.5px] text-neutral-600">
                    <span>
                      <span className={`num block font-heading text-[17px] font-extrabold ${s.owed > 0 ? "text-danger-ink" : "text-ink-heading"}`}>{formatGHS(s.owed)}</span>
                      Owed
                    </span>
                    <span>
                      <span className="num block font-heading text-[17px] font-extrabold text-ink-heading">{formatGHS(s.onOrderValue)}</span>
                      {s.openOrders ? `On ${s.openOrders} open ${s.openOrders === 1 ? "order" : "orders"}` : "On order"}
                    </span>
                    <span>
                      <span className="num block font-heading text-[17px] font-extrabold text-ink-heading">{formatGHS(s.delivered90d)}</span>
                      Delivered, 90 days
                    </span>
                  </div>
                )}
                {s.unpaid.length > 0 && canAdjust && (
                  <div className="mt-3 overflow-hidden rounded-control border border-neutral-100">
                    {s.unpaid.map((u, i) => (
                      <div key={u.receiptId} className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-[13px] ${i ? "border-t border-neutral-100" : ""}`}>
                        <span className="min-w-0 text-ink">
                          Delivered {day(u.receivedAt)}
                          <span className="text-neutral-600">
                            {u.reference ? ` · ${u.reference}` : ""}
                            {multi ? ` · ${u.place}` : ""}
                          </span>
                        </span>
                        <span className="num font-semibold text-ink">{formatGHS(u.total)}</span>
                        <PayDelivery businessId={businessId} receiptId={u.receiptId} amount={u.total} />
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            ))}
          </div>
        )}
      </>
    );
  }
}
