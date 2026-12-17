import Link from "next/link";
import { redirect } from "next/navigation";
import { currentWorkspace } from "@/lib/nav/workspace";
import { currentPersonId } from "@/lib/auth/session";
import { resolveAuthority } from "@/lib/authority/context";
import { checkPageAccess } from "@/lib/authority/page";
import { formatGHS } from "@/lib/money";
import { supabaseServer } from "@/lib/supabase";
import { loadAccess } from "@/lib/reports/advanced";
import {
  countUncostedDeliveries,
  hasRecordedSpending,
  loadCategoryLabels,
  loadFlows,
  loadMonthlyFlows,
  loadMovements,
  loadOwed,
  loadSettlement,
  loadShiftState,
  loadSupplierDebts,
  type MoneyFlows,
  type MonthFlow,
  type OwedRow,
  type Settlement,
  type SupplierDebt,
} from "@/lib/reporting/money";
import { moneyHref, periodQuery, resolvePeriod, todayInAccra, type MoneyPeriod } from "@/lib/reporting/money-period";
import { EmptyState, Panel, secondaryAction } from "@/components/shell/Page";
import AttentionList, { type AttentionRow } from "@/components/shell/AttentionList";
import { DismissSuggestion } from "@/components/billing/BillingActions";
import { MoneyFrame, canRecordExpense } from "@/components/money/MoneyFrame";
import { BreakdownLine, Eyebrow, movementLabel, signed, sureness, whenShort } from "@/components/money/parts";
import { MovementChart } from "@/components/money/MovementChart";
import { billsOwed, loadBills } from "@/lib/reporting/money-bills";

export const dynamic = "force-dynamic";

// Money Overview (Ascend Money, Financial Operations & Commercial
// Integration spec v1.0, sections 3 and 4).
//
// What came in, what went out, who owes the business and what it owes,
// then what needs the owner. Money in and money out are the cash-basis
// facts of the Financial Foundation (financial_event): recorded and
// provider-confirmed money stay separate inside each figure, a payout is
// never money in again, and nothing owed is ever added to money that moved.
// There is no profit figure. Money out is only as complete as the spending
// the business records, and says so instead of showing a zero it cannot
// stand behind.

const INTEL_KEY = "money_intelligence";

