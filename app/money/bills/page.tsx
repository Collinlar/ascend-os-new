import Link from "next/link";
import { redirect } from "next/navigation";
import { currentWorkspace } from "@/lib/nav/workspace";
import { currentPersonId } from "@/lib/auth/session";
import { resolveAuthority } from "@/lib/authority/context";
import { checkPageAccess } from "@/lib/authority/page";
import { formatGHS } from "@/lib/money";
import PayDelivery from "@/components/inventory/PayDelivery";
import { countUncostedDeliveries, loadCategoryLabels, loadSupplierDebts, type SupplierDebt } from "@/lib/reporting/money";
import { billsOwed, loadBills, loadReceipts, type BillRow } from "@/lib/reporting/money-bills";
import { ACCRA, moneyHref, resolvePeriod, shortDay, todayInAccra } from "@/lib/reporting/money-period";
import { EmptyState, Panel, secondaryAction } from "@/components/shell/Page";
import { MoneyFrame, canRecordExpense } from "@/components/money/MoneyFrame";
import BillActions from "@/components/money/BillActions";
import ReceiptAttach from "@/components/money/ReceiptAttach";

export const dynamic = "force-dynamic";

// Money · Bills to pay (Ascend Money spec v1.0, section 9). What the business
// owes: bills recorded in Money (phase two, 0216), and stock deliveries
// received with a cost and no money out yet (0134). As of today, or as of
// the end of a past day (spec 4.1, MO05): bills keep the day they came, each
// payment its day and a cancelled bill when it was cancelled, and a delivery
// its day and the day it was paid for, so that day can be worked out. A
// dispute is only known as it stands now, so the past shows amounts only.
// Paying records money out once; it sends nothing.

