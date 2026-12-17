import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { ghsExact } from "@/components/commercial/Kit";
import { PrintReport, SlowStockList, type ReviewRow } from "@/components/reports/AdvancedActions";
import { ReportBody } from "@/components/reports/ReportViews";
import { MODULES, reportsTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { supabaseServer } from "@/lib/supabase";
import { dayLabel } from "@/lib/reports/basic";
import { ACTION_LABEL, AREA_NAME, AREA_OF, PASS_LABEL, areaHref, loadRun, reportDef, toSlow } from "@/lib/reports/advanced";

export const dynamic = "force-dynamic";

// A kept advanced report (round 8, R2 and R3), from the December design
// (Ascend Reports, screen 74 and after). Slow and non-moving stock is drawn
// here; the others come from components/reports/ReportViews. Its sources, coverage and any sales not yet
// sent are stated first; then the findings and the products to review,
// sorted by money tied up; free actions before optional ones; and what the
// report cannot tell you. The figures are the ones kept when it was made, so
// it reads the same after a pass ends. Expired or unsafe goods are never
// suggested for sale (gate 12), and nobody is accused of anything.

const card = "flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-[18px] print:border-neutral-300";

function lastSold(iso: string | null, to: string): string {
  if (!iso) return "No sale in the last year";
  const days = Math.max(0, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)) / 864e5));
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : `${days} days ago`;
}

const qty = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 3 });

