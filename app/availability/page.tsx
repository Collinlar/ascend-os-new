import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { MODULES, servicesTabs } from "@/lib/nav/modules";
import { servicesAccess } from "@/lib/services/access";
import { StatusPill } from "@/components/shell/Parts";
import { supabaseServer } from "@/lib/supabase";
import { EmptyState } from "@/components/shell/Page";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { checkPageAccess } from "@/lib/authority/page";
import AvailabilityEditor, { type DaySchedule, type TimeOffRow } from "@/components/services/AvailabilityEditor";

export const dynamic = "force-dynamic";

// Working weeks and blocked time (Services spec v1.0, 8.1 and 8.4). Someone
// who handles every booking can open any team member's week; everyone else
// sees their own. Above it, every booking that needs a decision because of
// time off: inside blocked time, inside leave only asked for (flagged, not
// treated as absence), or still with someone who has left the team. And the
// next days a customer can actually book.

type ClashKind = "blocked" | "leave_asked" | "left_team";
interface Clash {
  id: string;
  start: string;
  customer: string;
  service: string;
  provider: string | null;
  kind: ClashKind;
}

interface Off {
  id: string;
  membership_id: string;
  starts_at: string;
  ends_at: string;
  reason: string | null;
  status: string;
  approval_id?: string | null;
}

const blocks = (t: Off) => t.status === "approved" || (t.status === "requested" && !t.approval_id);
const asked = (t: Off) => t.status === "requested" && Boolean(t.approval_id);

