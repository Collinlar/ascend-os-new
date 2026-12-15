import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { toServiceRow, type ServiceRow } from "./catalogue";
import { moneyFacts } from "./states";

// Services Overview (Services spec v1.0, 4). The business first, the next
// action second. Each figure has one definition (4.3), and the schedule
// period and the payment period are kept apart: booked value is what was
// agreed for bookings in the period, money in is what arrived in it, and the
// two are never added together.
//
// Ghana keeps GMT all year, so Accra's day is the UTC day, as in day.ts.

export type Period = "today" | "week";

export interface OverviewScope {
  businessId: string;
  /** A place to filter to, or null for the whole business. */
  placeFilter: string | null;
  /** Someone who handles only the bookings given to them sees only those. */
  ownMembershipId: string | null;
  /** Whether this person may see money figures. */
  seeMoney: boolean;
}

export interface AttentionItem {
  key: "requests" | "deposits" | "conflicts" | "leave" | "left" | "unassigned" | "drafts";
  count: number;
  text: string;
  action: string;
  href: string;
}

export interface UpcomingItem {
  id: string;
  start: string | null;
  customer: string;
  service: string;
  status: string;
  provider: string | null;
}

export interface ServicesOverview {
  slug: string | null;
  services: ServiceRow[];
  live: number;
  drafts: number;
  providers: number;
  period: Period;
  range: { from: string; to: string };
  metrics: {
    scheduled: number;
    requests: number;
    bookedValue: number | null;
    moneyIn: number | null;
  };
  attention: AttentionItem[];
  upcoming: UpcomingItem[];
  /** Whether anybody works today, and the next day with a bookable time. */
  today: { open: boolean; nextBookable: string | null };
}

const DAY = 864e5;

export function periodRange(period: Period, today: string): { from: string; to: string } {
  const from = new Date(`${today}T00:00:00Z`);
  if (period === "today") return { from: from.toISOString(), to: new Date(from.getTime() + DAY).toISOString() };
  // A week runs Monday to Sunday, the way a diary does.
  const dow = (from.getUTCDay() + 6) % 7;
  const monday = new Date(from.getTime() - dow * DAY);
  return { from: monday.toISOString(), to: new Date(monday.getTime() + 7 * DAY).toISOString() };
}

