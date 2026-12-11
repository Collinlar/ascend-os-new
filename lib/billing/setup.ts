// Asking Ascend for help (round 6, S1): a business's setup requests, the
// quote Ascend wrote for each, and what happened to it. The words for each
// answer live here so the owner's page and the Control Center say the same
// thing. Before 0159 there are no requests, and every reader returns empty.

import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { toQuote, type Quote } from "@/lib/billing/quote";

export const WANTS: Array<{ key: string; label: string }> = [
  { key: "sell_in_person", label: "Selling at the counter" },
  { key: "shop", label: "My online Shop" },
  { key: "services", label: "Services and bookings" },
  { key: "documents", label: "Quotes, invoices and receipts" },
  { key: "another_place", label: "Another place or branch" },
  { key: "move_records", label: "Moving my records in" },
  { key: "printing", label: "Printed receipts" },
];

export const PRODUCT_COUNTS: Array<{ key: string; label: string }> = [
  { key: "under_50", label: "Fewer than 50" },
  { key: "50_to_200", label: "50 to 200" },
  { key: "200_to_1000", label: "200 to 1,000" },
  { key: "over_1000", label: "More than 1,000" },
  { key: "not_sure", label: "Not sure" },
];

export const RECORDS_NOW: Array<{ key: string; label: string }> = [
  { key: "nowhere", label: "Nowhere yet, it is in my head" },
  { key: "paper", label: "In a book or on paper" },
  { key: "phone_photos", label: "Photos on my phone" },
  { key: "excel", label: "In Excel or Google Sheets" },
  { key: "another_system", label: "In another app or till" },
];

export const DELIVERY_WAYS: Array<{ key: string; label: string }> = [
  { key: "remote", label: "Remotely, by phone and WhatsApp" },
  { key: "visit", label: "A visit to my place" },
  { key: "either", label: "Either is fine" },
];

/** The human work a merchant can ask Ascend for (spec v1.0, section 10;
 *  0202). Asking for one is not buying it: the quote says what is in it. */
export const HELP_SCOPES: Array<{ key: string; label: string; detail: string }> = [
  { key: "mapping", label: "Matching my list to Ascend", detail: "Your file's columns, names and prices put in the right places" },
  { key: "migration", label: "Moving from my old system", detail: "Products and records out of another app or till" },
  { key: "stocktaking", label: "Counting my stock", detail: "Opening stock counted and entered, at your place" },
  { key: "photography", label: "Taking product photos", detail: "Photos for your Shop, taken at your place" },
  { key: "training", label: "Training my staff", detail: "Your team shown how to sell and keep stock" },
  { key: "deployment", label: "Setting up my till and devices", detail: "Phones, tablets, printers and scanners working with Ascend" },
];

export const labelOf = (list: Array<{ key: string; label: string }>, key: string | null) => list.find((x) => x.key === key)?.label ?? null;

export type RequestStatus = "new" | "quoted" | "accepted" | "declined" | "withdrawn";

export interface SetupRequest {
  id: string;
  reference: string;
  sku: string;
  wants: string[];
  productCount: string | null;
  recordsNow: string | null;
  places: number | null;
  deliveryWay: string | null;
  city: string | null;
  note: string | null;
  status: RequestStatus;
  createdAt: string;
  askedAgainAt: string | null;
  declineReason: string | null;
  /** The latest quote Ascend wrote for it, whatever its state. */
  quote: (Quote & { status: string; orderId: string | null }) | null;
  /** Delivery (S3, 0161): Ascend said it is ready, the owner asked for a
   *  correction, or accepted it. All null before 0161. */
  readyAt: string | null;
  readyNote: string | null;
  correctionAt: string | null;
  correctionNote: string | null;
  deliveredAt: string | null;
  /** What help, which system and which place (0202). Empty before 0202. */
  helpScope: string[];
  currentSystem: string | null;
  locationName: string | null;
  /** The order the accepted quote made, when there is one. */
  order: { id: string; reference: string; status: string; deliveryStatus: string | null } | null;
}

export const REQUEST_COLUMNS =
  "id, business_id, reference, sku, wants, product_count, records_now, places, delivery_way, city, note, status, created_at, asked_again_at, decline_reason, offer_rule_id, handled_at";

export function toRequest(
  r: Record<string, unknown>,
  quoteRow: Record<string, unknown> | null,
  orderRow: Record<string, unknown> | null,
): SetupRequest {
  return {
    id: r.id as string,
    reference: r.reference as string,
    sku: r.sku as string,
    wants: (r.wants as string[]) ?? [],
    productCount: (r.product_count as string) ?? null,
    recordsNow: (r.records_now as string) ?? null,
    places: (r.places as number) ?? null,
    deliveryWay: (r.delivery_way as string) ?? null,
    city: (r.city as string) ?? null,
    note: (r.note as string) ?? null,
    status: r.status as RequestStatus,
    createdAt: r.created_at as string,
    askedAgainAt: (r.asked_again_at as string) ?? null,
    declineReason: (r.decline_reason as string) ?? null,
    readyAt: (r.ready_at as string) ?? null,
    readyNote: (r.ready_note as string) ?? null,
    correctionAt: (r.correction_at as string) ?? null,
    correctionNote: (r.correction_note as string) ?? null,
    deliveredAt: (r.delivered_at as string) ?? null,
    helpScope: (r.help_scope as string[]) ?? [],
    currentSystem: (r.current_system as string) ?? null,
    locationName: ((r.help_location as { name?: string } | null)?.name as string) ?? null,
    quote: quoteRow ? { ...toQuote(quoteRow), status: quoteRow.status as string, orderId: (quoteRow.order_id as string) ?? null } : null,
    order: orderRow
      ? { id: orderRow.id as string, reference: orderRow.reference as string, status: orderRow.status as string, deliveryStatus: (orderRow.delivery_status as string) ?? null }
      : null,
  };
}