const STATE: Record<string, { text: string; cls: string }> = {
  outstanding: { text: "Not paid yet", cls: "bg-neutral-100 text-neutral-700" },
  part_paid: { text: "Part paid", cls: "bg-teal-50 text-teal-800" },
  overdue: { text: "Overdue", cls: "bg-danger-tint text-danger-ink" },
  disputed: { text: "Disputed", cls: "bg-gold-100 text-gold-700" },
  paid: { text: "Paid", cls: "bg-success-tint text-success-ink" },
  cancelled: { text: "Cancelled", cls: "bg-neutral-100 text-neutral-700" },
};

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export default async function MoneyBills({ searchParams }: { searchParams: { period?: string; from?: string; to?: string; asof?: string } }) {
  await checkPageAccess("/money");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/signin");
  const ctx = await resolveAuthority(await currentPersonId(), workspace.businessId).catch(() => null);
  const perms = ctx?.permissions ?? new Set<string>();
  const today = todayInAccra();
  const period = resolvePeriod(searchParams, today);
  const earliest = addDays(today, -730);
  const asOf = searchParams.asof && DAY_RE.test(searchParams.asof) && searchParams.asof < today && searchParams.asof >= earliest ? searchParams.asof : null;
  const allowed = perms.has("payments.view") || perms.has("*");
  const b = workspace.businessId;
  const place = workspace.placeFilter;
  const [debts, uncosted, bills, categories] = allowed
    ? await Promise.all([
        loadSupplierDebts(b, place, asOf).catch(() => null),
        asOf ? Promise.resolve(0) : countUncostedDeliveries(b, place).catch(() => 0),
        loadBills(b, place, today, asOf).catch(() => null),
        loadCategoryLabels(b).catch(() => new Map<string, string>()),
      ])
    : [null, 0, null, new Map<string, string>()];
  // Paying a supplier needs stock rights (0134): owners and managers.
  const canPay = (perms.has("inventory.manage") || perms.has("*")) && !asOf;
  const canRecord = canRecordExpense(perms);
  const canCancel = perms.has("approvals.decide") || perms.has("*");
  const canExport = perms.has("data.export") || perms.has("*");
  const supplierTotal = debts ? Math.round(debts.reduce((s, d) => s + d.owed, 0) * 100) / 100 : 0;
  const owed = bills ? billsOwed(bills) : { total: 0, count: 0, overdue: 0 };
  const total = Math.round((supplierTotal + owed.total) * 100) / 100;
  const open = (bills ?? []).filter((x) => x.outstanding > 0);
  const done = asOf ? [] : (bills ?? []).filter((x) => x.outstanding <= 0).reverse().slice(0, 20);
  const receipts = bills && !asOf ? await loadReceipts(b, "bill", bills.map((x) => x.id)) : new Map();
  const asOfWords = asOf ? `as of the end of ${shortDay(asOf)}` : "as of today";

  return (
    <MoneyFrame workspace={workspace} tab="bills" period={period} canRecord={canRecord} periodPicker={false} today={today} asOfLabel={asOf ? `As of ${shortDay(asOf)}` : undefined}>
      {!allowed ? (
        <EmptyState title="You do not have permission to view this information." detail="The owner can give you access to Money from Team." />
      ) : debts === null ? (
        <EmptyState title="We could not load what you owe just now." detail="Nothing is lost. Refresh in a moment." />
      ) : (
        <>
          <div className="mb-4 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-[13.5px] font-semibold text-neutral-600">What you owe, {asOfWords}</p>
              <p className="num font-heading text-[34px] font-extrabold leading-[1.1] text-ink-heading">{formatGHS(total)}</p>
              <p className="mt-0.5 text-[13px] text-neutral-600">
                {bills === null
                  ? "Stock deliveries you received and have not paid for. Other bills could not be loaded just now."
                  : `${owed.count} ${owed.count === 1 ? "bill" : "bills"} and ${debts.reduce((s, d) => s + d.deliveries.length, 0)} unpaid stock deliveries. Only what is recorded in Ascend.`}
              </p>
              {owed.overdue > 0 && <p className="mt-1 text-[13px] font-semibold text-danger-ink">{formatGHS(owed.overdue)} of bills {asOf ? "was" : "is"} past the due day.</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canRecord && !asOf && (
                <Link href="/money/bills/new" className={secondaryAction}>
                  Record a bill
                </Link>
              )}
              {canExport && (
                <a href={moneyHref("/api/money/export", { what: "bills", asof: asOf })} className="tap inline-flex min-h-[44px] items-center px-2 text-[13px] font-semibold text-teal-800 hover:underline">
                  Download as a spreadsheet
                </a>
              )}
            </div>
          </div>

          <AsOfPicker asOf={asOf} today={today} earliest={earliest} />

          {uncosted > 0 && (
            <p className="mb-4 rounded-control bg-gold-100 px-3 py-2 text-[13px] text-gold-700">
              {uncosted === 1 ? "One delivery came in" : `${uncosted} deliveries came in`} with no cost, so what you owe for {uncosted === 1 ? "it" : "them"} is not counted.{" "}
              <Link href="/inventory" className="font-semibold underline">
                Add the cost in Inventory
              </Link>
            </p>
          )}

          <h2 className="mb-2 font-heading text-[17px] font-bold text-ink-heading">Bills</h2>
          {bills === null ? (
            <EmptyState title="Bills could not be loaded just now." detail="Stock deliveries are below. Refresh in a moment for the rest." />
          ) : open.length === 0 ? (
            <EmptyState
              title={asOf ? `No bills were waiting to be paid at the end of ${shortDay(asOf)}.` : "No bills waiting to be paid."}
              detail={canRecord && !asOf ? "Rent, electricity, a repairer: record a bill when it comes, then record paying it." : "Bills recorded in Money show here until they are paid."}
            />
          ) : (
            <div className="flex flex-col gap-3">
              {open.map((x) => (
                <BillCard key={x.id} bill={x} categories={categories} businessId={b} canRecord={canRecord && !asOf} canCancel={canCancel} today={today} receipts={receipts.get(x.id) ?? []} live={!asOf} />
              ))}
            </div>
          )}

          <h2 className="mb-2 mt-6 font-heading text-[17px] font-bold text-ink-heading">Stock deliveries not paid for</h2>
          {debts.length === 0 ? (
            <EmptyState title="No outstanding recorded supplier bills." detail="Deliveries you receive on credit show here, by supplier, until you record paying them." />
          ) : (
            <Suppliers debts={debts} businessId={b} canPay={canPay} />
          )}

          {done.length > 0 && (
            <details className="mt-6">
              <summary className="tap inline-flex min-h-[44px] cursor-pointer items-center font-heading text-[15px] font-bold text-teal-800">
                Paid and cancelled bills ({done.length})
              </summary>
              <Panel className="mt-2">
                {done.map((x, i) => (
                  <div key={x.id} className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 py-3 text-[13.5px] ${i ? "border-t border-neutral-100" : ""}`}>
                    <span className="min-w-0">
                      <span className="font-semibold text-ink">{x.payee}</span>
                      <span className="text-neutral-600"> · {categories.get(x.category) ?? x.category} · {shortDay(x.issuedOn)}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className={`whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11.5px] font-bold ${STATE[x.state].cls}`}>{STATE[x.state].text}</span>
                      <span className="num font-semibold text-ink">{formatGHS(x.amount)}</span>
                    </span>
                    {(receipts.get(x.id)?.length ?? 0) > 0 && (
                      <span className="w-full">
                        <ReceiptAttach businessId={b} ownerType="bill" ownerId={x.id} receipts={receipts.get(x.id) ?? []} canEdit={false} compact />
                      </span>
                    )}
                  </div>
                ))}
              </Panel>
            </details>
          )}

          <p className="mt-4 text-[12.5px] text-neutral-600">
            {asOf
              ? "Worked out from the days recorded in Ascend: when each bill came, when each payment was made and when a bill was cancelled. Anything recorded later for an earlier day is counted on its day."
              : "Recording a payment writes down money you already paid. It does not send money."}
          </p>
        </>
      )}
    </MoneyFrame>
  );
}

function AsOfPicker({ asOf, today, earliest }: { asOf: string | null; today: string; earliest: string }) {
  return (
    <form method="get" action="/money/bills" className="mb-5 flex flex-wrap items-end gap-2 rounded-control border border-neutral-200 bg-white px-3.5 py-2.5">
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-semibold text-ink">See what you owed at the end of a past day</span>
        <input
          type="date"
          name="asof"
          defaultValue={asOf ?? ""}
          min={earliest}
          max={addDays(today, -1)}
          required
          className="h-11 rounded-control border border-neutral-300 bg-white px-3 text-[16px] text-ink focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/30"
        />
      </label>
      <button type="submit" className="tap inline-flex min-h-[44px] items-center rounded-control border-[1.5px] border-line-brand bg-white px-3.5 text-[13.5px] font-bold text-teal-800 hover:border-teal-brand">
        Show that day
      </button>
      {asOf && (
        <Link href="/money/bills" className="tap inline-flex min-h-[44px] items-center px-2 text-[13.5px] font-semibold text-teal-800 hover:underline">
          Back to today
        </Link>
      )}
    </form>
  );
}

function BillCard({
  bill: x,
  categories,
  businessId,
  canRecord,
  canCancel,
  today,
  receipts,
  live,
}: {
  bill: BillRow;
  categories: Map<string, string>;
  businessId: string;
  canRecord: boolean;
  canCancel: boolean;
  today: string;
  receipts: Array<{ id: string; mediaType: string }>;
  live: boolean;
}) {
  const s = STATE[x.state];
  return (
    <Panel className="px-5 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-heading text-base font-bold text-ink-heading">{x.payee}</h3>
          <p className="text-[13px] text-neutral-600">
            {categories.get(x.category) ?? x.category} · came {shortDay(x.issuedOn)}
            {x.dueOn ? ` · due ${shortDay(x.dueOn)}` : " · no due day"}
            {x.place ? ` · ${x.place}` : ""}
            {x.reference ? <span className="font-mono"> · {x.reference}</span> : null}
          </p>
        </div>
        <div className="flex-none text-right">
          <p className="num font-heading text-lg font-extrabold text-ink-heading">{formatGHS(x.outstanding)}</p>
          <span className={`whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11.5px] font-bold ${s.cls}`}>{s.text}</span>
        </div>
      </div>
      {x.paid > 0 && (
        <p className="mt-1.5 text-[13px] text-neutral-600">
          {formatGHS(x.paid)} of {formatGHS(x.amount)} paid: {x.payments.map((p) => `${formatGHS(p.amount)} on ${shortDay(p.paidOn, false)}`).join(", ")}.
        </p>
      )}
      {live && x.disputed && x.stateNote && <p className="mt-1.5 text-[13px] text-gold-700">Disputed: {x.stateNote}</p>}
      {x.note && <p className="mt-1 text-[12.5px] text-neutral-600">{x.note}</p>}
      {live && (
        <div className="mt-2">
          <ReceiptAttach businessId={businessId} ownerType="bill" ownerId={x.id} receipts={receipts} canEdit={canRecord} compact />
        </div>
      )}
      {canRecord && (
        <div className="mt-2 border-t border-neutral-100 pt-2">
          <BillActions businessId={businessId} billId={x.id} payee={x.payee} outstanding={x.outstanding} disputed={x.disputed} canCancel={canCancel} today={today} />
        </div>
      )}
    </Panel>
  );
}

function Suppliers({ debts, businessId, canPay }: { debts: SupplierDebt[]; businessId: string; canPay: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      {debts.map((d) => (
        <Panel key={d.supplier ?? "none"} className="px-5 py-4">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="min-w-0 truncate font-heading text-base font-bold text-ink-heading">{d.supplier ?? "No supplier named"}</h3>
            <span className="num flex-none font-heading text-lg font-extrabold text-ink-heading">{formatGHS(d.owed)}</span>
          </div>
          <div className="mt-2 overflow-hidden rounded-control border border-neutral-100">
            {d.deliveries.map((x, i) => {
              const day = new Date(x.receivedAt).toLocaleDateString("en-CA", { timeZone: ACCRA });
              const old = Date.now() - new Date(x.receivedAt).getTime() > 30 * 86400000;
              return (
                <div key={x.receiptId} className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-[13px] ${i ? "border-t border-neutral-100" : ""}`}>
                  <span className="min-w-0 text-ink">
                    Delivered {shortDay(day)}
                    <span className="text-neutral-600">
                      {x.reference ? ` · ${x.reference}` : ""}
                      {x.place ? ` · ${x.place}` : ""}
                    </span>
                    {old && canPay && <span className="ml-2 whitespace-nowrap rounded-full bg-gold-100 px-2 py-[2px] text-[11.5px] font-bold text-gold-700">Over 30 days</span>}
                  </span>
                  <span className="num font-semibold text-ink">{formatGHS(x.total)}</span>
                  {canPay && <PayDelivery businessId={businessId} receiptId={x.receiptId} amount={x.total} />}
                </div>
              );
            })}
          </div>
        </Panel>
      ))}
      {!canPay && <p className="text-[12.5px] text-neutral-600">The owner or a manager records paying a supplier, from today's view.</p>}
    </div>
  );
}