export default async function MoneyOverview({ searchParams }: { searchParams: { tab?: string; month?: string; period?: string; from?: string; to?: string } }) {
  // The old page's tabs, kept as links (spec section 15).
  if (searchParams.tab === "owed") redirect("/money/owed");
  if (searchParams.tab === "you-owe") redirect("/money/bills");
  if (searchParams.tab === "moves") redirect(moneyHref("/money/transactions", { month: searchParams.month }));

  await checkPageAccess("/money");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/signin");
  const personId = await currentPersonId();
  const ctx = await resolveAuthority(personId, workspace.businessId).catch(() => null);
  const perms = ctx?.permissions ?? new Set<string>();
  const today = todayInAccra();
  const period = resolvePeriod(searchParams, today);

  if (!perms.has("payments.view") && !perms.has("*")) {
    return (
      <MoneyFrame workspace={workspace} tab="overview" period={period} canRecord={false} periodPicker={false} today={today}>
        <EmptyState title="You do not have permission to view this information." detail="The owner can give you access to Money from Team." />
      </MoneyFrame>
    );
  }

  const b = workspace.businessId;
  const place = workspace.placeFilter;
  const owner = perms.has("business.settings") || perms.has("*");
  const [flows, months, owed, debts, uncosted, shifts, settlement, recent, categories, spent, intel, bills] = await Promise.all([
    loadFlows(b, period.from, period.to, place).catch(() => null),
    loadMonthlyFlows(b, today, place).catch(() => null),
    loadOwed(b, place).catch(() => null),
    loadSupplierDebts(b, place).catch(() => null),
    countUncostedDeliveries(b, place).catch(() => 0),
    loadShiftState(b, period.from, period.to, place).catch(() => null),
    loadSettlement(b).catch(() => null),
    loadMovements(b, period.from, period.to, { place, limit: 5 }).catch(() => null),
    loadCategoryLabels(b).catch(() => new Map<string, string>()),
    hasRecordedSpending(b).catch(() => false),
    owner ? intelligenceOffer(b) : Promise.resolve(null),
    loadBills(b, place, today).catch(() => null),
  ]);

  const owedTotal = owed ? round(owed.reduce((s, r) => s + r.outstanding, 0)) : null;
  const overdue = owed ? round(owed.filter((r) => (r.daysOverdue ?? 0) > 0).reduce((s, r) => s + r.outstanding, 0)) : 0;
  const billSum = bills ? billsOwed(bills) : null;
  const billsTotal = debts ? round(debts.reduce((s, d) => s + d.owed, 0) + (billSum?.total ?? 0)) : null;
  const deliveries = debts ? debts.reduce((s, d) => s + d.deliveries.length, 0) : 0;
  const oldDebt = debts
    ? round(debts.flatMap((d) => d.deliveries).filter((x) => Date.now() - new Date(x.receivedAt).getTime() > 30 * 86400000).reduce((s, x) => s + x.total, 0))
    : 0;

  const attention: AttentionRow[] = [];
  if (owed && overdue > 0) {
    const n = new Set(owed.filter((r) => (r.daysOverdue ?? 0) > 0).map((r) => r.customer ?? r.id)).size;
    attention.push({ id: "overdue", title: `${formatGHS(overdue)} is overdue from ${n === 1 ? "one customer" : `${n} customers`}`, action: "See who owes you", href: "/money/owed", tone: "red", icon: "alert" });
  } else if (owed && owedTotal && owedTotal > 0) {
    attention.push({ id: "owed", title: `${formatGHS(owedTotal)} awaiting payment`, action: owed.length === 1 ? "Review your outstanding invoice" : `Review ${owed.length} unpaid amounts`, href: "/money/owed", tone: "gold", icon: "clock" });
  }
  if (shifts && shifts.open > 0) {
    attention.push({ id: "shifts", title: "Some cash is awaiting shift reconciliation.", action: "Review shifts", href: "/sales?tab=shifts", tone: "teal", icon: "money" });
  }
  if (shifts && shifts.off > 0) {
    attention.push({ id: "off", title: `${shifts.off === 1 ? "One shift" : `${shifts.off} shifts`} did not count out to what was expected`, action: "Review shifts", href: "/sales?tab=shifts", tone: "gold", icon: "alert" });
  }
  if (billSum && billSum.overdue > 0) {
    attention.push({ id: "bills", title: `${formatGHS(billSum.overdue)} of bills is past the due day`, action: "See bills to pay", href: "/money/bills", tone: "red", icon: "alert" });
  }
  if (oldDebt > 0) {
    attention.push({ id: "suppliers", title: `${formatGHS(oldDebt)} owed for deliveries over 30 days old`, action: "See bills to pay", href: "/money/bills", tone: "gold", icon: "box" });
  }
  if (uncosted > 0) {
    attention.push({ id: "uncosted", title: `${uncosted === 1 ? "One delivery has" : `${uncosted} deliveries have`} no cost, so what you owe for ${uncosted === 1 ? "it" : "them"} is not counted`, action: "Add the cost in Inventory", href: "/inventory", tone: "gold", icon: "box" });
  }
  const pq = periodQuery(period);

  return (
    <MoneyFrame workspace={workspace} tab="overview" period={period} canRecord={canRecordExpense(perms)} periodPicker today={today}>
      <div className="grid gap-4 lg:grid-cols-12">
        <MovementPanel flows={flows} period={period} spent={spent} placeChosen={!!place} multiPlace={workspace.places.length > 1} txHref={moneyHref("/money/transactions", pq)} canRecord={canRecordExpense(perms)} />

        <div className="flex flex-col gap-4 lg:col-span-4">
          <OwedPanel total={owedTotal} rows={owed} overdue={overdue} />
          <BillsPanel total={billsTotal} deliveries={deliveries} debts={debts} bills={billSum?.count ?? null} />
        </div>

        <div className="lg:col-span-7">
          <AttentionList rows={attention.slice(0, 3)} quiet="Nothing needs you right now. Unpaid invoices, open shifts and late supplier bills will show here." />
          {attention.length > 3 && (
            <p className="mt-2 text-[12.5px] text-neutral-600">
              {attention.length - 3} more: see <Link href="/money/owed" className="font-semibold text-teal-800 underline">Owed to you</Link> and{" "}
              <Link href="/money/bills" className="font-semibold text-teal-800 underline">Bills to pay</Link>.
            </p>
          )}
        </div>

        <RecentPanel rows={recent} categories={categories} txHref={moneyHref("/money/transactions", pq)} />

        <MonthsPanel months={months} placeName={place ? workspace.locationName : null} />

        <div className="flex flex-col gap-4 lg:col-span-4">
          {settlement?.online && <PaymentsPanel settlement={settlement} flows={flows} period={period} placeChosen={!!place} />}
          {intel && <IntelligencePanel offer={intel} months={months} spent={spent} businessId={b} />}
        </div>
      </div>
    </MoneyFrame>
  );
}