/** Each request's latest quote, and the order an accepted quote made. */
export async function withQuotes(rows: Array<Record<string, unknown>>): Promise<SetupRequest[]> {
  if (rows.length === 0) return [];
  const db = supabaseServer();
  const { data: quotes } = await db
    .from("ascend_quote")
    .select("*")
    .in("setup_request_id", rows.map((r) => r.id as string))
    .order("created_at", { ascending: false });
  const latest = new Map<string, Record<string, unknown>>();
  for (const qr of (quotes ?? []) as Array<Record<string, unknown>>) {
    const k = qr.setup_request_id as string;
    if (!latest.has(k)) latest.set(k, qr);
  }
  const orderIds = Array.from(latest.values()).map((qr) => qr.order_id as string | null).filter((x): x is string => !!x);
  const { data: orders } = orderIds.length
    ? await db.from("ascend_order").select("id, reference, status, delivery_status").in("id", orderIds)
    : { data: [] as Array<Record<string, unknown>> };
  const byId = new Map(((orders ?? []) as Array<Record<string, unknown>>).map((o) => [o.id as string, o]));
  // The delivery steps, read apart so the rest still works before 0161.
  const { data: steps } = await db
    .from("setup_request")
    .select("id, ready_at, ready_note, correction_at, correction_note, delivered_at")
    .in("id", rows.map((r) => r.id as string));
  const stepOf = new Map(((steps ?? []) as Array<Record<string, unknown>>).map((x) => [x.id as string, x]));
  // What help, which system and which place: 0202, read apart the same way.
  const { data: help } = await db
    .from("setup_request")
    .select("id, help_scope, current_system, help_location:location_id(name)")
    .in("id", rows.map((r) => r.id as string));
  for (const x of (help ?? []) as Array<Record<string, unknown>>) stepOf.set(x.id as string, { ...(stepOf.get(x.id as string) ?? {}), ...x });
  return rows.map((r) => {
    const qr = latest.get(r.id as string) ?? null;
    return toRequest({ ...r, ...(stepOf.get(r.id as string) ?? {}) }, qr, qr?.order_id ? byId.get(qr.order_id as string) ?? null : null);
  });
}

/** A business's requests, newest first. Null before 0159. */
export async function loadSetupRequests(businessId: string, limit = 30): Promise<SetupRequest[] | null> {
  const db = supabaseServer();
  const { data, error } = await db
    .from("setup_request")
    .select(REQUEST_COLUMNS)
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return null;
  return withQuotes((data ?? []) as Array<Record<string, unknown>>);
}

/** The request the owner's page shows for an offer: the open one, or else
 *  the latest, unless its order was cancelled (then they can ask again). */
export function currentFor(requests: SetupRequest[], sku: string): SetupRequest | null {
  const mine = requests.filter((r) => r.sku === sku);
  const open = mine.find((r) => r.status === "new" || r.status === "quoted");
  if (open) return open;
  const last = mine[0] ?? null;
  if (!last) return null;
  if (last.status === "withdrawn") return null;
  if (last.status === "accepted" && last.order?.status === "cancelled") return null;
  return last;
}

/** How the owner sees a request, in a few words. */
export function requestState(r: SetupRequest): { label: string; tone: "teal" | "warn" | "mute" | "info" } {
  if (r.status === "new") return { label: r.askedAgainAt ? "Asked for a fresh quote" : "Ascend is writing your quote", tone: "info" };
  if (r.status === "quoted") {
    const live = r.quote && r.quote.status === "open" && new Date(r.quote.heldUntil).getTime() > Date.now();
    return live ? { label: "Your quote is ready", tone: "teal" } : { label: "Quote no longer held", tone: "warn" };
  }
  if (r.status === "accepted") {
    if (r.order?.status === "waiting") return { label: "Waiting for your payment", tone: "warn" };
    if (r.deliveredAt || r.order?.deliveryStatus === "delivered") return { label: "Delivered", tone: "teal" };
    if (r.readyAt) return { label: "Ready for you to check", tone: "warn" };
    if (r.correctionAt) return { label: "Ascend is fixing what you asked", tone: "info" };
    return { label: "Paid, Ascend is preparing it", tone: "teal" };
  }
  if (r.status === "declined") return { label: "Ascend could not take this on", tone: "mute" };
  return { label: "Withdrawn", tone: "mute" };
}

