import Link from "next/link";
import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { ghsExact } from "@/components/commercial/Kit";
import { MODULES, reportsTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { METHOD_LABEL } from "@/lib/reporting/home";
import { ReportsInvite } from "@/components/reports/AdvancedActions";
import { OfferSlot } from "@/components/commercial/OfferSlot";
import { loadCoverage, reportDef, statusOf } from "@/lib/reports/advanced";
import {
  busiest,
  dayLabel,
  loadBasicReport,
  loadExpiryWatch,
  loadUnsent,
  resolvePeriod,
  type BasicReport,
  type ExpiryWatch,
  type Period,
} from "@/lib/reports/basic";

export const dynamic = "force-dynamic";

// Basic reports (round 8, R1), from the December design (Ascend Reports,
// screen 71) and the Advanced Reporting addendum, section 2: free for good.
// Totals, sales by day, top products, stock, expiry, money and shifts, for a
// period and a place, with the raw sales free to export. Every figure comes
// from basic_report_figures (0169), worked out as Home works out sales.

type Search = { period?: string; from?: string; to?: string; place?: string };

const card = "flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-[18px]";
const chip = (on: boolean) =>
  `tap inline-flex min-h-[44px] flex-none items-center whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
    on ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
  }`;

export default async function ReportsPage({ searchParams }: { searchParams: Search }) {
  await checkPageAccess("/reports");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/signin");

  const ctx = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  if (!ctx || !ctx.permissions.has("reports.view")) {
    return (
      <ModulePage identity={MODULES.reports}>
        <EmptyState title="Reports are for the owner, managers and the accountant." detail="Ask the owner if you need to see them." />
      </ModulePage>
    );
  }
  const canExport = ctx.permissions.has("data.export");

  // A member limited to some places sees only those, and never "All places",
  // which would add in places they cannot see.
  const scoped = !!ctx.locationScope && ctx.locationScope.length > 0;
  const places = workspace.places;
  const offerAll = !scoped && places.length > 1;
  const asked = searchParams.place;
  const placeId: string | null =
    asked && places.some((p) => p.id === asked)
      ? asked
      : offerAll || (!scoped && places.length <= 1)
        ? null
        : places[0]?.id ?? null;
  const placeName = placeId ? places.find((p) => p.id === placeId)?.name ?? "This place" : places.length > 1 ? "All places" : places[0]?.name ?? "Your business";

  const period = resolvePeriod(searchParams);
  // Advanced reports are made for one place when there are several.
  const invitePlace = placeId ?? (places.length > 1 || scoped ? places[0]?.id ?? null : null);
  const [report, expiry, unsent, coverage] = await Promise.all([
    loadBasicReport(workspace.businessId, period, placeId),
    loadExpiryWatch(workspace.businessId, placeId),
    loadUnsent(workspace.businessId, placeId).catch(() => []),
    loadCoverage(workspace.businessId, invitePlace).catch(() => null),
  ]);
  // One calm invitation, only when the records can support the report.
  const slow = reportDef("slow_stock");
  const invite = slow && coverage && statusOf(slow, coverage).kind === "ready" ? coverage : null;
  const inviteName = invitePlace ? places.find((p) => p.id === invitePlace)?.name ?? "this place" : places[0]?.name ?? "your business";

  const href = (patch: Partial<Search>) => {
    const p = new URLSearchParams();
    const next: Search = { period: period.key === "month" ? undefined : period.key, from: period.key === "custom" ? period.from : undefined, to: period.key === "custom" ? period.to : undefined, place: placeId ?? undefined, ...patch };
    if (next.period) p.set("period", next.period);
    if (next.period === "custom" && next.from) p.set("from", next.from);
    if (next.period === "custom" && next.to) p.set("to", next.to);
    if (next.place) p.set("place", next.place);
    const s = p.toString();
    return s ? `/reports?${s}` : "/reports";
  };
  const exportHref = `/api/reports/export?from=${period.from}&to=${period.to}${placeId ? `&place=${placeId}` : ""}`;
  const sells = workspace.capabilities.has("pos.sell");
  const countsStock = workspace.capabilities.has("inventory.basic") || workspace.capabilities.has("inventory.connection");

  return (
    <ModulePage identity={MODULES.reports} tabs={reportsTabs("/reports")}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-neutral-700">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-1 text-[12.5px] font-bold text-teal-800">
              <Icon name="check" size={14} />
              Included free, always
            </span>
            <span>
              {placeName} · {period.label}
            </span>
          </p>
          {canExport && (
            <a href={exportHref} className="tap inline-flex min-h-[44px] items-center gap-2 self-start rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand lg:self-auto">
              <Icon name="download" size={16} />
              Export this period&apos;s sales
            </a>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Period">
            {(
              [
                ["today", "Today"],
                ["week", "This week"],
                ["month", "This month"],
                ["custom", "Choose dates"],
              ] as Array<[Period["key"], string]>
            ).map(([k, l]) => (
              <Link key={k} href={href({ period: k === "month" ? undefined : k, from: undefined, to: undefined })} aria-current={period.key === k ? "page" : undefined} className={chip(period.key === k)}>
                {l}
              </Link>
            ))}
          </div>
          {period.key === "custom" && <CustomDates period={period} place={placeId} />}
          {(offerAll || (scoped && places.length > 1)) && (
            <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Place">
              {offerAll && (
                <Link href={href({ place: undefined })} aria-current={placeId === null ? "page" : undefined} className={chip(placeId === null)}>
                  All places
                </Link>
              )}
              {places.map((p) => (
                <Link key={p.id} href={href({ place: p.id })} aria-current={placeId === p.id ? "page" : undefined} className={chip(placeId === p.id)}>
                  {p.name}
                </Link>
              ))}
            </div>
          )}
        </div>

        {unsent.length > 0 && (
          <p role="status" className="flex items-start gap-2 rounded-[12px] bg-gold-100 px-3.5 py-2.5 text-[13px] text-gold-700">
            <Icon name="alert" size={16} />
            <span>
              {unsent.map((u) => `${u.label} has ${u.count} sale${u.count === 1 ? "" : "s"}`).join(", ")} not sent yet. They are missing from these figures, not zero, and appear once the till is back online.
            </span>
          </p>
        )}

        {report === null ? (
          <EmptyState title="We could not work out your reports just now." detail="Your records are safe. Refresh in a moment." />
        ) : (
          <Body report={report} expiry={expiry} sells={sells} countsStock={countsStock} />
        )}

        {invite && (
          <ReportsInvite
            href={`/reports/advanced${invitePlace ? `?place=${invitePlace}` : ""}`}
            detail={`Your last 90 days at ${inviteName} have ${invite.lines.toLocaleString("en-GB")} sales lines and ${invite.movements.toLocaleString("en-GB")} stock movements, enough for Sales & Stock Intelligence.`}
          />
        )}
        {/* One offer at most: the reports invite speaks when the records can
            support it; otherwise the rules may suggest a summary (T16). */}
        {!invite && <OfferSlot surface="reports" />}
      </div>
    </ModulePage>
  );
}

function CustomDates({ period, place }: { period: Period; place: string | null }) {
  const input = "min-h-[44px] rounded-[10px] border border-neutral-300 bg-white px-3 text-base text-ink focus:border-teal-700 focus:outline-none";
  return (
    <form method="get" action="/reports" className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="period" value="custom" />
      {place && <input type="hidden" name="place" value={place} />}
      <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
        From
        <input type="date" name="from" defaultValue={period.from} className={input} />
      </label>
      <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
        To
        <input type="date" name="to" defaultValue={period.to} className={input} />
      </label>
      <button type="submit" className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800">
        Show these dates
      </button>
      <span className="w-full text-[12.5px] text-neutral-500">Up to a year at a time.</span>
    </form>
  );
}

function Figure({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="flex flex-col gap-[3px] rounded-[16px] border border-line-brand bg-white px-4 py-3.5">
      <span className="text-[13px] text-neutral-600">{label}</span>
      <span className="num font-heading text-[22px] font-extrabold text-ink-heading">{value}</span>
      <span className="text-[12.5px] text-neutral-600">{sub}</span>
    </div>
  );
}

function Row({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-t border-neutral-100 pt-2.5 first:border-t-0 first:pt-0">
      <span className="flex min-w-0 flex-col">
        <span className="text-[13.5px] text-ink">{k}</span>
        {sub && <span className="text-[12.5px] text-neutral-600">{sub}</span>}
      </span>
      <strong className="num flex-none text-[14px] font-bold text-ink">{v}</strong>
    </div>
  );
}

function Body({ report: r, expiry, sells, countsStock }: { report: BasicReport; expiry: ExpiryWatch | null; sells: boolean; countsStock: boolean }) {
  const avg = r.saleCount > 0 ? r.net / r.saleCount : null;
  const max = Math.max(...r.days.map((d) => d.sales), 1);
  const line = busiest(r.days);
  const cash = r.paymentMix.find((m) => m.method === "cash")?.amount ?? 0;
  const momo = r.paymentMix.find((m) => m.method === "mobile_money")?.amount ?? 0;
  const other = r.paymentMix.filter((m) => m.method !== "cash" && m.method !== "mobile_money");
  const many = r.days.length > 31;

  return (
    <>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Figure label="Net sales" value={ghsExact(r.net)} sub={r.refundCount === 0 ? "No refunds" : `After ${r.refundCount} refund${r.refundCount === 1 ? "" : "s"}`} />
        <Figure label="Sales" value={r.saleCount.toLocaleString("en-GB")} sub="Completed sales" />
        <Figure label="Average sale" value={avg === null ? "None yet" : ghsExact(Math.round(avg * 100) / 100)} sub="Net sales divided by sales" />
        <Figure
          label="Owed to you"
          value={ghsExact(r.owed.amount)}
          sub={r.owed.count === 0 ? "Nothing open" : `${r.owed.count} open${r.owed.overdueCount ? `, ${r.owed.overdueCount} overdue` : ""}, today`}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.6fr_1fr]">
        <section aria-labelledby="by-day" className={card}>
          <div className="flex flex-col gap-0.5">
            <h2 id="by-day" className="font-heading text-base font-bold text-ink-heading">Sales by day</h2>
            <span className="text-[13px] text-neutral-600">{line ?? "Every channel, after refunds"}</span>
          </div>
          {r.saleCount === 0 ? (
            <p className="text-[13.5px] text-neutral-600">No sales recorded in this period.</p>
          ) : r.days.length === 1 ? (
            <p className="text-[13.5px] text-neutral-700">
              {r.saleCount} sale{r.saleCount === 1 ? "" : "s"} on {dayLabel(r.days[0].day)}, {ghsExact(r.days[0].sales)} after refunds. Choose This week or This month to see days side by side.
            </p>
          ) : (
            <>
              <div aria-hidden className={`flex h-[150px] items-end ${many ? "gap-px" : "gap-1"}`}>
                {r.days.map((d) => {
                  const h = d.sales > 0 ? Math.max(4, Math.round((d.sales / max) * 100)) : 2;
                  return <span key={d.day} className={`flex-1 rounded-[4px] ${d.sales > 0 ? "bg-teal-300" : "bg-neutral-100"}`} style={{ height: `${h}%` }} />;
                })}
              </div>
              <div aria-hidden className="flex justify-between text-[12px] text-neutral-500">
                <span>{dayLabel(r.days[0].day)}</span>
                <span>{dayLabel(r.days[r.days.length - 1].day)}</span>
              </div>
              <table className="sr-only">
                <caption>Sales by day</caption>
                <tbody>
                  {r.days.map((d) => (
                    <tr key={d.day}>
                      <th scope="row">{d.day}</th>
                      <td>{ghsExact(d.sales)}</td>
                      <td>{d.count} sales</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </section>

        <section aria-labelledby="top" className={card}>
          <h2 id="top" className="font-heading text-base font-bold text-ink-heading">Top products</h2>
          {r.topProducts.length === 0 ? (
            <p className="text-[13.5px] text-neutral-600">Nothing sold in this period.</p>
          ) : (
            <ol className="flex flex-col gap-2.5">
              {r.topProducts.map((p, i) => (
                <li key={p.name} className="flex items-baseline justify-between gap-3">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span className="num w-4 flex-none text-[12.5px] font-bold text-neutral-500">{i + 1}</span>
                    <span className="truncate text-[13.5px] text-ink">{p.name}</span>
                  </span>
                  <span className="num flex-none text-[13px] font-semibold text-neutral-700">{p.quantity.toLocaleString("en-GB", { maximumFractionDigits: 3 })} sold</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <div className={`grid grid-cols-1 gap-4 ${countsStock && expiry && !expiry.untracked ? "lg:grid-cols-3" : countsStock ? "lg:grid-cols-2" : ""}`}>
        {countsStock && (
          <section aria-labelledby="stock" className={card}>
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="stock" className="font-heading text-base font-bold text-ink-heading">Stock</h2>
              <span className="text-[12.5px] text-neutral-600">now</span>
            </div>
            {r.stock.tracked === 0 ? (
              <p className="text-[13.5px] text-neutral-600">No products are being counted yet.</p>
            ) : (
              <div className="flex flex-col gap-2.5">
                <Row k="Products in stock" v={r.stock.inStock.toLocaleString("en-GB")} />
                <Row k="Running low" v={r.stock.low.toLocaleString("en-GB")} />
                <Row k="Out of stock" v={r.stock.out.toLocaleString("en-GB")} />
                <Row k="Stock movements in this period" v={r.movements.toLocaleString("en-GB")} />
              </div>
            )}
            <Link href="/inventory" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
              See your stock
            </Link>
          </section>
        )}

        {countsStock && expiry && !expiry.untracked && (
          <section aria-labelledby="expiry" className={card}>
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="expiry" className="font-heading text-base font-bold text-ink-heading">Expiry dates</h2>
              <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[12px] font-bold text-teal-800">Always free</span>
            </div>
            <div className="flex flex-col gap-2.5">
              <Row
                k="Expire in the next 30 days"
                sub={expiry.soonNames.length ? expiry.soonNames.join(", ") + (expiry.soonProducts > expiry.soonNames.length ? " and others" : "") : undefined}
                v={`${expiry.soonProducts} product${expiry.soonProducts === 1 ? "" : "s"}`}
              />
              <Row
                k="Already expired"
                sub={expiry.expiredProducts > 0 ? "Take them off sale until you check them" : undefined}
                v={`${expiry.expiredProducts} product${expiry.expiredProducts === 1 ? "" : "s"}`}
              />
            </div>
            <p className="text-[12.5px] text-neutral-600">Safety warnings never need a paid report.</p>
          </section>
        )}

        <section aria-labelledby="money" className={card}>
          <h2 id="money" className="font-heading text-base font-bold text-ink-heading">Money</h2>
          <div className="flex flex-col gap-2.5">
            <Row k="Unpaid, owed to you" v={ghsExact(r.owed.amount)} sub={r.owed.overdueCount ? `${ghsExact(r.owed.overdueAmount)} of it overdue` : undefined} />
            <Row k="Paid by mobile money" v={ghsExact(momo)} />
            <Row k="Paid in cash" v={ghsExact(cash)} />
            {other.map((m) => (
              <Row key={m.method} k={`Paid by ${(METHOD_LABEL[m.method] ?? m.method).toLowerCase()}`} v={ghsExact(m.amount)} />
            ))}
            {sells && (
              <Row
                k="Shift summaries"
                sub={
                  r.shifts.last
                    ? `Last: ${new Date(r.shifts.last.closedAt).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", weekday: "short", day: "numeric", month: "short" })}${r.shifts.last.cashier ? `, ${r.shifts.last.cashier}` : ""}${r.shifts.withDifference ? `. ${r.shifts.withDifference} with a cash difference` : ""}`
                    : "No shifts closed in this period"
                }
                v={`${r.shifts.count} shift${r.shifts.count === 1 ? "" : "s"}`}
              />
            )}
          </div>
          <p className="text-[12.5px] text-neutral-600">Payments received in this period. Payments are never counted as sales.</p>
          <Link href="/money" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
            Open Money
          </Link>
        </section>
      </div>
    </>
  );
}
