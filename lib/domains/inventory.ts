import { supabaseServer } from "@/lib/supabase";

// Stock as the Inventory page reads it (Inventory Core plan, decision 10).
// On hand is the ledger summed (stock_balance, which leaves shop holds out);
// held is what open shop orders have set aside (stock_reserved); available
// is the difference, the figure a customer can still buy.

export interface Place {
  id: string;
  name: string;
}

export interface StockLine {
  itemId: string;
  name: string;
  /** product or service: a service nobody counts is not stock. */
  kind: string | null;
  category: string | null;
  sku: string | null;
  barcode: string | null;
  tracked: boolean;
  lowAt: number | null;
  /** What the till does when it runs out: none, soft or hard (0127). */
  rule: "none" | "soft" | "hard";
  /** One entry per place, in the order of `places`. */
  at: { onHand: number; held: number; available: number }[];
  onHand: number;
  held: number;
  available: number;
  lastMovedAt: string | null;
}

export interface Movement {
  id: string;
  at: string;
  kind: string;
  quantity: number;
  item: string;
  place: string;
  reason: string | null;
  who: string | null;
  till: string | null;
}

export const KIND_LABEL: Record<string, string> = {
  opening_balance: "Opening count",
  restock: "Goods came in",
  sale: "Sold",
  customer_return: "Returned",
  damage_loss: "Damaged or lost",
  count_correction: "Counted",
  transfer_in: "Moved in",
  transfer_out: "Moved out",
  reservation: "Held for a shop order",
  reservation_release: "Shop hold released",
};

/** The API hands back at most 1,000 rows a request, so a read that can be
 *  longer comes in pages of 1,000 until a short page says it is done. Each
 *  query is ordered on a unique key, so no row is skipped or read twice. */
export async function readAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<{ data: T[]; error: unknown }> {
  const SIZE = 1000;
  const all: T[] = [];
  for (let from = 0; ; from += SIZE) {
    const { data, error } = await page(from, from + SIZE - 1);
    if (error) return { data: all, error };
    all.push(...(data ?? []));
    if (!data || data.length < SIZE) return { data: all, error: null };
  }
}

export async function stockLevels(businessId: string): Promise<{ places: Place[]; lines: StockLine[] }> {
  const db = supabaseServer();
  const [locs, items, bal, res] = await Promise.all([
    db.from("location").select("id, name").eq("business_id", businessId).eq("active", true).order("created_at"),
    readAll<Record<string, unknown> & { id: string }>((a, b) =>
      db.from("catalogue_item").select("id, kind, name, category, sku, barcode, track_stock, low_stock_threshold, stock_enforcement").eq("business_id", businessId).eq("active", true).order("name").order("id").range(a, b)
    ),
    readAll<Record<string, unknown>>((a, b) =>
      db.from("stock_balance").select("location_id, item_id, quantity_on_hand, last_movement_at").eq("business_id", businessId).is("variant_id", null).order("location_id").order("item_id").range(a, b)
    ),
    readAll<Record<string, unknown>>((a, b) =>
      db.from("stock_reserved").select("location_id, item_id, quantity_reserved").eq("business_id", businessId).is("variant_id", null).order("location_id").order("item_id").range(a, b)
    ),
  ]);
  if (locs.error || items.error || bal.error || res.error) throw new Error("stock_unavailable");
  const places = (locs.data ?? []).map((l) => ({ id: l.id as string, name: l.name as string }));
  const key = (l: string, i: string) => `${l}:${i}`;
  const onHand = new Map<string, number>();
  const last = new Map<string, string>();
  for (const b of bal.data ?? []) {
    onHand.set(key(b.location_id as string, b.item_id as string), Number(b.quantity_on_hand));
    const prev = last.get(b.item_id as string);
    if (b.last_movement_at && (!prev || (b.last_movement_at as string) > prev)) last.set(b.item_id as string, b.last_movement_at as string);
  }
  // Holds are written negative and releases positive, so the open hold is
  // the negated sum, never below zero.
  const held = new Map<string, number>();
  for (const r of res.data ?? []) held.set(key(r.location_id as string, r.item_id as string), Math.max(0, -Number(r.quantity_reserved)));

  const lines = (items.data ?? []).map((it) => {
    const at = places.map((p) => {
      const h = onHand.get(key(p.id, it.id)) ?? 0;
      const d = held.get(key(p.id, it.id)) ?? 0;
      return { onHand: h, held: d, available: h - d };
    });
    const sum = (f: (x: (typeof at)[number]) => number) => at.reduce((n, x) => n + f(x), 0);
    return {
      itemId: it.id as string,
      name: it.name as string,
      kind: (it.kind as string | null) ?? null,
      category: (it.category as string | null) ?? null,
      sku: (it.sku as string | null) ?? null,
      barcode: (it.barcode as string | null) ?? null,
      tracked: Boolean(it.track_stock),
      lowAt: it.low_stock_threshold === null ? null : Number(it.low_stock_threshold),
      rule: (it.stock_enforcement === "soft" || it.stock_enforcement === "hard" ? it.stock_enforcement : "none") as StockLine["rule"],
      at,
      onHand: sum((x) => x.onHand),
      held: sum((x) => x.held),
      available: sum((x) => x.available),
      lastMovedAt: last.get(it.id as string) ?? null,
    };
  });
  return { places, lines };
}

