import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, primaryAction, secondaryAction } from "@/components/shell/Page";
import { StatusPill } from "@/components/shell/Parts";
import { Icon } from "@/components/shell/icons";
import ShareBookingPage from "@/components/services/ShareBookingPage";
import { MODULES, servicesTabs } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { servicesAccess } from "@/lib/services/access";
import { loadServicesOverview, type Period } from "@/lib/services/overview";
import { bookingState, deliveryState, priceText, CUSTOMER_ACTION_LABEL, customerActionOf } from "@/lib/services/states";
import { originFromRequest } from "@/lib/origin";
import { shopQrSvg } from "@/lib/shop/qr";
import { formatGHS } from "@/lib/money";

export const dynamic = "force-dynamic";

// Services Overview (Services spec v1.0, 4). The service business first:
// the booking page, what is booked, what waits on you, and what you offer.
// Commercial suggestions come last, if at all; this page shows none yet.

const ACCRA_DAY = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
const longDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Accra", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const minutes = (n: number) => (n >= 60 ? `${Math.floor(n / 60)} hr${n >= 120 ? "s" : ""}${n % 60 ? ` ${n % 60} min` : ""}` : `${n} min`);

export default async function ServicesOverview({ searchParams }: { searchParams: { period?: string } }) {
  await checkPageAccess("/services");
  const access = await servicesAccess();
  if (!access) redirect("/onboarding");
  const { workspace } = access;
  // Not a paywall. A business without Services is sent to where taking it
  // on is explained, rather than shown a door that does nothing.
  if (!workspace.capabilities.has("services.bookings")) redirect("/grow");

  const period: Period = searchParams.period === "week" ? "week" : "today";
  const today = ACCRA_DAY();
  const tabs = servicesTabs(workspace.capabilities, "/services", { waiting: access.waiting, catalogue: access.catalogue });
  const canBook = access.manageAll || Boolean(access.ownOnly);

  const o = await loadServicesOverview(
    { businessId: workspace.businessId, placeFilter: workspace.placeFilter, ownMembershipId: access.ownOnly, seeMoney: access.seeMoney },
    period,
    today
  ).catch(() => null);

  const actions = (
    <>
      {canBook && (
        <Link href="/bookings/new" className={primaryAction}>
          <Icon name="plus" size={16} />
          New booking
        </Link>
      )}
      {access.settings && (
        <Link href="/services/settings" className={secondaryAction}>
          Settings
        </Link>
      )}
    </>
  );

  if (!o) {
    return (
      <ModulePage identity={MODULES.services} tabs={tabs} action={actions}>
        <EmptyState title="We could not load your services just now." detail="Refresh in a moment. Nothing has changed." />
      </ModulePage>
    );
  }

  const url = o.slug ? `${originFromRequest()}/b/${o.slug}` : null;
  const qr = url && o.live > 0 ? await shopQrSvg(url).catch(() => null) : null;
  const scope = workspace.placeFilter ? (workspace.locationName ?? "This place") : workspace.places.length > 1 ? "All places" : null;

  // No service at all: the one thing to do is add one (spec 3.2, 4.2).
  if (o.services.length === 0) {
    return (
      <ModulePage identity={MODULES.services} tabs={tabs} action={actions}>
        <section className="flex max-w-[640px] flex-col gap-4 rounded-[20px] border border-line-brand bg-white px-5 py-6 sm:px-7">
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-600">Your booking page</span>
          <h2 className="font-heading text-[24px] font-medium leading-[1.15] text-ink-heading">Let customers book or request what you do.</h2>
          <p className="text-[14px] leading-relaxed text-neutral-700">
            Add a service and Ascend gives you a free booking page to send on WhatsApp. No till, no products and no payment setup needed.
          </p>
          <ol className="flex flex-col gap-2 text-[13.5px] text-ink">
            {Object.values(CUSTOMER_ACTION_LABEL).map((label) => (
              <li key={label} className="flex items-center gap-2.5">
                <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-teal" />
                {label}
              </li>
            ))}
          </ol>
          {access.catalogue ? (
            <Link href="/services/catalogue?new=1" className={`${primaryAction} self-start`}>
              Add your first service
            </Link>
          ) : (
            <p className="text-[13px] text-neutral-600">Ask the owner or a manager to add the first service.</p>
          )}
        </section>
      </ModulePage>
    );
  }

  const m = o.metrics;
  const noLive = o.live === 0;
  const dayClosed = period === "today" && !o.today.open;

  return (
    <ModulePage identity={MODULES.services} tabs={tabs} action={actions}>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          {/* The booking page, near the top (spec 9.3). A page with nothing
              live on it is not called live. */}
          <section className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-5 py-5 sm:px-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <span className="flex min-w-0 flex-col gap-1">
                <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-600">Your booking page</span>
                <strong className="font-sans text-[19px] text-ink-heading font-semibold">
                  {noLive ? "Your service is almost ready." : "Your booking page is live. Share it with your customers."}
                </strong>
                <span className="text-[13px] text-neutral-600">
                  {workspace.businessName} · {o.live} published {o.live === 1 ? "service" : "services"}
                  {o.drafts > 0 ? ` · ${o.drafts} in draft` : ""}
                </span>
              </span>
              {noLive ? <StatusPill tone="warn">Not live</StatusPill> : <StatusPill tone="ok">Live</StatusPill>}
            </div>
            {noLive ? (
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-[13.5px] text-neutral-700">Review it before publishing. Customers see nothing until one service is live.</span>
                {access.catalogue && (
                  <Link href={`/services/catalogue?show=${o.drafts ? "draft" : "paused"}`} className={secondaryAction}>
                    Continue setup
                  </Link>
                )}
              </span>
            ) : url ? (
              <>
                <ShareBookingPage url={url} businessName={workspace.businessName} qrSvg={qr} />
                <a href={url} target="_blank" rel="noopener noreferrer" className="num self-start break-all text-[12.5px] text-teal-800 underline underline-offset-4">
                  {url.replace(/^https?:\/\//, "")}
                </a>
              </>
            ) : (
              <span className="text-[13.5px] text-neutral-700">Your booking address is being prepared. Check back in a moment.</span>
            )}
            {o.providers === 0 && (
              <p className="rounded-[12px] bg-gold-light px-3.5 py-2.5 text-[13px] font-semibold text-gold-ink">
                Nobody has working hours yet, so customers cannot pick a time.{" "}
                <Link href="/availability" className="underline">
                  Set your normal week
                </Link>
              </p>
            )}
          </section>

          {/* What is booked, in a period the person chose. Booked value is
              agreed, not received; money in is by the day it arrived. */}
          <section className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-5 py-4 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <nav aria-label="Period" className="flex gap-1.5">
                {(["today", "week"] as const).map((p) => (
                  <Link
                    key={p}
                    href={p === "today" ? "/services" : "/services?period=week"}
                    aria-current={period === p ? "page" : undefined}
                    className={`tap flex min-h-[40px] items-center rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
                      period === p ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
                    }`}
                  >
                    {p === "today" ? "Today" : "This week"}
                  </Link>
                ))}
              </nav>
              {scope && <span className="text-[12.5px] font-semibold text-neutral-600">{scope}</span>}
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
              <Metric label="Bookings scheduled" value={String(m.scheduled)} note="Confirmed and done. Not requests or cancellations." />
              <Metric label="Requests to answer" value={String(m.requests)} note="Waiting on you now" warn={m.requests > 0} />
              {m.bookedValue !== null && (
                <Metric label="Booked value" value={m.scheduled ? formatGHS(m.bookedValue) : "None yet"} note="Agreed for these bookings, not money received" />
              )}
              {m.moneyIn !== null && (
                <Metric label="Money in for bookings" value={m.moneyIn > 0 ? formatGHS(m.moneyIn) : "None yet"} note="Deposits and balances, by the day paid" />
              )}
            </dl>
            {dayClosed ? (
              <p className="text-[13.5px] text-neutral-700">
                You are not accepting appointments today.{" "}
                {o.today.nextBookable ? (
                  <Link href={`/bookings?day=${o.today.nextBookable}`} className="font-semibold text-teal-800 underline underline-offset-4">
                    Next bookable day: {longDay(o.today.nextBookable)}
                  </Link>
                ) : (
                  <Link href="/availability" className="font-semibold text-teal-800 underline underline-offset-4">
                    Review availability
                  </Link>
                )}
              </p>
            ) : (
              m.scheduled === 0 && (
                <p className="text-[13.5px] text-neutral-700">
                  {period === "today" ? "No bookings scheduled today." : "No bookings scheduled this week."}{" "}
                  {canBook && (
                    <Link href="/bookings/new" className="font-semibold text-teal-800 underline underline-offset-4">
                      Add a booking
                    </Link>
                  )}
                </p>
              )
            )}
          </section>

          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
            <Panel title="Needs your attention">
              {o.attention.length === 0 ? (
                <p className="text-[13.5px] text-neutral-600">Nothing is waiting on you.</p>
              ) : (
                o.attention.map((a) => (
                  <div key={a.key} className="flex flex-col gap-1.5 border-t border-neutral-100 pt-3 first:border-t-0 first:pt-0">
                    <span className="text-[13.5px] font-semibold text-ink">{a.text}</span>
                    <Link href={a.href} className="text-[13px] font-bold text-teal-800 underline underline-offset-4">
                      {a.action}
                    </Link>
                  </div>
                ))
              )}
            </Panel>

            <Panel title="Upcoming work" more={{ href: "/bookings", label: "View calendar" }}>
              {o.upcoming.length === 0 ? (
                <p className="text-[13.5px] text-neutral-600">Nothing booked ahead yet.</p>
              ) : (
                <ol className="flex flex-col">
                  {o.upcoming.map((u) => {
                    const st = deliveryState(u) ?? bookingState(u);
                    return (
                      <li key={u.id} className="border-t border-neutral-100 first:border-t-0">
                        <Link href={`/bookings/${u.id}`} className="tap flex min-h-[52px] items-center justify-between gap-3 py-2">
                          <span className="flex min-w-0 flex-col">
                            <strong className="truncate text-[13.5px] text-ink">{u.customer}</strong>
                            <span className="truncate text-[12.5px] text-neutral-600">
                              {u.service}
                              {u.start ? `, ${when(u.start)}` : ", no time yet"}
                              {u.provider && !access.ownOnly ? `, ${u.provider.split(/\s+/)[0]}` : ""}
                            </span>
                          </span>
                          <StatusPill tone={st.tone}>{u.status === "requested" ? "Request" : st.text}</StatusPill>
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Panel>
          </div>
        </div>

        <Panel title="Your services" more={access.catalogue ? { href: "/services/catalogue", label: "Manage services" } : undefined}>
          <ul className="flex flex-col">
            {o.services.slice(0, 8).map((s) => (
              <li key={s.id} className="flex flex-col gap-0.5 border-t border-neutral-100 py-2.5 first:border-t-0 first:pt-0">
                <span className="flex items-center justify-between gap-2">
                  <strong className="truncate text-[13.5px] text-ink">{s.name}</strong>
                  {s.publication !== "live" && <StatusPill tone={s.publication === "draft" ? "warn" : "mute"}>{s.publication === "draft" ? "Draft" : "Paused"}</StatusPill>}
                </span>
                <span className="text-[12.5px] text-neutral-600">
                  {priceText(s.priceMode, s.price, formatGHS)}
                  {s.bookingModel !== "quote_first" ? ` · ${minutes(s.durationMinutes)}` : ""} · {CUSTOMER_ACTION_LABEL[customerActionOf(s.bookingModel, s.home.enabled)]}
                </span>
              </li>
            ))}
          </ul>
          {o.services.length > 8 && <span className="text-[12.5px] text-neutral-600">And {o.services.length - 8} more.</span>}
        </Panel>
      </div>
    </ModulePage>
  );
}

function Metric({ label, value, note, warn }: { label: string; value: string; note: string; warn?: boolean }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[12.5px] text-neutral-600">{label}</dt>
      <dd className={`num truncate font-heading text-[22px] font-medium ${warn ? "text-gold-dark" : "text-ink-heading"}`}>{value}</dd>
      <dd className="text-[12px] leading-snug text-neutral-600">{note}</dd>
    </span>
  );
}

function Panel({ title, more, children }: { title: string; more?: { href: string; label: string }; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-5 py-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-sans text-base font-semibold text-ink-heading">{title}</h2>
        {more && (
          <Link href={more.href} className="tap inline-flex min-h-[44px] items-center text-[13px] font-bold text-teal-800 hover:underline">
            {more.label}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}
