import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ModulePage } from "@/components/shell/Module";
import WishList, { type WishView } from "@/components/services/WishList";
import DaySchedule, { Legend } from "@/components/services/DaySchedule";
import { EmptyState, primaryAction, secondaryAction } from "@/components/shell/Page";
import { StatusPill } from "@/components/shell/Parts";
import { Icon } from "@/components/shell/icons";
import { MODULES, servicesTabs } from "@/lib/nav/modules";
import { supabaseServer } from "@/lib/supabase";
import { loadServicesDay } from "@/lib/services/day";
import { loadBookingList, loadRequests, loadWeek, PAGE_SIZE, type ListBooking, type ListFilter } from "@/lib/services/list";
import { bookingState, deliveryState, paymentState, SOURCE_LABEL } from "@/lib/services/states";
import { servicesAccess } from "@/lib/services/access";
import { formatGHS } from "@/lib/money";
import { checkPageAccess } from "@/lib/authority/page";

export const dynamic = "force-dynamic";

// Services, Bookings (Services spec v1.0, 6.1): Day, Week, List and the
// requests inbox. A request with no time lives in Requests, never as a
// pretend slot on the calendar. Each booking shows where it stands, how the
// money stands and, once confirmed, whether it has happened: three
// separate marks, not one colour.

type View = "day" | "week" | "list" | "requests";