async function load(manageAll: boolean, wanted: string | null) {
  try {
    const personId = await currentPersonId();
    if (!personId) return null;
    const db = supabaseServer();
    const me = await activeMembership<{ id: string; business_id: string }>(personId, "id, business_id");
    if (!me) return null;
    const businessId = me.business_id as string;

    const { data: members } = await db
      .from("business_membership")
      .select("id, person:person_id(full_name)")
      .eq("business_id", businessId)
      .eq("status", "active");
    const team = ((members ?? []) as unknown as Array<{ id: string; person: { full_name: string } | null }>)
      .map((m) => ({ membershipId: m.id, name: m.person?.full_name ?? "Team member" }))
      .sort((a, b) => a.name.localeCompare(b.name));
    // Only someone who handles every booking may open another person's week.
    const target = manageAll && wanted && team.some((m) => m.membershipId === wanted) ? wanted : (me.id as string);

    const nowIso = new Date().toISOString();
    // approval_id arrives with 0061; read without it if it is not there.
    const offCols = "id, membership_id, starts_at, ends_at, reason, status, approval_id";
    const offQ = (cols: string) => {
      const q = db.from("staff_time_off").select(cols).eq("business_id", businessId).in("status", ["requested", "approved"]).gte("ends_at", nowIso).order("starts_at");
      return manageAll ? q : q.eq("membership_id", me.id);
    };
    let offRes = await offQ(offCols);
    if (offRes.error) offRes = await offQ("id, membership_id, starts_at, ends_at, reason, status");

    const [availability] = await Promise.all([
      db.from("staff_availability").select("day_of_week, start_time, end_time").eq("membership_id", target),
    ]);
    const offs = ((offRes.data ?? []) as unknown as Off[]);

    const byDay = new Map(
      (availability.data ?? []).map((a) => [a.day_of_week as number, { start: a.start_time as string, end: a.end_time as string }])
    );
    const days: DaySchedule[] = Array.from({ length: 7 }, (_, dow) => {
      const existing = byDay.get(dow);
      return { dayOfWeek: dow, closed: !existing, startTime: existing?.start.slice(0, 5) ?? "09:00", endTime: existing?.end.slice(0, 5) ?? "17:00" };
    });

    // Bookings that need a decision.
    const active = new Set(team.map((m) => m.membershipId));
    const latest = offs.reduce((m, b) => (b.ends_at > m ? b.ends_at : m), nowIso);
    const bookedQ = db
      .from("service_booking")
      .select("id, scheduled_start, scheduled_end, assigned_membership_id, customer:customer_id(display_name), item:item_id(name), provider:assigned_membership_id(person:person_id(full_name))")
      .eq("business_id", businessId)
      .in("status", ["requested", "quoted", "confirmed"])
      .not("assigned_membership_id", "is", null)
      .gte("scheduled_end", nowIso)
      .order("scheduled_start")
      .limit(300);
    const { data: booked } = await (manageAll ? bookedQ : bookedQ.eq("assigned_membership_id", me.id).lte("scheduled_start", latest));
    const overlaps = (b: Record<string, unknown>, t: Off) =>
      t.membership_id === b.assigned_membership_id &&
      new Date(t.starts_at) < new Date(b.scheduled_end as string) &&
      new Date(t.ends_at) > new Date(b.scheduled_start as string);
    const clashes: Clash[] = [];
    for (const b of (booked ?? []) as Array<Record<string, unknown>>) {
      const kind: ClashKind | null = !active.has(b.assigned_membership_id as string)
        ? "left_team"
        : offs.some((t) => blocks(t) && overlaps(b, t))
          ? "blocked"
          : offs.some((t) => asked(t) && overlaps(b, t))
            ? "leave_asked"
            : null;
      if (!kind) continue;
      clashes.push({
        id: b.id as string,
        start: b.scheduled_start as string,
        customer: (b.customer as { display_name: string | null } | null)?.display_name ?? "A customer",
        service: (b.item as { name: string } | null)?.name ?? "A service",
        provider: (b.provider as { person: { full_name: string } | null } | null)?.person?.full_name ?? null,
        kind,
      });
    }

    // The next days open to customers on this person's hours: a working
    // weekday not blocked from opening to closing. Bookings already in it are
    // not subtracted here; the booking page does that slot by slot.
    const mine = offs.filter((t) => t.membership_id === target && blocks(t));
    const nextOpen: Array<{ day: string; hours: string }> = [];
    for (let i = 0; i < 21 && nextOpen.length < 5; i++) {
      const date = new Date(Date.now() + i * 864e5).toISOString().slice(0, 10);
      const h = byDay.get(new Date(`${date}T12:00:00Z`).getUTCDay());
      if (!h) continue;
      const open = `${date}T${h.start.slice(0, 5)}:00Z`;
      const close = `${date}T${h.end.slice(0, 5)}:00Z`;
      if (i === 0 && new Date(close) <= new Date()) continue;
      if (mine.some((t) => new Date(t.starts_at) <= new Date(open) && new Date(t.ends_at) >= new Date(close))) continue;
      const partly = mine.some((t) => new Date(t.starts_at) < new Date(close) && new Date(t.ends_at) > new Date(open));
      nextOpen.push({ day: date, hours: `${h.start.slice(0, 5)} to ${h.end.slice(0, 5)}${partly ? ", part blocked" : ""}` });
    }

    const timeOff: TimeOffRow[] = offs
      .filter((t) => t.membership_id === target)
      .map((t) => ({ id: t.id, startsAt: t.starts_at, endsAt: t.ends_at, reason: t.reason, fromLeave: Boolean(t.approval_id), pending: asked(t) }));

    return { businessId, me: me.id as string, target, team, days, timeOff, clashes, nextOpen };
  } catch {
    return null;
  }
}

const KIND: Record<ClashKind, { text: string; tone: "warn" | "info" | "bad" }> = {
  blocked: { text: "In blocked time", tone: "warn" },
  leave_asked: { text: "Leave asked for", tone: "info" },
  left_team: { text: "Left the team", tone: "bad" },
};

