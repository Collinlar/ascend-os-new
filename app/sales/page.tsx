import Link from "next/link";
import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, Panel, primaryAction, secondaryAction } from "@/components/shell/Page";
import { StatusPill } from "@/components/shell/Parts";
import { Icon } from "@/components/shell/icons";
import { UnsentNote } from "@/components/reports/Parts";
import ShiftsTable from "@/components/sales/ShiftsTable";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { formatGHS, formatMoney } from "@/lib/money";
import { loadShifts } from "@/lib/reporting/sales";
import { loadUnsent } from "@/lib/reports/basic";
import { PERIOD_CHOICES, resolveSalesPeriod, todayInAccra, type SalesPeriod } from "@/lib/sales/period";
import {
  CHANNEL_LABEL,
  METHOD_LABEL,
  VIEWS,
  extraFilterCount,
  loadAttention,
  loadRegister,
  loadSummary,
  readFilters,
  type Attention,
  type RegisterPage,
  type SalesFilters,
  type SalesSummary,
} from "@/lib/sales/workspace";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// Sales (Sales, Transaction Management & Commercial Operations Experience
// spec v1.0, wave 1): one workspace for every sale, whatever sold it. The
// period's figures, what still needs attention over all dates, and the
// register, a page at a time from the server. Sell makes the sale, Money
// moves the money, Reports explains performance; Sales shows the result and
// opens the product that does the next thing.

type Search = Record<string, string | undefined>;

const ACCRA = "Africa/Accra";

const chip = (on: boolean) =>
  `tap inline-flex min-h-[44px] flex-none items-center whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
    on ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
  }`;

const field =
  "min-h-[44px] w-full rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-base text-ink focus:border-teal focus:outline-none";

/** The address for this page with some values changed; a page cursor never
 *  survives a change of scope. */
function hrefWith(sp: Search, patch: Search): string {
  const next: Search = { ...sp, after: undefined, before: undefined, ...patch };
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(next)) if (v !== undefined && v !== "") qs.set(k, v);
  const s = qs.toString();
  return s ? `/sales?${s}` : "/sales";
}

