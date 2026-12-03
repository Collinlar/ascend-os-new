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
  return rows.map((r) => {
    const qr = latest.get(r.id as string) ?? null;
    return toRequest(r, qr, qr?.order_id ? byId.get(qr.order_id as string) ?? null : null);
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
    if (r.order?.deliveryStatus === "delivered") return { label: "Delivered", tone: "teal" };
    return { label: "Paid, Ascend is preparing it", tone: "teal" };
  }
  if (r.status === "declined") return { label: "Ascend could not take this on", tone: "mute" };
  return { label: "Withdrawn", tone: "mute" };
}
