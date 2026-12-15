import { ModulePage } from "@/components/shell/Module";
import Link from "next/link";
import { MODULES, servicesTabs } from "@/lib/nav/modules";
import { servicesAccess } from "@/lib/services/access";
import { StatusPill } from "@/components/shell/Parts";
import { supabaseServer } from "@/lib/supabase";
import {EmptyState} from "@/components/shell/Page";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { checkPageAccess } from "@/lib/authority/page";
import AvailabilityEditor, {
  type DaySchedule,
  type TimeOffRow,
} from "@/components/services/AvailabilityEditor";

export const dynamic = "force-dynamic";

// A provider's own working week and blocked time (Services spec v1.0, 6.6),
// with the bookings that clash with blocked time listed for review, and
// the next days a customer can actually book.

interface Clash {
  id: string;
  start: string;
  customer: string;
  service: string;
  provider: string | null;
}

async function load(manageAll: boolean): Promise<{
  businessId: string;
  days: DaySchedule[];
  timeOff: TimeOffRow[];
  clashes: Clash[];
  nextOpen: Array<{ day: string; hours: string }>;
} | null> {
  try {
    const personId = await currentPersonId();
    if (!personId) return null;

    const db = supabaseServer();
    const membership = await activeMembership<{ id: string; business_id: string }>(personId, "id, business_id");
    if (!membership) return null;

    const [availability, timeOff] = await Promise.all([
      db
        .from("staff_availability")
        .select("day_of_week, start_time, end_time")
        .eq("membership_id", membership.id),
      db
        .from("staff_time_off")
        .select("id, starts_at, ends_at, reason, status")
        .eq("membership_id", membership.id)
        .not("status", "in", "(declined,cancelled)")
        .gte("ends_at", new Date().toISOString())
        .order("starts_at"),
    ]);

    const byDay = new Map(
      (availability.data ?? []).map((a) => [
        a.day_of_week as number,
        { start: a.start_time as string, end: a.end_time as string },
      ])
    );

    const days: DaySchedule[] = Array.from({ length: 7 }, (_, dow) => {
      const existing = byDay.get(dow);
      return {
        dayOfWeek: dow,
        closed: !existing,
        startTime: existing?.start.slice(0, 5) ?? "09:00",
        endTime: existing?.end.slice(0, 5) ?? "17:00",
      };
    });

    // Clashes: confirmed or requested bookings with a time inside blocked
    // time, from now on. A manager sees the whole team's.
    const nowIso = new Date().toISOString();
    const blocksQ = db
      .from("staff_time_off")
      .select("membership_id, starts_at, ends_at")
      .eq("business_id", membership.business_id)
      .not("status", "in", "(declined,cancelled)")
      .gte("ends_at", nowIso);
    const blocks = ((await (manageAll ? blocksQ : blocksQ.eq("membership_id", membership.id))).data ?? []) as Array<{ membership_id: string; starts_at: string; ends_at: string }>;
    let clashes: Clash[] = [];
    if (blocks.length > 0) {
      const people = Array.from(new Set(blocks.map((b) => b.membership_id)));
      const latest = blocks.reduce((m, b) => (b.ends_at > m ? b.ends_at : m), nowIso);
      const { data: booked } = await db
        .from("service_booking")
        .select("id, scheduled_start, scheduled_end, assigned_membership_id, customer:customer_id(display_name), item:item_id(name), provider:assigned_membership_id(person:person_id(full_name))")
        .eq("business_id", membership.business_id)
        .in("status", ["requested", "quoted", "confirmed"])
        .in("assigned_membership_id", people)
        .gte("scheduled_end", nowIso)
        .lte("scheduled_start", latest)
        .order("scheduled_start")
        .limit(200);
      clashes = ((booked ?? []) as Array<Record<string, unknown>>)
        .filter((b) =>
          blocks.some(
            (t) =>
              t.membership_id === b.assigned_membership_id &&
              new Date(t.starts_at) < new Date(b.scheduled_end as string) &&
              new Date(t.ends_at) > new Date(b.scheduled_start as string)
          )
        )
        .map((b) => ({
          id: b.id as string,
          start: b.scheduled_start as string,
          customer: (b.customer as { display_name: string | null } | null)?.display_name ?? "A customer",
          service: (b.item as { name: string } | null)?.name ?? "A service",
          provider: (b.provider as { person: { full_name: string } | null } | null)?.person?.full_name ?? null,
        }));
    }

    // The next days open to customers on your hours: a working weekday not
    // blocked from opening to closing. Bookings already in it are not
    // subtracted here; the booking page does that slot by slot.
    const own = blocks.filter((b) => b.membership_id === membership.id);
    const nextOpen: Array<{ day: string; hours: string }> = [];
    for (let i = 0; i < 21 && nextOpen.length < 5; i++) {
      const date = new Date(Date.now() + i * 864e5).toISOString().slice(0, 10);
      const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
      const h = byDay.get(dow);
      if (!h) continue;
      const open = `${date}T${h.start.slice(0, 5)}:00Z`;
      const close = `${date}T${h.end.slice(0, 5)}:00Z`;
      if (i === 0 && new Date(close) <= new Date()) continue;
      if (own.some((t) => new Date(t.starts_at) <= new Date(open) && new Date(t.ends_at) >= new Date(close))) continue;
      const partly = own.some((t) => new Date(t.starts_at) < new Date(close) && new Date(t.ends_at) > new Date(open));
      nextOpen.push({ day: date, hours: `${h.start.slice(0, 5)} to ${h.end.slice(0, 5)}${partly ? ", part blocked" : ""}` });
    }

    return {
      businessId: membership.business_id as string,
      clashes,
      nextOpen,
      days,
      timeOff: (timeOff.data ?? []).map((t) => ({
        id: t.id,
        startsAt: t.starts_at,
        endsAt: t.ends_at,
        reason: t.reason,
      })),
    };
  } catch {
    return null;
  }
}