export default async function Sales({ searchParams }: { searchParams: Search }) {
  await checkPageAccess("/sales");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/signin");

  const caps = workspace.capabilities;
  const hasTill = caps.has("pos.sell");
  const ctx = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  const can = (p: string) => !!ctx && (ctx.permissions.has(p) || ctx.permissions.has("*"));

  const placeId = workspace.placeFilter;
  const placeName = placeId
    ? workspace.places.find((p) => p.id === placeId)?.name ?? workspace.locationName ?? "This place"
    : workspace.places.length > 1
      ? "All places"
      : workspace.places[0]?.name ?? "Your business";

  const action = hasTill ? (
    <Link href="/pos" className={primaryAction}>
      <Icon name="sell" size={16} />
      Open the till
    </Link>
  ) : caps.has("services.bookings") ? (
    <Link href="/bookings/new" className={primaryAction}>
      <Icon name="calendar" size={16} />
      New booking
    </Link>
  ) : caps.has("documents.issue") ? (
    <Link href="/documents/new" className={primaryAction}>
      <Icon name="file" size={16} />
      New invoice
    </Link>
  ) : null;

  // The till's shifts keep their old address (Money links here).
  if (searchParams.tab === "shifts" && hasTill) {
    const shifts = await loadShifts(workspace.businessId, placeId).catch(() => null);
    return (
      <ModulePage identity={MODULES.sales} title="Till shifts" action={action}>
        <Link href="/sales" className={`${secondaryAction} mb-4 min-h-[40px]`}>
          <Icon name="back" size={15} />
          All sales
        </Link>
        <p className="mb-4 text-[13.5px] text-neutral-700">
          <span className="font-semibold text-ink">{placeName}</span> · What each drawer was expected to hold, and what was counted.
        </p>
        <ShiftsTable shifts={shifts} />
      </ModulePage>
    );
  }

  const filters = readFilters(searchParams);
  // From a device's page: that till's sales only (Devices spec 9.3). A till
  // of another business is not found, and the filter is then dropped.
  const device = filters.device
    ? ((
        await supabaseServer()
          .from("device_registration")
          .select("id, label")
          .eq("id", filters.device)
          .eq("business_id", workspace.businessId)
          .maybeSingle()
      ).data as { id: string; label: string | null } | null)
    : null;
  if (filters.device && !device) filters.device = null;
  // A queue from Needs attention covers every date unless a period was
  // chosen with it (spec 4.3).
  const queue = filters.view !== "all" && filters.view !== "returned";
  const period = resolveSalesPeriod(queue && !searchParams.period ? { period: "all" } : searchParams);

  const [summary, attention, unsent] = await Promise.all([
    period.key === "all" || device ? Promise.resolve(null) : loadSummary(workspace.businessId, period, placeId),
    loadAttention(workspace.businessId, placeId),
    loadUnsent(workspace.businessId, placeId).catch(() => []),
  ]);
  const register =
    queue && !attention
      ? null
      : await loadRegister(workspace.businessId, period, placeId, filters, attention, { after: searchParams.after, before: searchParams.before });

  const filtered = filters.view !== "all" || !!filters.q || !!filters.device || extraFilterCount(filters) > 0;
  const firstSale =
    register && register.rows.length === 0 && !filtered
      ? await supabaseServer()
          .from("commercial_transaction")
          .select("id", { head: true, count: "exact" })
          .eq("business_id", workspace.businessId)
          .not("earned_at", "is", null)
          .then((r) => (r.error ? null : (r.count ?? 0) === 0))
      : false;

  const exportQuery = new URLSearchParams();
  for (const [k, v] of Object.entries(searchParams)) if (v && !["after", "before", "tab"].includes(k)) exportQuery.set(k, v);
  const exportHref = can("data.export") ? `/api/sales/export?${exportQuery.toString()}` : null;

  return (
    <ModulePage
      identity={MODULES.sales}
      action={action}
      search={{
        action: "/sales",
        placeholder: "Search receipt, transaction, customer or product",
        defaultValue: filters.q,
        keep: Object.fromEntries(
          Object.entries({ period: searchParams.period, from: searchParams.from, to: searchParams.to, view: searchParams.view, device: filters.device ?? undefined }).filter((e): e is [string, string] => !!e[1])
        ),
      }}
    >
      <div className="flex flex-col gap-4">
        <ScopeBar placeName={placeName} period={period} sp={searchParams} hasTill={hasTill} exportHref={exportHref} />

        {device && (
          <p className="flex flex-wrap items-center gap-x-3 rounded-[12px] bg-teal-50 px-3.5 py-1 text-[13.5px] text-teal-800">
            <span>
              Showing sales from <span className="font-bold">{device.label ?? "one till"}</span> only.
            </span>
            <Link href={`/devices/${device.id}`} className="tap flex min-h-[44px] items-center font-bold underline">
              Back to the device
            </Link>
            <Link href={hrefWith(searchParams, { device: undefined })} className="tap flex min-h-[44px] items-center font-bold underline">
              Show every till
            </Link>
          </p>
        )}

        {unsent.length > 0 && <UnsentNote unsent={unsent} tail="Includes synchronized sales only. Some device records may still be missing." />}

        {/* The figures and the attention list count every till, so they stay
            out of view while one till is shown. */}
        {period.key === "all" || device ? null : summary ? (
          <Figures summary={summary} period={period} sp={searchParams} />
        ) : (
          <p role="status" className="rounded-[12px] bg-neutral-100 px-3.5 py-2.5 text-[13px] text-neutral-700">
            We could not work out the figures for {period.label.toLowerCase()} just now. The sales below are still your records. Refresh in a moment.
          </p>
        )}

        {!device && <NeedsAttention attention={attention} placeName={placeName} />}

        <section aria-labelledby="register-title" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="register-title" className="font-heading text-lg font-bold text-ink-heading">
              Transactions
            </h2>
            {filters.q && (
              <span className="text-[13px] text-neutral-600">
                Searching for &ldquo;{filters.q}&rdquo;.{" "}
                <Link href={hrefWith(searchParams, { q: undefined })} className="font-semibold text-teal-700 underline">
                  Clear search
                </Link>
              </span>
            )}
          </div>
          <RegisterControls sp={searchParams} filters={filters} />
          {queue && period.key === "all" && !searchParams.period && (
            <p className="text-[13px] text-neutral-600">
              This queue covers all dates, so older sales that still need something are not hidden.{" "}
              <Link href={hrefWith(searchParams, { view: undefined, period: undefined })} className="font-semibold text-teal-700 underline">
                Back to this month&apos;s sales
              </Link>
            </p>
          )}
          {workspace.placeFilter && workspace.canSeeAll && caps.has("documents.issue") && (
            <p className="text-[13px] text-neutral-600">Invoices belong to no one place, so they show under All places.</p>
          )}
          <Register register={register} sp={searchParams} filtered={filtered} firstSale={firstSale === true} hasTill={hasTill} period={period} />
        </section>

        {can("reports.view") && register && register.rows.length > 0 && (
          <p className="text-[13.5px] text-neutral-600">
            Understand what&apos;s driving your sales.{" "}
            <Link href="/reports" className="font-semibold text-teal-700 underline">
              View basic sales reports
            </Link>
          </p>
        )}
      </div>
    </ModulePage>
  );
}