/** Counts over every product in view, as stock_page works them out. */
export interface StockCounts {
  counted: number;
  low: number;
  out: number;
  /** Products with units held for Shop orders. */
  held: number;
  heldUnits: number;
  untracked: number;
  belowZero: number;
  /** Out at one place while another still has some. */
  outSomewhere: number;
  firstLow: string | null;
  firstOut: string | null;
  firstBelow: string | null;
}

export interface StockPageRow extends StockLine {
  /** Low at one of the places in view, against that place's own mark. */
  isLow: boolean;
  /** Each place's mark in force, in the order of the page's places. */
  lowAtPlace: (number | null)[];
}

export interface StockPage {
  placeIds: string[];
  counts: StockCounts;
  categories: string[];
  total: number;
  rows: StockPageRow[];
}

/** One page of stock worked out in the database (0199): search, category,
 *  status, order and page, with the counts for every product in view.
 *  Null until 0199 has run, so the page can fall back to reading it all. */
export async function stockPage(p: {
  businessId: string;
  placeIds: string[];
  q?: string;
  category?: string;
  show?: "all" | "low" | "out" | "held" | "untracked";
  sort?: "name" | "available" | "recent" | "urgency";
  limit?: number;
  offset?: number;
  placeMarks: boolean;
  itemId?: string;
}): Promise<StockPage | null> {
  const { data, error } = await supabaseServer().rpc("stock_page", {
    p: {
      business_id: p.businessId,
      location_ids: p.placeIds,
      q: p.q ?? "",
      category: p.category ?? "",
      show: p.show ?? "all",
      sort: p.sort ?? "name",
      limit: p.limit ?? 50,
      offset: p.offset ?? 0,
      place_marks: p.placeMarks,
      item_id: p.itemId ?? null,
    },
  });
  if (error) {
    // Before 0199 the function does not exist yet.
    if (error.code === "PGRST202" || /stock_page/.test(error.message ?? "")) return null;
    throw new Error("stock_unavailable");
  }
  const d = data as {
    places: string[];
    counts: Record<string, number | string | null> | null;
    categories: string[];
    total: number;
    rows: Array<Record<string, unknown> & { at: Array<Record<string, number | string | null>> }>;
  };
  const n = (v: unknown) => Number(v ?? 0);
  const c = d.counts ?? {};
  return {
    placeIds: d.places ?? [],
    categories: d.categories ?? [],
    total: n(d.total),
    counts: {
      counted: n(c.counted),
      low: n(c.low),
      out: n(c.out),
      held: n(c.held),
      heldUnits: n(c.held_units),
      untracked: n(c.untracked),
      belowZero: n(c.below_zero),
      outSomewhere: n(c.out_somewhere),
      firstLow: (c.first_low as string | null) ?? null,
      firstOut: (c.first_out as string | null) ?? null,
      firstBelow: (c.first_below as string | null) ?? null,
    },
    rows: (d.rows ?? []).map((r) => ({
      itemId: r.item_id as string,
      name: r.name as string,
      kind: null,
      category: (r.category as string | null) ?? null,
      sku: (r.sku as string | null) ?? null,
      barcode: (r.barcode as string | null) ?? null,
      tracked: Boolean(r.tracked),
      lowAt: r.low_at === null || r.low_at === undefined ? null : Number(r.low_at),
      rule: (r.rule === "soft" || r.rule === "hard" ? r.rule : "none") as StockLine["rule"],
      at: r.at.map((a) => ({ onHand: n(a.on_hand), held: n(a.held), available: n(a.available) })),
      lowAtPlace: r.at.map((a) => (a.low_at === null || a.low_at === undefined ? null : Number(a.low_at))),
      onHand: n(r.on_hand),
      held: n(r.held),
      available: n(r.available),
      lastMovedAt: (r.last_moved_at as string | null) ?? null,
      isLow: Boolean(r.is_low),
    })),
  };
}

export function isLow(l: StockLine) {
  return l.tracked && l.available > 0 && l.lowAt !== null && l.available <= l.lowAt;
}
export function isOut(l: StockLine) {
  return l.tracked && l.available <= 0;
}
/** Sold more than was on record at any place: an offline till, or goods
 *  that came in and were never received. Judged per place, because stock at
 *  one shop does not make a negative shelf at another true. */
export function isBelowZero(l: StockLine) {
  return l.tracked && l.at.some((a) => a.onHand < 0);
}

