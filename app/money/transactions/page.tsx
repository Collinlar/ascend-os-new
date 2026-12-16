import Link from "next/link";
import { redirect } from "next/navigation";
import { currentWorkspace } from "@/lib/nav/workspace";
import { currentPersonId } from "@/lib/auth/session";
import { resolveAuthority } from "@/lib/authority/context";
import { checkPageAccess } from "@/lib/authority/page";
import { formatGHS } from "@/lib/money";
import { loadCategoryLabels, loadFlows, loadMovements, MOVEMENTS_LIMIT } from "@/lib/reporting/money";
import { moneyHref, periodQuery, resolvePeriod, todayInAccra } from "@/lib/reporting/money-period";
import { EmptyState, Panel } from "@/components/shell/Page";
import { MoneyFrame, canRecordExpense } from "@/components/money/MoneyFrame";
import { movementLabel, signed, sureness, whenShort } from "@/components/money/parts";
import ReceiptAttach from "@/components/money/ReceiptAttach";
import { loadMovementReceipts } from "@/lib/reporting/money-bills";

export const dynamic = "force-dynamic";

// Money · Transactions (Ascend Money spec v1.0, section 6): every movement
// of money in the period, newest first, from financial_event on the cash
// basis. All activity, Money in or Money out; the place from the top bar.
// Recorded and confirmed stay apart on every row. Till shifts are reviewed
// where they already are, in Sales.

const RECEIPT_SOURCES = new Set(["expense", "bill_payment", "other_money_in"]);

const COLS = "lg:grid lg:grid-cols-[130px_minmax(0,1fr)_210px_130px] lg:items-center lg:gap-4";

