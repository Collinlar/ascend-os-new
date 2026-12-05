import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Card, day } from "@/components/billing/Parts";
import { ghsExact } from "@/components/commercial/Kit";
import { MODULES, reportsTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { supabaseServer } from "@/lib/supabase";
import { buildDueReports, type PulseFigures, type StockWatchFigures } from "@/lib/reports/build";

export const dynamic = "force-dynamic";

// Your summaries (round 5, K6; under Reports since round 8, R1): the Stock Watch and Business Pulse summaries a
// business bought, newest first. Each says its week, when it was worked out
// and what it could not see. Opening the page marks them read. The free
// pages they draw on are linked from each one.

const money = (n: number | null) => (n === null ? "Unknown" : ghsExact(n));
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function change(now: number | null, before: number | null): string {
  if (now === null || before === null) return "No comparison: a week could not be read.";
  if (before === 0) return now === 0 ? "The same as the week before." : `Up from nothing the week before.`;
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? "The same as the week before." : `${pct > 0 ? "Up" : "Down"} ${Math.abs(pct)}% on the week before (${ghsExact(before)}).`;
}

function List({ rows }: { rows: string[] }) {
  if (rows.length === 0) return null;
  return (
    <ul className="mt-1 flex flex-col gap-0.5 text-[13px] text-ink">
      {rows.map((r, i) => <li key={i}>{r}</li>)}
    </ul>
  );
}

function StockWatch({ f }: { f: StockWatchFigures }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div>
        <h4 className="text-[13.5px] font-bold text-ink">{f.expiredCount === 0 ? "No recorded batches past their date" : `${f.expiredCount} batch${f.expiredCount === 1 ? "" : "es"} past their date`}</h4>
        {f.expiredCount > 0 && <p className="text-[12.5px] text-danger-ink">Take these off sale. They are never suggested for promotion.</p>}
        <List rows={f.expired.map((r) => `${r.item}${r.place ? `, ${r.place}` : ""}: ${r.quantity} since ${day(r.expiresOn)}`)} />
      </div>
      <div>
        <h4 className="text-[13.5px] font-bold text-ink">{f.soonCount === 0 ? "Nothing recorded expires in the next 14 days" : `${f.soonCount} batch${f.soonCount === 1 ? "" : "es"} expire in the next 14 days, ${ghsExact(f.soonValue)}`}</h4>
        <List rows={f.soon.map((r) => `${r.item}${r.place ? `, ${r.place}` : ""}: ${r.quantity}, in ${r.daysLeft} day${r.daysLeft === 1 ? "" : "s"}`)} />
      </div>
      <div>
        <h4 className="text-[13.5px] font-bold text-ink">{f.lowCount} low, {f.outCount} out of stock</h4>
        <List rows={[...f.out.map((r) => `${r.item}: none left`), ...f.low.map((r) => `${r.item}: ${r.available} left${r.lowAt !== null ? `, low at ${r.lowAt}` : ""}`)]} />
      </div>
      <div>
        <h4 className="text-[13.5px] font-bold text-ink">{f.slowCount === 0 ? "No slow stock" : `${f.slowCount} product${f.slowCount === 1 ? "" : "s"} not moving`}</h4>
        <List rows={f.slow.map((r) => `${r.item}: ${r.available} on hand${r.lastMovedAt ? `, last moved ${day(r.lastMovedAt)}` : ", never moved"}`)} />
      </div>
      {f.repeated !== undefined && (
        <div>
          <h4 className="text-[13.5px] font-bold text-ink">
            {f.repeatedCount === 0 ? "Nothing ran low more than once" : `${f.repeatedCount} product${f.repeatedCount === 1 ? "" : "s"} kept running low`}
          </h4>
          {(f.repeatedCount ?? 0) > 0 && <p className="text-[12.5px] text-neutral-600">Worth reordering sooner, or more at a time. You place every order yourself.</p>}
          <List rows={f.repeated.map((r) => `${r.item}: down to its low mark of ${r.lowAt} ${r.times} times in 30 days`)} />
        </div>
      )}
    </div>
  );
}