export async function recentMovements(
  businessId: string,
  opts: { itemId?: string; placeId?: string; limit?: number } = {}
): Promise<Movement[]> {
  let q = supabaseServer()
    .from("stock_movement")
    .select(
      "id, occurred_at, kind, quantity, reason, item:item_id(name), place:location_id(name), device:device_id(label), actor:actor_membership_id(person:person_id(full_name))"
    )
    .eq("business_id", businessId)
    .order("occurred_at", { ascending: false })
    .limit(opts.limit ?? 100);
  if (opts.itemId) q = q.eq("item_id", opts.itemId);
  if (opts.placeId) q = q.eq("location_id", opts.placeId);
  const { data, error } = await q;
  if (error) throw new Error("movements_unavailable");
  return (data ?? []).map((m) => {
    const one = <T,>(v: unknown) => (Array.isArray(v) ? v[0] : v) as T | null;
    const actor = one<{ person: unknown }>(m.actor);
    return {
      id: m.id as string,
      at: m.occurred_at as string,
      kind: m.kind as string,
      quantity: Number(m.quantity),
      item: one<{ name: string }>(m.item)?.name ?? "A product",
      place: one<{ name: string }>(m.place)?.name ?? "",
      reason: (m.reason as string | null) ?? null,
      who: one<{ full_name: string }>(actor?.person)?.full_name ?? null,
      till: one<{ label: string }>(m.device)?.label ?? null,
    };
  });
}

// ----- Stock counts (Inventory Core I4, 0129) ------------------------------

export interface CountLine {
  item: string;
  expected: number;
  counted: number;
  variance: number;
  value: number;
  reason: string | null;
}

export interface StockCountView {
  id: string;
  status: "waiting" | "posted" | "rejected";
  place: string;
  countedBy: string;
  countedById: string;
  decidedBy: string | null;
  countedAt: string;
  decidedAt: string | null;
  note: string | null;
  decisionNote: string | null;
  lines: number;
  differing: number;
  writeDown: number;
  writeUp: number;
  needsSecondPerson: boolean;
  /** Only the lines that differ, biggest loss first. */
  differences: CountLine[];
}

/** Waiting counts first, then the latest decided ones. Empty when 0129 has
 *  not been applied, so the page still works without it. */
