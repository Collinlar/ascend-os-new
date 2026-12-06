import Link from "next/link";
import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { MODULES, reportsTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { ghs } from "@/lib/billing/load";
import { dayLabel } from "@/lib/reports/basic";
import { GROUPS, REPORTS, covered, liveDef, loadAccess, loadCoverage, loadRuns, reportDef, singleOf, statusOf, type Status } from "@/lib/reports/advanced";

export const dynamic = "force-dynamic";

// Advanced reports by question (round 8, R2), from the December design
// (Ascend Reports, screen 72) and the Advanced Reporting addendum, section 3.
// Every status comes from the business's own records (report_coverage, 0170).
// A report that lacks data says what to add, for free; a report that is not
// built yet says so and is never sold (gate 18).

const card = "flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-[18px]";

function StatusPill({ s }: { s: Status }) {
  const tone =
    s.kind === "ready" ? "bg-teal-50 text-teal-800" : s.kind === "needs" ? "bg-gold-100 text-gold-700" : "bg-neutral-100 text-neutral-700";
  return <span className={`inline-flex flex-none items-center rounded-full px-2.5 py-0.5 text-[12px] font-bold ${tone}`}>{s.label}</span>;
}

export default async function AdvancedReportsPage({ searchParams }: { searchParams: { place?: string } }) {
  await checkPageAccess("/reports/advanced");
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
  const scope = ctx.locationScope && ctx.locationScope.length > 0 ? ctx.locationScope : null;
  const places = workspace.places;
  // Advanced reports are made for one place at a time when there are several
  // (the design compares places only in Multi-location Intelligence).
  const placeId = places.length <= 1 && !scope ? null : places.some((p) => p.id === searchParams.place) ? (searchParams.place as string) : places[0]?.id ?? null;
  const placeName = placeId ? places.find((p) => p.id === placeId)?.name ?? "This place" : places[0]?.name ?? "Your business";

  const [coverage, access, runs] = await Promise.all([loadCoverage(workspace.businessId, placeId), loadAccess(workspace.businessId), loadRuns(workspace.businessId, scope, 10)]);
  if (!access.ready) {
    return (
      <ModulePage identity={MODULES.reports} tabs={reportsTabs("/reports/advanced")}>
        <EmptyState title="Advanced reports switch on after this week's update." detail="Basic reports stay free and are ready now." />
      </ModulePage>
    );
  }

  const withStatus = REPORTS.map((r) => liveDef(r, access)).map((r) => ({ def: r, status: statusOf(r, coverage) }));
  // The less ready reports are folded away (design: "More reports when your
  // data is ready").
  const later = withStatus.filter((r) => r.status.kind === "thin");
  const shown = withStatus.filter((r) => r.status.kind !== "thin");
  const accessLine = access.pass
    ? `${access.pass.name}${access.pass.until ? ` until ${dayLabel(access.pass.until.slice(0, 10), true)}` : ""}`
    : access.units + access.reviewUnits > 0
      ? [access.units > 0 ? `${access.units} report${access.units === 1 ? "" : "s"}` : "", access.reviewUnits > 0 ? `${access.reviewUnits} review${access.reviewUnits === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ") + " paid, ready to make"
      : "Nothing bought. Basic reports stay free.";
  // A pass is bought from a report the records can support now.
  const readyFor = (pass: "ss" | "all") => withStatus.find((r) => r.def.released && r.status.kind === "ready" && (pass === "all" || r.def.salesStock))?.def.key ?? null;

  return (
    <ModulePage identity={MODULES.reports} tabs={reportsTabs("/reports/advanced")}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Advanced reports</span>
            <h2 className="font-heading text-[22px] font-bold leading-tight text-ink-heading">Run your business for free. Pay for deeper understanding when you need it.</h2>
            <p className="text-[14px] leading-relaxed text-neutral-700">Each report answers one question, shows the records it used, and tells you what to do next.</p>
          </div>
          <div className="flex flex-col gap-1 rounded-[16px] bg-teal-50 px-4 py-3">
            <span className="text-[11px] font-bold uppercase tracking-eyebrow text-teal-800">Your access</span>
            <span className="text-[14.5px] font-bold text-ink">{accessLine}</span>
            <span className="text-[12.5px] text-neutral-700">{placeName}, last 90 days</span>
          </div>
        </div>

        {places.length > 1 && (
          <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Place">
            {places.map((p) => (
              <Link
                key={p.id}
                href={`/reports/advanced?place=${p.id}`}
                aria-current={placeId === p.id ? "page" : undefined}
                className={`tap inline-flex min-h-[44px] flex-none items-center whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${placeId === p.id ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"}`}
              >
                {p.name}
              </Link>
            ))}
          </div>
        )}

        {coverage && coverage.unsent.length > 0 && (
          <p role="status" className="flex items-start gap-2 rounded-[12px] bg-gold-100 px-3.5 py-2.5 text-[13px] text-gold-700">
            <Icon name="alert" size={16} />
            <span>
              {coverage.unsent.map((u) => `${u.label} has ${u.count} sale${u.count === 1 ? "" : "s"}`).join(", ")} not sent yet. A report made now shows those days as incomplete, not zero.
            </span>
          </p>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {GROUPS.map((g) => {
            const items = shown.filter((r) => r.def.group === g.key);
            if (items.length === 0) return null;
            return (
              <section key={g.key} className={card} aria-labelledby={`g-${g.key}`}>
                <h3 id={`g-${g.key}`} className="font-heading text-[16px] font-bold text-ink-heading">{g.name}</h3>
                <ul className="flex flex-col divide-y divide-neutral-100">
                  {items.map(({ def, status }) => {
                    const has = covered(def, access);
                    return (
                      <li key={def.key} className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[14.5px] font-bold text-ink">{def.name}</span>
                          <StatusPill s={status} />
                        </div>
                        <p className="font-heading text-[15px] font-semibold text-teal-800">{def.question}</p>
                        <p className="text-[13px] text-neutral-600">{def.detail}</p>
                        {!def.released ? (
                          <p className="text-[12.5px] font-semibold text-neutral-500">Coming in the next update. Nothing to buy yet.</p>
                        ) : status.kind === "needs" ? (
                          <Link href={status.href} className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                            {status.fix}
                          </Link>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[12.5px] text-neutral-600">
                              {has === "pass" ? `In your ${access.pass?.name}` : has === "unit" ? "Paid, ready to make" : singleOf(def, access).price !== null ? `${ghs(singleOf(def, access).price as number)} on its own, or in a pass` : ""}
                            </span>
                            <Link
                              href={`/reports/advanced/${def.key}${placeId ? `?place=${placeId}` : ""}`}
                              className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800"
                            >
                              {has ? "Make my report" : "See what it would show"}
                            </Link>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>

        {later.length > 0 && (
          <details className={`${card} group`}>
            <summary className="tap flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 text-[14px] font-bold text-ink">
              <span className="inline-flex items-center gap-2">
                <Icon name="clock" size={16} />
                More reports when your data is ready · {later.length}
              </span>
              <span className="text-[13px] font-semibold text-teal-700 group-open:hidden">Show</span>
              <span className="hidden text-[13px] font-semibold text-teal-700 group-open:inline">Hide</span>
            </summary>
            <ul className="flex flex-col gap-2">
              {later.map(({ def, status }) => (
                <li key={def.key} className="flex flex-col gap-0.5">
                  <span className="text-[13.5px] font-semibold text-ink">{def.name}: {def.question}</span>
                  <span className="text-[12.5px] text-neutral-600">
                    {status.label}. {def.key === "repeat" ? "Add the customer to more sales and this report becomes possible." : "It becomes possible as your records grow."}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}

        {runs.length > 0 && (
          <section className={card} aria-labelledby="your-reports">
            <h3 id="your-reports" className="font-heading text-[16px] font-bold text-ink-heading">Your reports</h3>
            <ul className="flex flex-col divide-y divide-neutral-100">
              {runs.map((r) => (
                <li key={r.id}>
                  <Link href={`/reports/advanced/view/${r.id}`} className="tap flex min-h-[52px] items-center justify-between gap-3 py-2">
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-[14px] font-semibold text-ink">{reportDef(r.reportKey)?.name ?? "Report"}</span>
                      <span className="text-[12.5px] text-neutral-600">
                        {r.placeId ? places.find((p) => p.id === r.placeId)?.name ?? "A place" : "All places"} · {dayLabel(r.from)} to {dayLabel(r.to, true)}
                      </span>
                    </span>
                    <span className="flex-none text-[13px] font-semibold text-teal-700">Open</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className={card} aria-labelledby="ways">
          <h3 id="ways" className="font-heading text-[16px] font-bold text-ink-heading">Ways to get reports</h3>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="flex flex-col gap-1 rounded-[14px] border-[1.5px] border-teal-700 px-4 py-3">
              <span className="text-[14px] font-bold text-ink">One report</span>
              <span className="text-[12.5px] text-neutral-600">Any one report, one place, the last 90 days. Business Decision Review is {access.prices.review !== null ? ghs(access.prices.review) : "priced"} on its own.</span>
              <span className="num mt-1 font-heading text-[20px] font-bold text-ink-heading">{access.prices.single !== null ? ghs(access.prices.single) : ""}</span>
              <span className="mt-1 text-[12.5px] text-neutral-600">Choose a report above.</span>
            </div>
            {(
              [
                ["Sales & Stock Intelligence", "All 5 reports, refresh any time for 30 days", access.prices.salesStock, access.prices.salesStockOnSale],
                ["Complete Business Intelligence", "Every released report for 30 days", access.prices.all, access.prices.allOnSale],
              ] as Array<[string, string, number | null, boolean]>
            ).map(([n, d, price, onSale]) => (
              <div key={n} className="flex flex-col gap-1 rounded-[14px] border border-neutral-200 px-4 py-3">
                <span className="text-[14px] font-bold text-ink">{n}</span>
                <span className="text-[12.5px] text-neutral-600">{d}</span>
                <span className="num mt-1 font-heading text-[20px] font-bold text-ink-heading">
                  {price !== null ? ghs(price) : ""} <span className="text-[12.5px] font-semibold text-neutral-600">for 30 days</span>
                </span>
                {!onSale ? (
                  <span className="mt-1 text-[12.5px] font-semibold text-neutral-500">Opens when its reports are ready. Nothing to buy yet.</span>
                ) : access.pass && (access.pass.key === "reports_all" || n.startsWith("Sales")) ? (
                  <span className="mt-1 text-[12.5px] font-semibold text-success-ink">You have it</span>
                ) : readyFor(n.startsWith("Sales") ? "ss" : "all") ? (
                  <Link
                    href={`/reports/advanced/${readyFor(n.startsWith("Sales") ? "ss" : "all")}?way=${n.startsWith("Sales") ? "ss" : "all"}${placeId ? `&place=${placeId}` : ""}`}
                    className="tap mt-1 inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800"
                  >
                    Get {n.startsWith("Sales") ? "Sales & Stock" : "Complete"} for 30 days
                  </Link>
                ) : (
                  <span className="mt-1 text-[12.5px] text-neutral-600">Your records are not ready for these reports yet.</span>
                )}
              </div>
            ))}
          </div>
          <p className="flex items-start gap-2 text-[12.5px] text-neutral-600">
            <Icon name="shield" size={15} />
            <span>Nothing renews by itself. When a pass ends, reports you already have stay readable, and your records, basic reports and exports stay free.</span>
          </p>
          <p className="text-[12.5px] text-neutral-500">Report prices are Ghana price tests, not approved prices.</p>
        </section>
      </div>
    </ModulePage>
  );
}