// ----------------------------------------------------------- scope bar --

function ScopeBar({ placeName, period, sp, hasTill, exportHref }: { placeName: string; period: SalesPeriod; sp: Search; hasTill: boolean; exportHref: string | null }) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[13.5px] text-neutral-700">
          <span className="font-semibold text-ink">{placeName}</span> · {period.label}
        </p>
        <div className="flex flex-wrap gap-2">
          {hasTill && (
            <Link href="/sales?tab=shifts" className={secondaryAction}>
              <Icon name="clock" size={16} />
              Till shifts
            </Link>
          )}
          {exportHref && (
            <a href={exportHref} className={secondaryAction}>
              <Icon name="download" size={16} />
              Export these sales
            </a>
          )}
        </div>
      </div>
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Period">
        {PERIOD_CHOICES.map((c) => (
          <Link
            key={c.key}
            href={hrefWith(sp, { period: c.key === "month" ? undefined : c.key, from: undefined, to: undefined })}
            aria-current={period.key === c.key ? "page" : undefined}
            className={chip(period.key === c.key)}
          >
            {c.label}
          </Link>
        ))}
        {period.key === "all" && (
          <span aria-current="page" className={chip(true)}>
            All dates
          </span>
        )}
      </div>
      {period.key === "custom" && (
        <form method="get" action="/sales" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="period" value="custom" />
          {sp.view && <input type="hidden" name="view" value={sp.view} />}
          {sp.q && <input type="hidden" name="q" value={sp.q} />}
          {sp.device && <input type="hidden" name="device" value={sp.device} />}
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
            From
            <input type="date" name="from" defaultValue={period.from ?? undefined} max={todayInAccra()} className={field} />
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
            To
            <input type="date" name="to" defaultValue={period.to ?? undefined} max={todayInAccra()} className={field} />
          </label>
          <button type="submit" className={primaryAction}>
            Show these dates
          </button>
          <span className="w-full text-[12.5px] text-neutral-600">Up to a year at a time.</span>
        </form>
      )}
    </div>
  );
}

// -------------------------------------------------------------- figures --