export async function stockCounts(businessId: string, limit = 20): Promise<StockCountView[]> {
  const db = supabaseServer();
  const { data, error } = await db
    .from("stock_count")
    .select(
      "id, status, counted_at, decided_at, note, decision_note, lines, differing, write_down_value, write_up_value, needs_second_person, counted_by, place:location_id(name), counter:counted_by(person:person_id(full_name)), decider:decided_by(person:person_id(full_name))"
    )
    .eq("business_id", businessId)
    .order("counted_at", { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  const ids = data.map((c) => c.id as string);
  const { data: lineRows } = ids.length
    ? await db
        .from("stock_count_line")
        .select("count_id, expected, counted, variance, unit_value, reason, item:item_id(name)")
        .in("count_id", ids)
        .neq("variance", 0)
    : { data: [] };
  const one = <T,>(v: unknown) => (Array.isArray(v) ? v[0] : v) as T | null;
  const byCount = new Map<string, CountLine[]>();
  for (const l of lineRows ?? []) {
    const list = byCount.get(l.count_id as string) ?? [];
    const variance = Number(l.variance);
    list.push({
      item: one<{ name: string }>(l.item)?.name ?? "A product",
      expected: Number(l.expected),
      counted: Number(l.counted),
      variance,
      value: Math.round(variance * Number(l.unit_value ?? 0) * 100) / 100,
      reason: (l.reason as string | null) ?? null,
    });
    byCount.set(l.count_id as string, list);
  }
  const views = data.map((c) => ({
    id: c.id as string,
    status: c.status as StockCountView["status"],
    place: one<{ name: string }>(c.place)?.name ?? "",
    countedBy: one<{ full_name: string }>(one<{ person: unknown }>(c.counter)?.person)?.full_name ?? "A team member",
    countedById: c.counted_by as string,
    decidedBy: one<{ full_name: string }>(one<{ person: unknown }>(c.decider)?.person)?.full_name ?? null,
    countedAt: c.counted_at as string,
    decidedAt: (c.decided_at as string | null) ?? null,
    note: (c.note as string | null) ?? null,
    decisionNote: (c.decision_note as string | null) ?? null,
    lines: Number(c.lines),
    differing: Number(c.differing),
    writeDown: Number(c.write_down_value),
    writeUp: Number(c.write_up_value),
    needsSecondPerson: Boolean(c.needs_second_person),
    differences: (byCount.get(c.id as string) ?? []).sort((a, b) => a.value - b.value),
  }));
  return [...views.filter((v) => v.status === "waiting"), ...views.filter((v) => v.status !== "waiting")];
}

// ---------------------------------------------------------------------------
// Transfers between places (Advanced Inventory A1, 0131)
// ---------------------------------------------------------------------------

export interface TransferLine {
  itemId: string;
  item: string;
  sent: number;
  /** Null until it arrives. Never shown to the person receiving. */
  received: number | null;
}

export interface StockTransferView {
  id: string;
  status: "sent" | "received" | "cancelled";
  from: string;
  fromId: string;
  to: string;
  toId: string;
  sentBy: string;
  receivedBy: string | null;
  cancelledBy: string | null;
  sentAt: string;
  receivedAt: string | null;
  cancelledAt: string | null;
  note: string | null;
  receiveNote: string | null;
  missingLines: number;
  missingValue: number;
  lines: TransferLine[];
}

/** On the way first, then the latest that arrived or were called back.
 *  Empty when 0131 has not been applied, so the page still works without it. */
export async function stockTransfers(businessId: string, opts: { onTheWayOnly?: boolean; limit?: number } = {}): Promise<StockTransferView[]> {
  const db = supabaseServer();
  let query = db
    .from("stock_transfer")
    .select(
      "id, status, sent_at, received_at, cancelled_at, note, receive_note, missing_lines, missing_value, from_location_id, to_location_id, from:from_location_id(name), to:to_location_id(name), sender:sent_by(person:person_id(full_name)), receiver:received_by(person:person_id(full_name)), canceller:cancelled_by(person:person_id(full_name))"
    )
    .eq("business_id", businessId)
    .order("sent_at", { ascending: false })
    .limit(opts.limit ?? 30);
  if (opts.onTheWayOnly) query = query.eq("status", "sent");
  const { data, error } = await query;
  if (error || !data) return [];
  const ids = data.map((t) => t.id as string);
  const { data: lineRows } = ids.length
    ? await db.from("stock_transfer_line").select("transfer_id, item_id, sent, received, item:item_id(name)").in("transfer_id", ids)
    : { data: [] };
  const one = <T,>(v: unknown) => (Array.isArray(v) ? v[0] : v) as T | null;
  const who = (v: unknown) => one<{ full_name: string }>(one<{ person: unknown }>(v)?.person)?.full_name ?? null;
  const byTransfer = new Map<string, TransferLine[]>();
  for (const l of lineRows ?? []) {
    const list = byTransfer.get(l.transfer_id as string) ?? [];
    list.push({
      itemId: l.item_id as string,
      item: one<{ name: string }>(l.item)?.name ?? "A product",
      sent: Number(l.sent),
      received: l.received === null ? null : Number(l.received),
    });
    byTransfer.set(l.transfer_id as string, list);
  }
  const views: StockTransferView[] = data.map((t) => ({
    id: t.id as string,
    status: t.status as StockTransferView["status"],
    from: one<{ name: string }>(t.from)?.name ?? "",
    fromId: t.from_location_id as string,
    to: one<{ name: string }>(t.to)?.name ?? "",
    toId: t.to_location_id as string,
    sentBy: who(t.sender) ?? "A team member",
    receivedBy: who(t.receiver),
    cancelledBy: who(t.canceller),
    sentAt: t.sent_at as string,
    receivedAt: (t.received_at as string | null) ?? null,
    cancelledAt: (t.cancelled_at as string | null) ?? null,
    note: (t.note as string | null) ?? null,
    receiveNote: (t.receive_note as string | null) ?? null,
    missingLines: Number(t.missing_lines),
    missingValue: Number(t.missing_value),
    lines: (byTransfer.get(t.id as string) ?? []).sort((a, b) => a.item.localeCompare(b.item)),
  }));
  return [...views.filter((v) => v.status === "sent"), ...views.filter((v) => v.status !== "sent")];
}

// ---------------------------------------------------------------------------
// Suppliers and stock orders (Advanced Inventory A2, 0132)
// ---------------------------------------------------------------------------

export interface UnpaidDelivery {
  receiptId: string;
  receivedAt: string;
  total: number;
  reference: string | null;
  place: string;
}

export interface SupplierView {
  id: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  paymentTerms: string | null;
  notes: string | null;
  openOrders: number;
  onOrderValue: number;
  owed: number;
  delivered90d: number;
  lastDeliveryAt: string | null;
  unpaid: UnpaidDelivery[];
}

export interface StockOrderLineView {
  itemId: string;
  item: string;
  ordered: number;
  received: number;
  unitCost: number | null;
}

export interface StockOrderView {
  id: string;
  number: string | null;
  supplierId: string;
  supplier: string;
  supplierPhone: string | null;
  placeId: string;
  place: string;
  status: "open" | "received" | "closed" | "cancelled";
  expectedOn: string | null;
  note: string | null;
  orderedBy: string | null;
  orderedAt: string;
  receivedAt: string | null;
  closedAt: string | null;
  closeNote: string | null;
  total: number;
  lines: StockOrderLineView[];
}

/** Every active supplier with what is on order, owed and delivered, most
 *  owed first. Empty when 0132 has not been applied. */
export async function suppliers(businessId: string): Promise<SupplierView[]> {
  const db = supabaseServer();
  const [rows, ledger, unpaidRows] = await Promise.all([
    db.from("supplier").select("id, name, contact_name, phone_e164, payment_terms, notes").eq("business_id", businessId).eq("active", true).order("name"),
    db.rpc("supplier_ledger", { p_business: businessId }),
    db
      .from("stock_receipt")
      .select("id, supplier_id, received_at, total_cost, reference, place:location_id(name)")
      .eq("business_id", businessId)
      .not("supplier_id", "is", null)
      .gt("total_cost", 0)
      .order("received_at", { ascending: false })
      .limit(300),
  ]);
  if (rows.error || ledger.error || !rows.data) return [];
  const ids = (unpaidRows.data ?? []).map((r) => r.id as string);
  const { data: paidRows } = ids.length
    ? await db.from("financial_event").select("source_id").eq("source_type", "stock_receipt").eq("kind", "expense").in("source_id", ids)
    : { data: [] };
  const paid = new Set((paidRows ?? []).map((r) => r.source_id as string));
  const one = <T,>(v: unknown) => (Array.isArray(v) ? v[0] : v) as T | null;
  const unpaidBy = new Map<string, UnpaidDelivery[]>();
  for (const r of unpaidRows.data ?? []) {
    if (paid.has(r.id as string)) continue;
    const list = unpaidBy.get(r.supplier_id as string) ?? [];
    list.push({
      receiptId: r.id as string,
      receivedAt: r.received_at as string,
      total: Number(r.total_cost),
      reference: (r.reference as string | null) ?? null,
      place: one<{ name: string }>(r.place)?.name ?? "",
    });
    unpaidBy.set(r.supplier_id as string, list);
  }
  const figures = new Map(
    ((ledger.data ?? []) as Record<string, unknown>[]).map((l) => [l.supplier_id as string, l])
  );
  return rows.data
    .map((s) => {
      const f = figures.get(s.id as string) ?? {};
      return {
        id: s.id as string,
        name: s.name as string,
        contactName: (s.contact_name as string | null) ?? null,
        phone: (s.phone_e164 as string | null) ?? null,
        paymentTerms: (s.payment_terms as string | null) ?? null,
        notes: (s.notes as string | null) ?? null,
        openOrders: Number(f.open_orders ?? 0),
        onOrderValue: Number(f.on_order_value ?? 0),
        owed: Number(f.owed ?? 0),
        delivered90d: Number(f.delivered_90d ?? 0),
        lastDeliveryAt: (f.last_delivery_at as string | null) ?? null,
        unpaid: (unpaidBy.get(s.id as string) ?? []).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt)),
      };
    })
    .sort((a, b) => b.owed - a.owed || b.onOrderValue - a.onOrderValue || a.name.localeCompare(b.name));
}