export default async function Availability() {
  // Phase 1 authority check: records what it decides here, and acts on it
  // only once this page's group is enforced (lib/authority/enforce.ts).
  await checkPageAccess("/availability");

  const access = await servicesAccess();
  const data = await load(access?.manageAll ?? false);
  const tabs = access ? servicesTabs(access.workspace.capabilities, "/availability", { waiting: access.waiting, catalogue: access.catalogue }) : undefined;
  const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Accra", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <ModulePage identity={MODULES.services} title="Availability" tabs={tabs}>
      {data !== null && (
        <div className="mb-6 grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <section id="clashes" className={`scroll-mt-24 flex flex-col gap-3 rounded-[20px] border bg-white px-5 py-4 ${data.clashes.length ? "border-gold" : "border-line-brand"}`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-heading text-base font-bold text-ink-heading">Bookings inside blocked time</h2>
              {data.clashes.length > 0 && <StatusPill tone="warn">{String(data.clashes.length)}</StatusPill>}
            </div>
            {data.clashes.length === 0 ? (
              <p className="text-sm text-neutral-600">None. Nothing booked falls in time you have blocked.</p>
            ) : (
              <>
                <p className="text-[13px] text-neutral-700">These are still on. Open each one to move it, cancel it with a reason, or give it to someone else.</p>
                <ul className="flex flex-col">
                  {data.clashes.map((c) => (
                    <li key={c.id} className="border-t border-neutral-100 first:border-t-0">
                      <Link href={`/bookings/${c.id}`} className="tap flex min-h-[44px] items-center justify-between gap-3 py-2 text-[13.5px]">
                        <span className="min-w-0">
                          <strong className="block truncate text-ink">{c.customer}</strong>
                          <span className="block truncate text-xs text-neutral-600">
                            {c.service}
                            {access?.manageAll && c.provider ? `, ${c.provider.split(/\s+/)[0]}` : ""}
                          </span>
                        </span>
                        <span className="num flex-none text-xs font-semibold text-ink">{when(c.start)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
          <section className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-5 py-4">
            <h2 className="font-heading text-base font-bold text-ink-heading">Your next bookable days</h2>
            {data.nextOpen.length === 0 ? (
              <p className="text-sm text-neutral-600">No open days in the next three weeks. Customers cannot book you until you set working hours below or unblock time.</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {data.nextOpen.map((d) => (
                  <li key={d.day} className="flex items-center justify-between gap-3 text-[13.5px]">
                    <span className="font-semibold text-ink">{dayLabel(d.day)}</span>
                    <span className="num text-neutral-600">{d.hours}</span>
                  </li>
                ))}
              </ul>
            )}
            <span className="text-xs text-neutral-600">From your hours and blocked time. Bookings already made fill slots on the booking page.</span>
          </section>
        </div>
      )}

      {data === null ? (
        <EmptyState
          title="Sign in to set your hours."
          detail="We send a code to the WhatsApp number your business is set up with."
        />
      ) : (
        <AvailabilityEditor
          businessId={data.businessId}
          initialDays={data.days}
          initialTimeOff={data.timeOff}
        />
      )}
    </ModulePage>
  );
}