export default async function MoneyTransactions({
  searchParams,
}: {
  searchParams: { period?: string; from?: string; to?: string; month?: string; dir?: string; before?: string };
}) {
  await checkPageAccess("/money");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/signin");
  const ctx = await resolveAuthority(await currentPersonId(), workspace.businessId).catch(() => null);
  const perms = ctx?.permissions ?? new Set<string>();
  const today = todayInAccra();
  const period = resolvePeriod(searchParams, today);
  const dir = searchParams.dir === "in" || searchParams.dir === "out" ? searchParams.dir : null;
  const before = searchParams.before && /^[^|]+\|[0-9a-f-]{36}$/.test(searchParams.before) ? searchParams.before : null;

  if (!perms.has("payments.view") && !perms.has("*")) {
    return (
      <MoneyFrame workspace={workspace} tab="transactions" period={period} canRecord={false} periodPicker={false} today={today}>
        <EmptyState title="You do not have permission to view this information." detail="The owner can give you access to Money from Team." />
      </MoneyFrame>
    );
  }

  const place = workspace.placeFilter;
  const [rows, flows, categories] = await Promise.all([
    loadMovements(workspace.businessId, period.from, period.to, { place, direction: dir, before }).catch(() => null),
    loadFlows(workspace.businessId, period.from, period.to, place).catch(() => null),
    loadCategoryLabels(workspace.businessId).catch(() => new Map<string, string>()),
  ]);
  const receipts = rows ? await loadMovementReceipts(workspace.businessId, rows).catch(() => new Map()) : new Map();
  const canRecord = canRecordExpense(perms);
  const canExport = perms.has("data.export") || perms.has("*");
  const pq = periodQuery(period);
  const keep: Record<string, string> = dir ? { dir } : {};
  const filters: Array<{ key: string | null; label: string; total: number | null }> = [
    { key: null, label: "All activity", total: null },
    { key: "in", label: "Money in", total: flows?.in.total ?? null },
    { key: "out", label: "Money out", total: flows?.out.total ?? null },
  ];

  return (
    <MoneyFrame workspace={workspace} tab="transactions" period={period} canRecord={canRecord} periodPicker today={today} keep={keep}>
      {(canRecord || canExport) && (
        <div className="mb-3 flex flex-wrap items-center gap-x-4">
          {canRecord && (
            <Link href="/money/money-in?from=transactions" className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-800 hover:underline">
              Record money in that is not a sale
            </Link>
          )}
          {canExport && (
            <a href={moneyHref("/api/money/export", { what: "transactions", ...pq, ...keep })} className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-800 hover:underline">
              Download as a spreadsheet
            </a>
          )}
        </div>
      )}
      <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Show">
        {filters.map((f) => {
          const on = f.key === dir;
          return (
            <Link
              key={f.label}
              href={moneyHref("/money/transactions", { ...pq, dir: f.key })}
              aria-current={on ? "true" : undefined}
              className={`tap inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-chip border-[1.5px] px-3.5 text-[13px] font-semibold ${
                on ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
              }`}
            >
              {f.label}
              {f.total !== null && <span className="num font-bold text-ink">{formatGHS(f.total)}</span>}
            </Link>
          );
        })}
      </div>

      {rows === null ? (
        <EmptyState title="We could not load your money just now." detail="Nothing is lost. Refresh in a moment." />
      ) : rows.length === 0 ? (
        <EmptyState
          title={before ? "No older activity in this period." : `No money ${dir === "in" ? "came in" : dir === "out" ? "went out" : "moved"} ${period.during}.`}
          detail={dir === "out" ? "Expenses you record, bills and stock you pay for, till paid-outs and refunds land here." : "Every payment in, money in that is not a sale, refund and paid-out from the till lands here."}
        />
      ) : (
        <>
          <Panel>
            <div aria-hidden className={`hidden bg-neutral-50 px-5 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-neutral-500 ${COLS}`}>
              <span>When</span>
              <span>Activity</span>
              <span>How, and how sure</span>
              <span className="text-right">Amount</span>
            </div>
            {rows.map((r, i) => {
              const s = sureness(r);
              return (
                <div
                  key={r.id}
                  className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-[13.5px] ${COLS} ${i > 0 ? "border-t border-neutral-100" : "lg:border-t lg:border-neutral-100"}`}
                >
                  <span className="num w-full text-xs text-neutral-500 lg:w-auto lg:text-[13.5px]">{whenShort(r.at)}</span>
                  <span className="min-w-0 basis-full truncate text-ink lg:basis-auto">
                    {movementLabel(r, categories)}
                    {!r.locationId && workspace.places.length > 1 && <span className="text-neutral-500"> · Not tied to a place</span>}
                  </span>
                  <span className="flex-none">
                    <span className="sr-only">How: </span>
                    <span className={`whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11.5px] font-bold ${s.cls}`}>{s.text}</span>
                  </span>
                  <span className={`num ml-auto flex-none text-right font-bold lg:ml-0 lg:block ${r.direction === "out" ? "text-danger-ink" : "text-ink"}`}>
                    <span className="sr-only">{r.direction === "out" ? "Out: " : "In: "}</span>
                    {signed(r)}
                  </span>
                  {(RECEIPT_SOURCES.has(r.sourceType) && (canRecord || (receipts.get(r.sourceId)?.length ?? 0) > 0)) && (
                    <span className="basis-full lg:col-span-4 lg:-mt-2">
                      <ReceiptAttach
                        businessId={workspace.businessId}
                        ownerType={r.sourceType as "expense" | "bill_payment" | "other_money_in"}
                        ownerId={r.sourceId}
                        receipts={receipts.get(r.sourceId) ?? []}
                        canEdit={canRecord}
                        compact
                      />
                    </span>
                  )}
                </div>
              );
            })}
          </Panel>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-neutral-600">
            <span>
              {before ? "Older activity. " : ""}
              {rows.length === MOVEMENTS_LIMIT ? `Showing ${MOVEMENTS_LIMIT} at a time, newest first.` : "Newest first."} Recorded means you entered it; confirmed means MoMo or a card provider did.
            </span>
            <span className="flex gap-2">
              {before && (
                <Link href={moneyHref("/money/transactions", { ...pq, ...keep })} className="tap inline-flex min-h-[44px] items-center rounded-control border-[1.5px] border-line-brand bg-white px-3.5 font-semibold text-teal-800">
                  Back to the newest
                </Link>
              )}
              {rows.length === MOVEMENTS_LIMIT && (
                <Link
                  href={moneyHref("/money/transactions", { ...pq, ...keep, before: `${rows[rows.length - 1].at}|${rows[rows.length - 1].id}` })}
                  className="tap inline-flex min-h-[44px] items-center rounded-control border-[1.5px] border-line-brand bg-white px-3.5 font-semibold text-teal-800"
                >
                  Show older activity
                </Link>
              )}
            </span>
          </div>
        </>
      )}
    </MoneyFrame>
  );
}