/** Open orders first, then the latest finished ones. */
export async function stockOrders(businessId: string, limit = 30): Promise<StockOrderView[]> {
  const db = supabaseServer();
  const { data, error } = await db
    .from("stock_order")
    .select(
      "document_id, supplier_id, location_id, status, expected_on, note, ordered_at, received_at, closed_at, close_note, doc:document!stock_order_document_id_fkey(number, total), supplier:supplier_id(name, phone_e164), place:location_id(name), orderer:ordered_by(person:person_id(full_name))"
    )
    .eq("business_id", businessId)
    .order("ordered_at", { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  const ids = data.map((o) => o.document_id as string);
  const { data: lineRows } = ids.length
    ? await db.from("stock_order_line").select("document_id, item_id, ordered, received, unit_cost, item:item_id(name)").in("document_id", ids)
    : { data: [] };
  const one = <T,>(v: unknown) => (Array.isArray(v) ? v[0] : v) as T | null;
  const byOrder = new Map<string, StockOrderLineView[]>();
  for (const l of lineRows ?? []) {
    const list = byOrder.get(l.document_id as string) ?? [];
    list.push({
      itemId: l.item_id as string,
      item: one<{ name: string }>(l.item)?.name ?? "A product",
      ordered: Number(l.ordered),
      received: Number(l.received),
      unitCost: l.unit_cost === null ? null : Number(l.unit_cost),
    });
    byOrder.set(l.document_id as string, list);
  }
  const views: StockOrderView[] = data.map((o) => {
    const doc = one<{ number: string | null; total: number | string | null }>(o.doc);
    const sup = one<{ name: string; phone_e164: string | null }>(o.supplier);
    return {
      id: o.document_id as string,
      number: doc?.number ?? null,
      supplierId: o.supplier_id as string,
      supplier: sup?.name ?? "A supplier",
      supplierPhone: sup?.phone_e164 ?? null,
      placeId: o.location_id as string,
      place: one<{ name: string }>(o.place)?.name ?? "",
      status: o.status as StockOrderView["status"],
      expectedOn: (o.expected_on as string | null) ?? null,
      note: (o.note as string | null) ?? null,
      orderedBy: one<{ full_name: string }>(one<{ person: unknown }>(o.orderer)?.person)?.full_name ?? null,
      orderedAt: o.ordered_at as string,
      receivedAt: (o.received_at as string | null) ?? null,
      closedAt: (o.closed_at as string | null) ?? null,
      closeNote: (o.close_note as string | null) ?? null,
      total: Number(doc?.total ?? 0),
      lines: (byOrder.get(o.document_id as string) ?? []).sort((a, b) => a.item.localeCompare(b.item)),
    };
  });
  return [...views.filter((v) => v.status === "open"), ...views.filter((v) => v.status !== "open")];
}

// ---------------------------------------------------------------------------
// Reorder rules (Advanced Inventory A3, 0133)
// ---------------------------------------------------------------------------

export interface ReorderLine {
  itemId: string;
  item: string;
  available: number;
  lowAt: number;
  onOrder: number;
  /** The rule's quantity, or null when the owner decides each time. */
  quantity: number | null;
  unitCost: number | null;
}

export interface ReorderGroup {
  supplierId: string | null;
  supplier: string | null;
  placeId: string;
  place: string;
  lines: ReorderLine[];
}

/** What is at or under its low mark and not already on order, grouped by
 *  usual supplier and place: one draft order per group. */
export async function reorderGroups(businessId: string): Promise<ReorderGroup[]> {
  const db = supabaseServer();
  const { data, error } = await db.rpc("reorder_suggestions", { p_business: businessId });
  if (error || !data || data.length === 0) return [];
  const rows = data as { location_id: string; item_id: string; available: number; low_at: number; on_order: number; reorder_quantity: number | null; supplier_id: string | null; unit_cost: number | null }[];
  const itemIds = Array.from(new Set(rows.map((r) => r.item_id)));
  const supIds = Array.from(new Set(rows.map((r) => r.supplier_id).filter(Boolean))) as string[];
  const placeIds = Array.from(new Set(rows.map((r) => r.location_id)));
  const [items, sups, places] = await Promise.all([
    db.from("catalogue_item").select("id, name").in("id", itemIds),
    supIds.length ? db.from("supplier").select("id, name").in("id", supIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    db.from("location").select("id, name").in("id", placeIds),
  ]);
  const name = (list: { id: unknown; name: unknown }[] | null | undefined) => new Map((list ?? []).map((x) => [x.id as string, x.name as string]));
  const itemName = name(items.data), supName = name(sups.data), placeName = name(places.data);
  const groups = new Map<string, ReorderGroup>();
  for (const r of rows) {
    const key = `${r.supplier_id ?? "none"}|${r.location_id}`;
    const g = groups.get(key) ?? {
      supplierId: r.supplier_id,
      supplier: r.supplier_id ? supName.get(r.supplier_id) ?? null : null,
      placeId: r.location_id,
      place: placeName.get(r.location_id) ?? "",
      lines: [],
    };
    g.lines.push({
      itemId: r.item_id,
      item: itemName.get(r.item_id) ?? "A product",
      available: Number(r.available),
      lowAt: Number(r.low_at),
      onOrder: Number(r.on_order),
      quantity: r.reorder_quantity === null ? null : Number(r.reorder_quantity),
      unitCost: r.unit_cost === null ? null : Number(r.unit_cost),
    });
    groups.set(key, g);
  }
  return Array.from(groups.values())
    .map((g) => ({ ...g, lines: g.lines.sort((a, b) => a.item.localeCompare(b.item)) }))
    .sort((a, b) => (a.supplier === null ? 1 : b.supplier === null ? -1 : a.supplier.localeCompare(b.supplier)) || a.place.localeCompare(b.place));
}

// ---------------------------------------------------------------------------
// Expiry dates and batches (Advanced Inventory A5, 0137)
// ---------------------------------------------------------------------------

export interface ExpiryRow {
  batchId: string;
  item: string;
  itemId: string;
  place: string;
  placeId: string;
  batchCode: string | null;
  expiresOn: string;
  daysLeft: number;
  quantity: number;
  value: number;
}

export interface ExpirySummary {
  expiredBatches: number;
  expiredValue: number;
  soonBatches: number;
  soonValue: number;
  unknownQuantity: number;
}

/** Batches expired or expiring within the window, oldest first. Empty
 *  without 0137. */
export async function expiryRows(businessId: string, days = 30): Promise<ExpiryRow[]> {
  const db = supabaseServer();
  const { data, error } = await db.rpc("expiry_report", { p_business: businessId, p_days: days });
  if (error || !data || data.length === 0) return [];
  const rows = data as { batch_id: string; location_id: string; item_id: string; batch_code: string | null; expires_on: string; days_left: number; quantity: number; unit_value: number }[];
  const [items, places] = await Promise.all([
    db.from("catalogue_item").select("id, name").in("id", Array.from(new Set(rows.map((r) => r.item_id)))),
    db.from("location").select("id, name").in("id", Array.from(new Set(rows.map((r) => r.location_id)))),
  ]);
  const itemName = new Map((items.data ?? []).map((x) => [x.id as string, x.name as string]));
  const placeName = new Map((places.data ?? []).map((x) => [x.id as string, x.name as string]));
  return rows.map((r) => ({
    batchId: r.batch_id,
    item: itemName.get(r.item_id) ?? "A product",
    itemId: r.item_id,
    place: placeName.get(r.location_id) ?? "",
    placeId: r.location_id,
    batchCode: r.batch_code,
    expiresOn: r.expires_on,
    daysLeft: Number(r.days_left),
    quantity: Number(r.quantity),
    value: Math.round(Number(r.quantity) * Number(r.unit_value) * 100) / 100,
  }));
}

export interface UndatedRow {
  itemId: string;
  item: string;
  placeId: string;
  place: string;
  quantity: number;
}

/** Stock of expiring products with no date yet, by product and place: what
 *  was on the shelf when dates were switched on, or came in without one.
 *  Dated with date_shelf_stock (0222). Largest first. */
export async function undatedStock(businessId: string): Promise<UndatedRow[]> {
  const db = supabaseServer();
  const { data: pools } = await db
    .from("stock_batch")
    .select("id, item_id, location_id")
    .eq("business_id", businessId)
    .is("expires_on", null)
    .is("batch_code", null)
    .limit(500);
  if (!pools || pools.length === 0) return [];
  const { data: moves } = await db.from("stock_batch_movement").select("batch_id, quantity").in("batch_id", pools.map((p) => p.id as string));
  const left = new Map<string, number>();
  for (const m of moves ?? []) left.set(m.batch_id as string, (left.get(m.batch_id as string) ?? 0) + Number(m.quantity));
  const live = pools.filter((p) => (left.get(p.id as string) ?? 0) > 0);
  if (live.length === 0) return [];
  const [items, places] = await Promise.all([
    db.from("catalogue_item").select("id, name, tracks_expiry").in("id", Array.from(new Set(live.map((p) => p.item_id as string)))),
    db.from("location").select("id, name").in("id", Array.from(new Set(live.map((p) => p.location_id as string)))),
  ]);
  const item = new Map((items.data ?? []).filter((x) => x.tracks_expiry).map((x) => [x.id as string, x.name as string]));
  const placeName = new Map((places.data ?? []).map((x) => [x.id as string, x.name as string]));
  return live
    .filter((p) => item.has(p.item_id as string))
    .map((p) => ({
      itemId: p.item_id as string,
      item: item.get(p.item_id as string) as string,
      placeId: p.location_id as string,
      place: placeName.get(p.location_id as string) ?? "",
      quantity: Math.round((left.get(p.id as string) ?? 0) * 1000) / 1000,
    }))
    .sort((a, b) => b.quantity - a.quantity);
}

export async function expirySummary(businessId: string): Promise<ExpirySummary | null> {
  const { data, error } = await supabaseServer().rpc("expiry_summary", { p_business: businessId });
  if (error || !data) return null;
  const s = data as Record<string, number>;
  return {
    expiredBatches: Number(s.expired_batches ?? 0),
    expiredValue: Number(s.expired_value ?? 0),
    soonBatches: Number(s.soon_batches ?? 0),
    soonValue: Number(s.soon_value ?? 0),
    unknownQuantity: Number(s.unknown_quantity ?? 0),
  };
}

// ---------------------------------------------------------------------------
// Stock value and margin (Advanced Inventory A6, 0138)
// ---------------------------------------------------------------------------

export interface PlaceValue {
  placeId: string;
  units: number;
  atCost: number;
  atPrice: number;
  products: number;
  uncosted: number;
}

export interface ProductMargin {
  itemId: string;
  name: string;
  units: number;
  sales: number;
  /** Null when the product has no cost: sales are shown, a margin is not. */
  unitCost: number | null;
  cost: number | null;
  margin: number | null;
}

export async function stockValue(businessId: string): Promise<PlaceValue[]> {
  const { data, error } = await supabaseServer().rpc("stock_value", { p_business: businessId });
  if (error || !data) return [];
  return (data as Record<string, unknown>[]).map((r) => ({
    placeId: r.location_id as string,
    units: Number(r.units),
    atCost: Number(r.at_cost),
    atPrice: Number(r.at_price),
    products: Number(r.products),
    uncosted: Number(r.uncosted_products),
  }));
}

/** Products sold in the period, best margin first, those with no cost last. */
export async function productMargins(businessId: string, from: string, to: string): Promise<ProductMargin[]> {
  const { data, error } = await supabaseServer().rpc("product_margins", { p_business: businessId, p_from: from, p_to: to });
  if (error || !data) return [];
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return (data as Record<string, unknown>[])
    .map((r) => ({
      itemId: r.item_id as string,
      name: r.name as string,
      units: Number(r.units),
      sales: Number(r.sales),
      unitCost: n(r.unit_cost),
      cost: n(r.cost),
      margin: n(r.margin),
    }))
    .sort((a, b) => (a.margin === null ? 1 : b.margin === null ? -1 : b.margin - a.margin) || b.sales - a.sales);
}

/** stock_page worked out in memory from a full read, for a database where
 *  0199 has not run yet. Same rules, same shape; the page cannot tell. */
export function memoryStockPage(
  full: { places: Place[]; lines: StockLine[] },
  p: {
    placeIds: string[];
    q?: string;
    category?: string;
    show?: "all" | "low" | "out" | "held" | "untracked";
    sort?: "name" | "available" | "recent" | "urgency";
    limit?: number;
    offset?: number;
    itemId?: string;
  },
  marks: Map<string, number>
): StockPage {
  const idx = full.places.map((pl, i) => (p.placeIds.includes(pl.id) ? i : -1)).filter((i) => i >= 0);
  const placeIds = idx.map((i) => full.places[i].id);
  const rows: StockPageRow[] = full.lines
    .filter((l) => (l.tracked || l.kind !== "service") && (!p.itemId || l.itemId === p.itemId))
    .map((l) => {
      const at = idx.map((i) => l.at[i]);
      const lowAtPlace = placeIds.map((id) => marks.get(`${id}|${l.itemId}`) ?? l.lowAt);
      const sum = (f: (x: (typeof at)[number]) => number) => at.reduce((n, x) => n + f(x), 0);
      const available = sum((x) => x.available);
      const lowSomewhere = at.some((a, j) => lowAtPlace[j] !== null && a.available > 0 && a.available <= (lowAtPlace[j] as number));
      const lastMovedAt = l.lastMovedAt;
      return { ...l, at, lowAtPlace, onHand: sum((x) => x.onHand), held: sum((x) => x.held), available, lastMovedAt, isLow: l.tracked && available > 0 && lowSomewhere };
    });
  const isOutRow = (r: StockPageRow) => r.tracked && r.available <= 0;
  const isBelow = (r: StockPageRow) => r.tracked && r.at.some((a) => a.onHand < 0);
  const first = (xs: StockPageRow[]) => (xs.length ? xs.map((x) => x.name).sort()[0] : null);
  const tracked = rows.filter((r) => r.tracked);
  const counts: StockCounts = {
    counted: tracked.length,
    low: rows.filter((r) => r.isLow).length,
    out: rows.filter(isOutRow).length,
    held: tracked.filter((r) => r.held > 0).length,
    heldUnits: tracked.reduce((n, r) => n + r.held, 0),
    untracked: rows.length - tracked.length,
    belowZero: rows.filter(isBelow).length,
    outSomewhere: placeIds.length > 1 ? tracked.filter((r) => !isOutRow(r) && r.at.some((a) => a.available <= 0)).length : 0,
    firstLow: first(rows.filter((r) => r.isLow)),
    firstOut: first(rows.filter(isOutRow)),
    firstBelow: first(rows.filter(isBelow)),
  };
  const needle = (p.q ?? "").trim().toLowerCase();
  const show = p.show ?? "all";
  const matched = rows.filter(
    (r) =>
      (!needle || r.name.toLowerCase().includes(needle) || (r.sku ?? "").toLowerCase().includes(needle) || (r.barcode ?? "").toLowerCase().includes(needle)) &&
      (!p.category || r.category === p.category) &&
      (show === "low" ? r.isLow : show === "out" ? isOutRow(r) : show === "held" ? r.tracked && r.held > 0 : show === "untracked" ? !r.tracked : r.tracked || !!p.itemId)
  );
  const urgency = (r: StockPageRow) => (isBelow(r) ? 0 : isOutRow(r) ? 1 : r.isLow ? 2 : 3);
  const byName = (a: StockPageRow, b: StockPageRow) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.itemId.localeCompare(b.itemId);
  const recent = (a: StockPageRow, b: StockPageRow) => (b.lastMovedAt ?? "").localeCompare(a.lastMovedAt ?? "");
  const sort = p.sort ?? "name";
  matched.sort((a, b) =>
    sort === "urgency" ? urgency(a) - urgency(b) || recent(a, b) || byName(a, b) : sort === "available" ? a.available - b.available || byName(a, b) : sort === "recent" ? recent(a, b) || byName(a, b) : byName(a, b)
  );
  const offset = p.offset ?? 0;
  const limit = Math.min(Math.max(p.limit ?? 50, 1), 200);
  return {
    placeIds,
    counts,
    categories: Array.from(new Set(rows.map((r) => r.category).filter((c): c is string => !!c))).sort(),
    total: matched.length,
    rows: matched.slice(offset, offset + limit),
  };
}