export default async function Availability({ searchParams }: { searchParams: { member?: string } }) {
  await checkPageAccess("/availability");

  const access = await servicesAccess();
  const manageAll = access?.manageAll ?? false;
  const data = await load(manageAll, searchParams.member ?? null);
  const tabs = access ? servicesTabs(access.workspace.capabilities, "/availability", { waiting: access.waiting, catalogue: access.catalogue }) : undefined;
  const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Accra", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const own = data ? data.target === data.me : true;
  const whose = data && !own ? (data.team.find((m) => m.membershipId === data.target)?.name.split(/\s+/)[0] ?? "Their") : null;

  return (
    <ModulePage identity={MODULES.services} title="Availability" tabs={tabs}>
      {data !== null && manageAll && data.team.length > 1 && (
        <nav aria-label="Whose week" className="mb-4 flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
          {data.team.map((m) => {
            const on = m.membershipId === data.target;
            return (
              <Link
                key={m.membershipId}
                href={m.membershipId === data.me ? "/availability" : `/availability?member=${m.membershipId}`}
                aria-current={on ? "page" : undefined}
                className={`tap flex min-h-[44px] items-center whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
                  on ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
                }`}
              >
                {m.membershipId === data.me ? "You" : m.name.split(/\s+/)[0]}
              </Link>
            );
          })}
        </nav>
      )}

      {data !== null && (
        <div className="mb-6 grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <section id="clashes" className={`scroll-mt-24 flex flex-col gap-3 rounded-[20px] border bg-white px-5 py-4 ${data.clashes.length ? "border-gold" : "border-line-brand"}`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-sans text-base font-semibold text-ink-heading">Bookings to review</h2>
              {data.clashes.length > 0 && <StatusPill tone="warn">{String(data.clashes.length)}</StatusPill>}
            </div>
            {data.clashes.length === 0 ? (
              <p className="text-sm text-neutral-600">None. Nothing booked falls in blocked time or leave, and no booking is with someone who has left.</p>
            ) : (
              <>
                <p className="text-[13px] text-neutral-700">
                  These are still on. Open each one to move it, give it to someone else, or cancel it with a reason. Nothing moves by itself.
                  {data.clashes.some((c) => c.kind === "leave_asked") ? " Leave only asked for is not yet absence: decide it in Office first." : ""}
                </p>
                <ul className="flex flex-col">
                  {data.clashes.map((c) => (
                    <li key={c.id} className="border-t border-neutral-100 first:border-t-0">
                      <Link href={`/bookings/${c.id}`} className="tap flex min-h-[44px] items-center justify-between gap-3 py-2 text-[13.5px]">
                        <span className="min-w-0">
                          <strong className="block truncate text-ink">{c.customer}</strong>
                          <span className="block truncate text-xs text-neutral-600">
                            {c.service}
                            {manageAll && c.provider ? `, ${c.provider.split(/\s+/)[0]}` : ""}
                          </span>
                        </span>
                        <span className="flex flex-none flex-col items-end gap-1">
                          <span className="num text-xs font-semibold text-ink">{when(c.start)}</span>
                          <StatusPill tone={KIND[c.kind].tone}>{KIND[c.kind].text}</StatusPill>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
                {data.clashes.some((c) => c.kind === "leave_asked") && (
                  <Link href="/work/approvals" className="text-[13px] font-bold text-teal-800 underline underline-offset-4">
                    Decide leave in Office
                  </Link>
                )}
              </>
            )}
          </section>
          <section className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-5 py-4">
            <h2 className="font-sans text-base font-semibold text-ink-heading">{own ? "Your next bookable days" : `${whose}'s next bookable days`}</h2>
            {data.nextOpen.length === 0 ? (
              <p className="text-sm text-neutral-600">
                No open days in the next three weeks. Customers cannot book {own ? "you" : whose} until working hours are set below or time is unblocked.
              </p>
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
            <span className="text-xs text-neutral-600">From working hours and blocked time. Bookings already made fill slots on the booking page.</span>
          </section>
        </div>
      )}

      {data === null ? (
        <EmptyState title="Sign in to set your hours." detail="We send a code to the WhatsApp number your business is set up with." />
      ) : (
        <AvailabilityEditor
          key={data.target}
          businessId={data.businessId}
          membershipId={own ? undefined : data.target}
          whose={whose}
          initialDays={data.days}
          initialTimeOff={data.timeOff}
        />
      )}
    </ModulePage>
  );
}