// ---------------------------------------------------------------------------
// Operator access (round 6, S2): who Ascend proposed, whether the owner let
// them in, and until when. An approved assignment past its end date is
// shown as ended: the membership already stopped by itself.
// ---------------------------------------------------------------------------

export type AssignmentState = "proposed" | "active" | "expired" | "declined" | "revoked" | "withdrawn" | "ended" | "stopped";

/** A field partner doing the setup (round 7, F3): what the owner sees to
 *  check them, the same as the public verify page. */
export interface AssignmentPartner {
  agentCode: string;
  displayName: string;
  territory: string;
  photoUrl: string | null;
}

export interface Assignment {
  id: string;
  requestId: string;
  businessId: string;
  operatorPersonId: string;
  operatorName: string;
  days: number;
  note: string | null;
  state: AssignmentState;
  proposedAt: string;
  endsAt: string | null;
  endedAt: string | null;
  endReason: string | null;
  /** Who asked: Ascend, or the partner who brought the business (0166). */
  askedBy: "ascend" | "partner";
  partner: AssignmentPartner | null;
}

const BASE_COLUMNS = "id, business_id, setup_request_id, operator_person_id, days, note, status, proposed_at, ends_at, ended_at, end_reason, operator:operator_person_id(full_name)";
/** With the partner (0166); readers fall back to the base columns before it. */
export const ASSIGNMENT_COLUMNS = `${BASE_COLUMNS}, asked_by, partner:partner_id(agent_code, display_name, territory, photo_path)`;

export function toAssignment(r: Record<string, unknown>, photos: Map<string, string> = new Map()): Assignment {
  const status = r.status as AssignmentState;
  const endsAt = (r.ends_at as string) ?? null;
  const p = r.partner as { agent_code: string; display_name: string; territory: string; photo_path: string | null } | null | undefined;
  const partner = p
    ? { agentCode: p.agent_code, displayName: p.display_name, territory: p.territory, photoUrl: p.photo_path ? photos.get(p.photo_path) ?? null : null }
    : null;
  return {
    id: r.id as string,
    requestId: r.setup_request_id as string,
    businessId: r.business_id as string,
    operatorPersonId: r.operator_person_id as string,
    operatorName: partner?.displayName ?? (r.operator as { full_name: string | null } | null)?.full_name ?? "An Ascend operator",
    days: Number(r.days),
    note: (r.note as string) ?? null,
    state: status === "active" && endsAt && new Date(endsAt).getTime() <= Date.now() ? "expired" : status,
    proposedAt: r.proposed_at as string,
    endsAt,
    endedAt: (r.ended_at as string) ?? null,
    endReason: (r.end_reason as string) ?? null,
    askedBy: r.asked_by === "partner" ? "partner" : "ascend",
    partner,
  };
}

/**
 * Assignments matching a filter, newest first, with partners' photos signed.
 * Null before 0160; without partners before 0166.
 */
export async function queryAssignments(
  filter: { businessId?: string; requestIds?: string[]; operatorPersonId?: string },
  limit = 30,
): Promise<Assignment[] | null> {
  const run = (cols: string) => {
    let q = supabaseServer().from("setup_assignment").select(cols);
    if (filter.businessId) q = q.eq("business_id", filter.businessId);
    if (filter.requestIds) q = q.in("setup_request_id", filter.requestIds);
    if (filter.operatorPersonId) q = q.eq("operator_person_id", filter.operatorPersonId);
    return q.order("proposed_at", { ascending: false }).limit(limit);
  };
  if (filter.requestIds && filter.requestIds.length === 0) return [];
  let res = await run(ASSIGNMENT_COLUMNS);
  if (res.error) res = await run(BASE_COLUMNS);
  if (res.error) return null;
  const rows = (res.data ?? []) as unknown as Array<Record<string, unknown>>;
  const paths = rows.map((r) => (r.partner as { photo_path: string | null } | null)?.photo_path).filter((x): x is string => !!x);
  let photos = new Map<string, string>();
  if (paths.length) {
    const { data } = await supabaseServer().storage.from("reports").createSignedUrls(paths, 600);
    photos = new Map((data ?? []).filter((x) => x.signedUrl && x.path).map((x) => [x.path as string, x.signedUrl as string]));
  }
  return rows.map((r) => toAssignment(r, photos));
}

/** A business's operator assignments, newest first. Null before 0160. */
export async function loadAssignments(businessId: string): Promise<Assignment[] | null> {
  return queryAssignments({ businessId });
}

/** What an operator may and may not do, said the same everywhere. */
export const OPERATOR_CAN = [
  "Add and edit your products and services",
  "Set the price of a product they add",
  "Count and receive stock, and record expiry dates",
  "Prepare your Shop listings",
];
export const OPERATOR_CANNOT = [
  "Change the price of a product you already sell",
  "See or move money, payments or payouts",
  "See your customers or your sales",
  "Add or remove your team, or change anyone's role",
  "Buy anything, change settings or export your data",
];