export default async function ReportViewPage({ params }: { params: { id: string } }) {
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
  const run = await loadRun(workspace.businessId, params.id);
  const scope = ctx.locationScope && ctx.locationScope.length > 0 ? ctx.locationScope : null;
  if (!run || (scope && (!run.placeId || !scope.includes(run.placeId)))) notFound();
  const def = reportDef(run.reportKey);
  if (!def || !def.released) notFound();
  const slow = run.reportKey === "slow_stock";
  const stockReport = slow || run.reportKey === "restock" || run.reportKey === "tied_up";

  const f = toSlow(slow ? run.figures : {});
  const c = run.coverage;
  const places = workspace.places;
  const placeName = run.placeId ? places.find((p) => p.id === run.placeId)?.name ?? "A place" : places.length > 1 ? "All places" : places[0]?.name ?? "Your business";
  const made = new Date(run.createdAt);
  const madeLabel = `${made.toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short" })}, ${made.toLocaleTimeString("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" })}`;
  const from = run.paidBy === "pass" && run.passKey ? `In your ${PASS_LABEL[run.passKey] ?? "pass"}` : run.reportKey === "review" ? "Bought as one review" : "Bought as one report";
  const canMark = ctx.permissions.has("inventory.manage");

  // Whether each product is marked now, not when the report was made.
  const ids = f.rows.map((r) => r.itemId);
  const { data: flags } = slow && ids.length
    ? await supabaseServer().from("catalogue_item").select("id, do_not_reorder").eq("business_id", workspace.businessId).in("id", ids)
    : { data: [] as Array<{ id: string; do_not_reorder: boolean }> };
  const marked = new Set(((flags ?? []) as Array<{ id: string; do_not_reorder: boolean }>).filter((x) => x.do_not_reorder).map((x) => x.id));

  const rows: ReviewRow[] = f.rows.map((r) => ({
    itemId: r.itemId,
    name: r.name,
    onHand: qty(r.onHand),
    lastSold: lastSold(r.lastSold, run.to),
    sold90: qty(r.sold90),
    atCost: r.value === null ? "No cost" : ghsExact(r.value),
    action: ACTION_LABEL[r.action],
    offer: r.action === "stop" || r.action === "price",
    marked: marked.has(r.itemId),
  }));
  const stopCount = f.rows.filter((r) => (r.action === "stop" || r.action === "price") && !marked.has(r.itemId)).length;
  const products = c.products;

  return (
    <ModulePage identity={MODULES.reports} tabs={reportsTabs(areaHref(AREA_OF[def.group]))} title={def.name}>
      <Link href={areaHref(AREA_OF[def.group])} className="tap mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-[13.5px] font-semibold text-teal-700 hover:text-teal-800 print:hidden">
        <Icon name="back" size={16} />
        {AREA_OF[def.group] === "overview" ? "Reports" : `${AREA_NAME[AREA_OF[def.group]]} reports`}
      </Link>
      <div className="flex flex-col gap-4">
        <section className={card}>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">{from}</span>
              <h2 className="font-heading text-[22px] font-medium leading-tight text-ink-heading">{def.question}</h2>
              <p className="text-[13.5px] text-neutral-700">
                {placeName} · {dayLabel(run.from)} to {dayLabel(run.to, true)} · made {madeLabel} · version {run.version}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
              <a href={`/api/reports/advanced/raw?id=${run.id}`} className="tap inline-flex min-h-[44px] items-center gap-2 rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand">
                <Icon name="download" size={16} />
                Raw data, free
              </a>
              <PrintReport />
            </div>
          </div>
          <p className="flex flex-wrap gap-x-2 gap-y-1 text-[13px] text-neutral-700">
            {run.reportKey !== "owed" && <span>Based on {c.lines.toLocaleString("en-GB")} sales line{c.lines === 1 ? "" : "s"} and {c.movements.toLocaleString("en-GB")} stock movement{c.movements === 1 ? "" : "s"}.</span>}
            {run.reportKey === "owed" ? (
              <span>Based on your open invoices and sales on credit, after payments and credit notes.</span>
            ) : null}
            {stockReport && <span>Value figures cover {c.productsWithCost.toLocaleString("en-GB")} of {products.toLocaleString("en-GB")} products (those with a cost).</span>}
          </p>
          {c.unsent.length > 0 && (
            <p role="status" className="flex items-start gap-2 rounded-[12px] bg-gold-100 px-3.5 py-2.5 text-[13px] text-gold-700">
              <Icon name="alert" size={16} />
              <span>
                When this was made, {c.unsent.map((u) => `${u.label} had ${u.count} sale${u.count === 1 ? "" : "s"}`).join(", ")} not sent yet. Recent days are incomplete, not zero.
              </span>
            </p>
          )}
        </section>

        {!slow && <ReportBody run={run} multiPlace={places.length > 1} missingCosts={Math.max(0, products - c.productsWithCost)} />}

        {slow && (
        <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {(
            [
              ["Not sold in 60+ days", `${f.notSold60.toLocaleString("en-GB")} product${f.notSold60 === 1 ? "" : "s"}`, "While in stock the whole time"],
              ["Money tied up in them", ghsExact(f.tiedUp), f.costed === f.listed ? "At cost" : `At cost, ${f.costed} of ${f.listed} products covered`],
              [`Slowest ${f.topN || 9} products`, f.topShare === null ? "Not known" : `${Math.round(f.topShare * 100)}%`, f.topShare === null ? "No costs to compare" : "Of all slow stock value"],
              ["Was out of stock, not slow", `${f.wasOut.toLocaleString("en-GB")} product${f.wasOut === 1 ? "" : "s"}`, "Marked so you don't cut them"],
            ] as Array<[string, string, string]>
          ).map(([k, v, s]) => (
            <div key={k} className="flex flex-col gap-1 rounded-[16px] border border-line-brand bg-white px-4 py-3">
              <span className="text-[12.5px] text-neutral-600">{k}</span>
              <span className="num font-heading text-[22px] font-medium leading-tight text-ink-heading">{v}</span>
              <span className="text-[12px] text-neutral-500">{s}</span>
            </div>
          ))}
        </div>

        <section className={card} aria-labelledby="review">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 id="review" className="font-sans text-[16px] font-semibold text-ink-heading">Products to review</h3>
            <span className="text-[12.5px] text-neutral-600">Sorted by money tied up</span>
          </div>
          {rows.length === 0 ? (
            <p className="text-[13.5px] text-neutral-700">Nothing here is slow. Every product in stock sold in the last 60 days, or is too new to judge.</p>
          ) : (
            <SlowStockList businessId={workspace.businessId} runId={run.id} rows={rows} canMark={canMark} />
          )}
          <p className="text-[12.5px] text-neutral-600">
            {f.newItems > 0 ? `${f.newItems} product${f.newItems === 1 ? "" : "s"} added in the last 60 days ${f.newItems === 1 ? "is" : "are"} too new to judge and left out. ` : ""}Expired or unsafe goods are never suggested for sale.
          </p>
        </section>

        <section className={card} aria-labelledby="do">
          <h3 id="do" className="font-sans text-[16px] font-semibold text-ink-heading">What you can do</h3>
          <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
            <li className="flex flex-col gap-0.5 rounded-[14px] bg-teal-50 px-4 py-3">
              <span className="text-[14px] font-bold text-ink">{stopCount > 0 ? `Mark ${stopCount} product${stopCount === 1 ? "" : "s"} as do not reorder` : "Do not reorder"}</span>
              <span className="text-[12.5px] text-neutral-700">Free, you choose which. Tick them in the list above.{canMark ? "" : " Whoever manages stock can do it."}</span>
            </li>
            <li>
              <Link href="/products" className="tap flex min-h-[64px] flex-col justify-center gap-0.5 rounded-[14px] border border-neutral-200 px-4 py-3 hover:border-teal-brand">
                <span className="text-[14px] font-bold text-ink">Set a discount yourself</span>
                <span className="text-[12.5px] text-neutral-600">Free, in Products. Never on anything expiring.</span>
              </Link>
            </li>
            <li>
              <Link href="/discover" className="tap flex min-h-[64px] flex-col justify-center gap-0.5 rounded-[14px] border border-neutral-200 px-4 py-3 hover:border-teal-brand">
                <span className="text-[14px] font-bold text-ink">Promote on Discover</span>
                <span className="text-[12.5px] text-neutral-600">Optional, and it needs its own approval</span>
              </Link>
            </li>
            {places.length > 1 && (
              <li>
                <Link href="/inventory?tab=activity&view=transfers" className="tap flex min-h-[64px] flex-col justify-center gap-0.5 rounded-[14px] border border-neutral-200 px-4 py-3 hover:border-teal-brand">
                  <span className="text-[14px] font-bold text-ink">Move stock to another branch</span>
                  <span className="text-[12.5px] text-neutral-600">Needs a transfer approval</span>
                </Link>
              </li>
            )}
          </ul>
        </section>

        <section className={`${card} bg-neutral-50`} aria-labelledby="care">
          <h3 id="care" className="font-sans text-[15px] font-semibold text-ink-heading">Read with care</h3>
          <p className="text-[13.5px] leading-relaxed text-neutral-700">
            This shows what sold, not why. A product with no sales may have been out of stock, hidden or new; those are marked or left out. Money tied up is at cost, not what you would get if you sold it. Products with no cost are listed but not valued.
          </p>
        </section>
        </>
        )}
      </div>
    </ModulePage>
  );
}