// ---------------------------------------------------------- money moving --

function MovementPanel({
  flows: f,
  period,
  spent,
  placeChosen,
  multiPlace,
  txHref,
  canRecord,
}: {
  flows: MoneyFlows | null;
  period: MoneyPeriod;
  spent: boolean;
  placeChosen: boolean;
  multiPlace: boolean;
  txHref: string;
  canRecord: boolean;
}) {
  if (!f) {
    return (
      <div className="lg:col-span-8">
        <EmptyState title="We could not add up your money just now." detail="Nothing is lost. Refresh in a moment, or open Transactions to see every record." />
      </div>
    );
  }
  const outKnown = f.out.count > 0;
  // Never a zero we cannot stand behind (MO18): with no spending ever
  // recorded, money out is unknown, not nothing.
  const outValue = outKnown ? formatGHS(f.out.total) : spent ? formatGHS(0) : "Not recorded yet";
  const net = round(f.in.total - f.out.total);
  return (
    <Panel className="flex flex-col px-5 py-5 lg:col-span-8 sm:px-6">
      <div className="flex items-baseline justify-between gap-3">
        <Eyebrow>Your money {period.key === "this_month" ? "this month" : period.label}</Eyebrow>
        <Link href={txHref} className="tap -my-3 inline-flex min-h-[44px] items-center text-[13px] font-semibold text-teal-800 hover:underline">
          See these transactions
        </Link>
      </div>
      <div className="mt-3 grid gap-6 sm:grid-cols-2 sm:gap-8">
        <section aria-labelledby="money-in">
          <h2 id="money-in" className="text-[13.5px] font-semibold text-neutral-600 font-sans">Recorded money in</h2>
          <p className="num mt-1 font-heading text-[34px] font-medium leading-[1.1] tracking-[-0.01em] text-ink-heading sm:text-[38px]">{formatGHS(f.in.total)}</p>
          <p className="mt-1 text-[12.5px] text-neutral-500">Cash and payments, {period.during}</p>
          {canRecord && (
            <Link href="/money/money-in" className="tap -mb-2 inline-flex min-h-[44px] items-center text-[12.5px] font-semibold text-teal-800 hover:underline">
              Record money in that is not a sale
            </Link>
          )}
          {f.in.total > 0 && (
            <div className="mt-3 border-t border-neutral-100 pt-2">
              {f.in.cash > 0 && <BreakdownLine label="Cash you recorded" value={f.in.cash} />}
              {f.in.recordedOther > 0 && <BreakdownLine label="MoMo, card or bank you recorded" value={f.in.recordedOther} hint="Not confirmed by a provider" />}
              {f.in.confirmed > 0 && <BreakdownLine label="Confirmed by MoMo or card" value={f.in.confirmed} />}
              {f.in.notSales > 0 && <BreakdownLine label="Not from sales" value={f.in.notSales} hint="Owner money, loans and other income. Not sales, not profit" />}
            </div>
          )}
        </section>
        <section aria-labelledby="money-out">
          <h2 id="money-out" className="text-[13.5px] font-semibold text-neutral-600 font-sans">Recorded money out</h2>
          <p className={`num mt-1 font-heading font-medium leading-[1.1] tracking-[-0.01em] ${outKnown || spent ? "text-[34px] text-ink-heading sm:text-[38px]" : "text-[24px] text-neutral-600 sm:text-[26px]"}`}>{outValue}</p>
          <p className="mt-1 text-[12.5px] text-neutral-500">
            {outKnown ? `Spending you recorded, ${period.during}` : spent ? `No money out recorded ${period.during}` : "Record what you spend to see it here"}
          </p>
          {outKnown ? (
            <div className="mt-3 border-t border-neutral-100 pt-2">
              {f.out.expenses > 0 && <BreakdownLine label="Expenses" value={f.out.expenses} />}
              {f.out.bills > 0 && <BreakdownLine label="Bills paid" value={f.out.bills} />}
              {f.out.stock > 0 && <BreakdownLine label="Stock paid for" value={f.out.stock} />}
              {f.out.till > 0 && <BreakdownLine label="Paid out from the till" value={f.out.till} />}
              {f.out.refunds > 0 && <BreakdownLine label="Refunds" value={f.out.refunds} />}
              {f.out.fees > 0 && <BreakdownLine label="Payment provider fees" value={f.out.fees} />}
              {f.out.reversed > 0 && <BreakdownLine label="Payments reversed" value={f.out.reversed} />}
            </div>
          ) : (
            <Link href="/money/expense" className={`${secondaryAction} mt-3`}>
              {spent ? "Record an expense" : "Record your first expense"}
            </Link>
          )}
        </section>
      </div>
      <div className="mt-auto pt-4">
        <div className="flex flex-col gap-1 border-t border-neutral-100 pt-3 text-[12.5px] text-neutral-600 sm:flex-row sm:items-center sm:justify-between">
          {outKnown ? (
            <span>
              Net recorded movement <strong className="num font-semibold text-ink">{net >= 0 ? "+" : "-"}{formatGHS(Math.abs(net))}</strong>
            </span>
          ) : (
            <span>Based on records available in Ascend.</span>
          )}
          <details className="text-[12.5px]">
            <summary className="tap inline-flex min-h-[44px] cursor-pointer items-center font-semibold text-teal-800">What these figures count</summary>
            <div className="max-w-[560px] space-y-1.5 pb-1 leading-[1.55]">
              <p>Money in is cash you recorded and payments that came in {period.during}, and money you recorded that is not a sale, such as money you put in or a loan. A payout from MoMo or card to your bank is not counted again.</p>
              <p>Money out is the spending recorded in Ascend: expenses, bills and stock you paid for, money paid out of the till, refunds and provider fees. Spending you did not record is not in it. A bill counts once you record paying it.</p>
              <p>Net recorded movement is money in less money out. It is not profit and not the money in your bank or drawer. Amounts owed to you or by you are never added to these figures.</p>
              {multiPlace && <p>{placeChosen ? "Money not tied to one place, such as some payouts and invoices, is counted under All places." : "Money not tied to one place is counted once, here under All places."}</p>}
              {f.otherCurrency && <p>Some money was recorded in another currency. It is not added to these GHS figures.</p>}
            </div>
          </details>
        </div>
      </div>
    </Panel>
  );
}