function Figures({ summary, period, sp }: { summary: SalesSummary; period: SalesPeriod; sp: Search }) {
  const avg = summary.count > 0 ? summary.gross / summary.count : null;
  const cards: Array<{ label: string; value: string; sub: string; define: string; href?: string }> = [
    {
      label: "Net sales",
      value: formatGHS(summary.net),
      sub:
        summary.net < 0
          ? "Returns on earlier sales were more than this period's sales."
          : summary.takeback > 0
            ? `${formatGHS(summary.gross)} sold, less returns`
            : `${period.label}, after returns`,
      define: "Sales counted when completed, fulfilled or issued, less refunds, credits and returns on the day they happened. Not cash received, and not profit.",
    },
    {
      label: "Completed sales",
      value: summary.count.toLocaleString("en-GB"),
      sub: summary.count === 1 ? "One sale" : `${period.label}`,
      define: "Each sale counted once, whatever sold it. A reprinted receipt or a second payment is not another sale.",
    },
    {
      label: "Average sale value",
      value: avg === null ? "None yet" : formatGHS(avg),
      sub: avg === null ? "Not enough records to calculate this yet." : "Before returns, per completed sale",
      define: "What was sold in the period divided by the number of completed sales. Returns are left out so older sales do not pull it down.",
    },
    {
      label: "Sales returns",
      value: formatGHS(summary.takeback),
      sub: summary.takebackCount === 0 ? "Nothing taken off" : `${summary.takebackCount} taken off sales`,
      define: "Value taken off sales by returns, refunds and credits on the day they happened. Money handed back is shown on each sale.",
      href: hrefWith(sp, { view: "returned" }),
    },
  ];
  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      {cards.map((c) => (
        <div key={c.label} className="flex flex-col gap-[3px] rounded-[16px] border border-line-brand bg-white px-4 py-3.5">
          <span className="text-[13px] text-neutral-600">{c.label}</span>
          <span className={`num font-heading text-[21px] font-extrabold ${c.label === "Net sales" && summary.net < 0 ? "text-danger-ink" : "text-ink-heading"}`}>{c.value}</span>
          <span className="text-[12.5px] text-neutral-600">{c.sub}</span>
          <details className="mt-1 text-[12.5px] text-neutral-600">
            <summary className="tap min-h-[32px] cursor-pointer font-semibold text-teal-700">What this counts</summary>
            <p className="mt-1 leading-[1.5]">{c.define}</p>
            {c.href && (
              <Link href={c.href} className="mt-1 inline-block font-semibold text-teal-700 underline">
                See these sales
              </Link>
            )}
          </details>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------ needs attention --

function NeedsAttention({ attention, placeName }: { attention: Attention | null; placeName: string }) {
  return (
    <section aria-labelledby="attention-title" className="flex flex-col gap-2 rounded-[16px] border border-line-brand bg-white px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="attention-title" className="font-heading text-base font-bold text-ink-heading">
          Needs attention
        </h2>
        <span className="text-[12.5px] text-neutral-600">All dates · {placeName}</span>
      </div>
      {!attention ? (
        <p className="text-[13.5px] text-neutral-700">We could not check for open payments and refunds just now. Refresh in a moment.</p>
      ) : attention.items.length === 0 ? (
        <p className="flex items-center gap-2 text-[13.5px] text-neutral-700">
          <span className="text-success-ink">
            <Icon name="check" size={16} />
          </span>
          No sales issues need your attention.
        </p>
      ) : (
        <ul className="flex flex-col">
          {attention.items.slice(0, 3).map((a) => (
            <li key={a.key} className="flex flex-col gap-2 border-t border-neutral-100 py-3 first:border-t-0 first:pt-1 sm:flex-row sm:items-center sm:justify-between">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[14px] font-semibold text-ink">{a.title}</span>
                <span className="text-[12.5px] text-neutral-600">
                  {a.detail}
                  {a.amount !== null && a.amount > 0 && ` ${a.key === "momo" ? "Recorded" : a.key === "collect" ? "Still to collect" : "To hand back"}: ${formatGHS(a.amount)}.`}
                </span>
              </span>
              <Link href={a.href} className={`${secondaryAction} flex-none self-start sm:self-auto`}>
                {a.action}
              </Link>
            </li>
          ))}
          {attention.items.length > 3 && (
            <li className="border-t border-neutral-100 pt-3">
              <Link href="/sales?view=attention&period=all" className="text-[13.5px] font-semibold text-teal-700 underline">
                See everything that needs attention
              </Link>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

// ------------------------------------------------------------- controls --

function RegisterControls({ sp, filters }: { sp: Search; filters: SalesFilters }) {
  const extra = extraFilterCount(filters);
  const primary = VIEWS.filter((v) => v.key === "all" || v.key === "attention");
  const inQueue = !primary.some((v) => v.key === filters.view);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Which sales">
        {primary.map((v) => (
          <Link
            key={v.key}
            href={hrefWith(sp, { view: v.key === "all" ? undefined : v.key, period: v.key === "attention" ? sp.period ?? "all" : sp.period === "all" ? undefined : sp.period })}
            aria-current={filters.view === v.key ? "page" : undefined}
            className={chip(filters.view === v.key)}
          >
            {v.label}
          </Link>
        ))}
        {inQueue && (
          <span aria-current="page" className={chip(true)}>
            {VIEWS.find((v) => v.key === filters.view)?.label}
          </span>
        )}
        <details className="group relative">
          <summary className={`${chip(extra > 0)} cursor-pointer list-none gap-1.5`}>
            More filters{extra > 0 ? ` (${extra})` : ""}
            <Icon name="down" size={14} />
          </summary>
          <form method="get" action="/sales" className="mt-2 grid w-[min(92vw,560px)] grid-cols-1 gap-3 rounded-[16px] border border-line-brand bg-white p-4 sm:grid-cols-2 lg:absolute lg:z-10">
            {(["period", "from", "to", "q", "device"] as const).map((k) => sp[k] && <input key={k} type="hidden" name={k} value={sp[k]} />)}
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
              Which sales
              <select name="view" defaultValue={filters.view} className={field}>
                {VIEWS.map((v) => (
                  <option key={v.key} value={v.key}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
              Sold through
              <select name="channel" defaultValue={filters.channel ?? ""} className={field}>
                <option value="">Every channel</option>
                {Object.entries(CHANNEL_LABEL).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
              Paid by
              <select name="method" defaultValue={filters.method ?? ""} className={field}>
                <option value="">Any way</option>
                {Object.entries(METHOD_LABEL)
                  .filter(([k]) => k !== "balance")
                  .map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
              </select>
            </label>
            <div className="flex gap-2">
              <label className="flex flex-1 flex-col gap-1 text-[13px] font-semibold text-ink">
                From GH¢
                <input name="min" inputMode="decimal" defaultValue={filters.min ?? ""} placeholder="0" className={field} />
              </label>
              <label className="flex flex-1 flex-col gap-1 text-[13px] font-semibold text-ink">
                To GH¢
                <input name="max" inputMode="decimal" defaultValue={filters.max ?? ""} placeholder="Any" className={field} />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
              <button type="submit" className={primaryAction}>
                Show these sales
              </button>
              <Link href={hrefWith(sp, { channel: undefined, method: undefined, min: undefined, max: undefined, view: undefined })} className="text-[13.5px] font-semibold text-teal-700 underline">
                Clear filters
              </Link>
            </div>
          </form>
        </details>
      </div>
    </div>
  );
}

// ------------------------------------------------------------- register --

function when(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-CA", { timeZone: ACCRA });
  const time = d.toLocaleTimeString("en-GB", { timeZone: ACCRA, hour: "2-digit", minute: "2-digit" });
  if (day === todayInAccra()) return `Today ${time}`;
  const sameYear = day.slice(0, 4) === todayInAccra().slice(0, 4);
  return `${d.toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) })}, ${time}`;
}

const amount = (n: number, currency: string) => (currency === "GHS" ? formatGHS(n) : formatMoney(n, currency));

function Register({
  register,
  sp,
  filtered,
  firstSale,
  hasTill,
  period,
}: {
  register: RegisterPage | null;
  sp: Search;
  filtered: boolean;
  firstSale: boolean;
  hasTill: boolean;
  period: SalesPeriod;
}) {
  if (!register) {
    return (
      <EmptyState
        title="We could not load your sales just now."
        detail="Nothing is lost. Your records are safe. Refresh in a moment."
        action={
          <Link href={hrefWith(sp, {})} className={secondaryAction}>
            Try again
          </Link>
        }
      />
    );
  }
  if (register.rows.length === 0) {
    if (firstSale) {
      return (
        <EmptyState
          title="Your sales will appear here when you make your first sale."
          detail={hasTill ? "A sale at the till, an order from your shop, a completed booking or an issued invoice all land here." : "A completed booking, an order from your shop or an issued invoice all land here."}
        />
      );
    }
    if (filtered) {
      return (
        <EmptyState
          title={sp.view === "attention" ? "No sales issues need your attention." : "No sales match these filters."}
          action={
            <Link href="/sales" className={secondaryAction}>
              Clear filters
            </Link>
          }
        />
      );
    }
    return (
      <EmptyState
        title="No sales recorded for this period."
        action={
          period.key !== "month" ? (
            <Link href="/sales" className={secondaryAction}>
              Show this month
            </Link>
          ) : undefined
        }
      />
    );
  }

  const from = encodeURIComponent(hrefWith(sp, { after: sp.after, before: sp.before }).replace(/^\/sales/, ""));
  return (
    <>
      <Panel>
        <table className="w-full border-collapse text-left text-[13.5px]">
          <caption className="sr-only">Sales, newest first</caption>
          <thead className="hidden bg-neutral-50 lg:table-header-group">
            <tr className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-neutral-600">
              <th scope="col" className="px-5 py-2.5 font-semibold">Date and time</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Transaction</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Customer</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Channel</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Payment</th>
              <th scope="col" className="px-5 py-2.5 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody>
            {register.rows.map((s) => {
              const href = `/sales/${s.id}${from ? `?from=${from}` : ""}`;
              const reversed = s.status === "reversed";
              return (
                <tr key={s.id} className="relative flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-neutral-100 px-5 py-3 first:border-t-0 hover:bg-teal-50/40 lg:table-row lg:p-0">
                  <td className="num w-full text-xs text-neutral-600 lg:w-auto lg:whitespace-nowrap lg:px-5 lg:py-3 lg:text-[13.5px]">
                    {when(s.at)}
                    <span className="lg:hidden"> · {s.channelLabel}</span>
                  </td>
                  <td className="min-w-0 basis-full lg:max-w-[260px] lg:basis-auto lg:px-3 lg:py-3">
                    <Link href={href} className="mono block truncate text-[13px] font-semibold text-ink underline-offset-2 after:absolute after:inset-0 hover:underline focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-teal">
                      {s.reference}
                    </Link>
                    {s.items && <span className="block truncate text-xs text-neutral-600">{s.items}</span>}
                  </td>
                  <td className="min-w-0 flex-1 truncate text-neutral-700 lg:max-w-[200px] lg:px-3 lg:py-3">
                    <span className="sr-only lg:hidden">Customer: </span>
                    {s.customer ?? <span className="text-neutral-600">Walk-in / not recorded</span>}
                  </td>
                  <td className="hidden text-neutral-700 lg:table-cell lg:px-3 lg:py-3">
                    {s.channelLabel}
                    {s.device && <span className="block text-xs text-neutral-600">{s.device}</span>}
                  </td>
                  <td className="flex-none lg:px-3 lg:py-3">
                    <span className="sr-only">Payment: </span>
                    <StatusPill tone={s.pay.tone}>{s.pay.text}</StatusPill>
                  </td>
                  <td className={`num ml-auto flex-none text-right font-bold lg:ml-0 lg:px-5 lg:py-3 ${reversed ? "text-neutral-600 line-through" : "text-ink"}`}>
                    <span className="sr-only">Amount: </span>
                    {amount(s.total, s.currency)}
                    {reversed && <span className="sr-only"> (reversed)</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
      {register.capped && (
        <p className="text-[12.5px] text-neutral-600">Only the first 2,000 matches were read. Narrow the search or the dates to see the rest.</p>
      )}
      {(register.prev || register.next) && (
        <nav aria-label="Pages" className="flex items-center justify-between gap-3">
          {register.prev ? (
            <Link href={hrefWith(sp, { before: register.prev })} className={secondaryAction}>
              <Icon name="back" size={15} />
              Newer sales
            </Link>
          ) : (
            <span />
          )}
          {register.next ? (
            <Link href={hrefWith(sp, { after: register.next })} className={secondaryAction}>
              Older sales
              <Icon name="chev" size={15} />
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </>
  );
}