export async function loadServicesOverview(scope: OverviewScope, period: Period, today: string): Promise<ServicesOverview> {
  const db = supabaseServer();
  const range = periodRange(period, today);
  const nowIso = new Date().toISOString();
  const cols =
    "id, status, scheduled_start, scheduled_end, price_quoted, deposit_required, deposit_paid, assigned_membership_id, location_id, customer:customer_id(display_name), item:item_id(name), provider:assigned_membership_id(person:person_id(full_name))";

  // Every booking query is scoped the same way: this business, the chosen
  // place, and only their own work for someone who handles only that.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const scoped = (q: any): any => {
    let out = q.eq("business_id", scope.businessId);
    if (scope.placeFilter) out = out.eq("location_id", scope.placeFilter);
    if (scope.ownMembershipId) out = out.eq("assigned_membership_id", scope.ownMembershipId);
    return out;
  };

  const [business, items, hours, inPeriod, requests, future, timeOff, paid, team] = await Promise.all([
    db.from("business").select("shop_slug").eq("id", scope.businessId).maybeSingle(),
    db
      .from("catalogue_item")
      .select("id, name, description, base_price, active, service_attributes")
      .eq("business_id", scope.businessId)
      .eq("kind", "service")
      .order("name"),
    db.from("staff_availability").select("membership_id, day_of_week").eq("business_id", scope.businessId),
    scoped(db.from("service_booking").select(cols))
      .gte("scheduled_start", range.from)
      .lt("scheduled_start", range.to)
      .in("status", ["confirmed", "in_progress", "completed"]),
    scoped(db.from("service_booking").select(cols))
      .in("status", ["requested", "quoted"])
      .order("created_at", { ascending: true })
      .limit(200),
    scoped(db.from("service_booking").select(cols))
      .in("status", ["confirmed", "in_progress"])
      .gte("scheduled_end", nowIso)
      .order("scheduled_start")
      .limit(200),
    db
      .from("staff_time_off")
      .select("membership_id, starts_at, ends_at, status, approval_id")
      .eq("business_id", scope.businessId)
      .gt("ends_at", nowIso)
      .in("status", ["requested", "approved"]),
    scope.seeMoney
      ? db
          .from("payment")
          .select("amount, location_id")
          .eq("business_id", scope.businessId)
          .eq("source_entity_type", "service_booking")
          .eq("status", "confirmed")
          .is("reversal_of", null)
          .gte("occurred_at", range.from)
          .lt("occurred_at", range.to)
      : Promise.resolve({ data: [] as Array<{ amount: number; location_id: string | null }> }),
    db.from("business_membership").select("id").eq("business_id", scope.businessId).eq("status", "active"),
  ]);

  const services = ((items.data ?? []) as Array<Parameters<typeof toServiceRow>[0]>).map(toServiceRow);
  const visible = services.filter((s) => s.publication !== "archived");
  const live = visible.filter((s) => s.publication === "live").length;
  const drafts = visible.filter((s) => s.publication === "draft").length;

  type Row = Record<string, unknown>;
  const name = (r: Row) => (r.customer as { display_name: string | null } | null)?.display_name ?? "A customer";
  const svc = (r: Row) => (r.item as { name: string } | null)?.name ?? "A service";
  const prov = (r: Row) => (r.provider as { person: { full_name: string } | null } | null)?.person?.full_name ?? null;

  const scheduled = (inPeriod.data ?? []) as Row[];
  const openRequests = ((requests.data ?? []) as Row[]).filter((r) => r.status === "requested");
  const upcoming = (future.data ?? []) as Row[];

  // Deposits still to come in on bookings that are going ahead.
  const depositsDue = upcoming.filter(
    (r) =>
      moneyFacts({
        status: r.status as string,
        start: r.scheduled_start as string,
        price: r.price_quoted === null ? null : Number(r.price_quoted),
        depositRequired: Number(r.deposit_required ?? 0),
        depositPaid: Number(r.deposit_paid ?? 0),
      }).depositOwed > 0.005
  );

  // A booking that sits in time the provider has since blocked (spec 8.4).
  // It stays booked until someone decides what to do with it.
  // Blocked time is approved leave or time a person blocked themselves;
  // leave only asked for through Office is flagged, not treated as absence
  // (spec 8.4, 0213).
  type Off = { membership_id: string; starts_at: string; ends_at: string; status: string; approval_id: string | null };
  const offs = (timeOff.data ?? []) as Off[];
  const overlaps = (list: Off[]) => (r: Row) =>
    list.some(
      (t) =>
        t.membership_id === r.assigned_membership_id &&
        new Date(t.starts_at) < new Date((r.scheduled_end as string) ?? (r.scheduled_start as string)) &&
        new Date(t.ends_at) > new Date(r.scheduled_start as string)
    );
  const conflicts = upcoming.filter(overlaps(offs.filter((t) => t.status === "approved" || !t.approval_id)));
  const leaveAsked = upcoming.filter(overlaps(offs.filter((t) => t.status === "requested" && t.approval_id)));
  // Work still with someone who has left the team (spec 8.4, SX-054).
  const active = new Set(((team.data ?? []) as Array<{ id: string }>).map((m) => m.id));
  const leftTeam = [...upcoming, ...((requests.data ?? []) as Row[])].filter(
    (r) => r.assigned_membership_id && !active.has(r.assigned_membership_id as string)
  );

  // A request for a time that nobody has been given yet.
  const unassigned = ((requests.data ?? []) as Row[]).filter((r) => r.scheduled_start && !r.assigned_membership_id);

  const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
  const attention: AttentionItem[] = [];
  if (openRequests.length)
    attention.push({
      key: "requests",
      count: openRequests.length,
      text: `${openRequests.length} ${plural(openRequests.length, "request needs", "requests need")} a response.`,
      action: "Review requests",
      href: "/bookings?view=requests",
    });
  if (depositsDue.length && scope.seeMoney)
    attention.push({
      key: "deposits",
      count: depositsDue.length,
      text: `${depositsDue.length} ${plural(depositsDue.length, "booking is", "bookings are")} waiting for a deposit.`,
      action: "Review bookings",
      href: depositsDue.length === 1 ? `/bookings/${depositsDue[0].id}` : "/bookings?view=list&pay=deposit",
    });
  if (conflicts.length)
    attention.push({
      key: "conflicts",
      count: conflicts.length,
      text: `${conflicts.length} existing ${plural(conflicts.length, "booking overlaps", "bookings overlap")} time you blocked.`,
      action: "Resolve conflicts",
      href: "/availability#clashes",
    });
  if (leaveAsked.length && !scope.ownMembershipId)
    attention.push({
      key: "leave",
      count: leaveAsked.length,
      text: `${leaveAsked.length} ${plural(leaveAsked.length, "booking falls", "bookings fall")} in leave someone has asked for. Decide the leave, then the bookings.`,
      action: "Review leave clashes",
      href: "/availability#clashes",
    });
  if (leftTeam.length && !scope.ownMembershipId)
    attention.push({
      key: "left",
      count: leftTeam.length,
      text: `${leftTeam.length} ${plural(leftTeam.length, "booking is", "bookings are")} with someone no longer on your team.`,
      action: "Give them to someone",
      href: leftTeam.length === 1 ? `/bookings/${leftTeam[0].id}` : "/availability#clashes",
    });
  if (unassigned.length)
    attention.push({
      key: "unassigned",
      count: unassigned.length,
      text: `${unassigned.length} ${plural(unassigned.length, "request needs", "requests need")} someone to do it.`,
      action: "Review assignments",
      href: unassigned.length === 1 ? `/bookings/${unassigned[0].id}` : "/bookings?view=requests",
    });
  if (drafts && !scope.ownMembershipId)
    attention.push({
      key: "drafts",
      count: drafts,
      text: drafts === 1 ? "One service is almost ready. Review it before publishing." : `${drafts} services are almost ready. Review them before publishing.`,
      action: "Continue setup",
      href: "/services/catalogue?show=draft",
    });

  // Is anybody working today, and if not, the next day a customer could
  // actually book. Asked of available_slots, the same test the booking page
  // uses, so the Overview never promises a day the page would not offer.
  const workers = new Map<string, Set<number>>();
  for (const h of (hours.data ?? []) as Array<{ membership_id: string; day_of_week: number }>) {
    if (scope.ownMembershipId && h.membership_id !== scope.ownMembershipId) continue;
    if (!workers.has(h.membership_id)) workers.set(h.membership_id, new Set());
    workers.get(h.membership_id)!.add(Number(h.day_of_week));
  }
  const dowOf = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
  const blockedAllDay = (member: string, d: string) =>
    offs.filter((t) => t.status === "approved" || !t.approval_id).some((t) => t.membership_id === member && new Date(t.starts_at) <= new Date(`${d}T00:00:00Z`) && new Date(t.ends_at) >= new Date(`${d}T23:59:00Z`));
  const worksOn = (d: string) => Array.from(workers.entries()).filter(([m, days]) => days.has(dowOf(d)) && !blockedAllDay(m, d)).map(([m]) => m);
  const open = worksOn(today).length > 0;

  let nextBookable: string | null = null;
  const probe = visible
    .filter((s) => s.publication === "live" && s.bookingModel === "fixed_slot")
    .sort((a, b) => a.durationMinutes - b.durationMinutes)[0];
  if (probe) {
    for (let i = open ? 1 : 0; i <= 21 && !nextBookable; i++) {
      const d = new Date(new Date(`${today}T12:00:00Z`).getTime() + i * DAY).toISOString().slice(0, 10);
      for (const m of worksOn(d)) {
        const { data } = await db.rpc("available_slots", { p_item_id: probe.id, p_membership_id: m, p_date: d });
        if ((data ?? []).length > 0) {
          nextBookable = d;
          break;
        }
      }
    }
  }

  return {
    slug: (business.data?.shop_slug as string | null) ?? null,
    services: visible,
    live,
    drafts,
    providers: workers.size,
    period,
    range,
    metrics: {
      scheduled: scheduled.length,
      requests: openRequests.length,
      bookedValue: scope.seeMoney ? scheduled.reduce((n, r) => n + (r.price_quoted === null ? 0 : Number(r.price_quoted)), 0) : null,
      moneyIn: scope.seeMoney
        ? ((paid.data ?? []) as Array<{ amount: number; location_id: string | null }>)
            .filter((p) => !scope.placeFilter || p.location_id === scope.placeFilter)
            .reduce((n, p) => n + Number(p.amount), 0)
        : null,
    },
    attention,
    upcoming: [
      ...openRequests.slice(0, 2).map((r) => ({ id: r.id as string, start: (r.scheduled_start as string | null) ?? null, customer: name(r), service: svc(r), status: "requested", provider: prov(r) })),
      ...upcoming.slice(0, 5).map((r) => ({ id: r.id as string, start: r.scheduled_start as string, customer: name(r), service: svc(r), status: r.status as string, provider: prov(r) })),
    ],
    today: { open, nextBookable },
  };
}

/** How many requests wait for an answer, for the sidebar and the tab. The
 *  same rule as the Overview: requested, in this person's scope. */
export async function waitingRequests(businessId: string, ownMembershipId: string | null = null): Promise<number> {
  let q = supabaseServer().from("service_booking").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("status", "requested");
  if (ownMembershipId) q = q.eq("assigned_membership_id", ownMembershipId);
  const { count } = await q;
  return count ?? 0;
}