// ----------------------------------------------------------- owed / bills --

function OwedPanel({ total, rows, overdue }: { total: number | null; rows: OwedRow[] | null; overdue: number }) {
  return (
    <Link href="/money/owed" className="tap block rounded-panel border border-line-brand bg-white px-5 py-4 hover:border-teal-brand">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13.5px] font-semibold text-neutral-600">Owed to you</span>
        <span className="text-[11.5px] text-neutral-500">As of today</span>
      </div>
      {total === null || rows === null ? (
        <p className="mt-1 text-[13px] text-neutral-600">We could not load this just now.</p>
      ) : (
        <>
          <p className="num mt-1 font-heading text-[26px] font-medium leading-[1.15] text-ink-heading">{formatGHS(total)}</p>
          <p className={`mt-0.5 text-[12.5px] ${overdue > 0 ? "font-semibold text-danger-ink" : "text-neutral-500"}`}>
            {rows.length === 0
              ? "Nobody owes you money"
              : overdue > 0
                ? `${formatGHS(overdue)} overdue`
                : `${rows.length} outstanding ${rows.some((r) => r.origin === "document") && rows.every((r) => r.origin === "document") ? (rows.length === 1 ? "invoice" : "invoices") : rows.length === 1 ? "amount" : "amounts"}`}
          </p>
        </>
      )}
    </Link>
  );
}

