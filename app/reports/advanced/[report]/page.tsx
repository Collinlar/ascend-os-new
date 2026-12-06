import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { BalanceCard } from "@/components/commercial/Kit";
import { QuoteSheet } from "@/components/commercial/QuoteSheet";
import { CancelOrder, PayOnline } from "@/components/billing/BillingActions";
import { MakeReport } from "@/components/reports/AdvancedActions";
import { MODULES, reportsTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { activeMembership } from "@/lib/auth/active-business";
import { bankDetails, ghs, loadBilling } from "@/lib/billing/load";
import { openQuote, type QuoteResult } from "@/lib/billing/quote";
import { confirmOnlinePayment, onlinePaymentsReady } from "@/lib/billing/pay-online";
import { dayLabel, todayInAccra } from "@/lib/reports/basic";
import { WAY_SKU, covered, liveDef, loadAccess, loadCoverage, loadRuns, percent, reportDef, singleOf, statusOf, waysFor, type Way } from "@/lib/reports/advanced";

export const dynamic = "force-dynamic";

// Preview and buy (round 8, R2), from the December design (Ascend Reports,
// screen 73). Real facts from the business's own records, free to see; an
// illustrative layout with no figures (we never show made-up losses to sell
// a report); the scope; and the quote we already use, price held and paid
// from the Balance or directly. A report already covered by a pass or a
// paid unit is made, never charged again (gate 1). A report the records
// cannot support yet is never sold (gate 18).

const card = "flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-[18px]";

function Bar({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-[13.5px]">
        <span className="text-ink">{label}</span>
        <span className="num font-bold text-ink">{value}%</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-neutral-100" role="img" aria-label={`${label}: ${value}%`}>
        <div className="h-full rounded-full bg-teal-brand" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
      {note && <span className="text-[12.5px] text-neutral-600">{note}</span>}
    </div>
  );
}

export default async function AdvancedReportPage({ params, searchParams }: { params: { report: string }; searchParams: { place?: string; paid?: string; way?: string } }) {
  await checkPageAccess("/reports/advanced");
  const found = reportDef(params.report);
  if (!found) notFound();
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
  const placeId = places.length <= 1 && !scope ? null : places.some((p) => p.id === searchParams.place) ? (searchParams.place as string) : places[0]?.id ?? null;
  const placeName = placeId ? places.find((p) => p.id === placeId)?.name ?? "This place" : places[0]?.name ?? "Your business";

  const online = onlinePaymentsReady();
  let came: Awaited<ReturnType<typeof confirmOnlinePayment>> | null = null;
  if (online && searchParams.paid) came = await confirmOnlinePayment(searchParams.paid);

  const [coverage, access, runs, billing] = await Promise.all([
    loadCoverage(workspace.businessId, placeId),
    loadAccess(workspace.businessId),
    loadRuns(workspace.businessId, scope, 50),
    loadBilling(workspace.businessId),
  ]);
  const def = liveDef(found, access);
  const status = statusOf(def, coverage);
  const has = covered(def, access);
  const today = todayInAccra();
  const todays = runs.find((r) => r.reportKey === def.key && r.placeId === placeId && r.to === today);
  const one = singleOf(def, access);
  const ways = waysFor(def).filter((w) => w === "one" || (w === "ss" ? access.prices.salesStockOnSale : access.prices.allOnSale));
  const way: Way = ways.includes(searchParams.way as Way) ? (searchParams.way as Way) : "one";
  const sku = way === "one" ? one.sku : WAY_SKU[way];
  const REPORT_SKUS = ["report_single", "review_single", "reports_sales_stock_30d", "reports_all_30d"];
  const waiting = billing.orders.find((o) => o.status === "waiting" && o.sku !== null && REPORT_SKUS.includes(o.sku));
  const canBuy = ctx.permissions.has("business.settings");
  const returnPath = `/reports/advanced/${def.key}`;

  let quoted: QuoteResult | null = null;
  if (def.released && status.kind === "ready" && !has && !todays && !waiting && access.ready && canBuy) {
    const m = await activeMembership<{ id: string; business_id: string }>(workspace.personId, "id, business_id");
    quoted = m && m.business_id === workspace.businessId ? await openQuote(workspace.businessId, m.id, sku) : null;
  }
  const quote = quoted && quoted.ok ? quoted.quote : null;
  const bank = bankDetails();
  const missingCosts = coverage ? coverage.products - coverage.productsWithCost : 0;

  return (
    <ModulePage identity={MODULES.reports} tabs={reportsTabs("/reports/advanced")} title={def.name}>
      <Link href={`/reports/advanced${placeId ? `?place=${placeId}` : ""}`} className="tap mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
        <Icon name="back" size={16} />
        Advanced reports
      </Link>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          <section className={card}>
            <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">{def.name}</span>
            <h2 className="font-heading text-[22px] font-bold leading-tight text-ink-heading">{def.question}</h2>
            <p className="text-[14px] leading-relaxed text-neutral-700">{def.detail}</p>
          </section>

          {!def.released ? (
            <section className={card}>
              <h3 className="font-heading text-[16px] font-bold text-ink-heading">Coming in the next update</h3>
              <p className="text-[13.5px] text-neutral-700">This report is not built yet, so there is nothing to buy. Basic reports stay free and are ready now.</p>
            </section>
          ) : coverage === null ? (
            <EmptyState title="We could not read your records just now." detail="Nothing was charged. Refresh in a moment." />
          ) : (
            <>
              <section className={card} aria-labelledby="found">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 id="found" className="font-heading text-[16px] font-bold text-ink-heading">What we found in your records</h3>
                  <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[12px] font-bold text-teal-800">Real, free to see</span>
                </div>
                <p className="text-[14px] leading-relaxed text-ink">
                  From {dayLabel(coverage.from)} to {dayLabel(coverage.to, true)} at {placeName} you recorded{" "}
                  <strong>{coverage.lines.toLocaleString("en-GB")} sales line{coverage.lines === 1 ? "" : "s"}</strong> across{" "}
                  <strong>{coverage.productsTracked.toLocaleString("en-GB")} product{coverage.productsTracked === 1 ? "" : "s"}</strong> that track stock, and{" "}
                  <strong>{coverage.movements.toLocaleString("en-GB")} stock movement{coverage.movements === 1 ? "" : "s"}</strong>.
                </p>
                <Bar label="Sales with product detail" value={percent(coverage.linesWithProduct, coverage.lines)} />
                <Bar
                  label="Products with a cost price"
                  value={percent(coverage.productsWithCost, coverage.products)}
                  note={coverage.productsWithCost > 0 ? `Money tied up will cover the ${coverage.productsWithCost.toLocaleString("en-GB")} product${coverage.productsWithCost === 1 ? "" : "s"} with a cost.` : "With no costs recorded, the report counts units but cannot say how much money is tied up."}
                />
                {missingCosts > 0 && (
                  <Link href="/products" className="tap inline-flex min-h-[44px] items-center self-start rounded-control border-[1.5px] border-neutral-200 px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand">
                    Add the missing {missingCosts.toLocaleString("en-GB")} cost{missingCosts === 1 ? "" : "s"}, free
                  </Link>
                )}
                {coverage.unsent.length > 0 && (
                  <p role="status" className="flex items-start gap-2 rounded-[12px] bg-gold-100 px-3.5 py-2.5 text-[13px] text-gold-700">
                    <Icon name="alert" size={16} />
                    <span>{coverage.unsent.map((u) => `${u.label} has ${u.count} sale${u.count === 1 ? "" : "s"}`).join(", ")} not sent yet. The report will show them as incomplete, not zero.</span>
                  </p>
                )}
              </section>

              <section className={card} aria-labelledby="looks">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 id="looks" className="font-heading text-[16px] font-bold text-ink-heading">What a report looks like</h3>
                  <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[12px] font-bold text-neutral-700">Illustrative layout</span>
                </div>
                <p className="text-[13px] text-neutral-600">No figures are shown until you have the report. We never show made-up losses to sell one.</p>
                <div aria-hidden className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {["Not sold in 60+ days", "Money tied up", "Slowest products' share", "Was out of stock, not slow"].map((l) => (
                    <div key={l} className="flex flex-col gap-2 rounded-[12px] bg-neutral-50 px-3 py-2.5">
                      <span className="text-[12px] text-neutral-600">{l}</span>
                      <span className="h-4 w-14 rounded bg-neutral-200" />
                    </div>
                  ))}
                </div>
                <div aria-hidden className="flex flex-col gap-2">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="flex items-center gap-3">
                      <span className="h-3 flex-1 rounded bg-neutral-100" />
                      <span className="h-3 w-12 rounded bg-neutral-100" />
                      <span className="h-3 w-20 rounded bg-teal-50" />
                    </div>
                  ))}
                </div>
              </section>

              <section className={card} aria-labelledby="scope">
                <h3 id="scope" className="font-heading text-[16px] font-bold text-ink-heading">Scope</h3>
                <div className="flex flex-col gap-1 text-[13.5px]">
                  <span className="flex justify-between gap-3"><span className="text-neutral-600">Location</span><span className="font-semibold text-ink">{placeName}</span></span>
                  <span className="flex justify-between gap-3"><span className="text-neutral-600">Period</span><span className="font-semibold text-ink">Last 90 days, {dayLabel(coverage.from)} to {dayLabel(coverage.to)}</span></span>
                </div>
                {places.length > 1 && (
                  <div className="-mx-1 flex flex-wrap gap-1.5" role="group" aria-label="Place">
                    {places.map((p) => (
                      <Link
                        key={p.id}
                        href={`/reports/advanced/${def.key}?place=${p.id}`}
                        aria-current={placeId === p.id ? "page" : undefined}
                        className={`tap inline-flex min-h-[44px] items-center rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${placeId === p.id ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700"}`}
                      >
                        {p.name}
                      </Link>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {came && came !== "paid" && (
            <section className={`${card} bg-gold-100`}>
              <strong className="text-[14.5px] text-ink">{came === "failed" ? "That payment did not go through" : "Waiting for your payment to be confirmed"}</strong>
              <p className="text-[13.5px] text-ink">{came === "failed" ? "Nothing was charged. Try again, or pay by transfer." : "If you approved it on your phone, your report is ready to make as soon as Paystack confirms. Refresh in a minute."}</p>
            </section>
          )}

          {!def.released || coverage === null ? null : todays ? (
            <section className={card}>
              <h3 className="font-heading text-[16px] font-bold text-ink-heading">You made this report today</h3>
              <p className="text-[13.5px] text-neutral-700">The same place and period opens again at no charge.</p>
              <Link href={`/reports/advanced/view/${todays.id}`} className="tap inline-flex min-h-[48px] items-center justify-center rounded-control bg-teal-700 px-5 text-[14.5px] font-bold text-white hover:bg-teal-800">
                Open today&apos;s report
              </Link>
            </section>
          ) : status.kind !== "ready" ? (
            <section className={card}>
              <h3 className="font-heading text-[16px] font-bold text-ink-heading">{status.label}</h3>
              <p className="text-[13.5px] text-neutral-700">
                {status.kind === "needs"
                  ? "This report needs a little more in your records first. Adding it is free, and nothing is sold until the report can say something true."
                  : "This report needs about 60 days of sales and stock records to say anything useful. Nothing is sold until then."}
              </p>
              {status.kind === "needs" && (
                <Link href={status.href} className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                  {status.fix}
                </Link>
              )}
            </section>
          ) : has ? (
            <section className={card}>
              <h3 className="font-heading text-[16px] font-bold text-ink-heading">{has === "pass" ? `In your ${access.pass?.name}` : "Your report is paid"}</h3>
              <p className="text-[13.5px] text-neutral-700">
                {has === "pass"
                  ? "Make it as often as you need while the pass runs. Nothing more is charged."
                  : def.key === "review"
                    ? `You have ${access.reviewUnits} review${access.reviewUnits === 1 ? "" : "s"} ready to make. Making this one uses one.`
                    : `You have ${access.units} report${access.units === 1 ? "" : "s"} ready to make. Making this one uses one.`}
              </p>
              <MakeReport businessId={workspace.businessId} report={def.key} placeId={placeId} label="Make my report" />
            </section>
          ) : waiting ? (
            <section className={card}>
              <h3 className="font-heading text-[16px] font-bold text-ink-heading">Waiting for your payment</h3>
              {online && waiting.onlineStatus !== "needs_a_person" && (
                <PayOnline businessId={workspace.businessId} orderId={waiting.id} returnPath={returnPath} label={`Pay ${ghs(waiting.amount)} by MoMo or card`} />
              )}
              <div>
                <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Your reference</span>
                <p className="num font-mono text-[22px] font-bold text-ink-heading">{waiting.reference}</p>
              </div>
              <p className="text-[13.5px] text-ink">
                Pay <strong>{ghs(waiting.amount)}</strong> to Ascend with <strong>{waiting.reference}</strong> as the reference. Your report is ready to make as soon as Ascend records the money.
              </p>
              {bank && <p className="whitespace-pre-line rounded-[12px] bg-neutral-50 px-3 py-2 text-[13px] text-ink">{bank}</p>}
              <CancelOrder businessId={workspace.businessId} orderId={waiting.id} />
            </section>
          ) : !canBuy ? (
            <section className={card}>
              <h3 className="font-heading text-[16px] font-bold text-ink-heading">Ask the owner to get it</h3>
              <p className="text-[13.5px] text-neutral-700">Only someone who manages this business&apos;s settings can buy for it. Once it is paid, you can make the report here.</p>
            </section>
          ) : quote ? (
            <>
              <section className={card} aria-labelledby="choose">
                <h3 id="choose" className="font-heading text-[16px] font-bold text-ink-heading">Choose</h3>
                <div className="flex flex-col gap-2" role="group" aria-label="Ways to get this report">
                  {ways.map((w) => {
                    const on = w === way;
                    const [label, sub, price] =
                      w === "one"
                        ? [one.label, `${def.name}, this period`, one.price]
                        : w === "ss"
                          ? ["Sales & Stock Intelligence", "All 5 reports, refresh any time for 30 days", access.prices.salesStock]
                          : ["Complete Business Intelligence", "Every released report for 30 days", access.prices.all];
                    return (
                      <Link
                        key={w}
                        href={`/reports/advanced/${def.key}?way=${w}${placeId ? `&place=${placeId}` : ""}`}
                        aria-current={on ? "true" : undefined}
                        className={`tap flex min-h-[56px] items-center justify-between gap-3 rounded-[14px] px-4 py-3 ${on ? "border-[1.5px] border-teal-700 bg-teal-50" : "border border-neutral-200 hover:border-teal-brand"}`}
                      >
                        <span className="flex flex-col">
                          <span className="text-[14px] font-bold text-ink">{label}</span>
                          <span className="text-[12.5px] text-neutral-600">{sub}</span>
                        </span>
                        <span className="num flex-none text-[14px] font-bold text-ink">{price !== null ? ghs(price) : ""}</span>
                      </Link>
                    );
                  })}
                </div>
              </section>
              <QuoteSheet
                businessId={workspace.businessId}
                quote={{
                  id: quote.id,
                  reference: quote.reference,
                  title: way === "one" ? `${def.name} quote` : `${quote.description.replace(/, 30 days$/, "")} quote`,
                  lines:
                    way === "one"
                      ? [{ label: `${one.label}: ${def.name}`, amount: quote.amount, detail: `${placeName}, ${coverage ? `${dayLabel(coverage.from)} to ${dayLabel(coverage.to)}` : "last 90 days"}` }]
                      : quote.lines,
                  amount: quote.amount,
                  heldUntil: quote.heldUntil,
                  terms: quote.terms,
                  freeAlternative: quote.freeAlternative,
                  freeAlternativeHref: quote.freeAlternativeHref,
                }}
                ownAvailable={billing.balance.ownAvailable}
                sponsored={billing.balance.sponsored}
                online={online}
                returnPath={returnPath}
              />
              <BalanceCard
                b={{ available: billing.balance.available, own: billing.balance.own, sponsored: billing.balance.sponsored, reserved: billing.balance.reserved, sponsorUntil: billing.balance.sponsor?.until ?? null }}
                compact
              />
            </>
          ) : (
            <section className={card}>
              <h3 className="font-heading text-[16px] font-bold text-ink-heading">Buying switches on after this week&apos;s update</h3>
              <p className="text-[13.5px] text-neutral-700">Basic reports stay free and are ready now.</p>
            </section>
          )}

          <p className="flex items-start gap-2 text-[12.5px] text-neutral-600">
            <Icon name="shield" size={15} />
            <span>Nothing renews by itself. Reports you get stay readable, and your records, basic reports and exports stay free.</span>
          </p>
          <p className="text-[12.5px] text-neutral-500">Report prices are Ghana price tests, not approved prices.</p>
        </div>
      </div>
    </ModulePage>
  );
}
