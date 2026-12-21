import { supabaseServer } from "@/lib/supabase";
import { redirect } from "next/navigation";
import Link from "next/link";
import { currentPersonId } from "@/lib/auth/session";
import { loadDashboard } from "@/lib/reporting/dashboard";
import { formatGHS } from "@/lib/money";
import { currentWorkspace } from "@/lib/nav/workspace";
import { setupPath } from "@/lib/domains/setup";
import AttentionList from "@/components/shell/AttentionList";
import { Icon } from "@/components/shell/icons";
import RiskBanner from "@/components/risk/RiskBanner";
import { riskNotice } from "@/lib/risk/notice";
import { checkPageAccess } from "@/lib/authority/page";
import { HelpedBy } from "@/components/partners/HelpedBy";
import { ascendPayingInParts, ascendSwitchedOn, setupsReadyToCheck } from "@/lib/billing/ascend-switched-on";
import { FieldLink } from "@/components/partners/FieldLink";
import { reviewAttention, type ReviewAttention } from "@/lib/reports/attention";

export const dynamic = "force-dynamic";

const ACCRA = "Africa/Accra";
const panel = "min-w-0 rounded-[20px] border border-line-brand bg-white px-5 py-4";
const heading = "font-heading text-base font-bold text-ink-heading";

export default async function Dashboard({ searchParams }: { searchParams: { days?: string } }) {
  await checkPageAccess("/dashboard");
  const personId = await currentPersonId();
  const workspace = personId ? await currentWorkspace().catch(() => null) : null;
  if (!workspace) {
    // Round 7, F2: a field partner with no business of their own goes to
    // their partner area instead of being asked to sign in again.
    if (personId) {
      const { data: partner } = await supabaseServer().from("field_partner").select("id").eq("person_id", personId).maybeSingle();
      if (partner) redirect("/field");
    }
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas px-5">
        <div className="max-w-sm text-center">
          <h1 className="text-xl font-semibold text-ink">Sign in to open your business.</h1>
          <p className="mt-2 text-sm text-ink-muted">
            We send a code to the WhatsApp number your business is set up with.
          </p>
          <Link
            href="/signin"
            className="tap mt-5 inline-flex items-center rounded-control bg-teal px-5 py-3 font-medium text-white"
          >
            Send my sign-in code
          </Link>
          <p className="mt-4 text-sm text-ink-muted">
            No business yet?{" "}
            <Link href="/" className="font-semibold text-teal-dark underline">
              Start one
            </Link>
          </p>
        </div>
      </main>
    );
  }

  const period = searchParams.days === "7" ? 7 : searchParams.days === "30" ? 30 : 14;
  const data = await loadDashboard(workspace, period);
  if (!data) return <main className="p-6">We couldn’t verify your access to this location. Refresh or choose another location.</main>;
  const { a, quick, metrics, recent, figures, rows, scope } = data;
  const [notice, path, review, gifts, inParts, readySetups] = await Promise.all([
    a.settings ? riskNotice(workspace.businessId).catch(() => null) : null,
    a.settings && a.writable ? setupPath(workspace.businessId, workspace.locationId, workspace.capabilities).catch(() => null) : null,
    a.reports ? reviewAttention(workspace.personId, workspace.businessId, workspace.placeFilter).catch(() => null) : null,
    // Packages Ascend switched on for them (0225), until opened once.
    a.settings ? ascendSwitchedOn(workspace.businessId).catch(() => []) : [],
    // Started by Ascend, paid in parts (0226), until paid in full.
    a.settings ? ascendPayingInParts(workspace.businessId).catch(() => []) : [],
    // A setup Ascend marked ready, waiting for the owner to check and accept (0161).
    a.settings ? setupsReadyToCheck(workspace.businessId).catch(() => []) : [],
  ]);
  const primary = quick[0];
  const firstName = workspace.personName.trim().split(/\s+/)[0];
  const next = path?.next;
  const canSuggest = a.writable && !notice && !rows.some(row => row.tone === "red") && !data.missing.length;
  const setup = canSuggest && next && (
    (["products", "prices", "stock"].includes(next.id) && a.products) ||
    (["till", "pin"].includes(next.id) && a.devices) ||
    (next.id === "document" && a.invoice) ||
    (next.id === "services" && workspace.capabilities.has("services.bookings") && a.products) ||
    (next.id === "hours" && a.bookings && workspace.capabilities.has("services.basic_availability")) ||
    (next.id === "share" && a.bookings)
  ) ? next : null;
  const hasLeft = a.sales || a.orders || a.bookings || a.docs;
  return (
    <main className="min-h-screen bg-canvas">
      <div className="mx-auto flex w-full max-w-[1140px] flex-col gap-5 px-4 pb-28 pt-6 sm:px-8 sm:pb-16">
        {notice && <RiskBanner notice={notice} />}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[13px] text-neutral-600">{accraLongDate()} · {scope}{!workspace.placeFilter && workspace.places.length === 1 ? ` · ${workspace.locationName}` : ""}</p>
            <h1 className="mt-1 font-heading text-[28px] font-extrabold leading-tight text-ink-heading">
              {greeting()}, {firstName}.
            </h1>
            <p className="mt-1 text-sm text-neutral-600">{metrics.length ? "Here’s how your business is doing." : "Here’s what you can do today."}</p>
          </div>
          {primary && <Link href={primary.href} className="tap inline-flex items-center gap-2 rounded-control bg-teal px-5 py-3 font-bold text-white shadow-action hover:bg-teal-hover">
            <Icon name={primary.icon} />{primary.label}
          </Link>}
        </header>
        {readySetups.map((r) => (
          <section key={r.requestId} aria-label="Your setup is ready to check" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-[16px] border border-gold bg-gold-light px-[18px] py-4">
            <div className="min-w-0 max-w-[560px]">
              <p className="font-heading text-[17px] font-bold leading-snug text-ink-heading">Ascend has finished your setup. Check it and accept it.</p>
              <p className="mt-0.5 text-[14px] text-neutral-700">The parts of your package that wait for your setup start the day you accept it.</p>
            </div>
            <Link href={`/billing/ask/${r.sku}`} className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal px-4 text-[14px] font-bold text-white hover:bg-teal-hover">
              Check my setup
            </Link>
          </section>
        ))}
        {inParts.map((g) => (
          <section key={g.orderId} aria-label={`${g.name}, paid in parts`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-[16px] border border-line-brand bg-teal-light px-[18px] py-4">
            <div className="min-w-0 max-w-[560px]">
              <p className="font-heading text-[17px] font-bold leading-snug text-ink-heading">
                {g.name}: GHS {(g.amount - g.paid).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} left to pay.
              </p>
              <p className="mt-0.5 text-[14px] text-neutral-700">
                Ascend has GHS {g.paid.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} of GHS {g.amount.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. It switches on when the rest is paid.
              </p>
            </div>
            <Link href={`/billing/get/${g.sku}`} className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal px-4 text-[14px] font-bold text-white hover:bg-teal-hover">
              See how to pay the rest
            </Link>
          </section>
        ))}
        {gifts.map((g) => (
          <section key={g.orderId} aria-label={`${g.name} from Ascend`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-[16px] border border-line-brand bg-teal-light px-[18px] py-4">
            <div className="min-w-0 max-w-[560px]">
              <p className="font-heading text-[17px] font-bold leading-snug text-ink-heading">Ascend switched on {g.name} for you.</p>
              <p className="mt-0.5 text-[14px] text-neutral-700">See what is on now, what starts with your setup, and the work Ascend does for you.</p>
            </div>
            <Link href={`/billing/package/${g.orderId}`} className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal px-4 text-[14px] font-bold text-white hover:bg-teal-hover">
              See what&apos;s included
            </Link>
          </section>
        ))}
        {a.settings && <HelpedBy businessId={workspace.businessId} />}
        {personId && <FieldLink personId={personId} />}
        {data.missing.length > 0 && <p role="status" className="rounded-control bg-gold-100 px-4 py-3 text-sm text-gold-700">
          Unavailable right now · {data.missing.join(", ")}. Refresh to try again.
        </p>}
        {!!metrics.length && <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:flex">
          {metrics.map(k => (
            <Link key={k.label} href={k.href} className="tap flex min-w-0 flex-1 flex-col gap-1 rounded-[18px] border border-line-brand bg-white px-4 py-4 hover:border-teal-brand">
              <span className="text-[13px] text-neutral-600">{k.label}</span>
              <span className="num font-heading text-[22px] font-extrabold text-ink-heading [overflow-wrap:anywhere]">{k.value}</span>
              <span className="text-xs text-neutral-600">{k.sub}</span>
            </Link>
          ))}
        </div>}
        <div className={hasLeft ? "grid items-start gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]" : ""}>
          <div className="flex min-w-0 flex-col gap-4 lg:col-start-2 lg:row-start-1">
            <AttentionList rows={rows} quiet={data.missing.length ? "No items from the checks available." : "No priority actions right now."} />
            {quick.length > 0 && (
              <section aria-labelledby="quick">
                <h2 id="quick" className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-neutral-600">Quick actions</h2>
                <div className="grid grid-cols-2 gap-2">
                  {quick.map(q => <Link key={q.href} href={q.href} className="tap flex min-h-[48px] items-center gap-2 rounded-control border border-line-brand bg-white px-3 py-2 text-[13px] font-semibold text-teal-800 hover:border-teal-brand">
                    <Icon name={q.icon} size={16} />{q.label}
                  </Link>)}
                </div>
              </section>
            )}
            {setup ? (
              <section className="rounded-[20px] border border-line-brand bg-teal-50 p-5">
                <p className="text-xs font-semibold uppercase tracking-eyebrow text-teal-800">Your next move</p>
                <h2 className={heading + " mt-2"}>{setup.label}</h2>
                <p className="mt-1 text-sm text-neutral-600">{setup.detail}</p>
                <Link className="tap mt-2 inline-flex items-center text-sm font-bold text-teal-dark" href={setup.href}>{setup.cta} →</Link>
              </section>
            ) : canSuggest && review && <ReviewCard review={review} />}
          </div>
          {hasLeft && <div className="flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-start-1">
            {data.schedule ? <Performance days={data.schedule} scope={a.own ? `Assigned to you · ${scope}` : scope} reports={a.reports} bookings />
              : figures && <Performance days={figures.days} scope={scope} reports={a.reports} />}
            <section className={panel}>
              <h2 className={heading}>Recent activity</h2>
              {!recent.length && <p className="mt-2 text-sm text-neutral-600">{data.missing.length ? "No recent activity available." : "Your latest records will appear here."}</p>}
              <ul className="mt-2 divide-y divide-neutral-100">
                {recent.map((r,i) => <li key={i}>
                  <Link href={r.href} className="tap flex items-center justify-between gap-3 py-3 text-sm hover:text-teal-dark">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{r.label}</span>
                      <time className="text-xs text-neutral-600" dateTime={r.at}>{new Date(r.at).toLocaleString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time>
                    </span>
                    <span className="num max-w-[50%] break-words text-right text-[13px] capitalize text-neutral-600">{r.detail}</span>
                  </Link>
                </li>)}
              </ul>
            </section>
          </div>}
        </div>
      </div>
    </main>
  );
}

function Performance({ days: series, scope, reports, bookings = false }: {
  days: { day: string; count: number; sales?: number }[];
  scope: string;
  reports: boolean;
  bookings?: boolean;
}) {
  const days = series.map(d => ({ ...d, value: d.sales ?? d.count }));
  const format = bookings ? (n: number) => String(n) : formatGHS;
  const total = days.reduce((sum, d) => sum + Math.round(d.value * 100), 0) / 100;
  const high = Math.max(0, ...days.map(d => d.value));
  const low = Math.min(0, ...days.map(d => d.value));
  const range = high - low || 1;
  const date = (day: string) => new Date(day).toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short" });
  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className={heading}>Business performance</h2>
      <nav aria-label="Performance period" className="flex rounded-control bg-neutral-50 p-1">
        {[7,14,30].map(n => <Link key={n} aria-current={days.length === n ? "page" : undefined} scroll={false} href={`/dashboard?days=${n}`} className="rounded-lg px-3 py-2 text-xs font-semibold text-neutral-600 aria-[current=page]:bg-teal aria-[current=page]:text-white">{n} days</Link>)}
      </nav>
    </div>
    <p className="mt-3 text-[13px] text-neutral-600">{bookings ? "Scheduled bookings" : "Net recorded sales · All channels"} · {scope}</p>
    <p className="num font-heading text-2xl font-extrabold text-ink-heading">{format(total)}</p>
    {high || low || days.some(d => d.count) ? <>
      <div aria-hidden className="relative mt-5 flex h-36 gap-1 sm:gap-2">
        <div className="absolute w-full border-t border-neutral-300" style={{ top: `${high / range * 100}%` }} />
        {days.map(d => <div key={d.day} className="relative flex-1" title={date(d.day) + " · " + format(d.value)}>
          <div className={d.value < 0 ? "absolute w-full rounded-b bg-gold-700" : "absolute w-full rounded-t bg-teal"} style={{
            top: `${(high - Math.max(0,d.value)) / range * 100}%`, height: `${Math.abs(d.value) / range * 100}%`
          }} />
        </div>)}
      </div>
      <div className="mt-2 flex justify-between text-xs text-neutral-600"><span>{date(days[0].day)}</span><span>{date(days[days.length - 1].day)}</span></div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer py-2 font-semibold text-teal-dark">Daily figures</summary>
        <table className="w-full text-left"><thead><tr><th>Date</th>{!bookings && <th>Sales</th>}<th className="text-right">{bookings ? "Bookings" : "Net value"}</th></tr></thead>
          <tbody>{days.map(d => <tr key={d.day}><td>{date(d.day)}</td>{!bookings && <td>{d.count}</td>}<td className="num text-right">{format(d.value)}</td></tr>)}</tbody>
        </table>
      </details>
    </> : <p className="my-4 text-sm text-neutral-600">{bookings ? "No bookings scheduled in this period." : "No sales recorded in this period."}</p>}
    {reports && <Link className="tap inline-flex items-center text-sm font-bold text-teal-dark" href="/reports">View business reports →</Link>}
  </section>;
}

function ReviewCard({ review }: { review: ReviewAttention }) {
  const made = review.madeOn
    ? new Date(`${review.madeOn}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" })
    : null;
  return (
    <section aria-labelledby="review-today" className="flex flex-col gap-2.5 rounded-[20px] border border-line-brand bg-white px-[18px] py-4">
      <div className="flex flex-col gap-0.5">
        <span className="text-[11px] font-semibold uppercase tracking-eyebrow text-teal-800">Business Review</span>
        <h2 id="review-today" className="font-heading text-base font-bold text-ink-heading">
          What needs my attention today?
        </h2>
        {made && <span className="text-[12.5px] text-neutral-600">From your review of {made}{review.stale ? ". Refresh it for this week." : ""}</span>}
      </div>
      {!made ? (
        <p className="text-[13px] text-neutral-600">Your review picks the three things that need you first, each with the records behind it.</p>
      ) : review.priorities.length === 0 ? (
        <p className="text-[13px] text-neutral-600">This review listed no priorities.</p>
      ) : (
        <ol className="flex flex-col divide-y divide-neutral-100">
          {review.priorities.map((p, i) =>
            p.href ? (
              <li key={i}>
                <Link href={p.href} className="tap flex min-h-[48px] flex-col justify-center gap-0.5 py-2">
                  <span className="text-[13.5px] font-semibold text-ink">{p.title}</span>
                  <span className="text-[12.5px] font-semibold text-teal-700">{p.action}</span>
                </Link>
              </li>
            ) : (
              <li key={i} className="py-2 text-[13.5px] font-semibold text-ink">
                {p.title}
              </li>
            ),
          )}
        </ol>
      )}
      <Link href="/reports" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
        {!made ? "Make my review" : review.stale ? "Refresh my review" : "Open my review"}
      </Link>
    </section>
  );
}

function accraLongDate(): string {
  return new Date().toLocaleDateString("en-GB", { timeZone: ACCRA, weekday: "long", day: "numeric", month: "long" });
}

function greeting(): string {
  const h = Number(new Date().toLocaleString("en-GB", { timeZone: ACCRA, hour: "2-digit", hour12: false }));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}