function BillsPanel({ total, deliveries, debts, bills }: { total: number | null; deliveries: number; debts: SupplierDebt[] | null; bills: number | null }) {
  return (
    <Link href="/money/bills" className="tap block rounded-panel border border-line-brand bg-white px-5 py-4 hover:border-teal-brand">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13.5px] font-semibold text-neutral-600">Bills to pay</span>
        <span className="text-[11.5px] text-neutral-500">As of today</span>
      </div>
      {total === null || debts === null ? (
        <p className="mt-1 text-[13px] text-neutral-600">We could not load this just now.</p>
      ) : (
        <>
          <p className="num mt-1 font-heading text-[26px] font-medium leading-[1.15] text-ink-heading">{formatGHS(total)}</p>
          <p className="mt-0.5 text-[12.5px] text-neutral-500">
            {bills === null
              ? deliveries === 0
                ? "Recorded stock deliveries only"
                : `${deliveries} ${deliveries === 1 ? "delivery" : "deliveries"} not paid yet. Stock deliveries only`
              : bills + deliveries === 0
                ? "Nothing recorded as owed"
                : [bills ? `${bills} ${bills === 1 ? "bill" : "bills"}` : null, deliveries ? `${deliveries} stock ${deliveries === 1 ? "delivery" : "deliveries"}` : null].filter(Boolean).join(" and ") + " not paid yet"}
          </p>
        </>
      )}
    </Link>
  );
}

// ---------------------------------------------------------------- recent --

function RecentPanel({ rows, categories, txHref }: { rows: Awaited<ReturnType<typeof loadMovements>>; categories: Map<string, string>; txHref: string }) {
  return (
    <section aria-labelledby="recent" className="overflow-hidden rounded-[20px] border border-line-brand bg-white lg:col-span-5">
      <div className="flex items-baseline justify-between px-[18px] pb-2 pt-4">
        <h2 id="recent" className="font-sans text-base font-semibold text-ink-heading">Recent money activity</h2>
      </div>
      {rows === null ? (
        <p className="border-t border-neutral-100 px-[18px] py-4 text-sm text-neutral-600">We could not load your recent activity just now.</p>
      ) : rows.length === 0 ? (
        <p className="border-t border-neutral-100 px-[18px] py-4 text-sm text-neutral-600">Your money activity will appear here as you record sales and payments.</p>
      ) : (
        rows.map((r) => {
          const s = sureness(r);
          return (
            <div key={r.id} className="flex items-center gap-3 border-t border-neutral-100 px-[18px] py-[11px]">
              <span className="flex min-w-0 flex-1 flex-col gap-px">
                <span className="truncate text-[13.5px] font-semibold text-ink">{movementLabel(r, categories)}</span>
                <span className="text-xs text-neutral-500">
                  {whenShort(r.at)} · {s.text}
                </span>
              </span>
              <span className={`num flex-none text-[13.5px] font-bold ${r.direction === "out" ? "text-danger-ink" : "text-ink"}`}>
                <span className="sr-only">{r.direction === "out" ? "Out: " : "In: "}</span>
                {signed(r)}
              </span>
            </div>
          );
        })
      )}
      <Link href={txHref} className="tap flex min-h-[44px] items-center border-t border-neutral-100 px-[18px] text-[13px] font-semibold text-teal-800 hover:bg-teal-50">
        View all transactions
      </Link>
    </section>
  );
}

// ---------------------------------------------------------------- months --

function MonthsPanel({ months, placeName }: { months: MonthFlow[] | null; placeName: string | null }) {
  // Only once there is something to see: two months with money moving.
  const active = months ? months.filter((m) => m.in > 0 || m.out > 0).length : 0;
  if (!months || active < 2) return <div className="hidden lg:col-span-8 lg:block" />;
  return (
    <Panel className="px-5 py-5 lg:col-span-8 sm:px-6">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-sans text-base font-semibold text-ink-heading">Money movement</h2>
        <span className="text-[12.5px] text-neutral-500">Last 6 months{placeName ? `, ${placeName}` : ""}</span>
      </div>
      <MovementChart months={months} />
      <p className="mt-2 text-[12px] text-neutral-500">Recorded money only. Months where spending was not recorded show less money out than really left.</p>
    </Panel>
  );
}

// -------------------------------------------------------------- payments --