function Pulse({ f }: { f: PulseFigures }) {
  const rows: Array<[string, string, string]> = [
    ["Recorded sales", money(f.sales), f.saleCount === null ? "" : `${f.saleCount} sale${f.saleCount === 1 ? "" : "s"}. ${change(f.sales, f.salesBefore)}`],
    ["Money received", money(f.received), change(f.received, f.receivedBefore)],
    ["Owed to you now", money(f.owed), f.owedCustomers === null ? "" : `${f.owedCustomers} customer${f.owedCustomers === 1 ? "" : "s"}${f.overdueCount ? `, ${f.overdueCount} overdue (${money(f.overdueAmount)})` : ""}`],
    ["On its way from the payment provider", money(f.onItsWay), "Paid, not yet in your account. Kept apart from money received."],
    ["Confirmed bookings in the next 7 days", f.bookingsAhead === null ? "Unknown" : String(f.bookingsAhead), ""],
  ];
  return (
    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {rows.map(([k, v, d]) => (
        <div key={k}>
          <dt className="text-[12px] font-semibold text-neutral-500">{k}</dt>
          <dd className="num font-heading text-[18px] font-extrabold text-ink-heading">{v}</dd>
          {d && <dd className="text-[12.5px] text-neutral-600">{d}</dd>}
        </div>
      ))}
    </dl>
  );
}

export default async function ReportsPage() {
  await checkPageAccess("/reports/summaries");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.reports} tabs={reportsTabs("/reports/summaries")}>
        <EmptyState title="Sign in to see this." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  // A summary that is due (just bought, or a week since the last) is built
  // now rather than waiting for the next tick.
  await buildDueReports(2, workspace.businessId).catch(() => 0);
  const db = supabaseServer();
  const { data, error } = await db
    .from("report_snapshot")
    .select("id, kind, period_start, period_end, as_of, figures, coverage, read_at")
    .eq("business_id", workspace.businessId)
    .order("created_at", { ascending: false })
    .limit(20);
  const reports = (data ?? []) as Array<{ id: string; kind: string; period_start: string; period_end: string; as_of: string; figures: unknown; coverage: { notes?: string[] }; read_at: string | null }>;
  const unread = reports.filter((r) => !r.read_at).map((r) => r.id);
  if (unread.length) await db.from("report_snapshot").update({ read_at: new Date().toISOString() }).in("id", unread);

  return (
    <ModulePage identity={MODULES.reports} tabs={reportsTabs("/reports/summaries")}>
      <div className="flex max-w-[860px] flex-col gap-4">
        <p className="text-[13.5px] leading-relaxed text-neutral-600">
          Summaries from Stock Watch and Business Pulse, one a week while they run. Each one says its week and what it could not see. Your stock pages and Today on Home stay free.
        </p>
        {error || reports.length === 0 ? (
          <EmptyState
            title="No summaries yet."
            detail="With Stock Watch or Business Pulse running, your first summary arrives within a few minutes, then one each week."
          />
        ) : (
          reports.map((r) => (
            <Card key={r.id} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-heading text-[17px] font-bold text-ink-heading">
                  {r.kind === "stock_watch" ? "Stock Watch" : "Business Pulse"}
                  {!r.read_at && <span className="ml-2 inline-flex h-[20px] items-center rounded-full bg-teal-50 px-2 align-middle text-[11px] font-bold text-teal-800">New</span>}
                </h2>
                <span className="text-[12.5px] text-neutral-500">
                  {day(r.period_start)} to {day(r.period_end)} · worked out {when(r.as_of)}
                </span>
              </div>
              {r.kind === "stock_watch" ? <StockWatch f={r.figures as StockWatchFigures} /> : <Pulse f={r.figures as PulseFigures} />}
              {(r.coverage?.notes ?? []).length > 0 && (
                <div className="rounded-[12px] bg-neutral-50 px-3 py-2">
                  <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">What this could not see</span>
                  <ul className="mt-1 flex flex-col gap-0.5 text-[12.5px] text-neutral-700">
                    {(r.coverage.notes ?? []).map((n, i) => <li key={i}>{n}</li>)}
                  </ul>
                </div>
              )}
              <Link href={r.kind === "stock_watch" ? "/inventory" : "/dashboard"} className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                {r.kind === "stock_watch" ? "See your stock now" : "See today on Home"}
              </Link>
            </Card>
          ))
        )}
      </div>
    </ModulePage>
  );
}