const ACCRA_DAY = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
const shift = (day: string, n: number) => new Date(new Date(`${day}T12:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);
const mondayOf = (day: string) => shift(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" });
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Accra", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const ago = (iso: string) => {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};

const FILTERS: Array<[ListFilter, string]> = [
  ["upcoming", "Upcoming"],
  ["completed", "Completed"],
  ["cancelled", "Cancelled"],
  ["no_show", "Did not come"],
  ["all", "All"],
];

export default async function Bookings({
  searchParams,
}: {
  searchParams: { day?: string; view?: string; show?: string; pay?: string; q?: string; page?: string };
}) {
  await checkPageAccess("/bookings");
  const access = await servicesAccess();
  if (!access) redirect("/onboarding");
  const { workspace } = access;
  const tabs = servicesTabs(workspace.capabilities, "/bookings", { waiting: access.waiting, catalogue: access.catalogue });

  const today = ACCRA_DAY();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.day ?? "") ? (searchParams.day as string) : today;
  const view: View = (["week", "list", "requests"] as const).find((v) => v === searchParams.view) ?? "day";
  const scope = { businessId: workspace.businessId, placeFilter: workspace.placeFilter, ownMembershipId: access.ownOnly };
  const canBook = access.manageAll || Boolean(access.ownOnly);

  const action = canBook ? (
    <Link href={view === "day" && day >= today ? `/bookings/new?day=${day}` : "/bookings/new"} className={primaryAction}>
      <Icon name="plus" size={16} />
      New booking
    </Link>
  ) : undefined;

  const chip = (on: boolean) =>
    `tap flex min-h-[44px] items-center whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
      on ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
    }`;

  const viewNav = (
    <nav aria-label="Bookings view" className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
      {(
        [
          ["day", "Day", day === today ? "/bookings" : `/bookings?day=${day}`],
          ["week", "Week", `/bookings?view=week&day=${day}`],
          ["list", "List", "/bookings?view=list"],
          ["requests", access.waiting ? `Requests (${access.waiting})` : "Requests", "/bookings?view=requests"],
        ] as Array<[View, string, string]>
      ).map(([v, label, href]) => (
        <Link key={v} href={href} aria-current={view === v ? "page" : undefined} className={chip(view === v)}>
          {label}
        </Link>
      ))}
    </nav>
  );

  let body: ReactNode;

  if (view === "day") {
    const [d, wishes] = await Promise.all([loadServicesDay(workspace.businessId, day, scope).catch(() => null), loadWishes(workspace.businessId).catch(() => [] as WishView[])]);
    const label = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    body = (
      <>
        <DateBar
          label={day === today ? `Today, ${label}` : label}
          prev={`/bookings?day=${shift(day, -1)}`}
          next={`/bookings?day=${shift(day, 1)}`}
          today={day !== today ? "/bookings" : null}
          prevLabel="The day before"
          nextLabel="The day after"
        />
        {d === null ? (
          <EmptyState title="We could not load this day just now." detail="Refresh in a moment. Nothing has changed." />
        ) : (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
            <div className="flex min-w-0 flex-col gap-3">
              <DaySchedule columns={d.columns} day={day} closed={d.closed} />
              {d.closed && d.columns.flatMap((c) => c.bookings).some((b) => b.status !== "cancelled") && (
                <p className="text-[13px] font-semibold text-gold-700">This day is closed or blocked, but these bookings are still on. Decide what to do with each one.</p>
              )}
              <Legend />
            </div>
            <div className="flex flex-col gap-4">
              {access.seeMoney && (
                <section className="grid grid-cols-2 gap-3 rounded-[20px] border border-line-brand bg-white px-[18px] py-4">
                  <Fig label={day === today ? "Bookings today" : "Bookings this day"} value={String(d.figures.bookings)} />
                  <Fig label="Booked value" value={formatGHS(d.figures.bookedValue)} note="Agreed, not received" />
                  <Fig label="Deposits in" value={formatGHS(d.figures.depositsIn)} note="On this day's bookings" />
                  <Fig label="Did not come" value={String(d.figures.noShows)} bad={d.figures.noShows > 0} />
                </section>
              )}
              <Side title="Requests to answer" count={d.requests.length} more={d.requests.length > 5 ? "/bookings?view=requests" : undefined}>
                {d.requests.length === 0 ? (
                  <p className="text-sm text-neutral-600">Nobody is waiting for an answer.</p>
                ) : (
                  d.requests.slice(0, 5).map((r) => (
                    <Link key={r.id} href={`/bookings/${r.id}`} className="tap flex flex-col gap-0.5 border-t border-neutral-100 pt-2.5 first:border-t-0 first:pt-0">
                      <span className="flex items-center justify-between gap-2">
                        <strong className="truncate text-[13.5px] text-ink">{r.customer}</strong>
                        <StatusPill tone={r.status === "quoted" ? "info" : "warn"}>{r.status === "quoted" ? "Price sent" : "Request"}</StatusPill>
                      </span>
                      <span className="text-xs text-neutral-600">
                        {r.service}
                        {r.start ? `, ${when(r.start)}` : ", no time yet"}
                      </span>
                    </Link>
                  ))
                )}
              </Side>
              {access.seeMoney && d.deposits.length > 0 && (
                <Side title="Waiting on deposits" count={d.deposits.length}>
                  {d.deposits.slice(0, 6).map((x) => (
                    <Link key={x.id} href={`/bookings/${x.id}`} className="tap flex min-h-[44px] items-center justify-between gap-2 text-[13px]">
                      <span className="min-w-0 truncate text-ink">
                        {x.customer} · {x.start.slice(0, 10) === day ? clock(x.start) : when(x.start)}
                      </span>
                      <strong className="num flex-none">{formatGHS(x.owed)}</strong>
                    </Link>
                  ))}
                </Side>
              )}
              {wishes.length > 0 && !access.ownOnly && (
                <Side title="Asked for a time" count={wishes.length}>
                  <WishList businessId={workspace.businessId} businessName={workspace.businessName} wishes={wishes} />
                </Side>
              )}
            </div>
          </div>
        )}
      </>
    );
  } else if (view === "week") {
    const monday = mondayOf(day);
    const rows = await loadWeek(scope, monday).catch(() => null);
    const days = Array.from({ length: 7 }, (_, i) => shift(monday, i));
    body = (
      <>
        <DateBar
          label={`${shortDay(monday)} to ${shortDay(days[6])}`}
          prev={`/bookings?view=week&day=${shift(monday, -7)}`}
          next={`/bookings?view=week&day=${shift(monday, 7)}`}
          today={monday !== mondayOf(today) ? "/bookings?view=week" : null}
          prevLabel="The week before"
          nextLabel="The week after"
        />
        {rows === null ? (
          <EmptyState title="We could not load this week just now." detail="Refresh in a moment. Nothing has changed." />
        ) : (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-7">
            {days.map((d) => {
              const on = rows.filter((r) => r.start?.slice(0, 10) === d);
              return (
                <section key={d} className={`flex min-w-0 flex-col gap-1.5 rounded-[16px] border bg-white px-2.5 py-2.5 ${d === today ? "border-teal" : "border-line-brand"}`}>
                  <Link href={`/bookings?day=${d}`} className="tap flex min-h-[36px] items-center justify-between gap-1 text-[12.5px] font-bold text-ink-heading hover:underline">
                    {shortDay(d)}
                    {on.length > 0 && <span className="num text-neutral-600">{on.length}</span>}
                  </Link>
                  {on.length === 0 ? (
                    <span className="text-[12px] text-neutral-500">Nothing booked</span>
                  ) : (
                    on.map((r) => (
                      <Link key={r.id} href={`/bookings/${r.id}`} className="tap flex flex-col gap-0.5 rounded-[10px] bg-neutral-100 px-2 py-1.5 hover:bg-teal-50">
                        <span className="num text-[11.5px] font-bold text-ink">{r.start ? clock(r.start) : ""}</span>
                        <span className="truncate text-[12.5px] font-semibold text-ink">{r.customer}</span>
                        <span className="truncate text-[11.5px] text-neutral-600">{r.service}</span>
                        <span className="text-[11px] font-semibold text-neutral-700">{(deliveryState(r) ?? bookingState(r)).text === "Not started" ? "Confirmed" : (deliveryState(r) ?? bookingState(r)).text}</span>
                      </Link>
                    ))
                  )}
                </section>
              );
            })}
          </div>
        )}
      </>
    );
  } else if (view === "list") {
    const filter: ListFilter = FILTERS.some(([f]) => f === searchParams.show) ? (searchParams.show as ListFilter) : "upcoming";
    const page = Math.max(1, Number(searchParams.page) || 1);
    const depositOnly = searchParams.pay === "deposit";
    const q = (searchParams.q ?? "").trim();
    const data = await loadBookingList(scope, { filter, depositOnly, query: q, page }).catch(() => null);
    const link = (over: Record<string, string | null>) => {
      const p = new URLSearchParams({ view: "list", ...(filter !== "upcoming" ? { show: filter } : {}), ...(depositOnly ? { pay: "deposit" } : {}), ...(q ? { q } : {}) });
      for (const [k, v] of Object.entries(over)) (v === null ? p.delete(k) : p.set(k, v));
      return `/bookings?${p.toString()}`;
    };
    body = (
      <>
        <form action="/bookings" role="search" className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input type="hidden" name="view" value="list" />
          {filter !== "upcoming" && <input type="hidden" name="show" value={filter} />}
          <label className="flex h-11 w-full items-center rounded-control bg-white px-3.5 ring-1 ring-line focus-within:ring-2 focus-within:ring-teal sm:max-w-[380px]">
            <span className="sr-only">Find a booking</span>
            <input name="q" type="search" defaultValue={q} placeholder="Customer, service or BK reference" className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-neutral-500 sm:text-[14px]" />
          </label>
          <button type="submit" className={secondaryAction}>
            Find bookings
          </button>
        </form>
        <nav aria-label="Show bookings" className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
          {FILTERS.map(([f, label]) => (
            <Link key={f} href={link({ show: f === "upcoming" ? null : f, page: null, pay: null })} aria-current={filter === f && !depositOnly ? "page" : undefined} className={chip(filter === f && !depositOnly)}>
              {label}
            </Link>
          ))}
          {access.seeMoney && (
            <Link href={link({ pay: depositOnly ? null : "deposit", page: null })} aria-current={depositOnly ? "page" : undefined} className={chip(depositOnly)}>
              Deposit not in
            </Link>
          )}
        </nav>
        {data === null ? (
          <EmptyState title="We could not load your bookings just now." detail="Refresh in a moment. Nothing has changed." />
        ) : data.rows.length === 0 ? (
          <EmptyState
            title={q ? "No bookings match that search." : filter === "upcoming" ? "Nothing booked ahead." : "No bookings here yet."}
            detail={q ? "Try a customer's name, the last digits of their number, or a BK reference." : "New bookings from your page, WhatsApp or walk-ins appear here."}
          />
        ) : (
          <>
            <ul className="flex flex-col overflow-hidden rounded-[20px] border border-line-brand bg-white">
              {data.rows.map((r) => (
                <BookingRow key={r.id} r={r} seeMoney={access.seeMoney} showProvider={!access.ownOnly} />
              ))}
            </ul>
            {data.total > PAGE_SIZE && (
              <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-[13px] text-neutral-600">
                <span>
                  {(page - 1) * PAGE_SIZE + 1} to {Math.min(page * PAGE_SIZE, data.total)} of {data.total}
                </span>
                <span className="flex gap-2">
                  {page > 1 && (
                    <Link href={link({ page: String(page - 1) })} className={secondaryAction}>
                      Earlier page
                    </Link>
                  )}
                  {page * PAGE_SIZE < data.total && (
                    <Link href={link({ page: String(page + 1) })} className={secondaryAction}>
                      Next page
                    </Link>
                  )}
                </span>
              </nav>
            )}
          </>
        )}
      </>
    );
  } else {
    const [rows, wishes] = await Promise.all([loadRequests(scope).catch(() => null), access.ownOnly ? Promise.resolve([] as WishView[]) : loadWishes(workspace.businessId).catch(() => [] as WishView[])]);
    body =
      rows === null ? (
        <EmptyState title="We could not load your requests just now." detail="Refresh in a moment. Nothing has changed." />
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          {rows.length === 0 ? (
            <EmptyState title="Nobody is waiting for an answer." detail="Requests and quotation briefs from your booking page, and requests you save yourself, land here." />
          ) : (
            <ul className="flex flex-col overflow-hidden rounded-[20px] border border-line-brand bg-white">
              {rows.map((r) => (
                <li key={r.id} className="border-b border-neutral-100 last:border-b-0">
                  <Link href={`/bookings/${r.id}`} className="tap flex flex-col gap-1 px-5 py-3.5 hover:bg-neutral-50 sm:flex-row sm:items-center sm:justify-between">
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="flex flex-wrap items-center gap-2">
                        <strong className="text-[14.5px] text-ink">{r.customer}</strong>
                        <StatusPill tone={r.status === "quoted" ? "info" : "warn"}>{r.status === "quoted" ? "Price sent, waiting on them" : r.model === "quote_first" ? "Wants a quotation" : "Wants a time"}</StatusPill>
                      </span>
                      <span className="text-[13px] text-neutral-600">
                        {r.service}
                        {r.start ? `, ${when(r.start)}` : ", no time yet"}
                        {r.address ? `, ${r.address}` : ""}
                        {r.provider && !access.ownOnly ? `, with ${r.provider.split(/\s+/)[0]}` : r.start ? ", nobody given it yet" : ""}
                      </span>
                    </span>
                    <span className="flex flex-none items-center gap-3 text-[12.5px] text-neutral-600">
                      <span>Asked {ago(r.createdAt)}</span>
                      {r.source && <span>{SOURCE_LABEL[r.source] ?? r.source}</span>}
                      <span className="font-bold text-teal-800">Review request</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {wishes.length > 0 && (
            <Side title="Asked for a time" count={wishes.length}>
              <WishList businessId={workspace.businessId} businessName={workspace.businessName} wishes={wishes} />
            </Side>
          )}
        </div>
      );
  }

  return (
    <ModulePage identity={MODULES.services} title="Bookings" tabs={tabs} action={action}>
      <div className="flex flex-col gap-4">
        {viewNav}
        {body}
      </div>
    </ModulePage>
  );
}

function BookingRow({ r, seeMoney, showProvider }: { r: ListBooking; seeMoney: boolean; showProvider: boolean }) {
  const b = bookingState(r);
  const d = deliveryState(r);
  const p = paymentState({ ...r });
  return (
    <li className="border-b border-neutral-100 last:border-b-0">
      <Link href={`/bookings/${r.id}`} className="tap flex flex-col gap-2 px-5 py-3.5 hover:bg-neutral-50 lg:flex-row lg:items-center">
        <span className="num w-[132px] flex-none text-[13px] font-semibold text-ink">{r.start ? when(r.start) : "No time yet"}</span>
        <span className="flex min-w-0 flex-1 flex-col">
          <strong className="truncate text-[14px] text-ink">{r.customer}</strong>
          <span className="truncate text-[12.5px] text-neutral-600">
            {r.service} · {r.ref}
            {showProvider && r.provider ? ` · ${r.provider.split(/\s+/)[0]}` : ""}
            {r.source ? ` · ${SOURCE_LABEL[r.source] ?? r.source}` : ""}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          <StatusPill tone={b.tone}>{b.text}</StatusPill>
          {d && d.key !== "not_started" && <StatusPill tone={d.tone}>{d.text}</StatusPill>}
          {seeMoney && p.key !== "none" && p.key !== "free" && <StatusPill tone={p.tone}>{p.text}</StatusPill>}
          {seeMoney && r.price !== null && <span className="num ml-1 text-[13px] font-bold text-ink">{formatGHS(r.price)}</span>}
        </span>
      </Link>
    </li>
  );
}

function DateBar({ label, prev, next, today, prevLabel, nextLabel }: { label: string; prev: string; next: string; today: string | null; prevLabel: string; nextLabel: string }) {
  return (
    <div className="flex items-center gap-2">
      <Link href={prev} aria-label={prevLabel} className={`${secondaryAction} px-3`}>
        <Icon name="back" size={16} />
      </Link>
      <strong className="min-w-0 truncate font-sans text-[17px] text-ink-heading font-semibold">{label}</strong>
      <Link href={next} aria-label={nextLabel} className={`${secondaryAction} px-3`}>
        <Icon name="chev" size={16} />
      </Link>
      {today && (
        <Link href={today} className="tap inline-flex min-h-[44px] items-center rounded-full border-[1.5px] border-neutral-200 bg-white px-3.5 text-[13px] font-semibold text-neutral-700 hover:border-teal-brand">
          Today
        </Link>
      )}
    </div>
  );
}

function Side({ title, count, more, children }: { title: string; count: number; more?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-[18px] py-4">
      <div className="flex items-center justify-between">
        <h2 className="font-sans text-base font-semibold text-ink-heading">{title}</h2>
        {count > 0 && <StatusPill tone="warn">{String(count)}</StatusPill>}
      </div>
      {children}
      {more && (
        <Link href={more} className="text-[13px] font-bold text-teal-800 underline underline-offset-4">
          See every request
        </Link>
      )}
    </section>
  );
}

function Fig({ label, value, note, bad }: { label: string; value: string; note?: string; bad?: boolean }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="text-xs text-neutral-600">{label}</span>
      <strong className={`num truncate font-sans text-[18px] ${bad ? "text-danger-ink" : "text-ink-heading"} font-semibold`}>{value}</strong>
      {note && <span className="text-[11.5px] text-neutral-600">{note}</span>}
    </span>
  );
}

// "Nothing fits" requests still waiting (round 4, S2). Empty before 0151.
const DAY_NAMES = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
async function loadWishes(businessId: string): Promise<WishView[]> {
  const { data, error } = await supabaseServer()
    .from("booking_wish")
    .select("id, customer_name, customer_phone, days, part, note, created_at, item:item_id(name), member:membership_id(person:person_id(full_name))")
    .eq("business_id", businessId)
    .eq("status", "open")
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) return [];
  return ((data ?? []) as Array<Record<string, unknown>>).map((w) => {
    const days = ((w.days as number[]) ?? []).slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAY_NAMES[d]);
    const part = w.part === "morning" ? " mornings" : w.part === "afternoon" ? " afternoons" : "";
    return {
      id: w.id as string,
      name: w.customer_name as string,
      phone: w.customer_phone as string,
      service: (w.item as { name: string } | null)?.name ?? null,
      person: (w.member as { person: { full_name: string } | null } | null)?.person?.full_name?.split(/\s+/)[0] ?? null,
      when: `${days.join(" or ")}${part ? `,${part}` : ""}`.replace(/s,( mornings| afternoons)$/, "$1"),
      note: (w.note as string) ?? null,
      askedAt: w.created_at as string,
    };
  });
}