function PaymentsPanel({ settlement: s, flows, period, placeChosen }: { settlement: Settlement; flows: MoneyFlows | null; period: MoneyPeriod; placeChosen: boolean }) {
  return (
    <Panel className="px-5 py-4">
      <Eyebrow>Payments</Eyebrow>
      {flows && (
        <BreakdownLine label={`Confirmed by MoMo or card, ${period.during}`} value={flows.in.confirmed} />
      )}
      <div className="mt-1 border-t border-neutral-100 pt-2">
        {s.awaiting > 0 ? (
          <>
            <p className="text-[13.5px] font-semibold text-ink">Payment received. Settlement pending.</p>
            <p className="num mt-0.5 font-heading text-[22px] font-medium text-ink-heading">{formatGHS(s.awaiting)}</p>
            <p className="text-[12.5px] text-neutral-500">
              {s.awaitingPayments} {s.awaitingPayments === 1 ? "payment" : "payments"} waiting to be paid out to you, as of now. Already counted in money in.
            </p>
          </>
        ) : (
          <p className="text-[13px] text-neutral-600">Nothing waiting to be paid out to you, as of now.</p>
        )}
        {placeChosen && <p className="mt-1.5 text-[12px] text-neutral-500">Payouts are for the whole business.</p>}
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------- intelligence --

interface IntelOffer {
  entitled: boolean;
  price: number | null;
}

async function intelligenceOffer(businessId: string): Promise<IntelOffer | null> {
  try {
    const [access, dismissed] = await Promise.all([
      loadAccess(businessId),
      supabaseServer().from("billing_suggestion_dismissal").select("dismissed_at").eq("business_id", businessId).eq("suggestion_key", INTEL_KEY).maybeSingle(),
    ]);
    const entitled = !!access.pass?.covers.all;
    if (entitled) return { entitled, price: null };
    const recentlyHidden = dismissed.data && Date.now() - new Date(dismissed.data.dismissed_at as string).getTime() < 14 * 86400000;
    if (recentlyHidden || !access.prices.intelligenceOnSale || access.prices.intelligence === null) return null;
    return { entitled, price: access.prices.intelligence };
  } catch {
    // An offer is never worth breaking the page it sits on.
    return null;
  }
}

function IntelligencePanel({ offer, months, spent, businessId }: { offer: IntelOffer; months: MonthFlow[] | null; spent: boolean; businessId: string }) {
  if (offer.entitled) {
    return (
      <Panel className="px-5 py-4">
        <Eyebrow>Ascend Intelligence</Eyebrow>
        <p className="mt-1 font-sans text-[17px] font-semibold text-ink-heading">Included in your Intelligence pass.</p>
        <Link href="/reports/finance" className={`${secondaryAction} mt-3`}>
          View financial insights
        </Link>
      </Panel>
    );
  }
  // Readiness first (spec 11.1): no offer of analysis the records cannot support.
  const ready = spent && (months?.filter((m) => m.in > 0).length ?? 0) >= 2;
  if (!ready) {
    return (
      <Panel className="px-5 py-4">
        <Eyebrow>Getting ready for insights</Eyebrow>
        <p className="mt-1 text-[14px] font-semibold text-ink">Add product costs and record expenses to understand profitability.</p>
        <p className="mt-1 text-[12.5px] text-neutral-500">Recording your spending is free, always.</p>
        <Link href="/money/expense" className={`${secondaryAction} mt-3`}>
          Record an expense
        </Link>
      </Panel>
    );
  }
  return (
    <Panel className="px-5 py-4">
      <div className="flex items-start justify-between gap-2">
        <Eyebrow>Ascend Intelligence</Eyebrow>
        <span className="-mr-1 -mt-3">
          <DismissSuggestion suggestionKey={INTEL_KEY} businessId={businessId} />
        </span>
      </div>
      <p className="mt-1 font-sans text-[17px] font-semibold leading-[1.25] text-ink-heading">Understand the money behind your business.</p>
      <p className="mt-1 text-[13px] leading-[1.55] text-neutral-600">Explore margins, spending patterns and cash-flow insights with Ascend Intelligence. The same pass covers Sales, Inventory, Customers and Reports.</p>
      {offer.price !== null && (
        <p className="mt-2 text-[13px] text-neutral-600">
          <strong className="num font-sans text-[18px] font-semibold text-ink-heading">{formatGHS(offer.price)}</strong> for 30 days, does not renew
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href="/billing/get/intelligence_30d?from=money" className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800">
          Explore insights
        </Link>
        <Link href="/reports/finance" className="tap inline-flex min-h-[44px] items-center px-2 text-[13px] font-semibold text-teal-800 hover:underline">
          See money spent in Reports
        </Link>
      </div>
    </Panel>
  );
}

function round(x: number): number {
  return Math.round(x * 100) / 100;
}
