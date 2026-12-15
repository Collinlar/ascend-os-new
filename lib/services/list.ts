import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { bookingRef } from "./booking-link";

// Bookings as a list, a week, or the requests inbox (Services spec v1.0,
// 6.1). Date-ranged and paged on the server, scoped to the place being
// looked at and, for someone who handles only their own work, to theirs.

export interface ListScope {
  businessId: string;
  placeFilter: string | null;
  ownMembershipId: string | null;
}

export interface ListBooking {
  id: string;
  ref: string;
  status: string;
  model: string;
  start: string | null;
  end: string | null;
  price: number | null;
  depositRequired: number;
  depositPaid: number;
  customer: string;
  customerPhone: string | null;
  service: string;
  provider: string | null;
  providerId: string | null;
  address: string | null;
  source: string | null;
  createdAt: string;
}

export type ListFilter = "upcoming" | "completed" | "cancelled" | "no_show" | "all";

const COLS =
  "id, status, model, scheduled_start, scheduled_end, price_quoted, deposit_required, deposit_paid, assigned_membership_id, service_address, created_at, customer:customer_id(display_name, phone_e164), item:item_id(name), provider:assigned_membership_id(person:person_id(full_name))";
// The source column arrives with 0211; until then the list reads without it.
const COLS_211 = `${COLS}, source`;

function toRow(b: Record<string, unknown>): ListBooking {
  const c = b.customer as { display_name: string | null; phone_e164: string | null } | null;
  return {
    id: b.id as string,
    ref: bookingRef(b.id as string),
    status: b.status as string,
    model: b.model as string,
    start: (b.scheduled_start as string | null) ?? null,
    end: (b.scheduled_end as string | null) ?? null,
    price: b.price_quoted === null ? null : Number(b.price_quoted),
    depositRequired: Number(b.deposit_required ?? 0),
    depositPaid: Number(b.deposit_paid ?? 0),
    customer: c?.display_name ?? "A customer",
    customerPhone: c?.phone_e164 ?? null,
    service: (b.item as { name: string } | null)?.name ?? "A service",
    provider: (b.provider as { person: { full_name: string } | null } | null)?.person?.full_name ?? null,
    providerId: (b.assigned_membership_id as string | null) ?? null,
    address: (b.service_address as string | null) ?? null,
    source: (b.source as string | null) ?? null,
    createdAt: b.created_at as string,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function scoped(q: any, scope: ListScope): any {
  let out = q.eq("business_id", scope.businessId);
  if (scope.placeFilter) out = out.eq("location_id", scope.placeFilter);
  if (scope.ownMembershipId) out = out.eq("assigned_membership_id", scope.ownMembershipId);
  return out;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function withSource(build: (cols: string) => any): Promise<{ data: Array<Record<string, unknown>>; count: number | null }> {
  let res = await build(COLS_211);
  if (res.error && /source/.test(res.error.message ?? "")) res = await build(COLS);
  if (res.error) throw new Error(res.error.message);
  return { data: res.data ?? [], count: res.count ?? null };
}

export const PAGE_SIZE = 25;

export async function loadBookingList(
  scope: ListScope,
  opts: { filter: ListFilter; depositOnly?: boolean; query?: string; page: number }
): Promise<{ rows: ListBooking[]; total: number }> {
  const db = supabaseServer();
  const nowIso = new Date().toISOString();
  const q = (opts.query ?? "").trim().slice(0, 60);

  // A search by name, number or service, or by the booking's reference.
  let customerIds: string[] | null = null;
  let itemIds: string[] | null = null;
  let refPrefix: string | null = null;
  if (q) {
    const ref = /^bk-?([0-9a-f]{4,6})$/i.exec(q);
    if (ref) refPrefix = ref[1].toLowerCase();
    else {
      const like = `%${q.replace(/[%_,()]/g, " ")}%`;
      const digits = q.replace(/\D/g, "");
      const [cs, is] = await Promise.all([
        db
          .from("customer")
          .select("id")
          .eq("business_id", scope.businessId)
          .or(digits.length >= 3 ? `display_name.ilike.${like},phone_e164.ilike.%${digits}%` : `display_name.ilike.${like}`)
          .limit(100),
        db.from("catalogue_item").select("id").eq("business_id", scope.businessId).eq("kind", "service").ilike("name", like).limit(50),
      ]);
      customerIds = (cs.data ?? []).map((r) => r.id as string);
      itemIds = (is.data ?? []).map((r) => r.id as string);
    }
  }

  const from = (opts.page - 1) * PAGE_SIZE;
  const { data, count } = await withSource((cols) => {
    let query = scoped(db.from("service_booking").select(cols, { count: "exact" }), scope);
    switch (opts.filter) {
      case "upcoming":
        query = query.in("status", ["confirmed", "in_progress"]).gte("scheduled_end", nowIso).order("scheduled_start", { ascending: true });
        break;
      case "completed":
        query = query.eq("status", "completed").order("scheduled_start", { ascending: false });
        break;
      case "cancelled":
        query = query.eq("status", "cancelled").order("updated_at", { ascending: false });
        break;
      case "no_show":
        query = query.eq("status", "no_show").order("scheduled_start", { ascending: false });
        break;
      default:
        query = query.order("scheduled_start", { ascending: false, nullsFirst: false });
    }
    if (opts.depositOnly) query = query.gt("deposit_required", 0).in("status", ["requested", "quoted", "confirmed"]);
    if (customerIds !== null || itemIds !== null) {
      const parts = [
        ...(customerIds?.length ? [`customer_id.in.(${customerIds.join(",")})`] : []),
        ...(itemIds?.length ? [`item_id.in.(${itemIds.join(",")})`] : []),
      ];
      query = parts.length ? query.or(parts.join(",")) : query.eq("id", "00000000-0000-0000-0000-000000000000");
    }
    // A reference is the first characters of the id; read a wider page and
    // match in memory rather than casting the id in the database.
    return refPrefix ? query.limit(500) : query.range(from, from + PAGE_SIZE - 1);
  });

  let rows = data.map(toRow);
  if (opts.depositOnly) rows = rows.filter((r) => r.depositRequired - r.depositPaid > 0.005);
  if (refPrefix) {
    rows = rows.filter((r) => r.id.replace(/-/g, "").startsWith(refPrefix!));
    return { rows: rows.slice(from, from + PAGE_SIZE), total: rows.length };
  }
  return { rows, total: opts.depositOnly ? rows.length : count ?? rows.length };
}

/** The requests inbox: everything that waits on an answer, oldest first. */
export async function loadRequests(scope: ListScope): Promise<ListBooking[]> {
  const db = supabaseServer();
  const { data } = await withSource((cols) =>
    scoped(db.from("service_booking").select(cols), scope).in("status", ["requested", "quoted"]).order("created_at", { ascending: true }).limit(100)
  );
  return data.map(toRow);
}

/** A week of bookings, Monday to Sunday. Requests with a time show as
 *  requests; requests without one are in the inbox, not on the grid. */
export async function loadWeek(scope: ListScope, monday: string): Promise<ListBooking[]> {
  const db = supabaseServer();
  const from = `${monday}T00:00:00Z`;
  const to = new Date(new Date(from).getTime() + 7 * 864e5).toISOString();
  const { data } = await withSource((cols) =>
    scoped(db.from("service_booking").select(cols), scope)
      .gte("scheduled_start", from)
      .lt("scheduled_start", to)
      .neq("status", "cancelled")
      .order("scheduled_start")
      .limit(400)
  );
  return data.map(toRow);
}
