import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { ghsExact } from "@/components/commercial/Kit";
import { OfferSlot } from "@/components/commercial/OfferSlot";
import { Figure, InsightsPanel, PeriodBar, UnsentNote, card } from "@/components/reports/Parts";
import { MODULES, reportsTabs } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { supabaseServer } from "@/lib/supabase";
import { REPORTS, covered, liveDef, loadRuns, reportDef, statusOf } from "@/lib/reports/advanced";
import { dayLabel, loadBasicReport } from "@/lib/reports/basic";
import { openReports, type ReportsSearch } from "@/lib/reports/workspace";

export const dynamic = "force-dynamic";

// Reports, Overview (Reports & Intelligence amendment). The headline figures
// for the place and period, free for good; for a business with Intelligence,
// its Business Decision Review ("three things worth your attention") first.
// Below: the latest weekly summary and past reports in one list. Each area
// has its own tab; nothing here is an access level.

const SUMMARY_NAME: Record<string, string> = { stock_watch: "Stock Watch", business_pulse: "Business Pulse", protect: "Protect My Business" };

type Priority = { title?: unknown; evidence?: unknown; href?: unknown; action?: unknown };

export default async function ReportsOverview({ searchParams }: { searchParams: ReportsSearch }) {
  await checkPageAccess("/reports");
  const r = await openReports("overview", searchParams);
  if (!r) {
    return (
      <ModulePage identity={MODULES.reports}>
        <EmptyState title="Reports are for the owner, managers and the accountant." detail="Ask the owner if you need to see them." />
      </ModulePage>
    );
  }
  const b = r.workspace.businessId;
  const [report, runs, snapshot] = await Promise.all([
    loadBasicReport(b, r.period, r.placeId),
    loadRuns(b, r.scope, 6),
    supabaseServer()
      .from("report_snapshot")
      .select("id, kind, period_start, period_end")
      .eq("business_id", b)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const latest = (snapshot.data ?? null) as { id: string; kind: string; period_start: string; period_end: string } | null;

  const review = liveDef(reportDef("review")!, r.access);
  const reviewHeld = review.released && covered(review, r.access) === "pass";
  const reviewRun = reviewHeld ? runs.find((x) => x.reportKey === "review") ?? null : null;
  const priorities = reviewRun ? ((reviewRun.figures.priorities as Priority[] | undefined) ?? []) : [];
  const reviewStatus = statusOf(review, r.coverage);

  // Without Intelligence: one panel naming the questions it answers across
  // every area. With it, each area's tab carries its own reports.
  // One question from each area first, so the panel is not all stock.
  const SPREAD = ["restock", "sales", "owed", "slow_stock", "products", "tied_up"];
  const everyQuestion = REPORTS.map((d) => liveDef(d, r.access))
    .filter((d) => d.released && d.key !== "review")
    .sort((a, b) => (SPREAD.indexOf(a.key) + 99) % 99 - (SPREAD.indexOf(b.key) + 99) % 99);
  const showInsights = !reviewHeld && everyQuestion.length > 0;
  const avg = report && report.saleCount > 0 ? report.net / report.saleCount : null;

  return (
    <ModulePage identity={MODULES.reports} tabs={reportsTabs("/reports", r.tabs)}>
      <div className="flex flex-col gap-4">
        <PeriodBar base="/reports" placeName={r.placeName} period={r.period} href={r.href} />
        <UnsentNote unsent={r.unsent} tail="They are missing from these figures, not zero, and appear once the till is back online." />

        {reviewHeld && (
          <section aria-labelledby="attention" className={card}>
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] font-bold uppercase tracking-eyebrow text-teal-800">Business Review</span>
              <h2 id="attention" className="font-sans text-[18px] font-semibold text-ink-heading">Three things worth your attention</h2>
              {reviewRun && <span className="text-[12.5px] text-neutral-600">From your review of {dayLabel(reviewRun.to, true)}</span>}
            </div>
            {reviewRun ? (
              priorities.length === 0 ? (
                <p className="text-[13.5px] text-neutral-700">Nothing needs you urgently. No product is running out, nothing is overdue, and no stock is expiring.</p>
              ) : (
                <ol className="flex flex-col divide-y divide-neutral-100">
                  {priorities.slice(0, 3).map((p, i) => (
                    <li key={i} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                      <span className="flex min-w-0 flex-col">
                        <span className="font-sans text-[15px] font-semibold text-ink-heading">{String(p.title ?? "")}</span>
                        <span className="text-[13px] text-neutral-700">{String(p.evidence ?? "")}</span>
                      </span>
                      {typeof p.href === "string" && (
                        <Link href={p.href} className="tap inline-flex min-h-[44px] flex-none items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800 sm:self-auto">
                          {String(p.action ?? "Open")}
                        </Link>
                      )}
                    </li>
                  ))}
                </ol>
              )
            ) : reviewStatus.kind === "ready" ? (
              <p className="text-[13.5px] text-neutral-700">Your review picks the three things that need you first, each with the records behind it.</p>
            ) : (
              <p className="text-[13.5px] text-neutral-700">{reviewStatus.label}. Your review needs about 30 days of recorded sales to rank anything honestly.</p>
            )}
            {reviewStatus.kind === "ready" && (
              <Link href="/reports/advanced/review" className="tap inline-flex min-h-[44px] items-center self-start rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800">
                {reviewRun ? "Refresh my review" : "Make my review"}
              </Link>
            )}
          </section>
        )}

        {report === null ? (
          <EmptyState title="We could not work out your reports just now." detail="Your records are safe. Refresh in a moment." />
        ) : (
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <Figure label="Net sales" value={ghsExact(report.net)} sub={report.refundCount === 0 ? "No refunds" : `After ${report.refundCount} refund${report.refundCount === 1 ? "" : "s"}`} />
            <Figure label="Sales" value={report.saleCount.toLocaleString("en-GB")} sub="Completed sales" />
            <Figure label="Average sale" value={avg === null ? "None yet" : ghsExact(Math.round(avg * 100) / 100)} sub="Net sales divided by sales" />
            <Figure
              label="Owed to you"
              value={ghsExact(report.owed.amount)}
              sub={report.owed.count === 0 ? "Nothing open" : `${report.owed.count} open${report.owed.overdueCount ? `, ${report.owed.overdueCount} overdue` : ""}, today`}
            />
          </div>
        )}

        {showInsights && <InsightsPanel area="overview" defs={everyQuestion} access={r.access} coverage={r.coverage} placeName={r.reportPlaceName} />}
        {/* One offer at most: the Insights panel when Intelligence is not held;
            otherwise the rules may suggest something (T16). */}
        {!showInsights && <OfferSlot surface="reports" />}

        {(latest || runs.length > 0) && (
          <section aria-labelledby="past" className={card}>
            <h2 id="past" className="font-sans text-base font-semibold text-ink-heading">Past reports</h2>
            <ul className="flex flex-col divide-y divide-neutral-100">
              {latest && (
                <li>
                  <Link href="/reports/summaries" className="tap flex min-h-[52px] items-center justify-between gap-3 py-2">
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-[14px] font-semibold text-ink">Your latest {SUMMARY_NAME[latest.kind] ?? "weekly"} summary</span>
                      <span className="text-[12.5px] text-neutral-600">
                        {dayLabel(latest.period_start.slice(0, 10))} to {dayLabel(latest.period_end.slice(0, 10), true)}
                      </span>
                    </span>
                    <span className="flex-none text-[13px] font-semibold text-teal-700">All summaries</span>
                  </Link>
                </li>
              )}
              {runs.map((x) => (
                <li key={x.id}>
                  <Link href={`/reports/advanced/view/${x.id}`} className="tap flex min-h-[52px] items-center justify-between gap-3 py-2">
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-[14px] font-semibold text-ink">{reportDef(x.reportKey)?.name ?? "Report"}</span>
                      <span className="text-[12.5px] text-neutral-600">
                        {x.placeId ? r.workspace.places.find((p) => p.id === x.placeId)?.name ?? "A place" : "All places"} · {dayLabel(x.from)} to {dayLabel(x.to, true)}
                      </span>
                    </span>
                    <span className="flex-none text-[13px] font-semibold text-teal-700">Open</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </ModulePage>
  );
}
