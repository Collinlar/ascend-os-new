import Link from "next/link";
import { redirect } from "next/navigation";
import { currentWorkspace } from "@/lib/nav/workspace";
import { currentPersonId } from "@/lib/auth/session";
import { resolveAuthority } from "@/lib/authority/context";
import { checkPageAccess } from "@/lib/authority/page";
import { formatGHS } from "@/lib/money";
import PayDelivery from "@/components/inventory/PayDelivery";
import { countUncostedDeliveries, loadSupplierDebts, type SupplierDebt } from "@/lib/reporting/money";
import { ACCRA, resolvePeriod, shortDay, todayInAccra } from "@/lib/reporting/money-period";
import { EmptyState, Panel } from "@/components/shell/Page";
import { MoneyFrame, canRecordExpense } from "@/components/money/MoneyFrame";

export const dynamic = "force-dynamic";

// Money · Bills to pay (Ascend Money spec v1.0, section 9, phase one): what
// the business owes, as of today. Today that is stock deliveries received
// with a cost and no money out yet (0134), so the page says "Supplier
// balances" and never claims other bills are captured (MO35). Paying one
// records money out once, under stock (pay_stock_receipt).

export default async function MoneyBills({ searchParams }: { searchParams: { period?: string; from?: string; to?: string } }) {
  await checkPageAccess("/money");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/signin");
  const ctx = await resolveAuthority(await currentPersonId(), workspace.businessId).catch(() => null);
  const perms = ctx?.permissions ?? new Set<string>();
  const today = todayInAccra();
  const period = resolvePeriod(searchParams, today);
  const allowed = perms.has("payments.view") || perms.has("*");
  const [debts, uncosted] = allowed
    ? await Promise.all([
        loadSupplierDebts(workspace.businessId, workspace.placeFilter).catch(() => null),
        countUncostedDeliveries(workspace.businessId, workspace.placeFilter).catch(() => 0),
      ])
    : [null, 0];
  // Paying a supplier needs stock rights (0134): owners and managers.
  const canPay = perms.has("inventory.manage") || perms.has("*");
  const total = debts ? Math.round(debts.reduce((s, d) => s + d.owed, 0) * 100) / 100 : 0;

  return (
    <MoneyFrame workspace={workspace} tab="bills" period={period} canRecord={canRecordExpense(perms)} periodPicker={false} today={today}>
      {!allowed ? (
        <EmptyState title="You do not have permission to view this information." detail="The owner can give you access to Money from Team." />
      ) : debts === null ? (
        <EmptyState title="We could not load what you owe just now." detail="Nothing is lost. Refresh in a moment." />
      ) : (
        <>
          <div className="mb-4">
            <p className="text-[13.5px] font-semibold text-neutral-600">Supplier balances, as of today</p>
            <p className="num font-heading text-[34px] font-extrabold leading-[1.1] text-ink-heading">{formatGHS(total)}</p>
            <p className="mt-0.5 text-[13px] text-neutral-600">
              Stock deliveries you received and have not paid for. Rent, utilities and other bills are not tracked here yet.
            </p>
            {uncosted > 0 && (
              <p className="mt-2 rounded-control bg-gold-100 px-3 py-2 text-[13px] text-gold-700">
                {uncosted === 1 ? "One delivery came in" : `${uncosted} deliveries came in`} with no cost, so what you owe for {uncosted === 1 ? "it" : "them"} is not counted.{" "}
                <Link href="/inventory" className="font-semibold underline">
                  Add the cost in Inventory
                </Link>
              </p>
            )}
          </div>
          {debts.length === 0 ? (
            <EmptyState title="No outstanding recorded supplier bills." detail="Deliveries you receive on credit show here, by supplier, until you record paying them." />
          ) : (
            <Suppliers debts={debts} businessId={workspace.businessId} canPay={canPay} />
          )}
        </>
      )}
    </MoneyFrame>
  );
}

function Suppliers({ debts, businessId, canPay }: { debts: SupplierDebt[]; businessId: string; canPay: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      {debts.map((d) => (
        <Panel key={d.supplier ?? "none"} className="px-5 py-4">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="min-w-0 truncate font-heading text-base font-bold text-ink-heading">{d.supplier ?? "No supplier named"}</h2>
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
                    {old && <span className="ml-2 whitespace-nowrap rounded-full bg-gold-100 px-2 py-[2px] text-[11.5px] font-bold text-gold-700">Over 30 days</span>}
                  </span>
                  <span className="num font-semibold text-ink">{formatGHS(x.total)}</span>
                  {canPay && <PayDelivery businessId={businessId} receiptId={x.receiptId} amount={x.total} />}
                </div>
              );
            })}
          </div>
        </Panel>
      ))}
      <p className="text-[12.5px] text-neutral-600">
        {canPay ? "Recording a payment writes down money you already paid. It does not send money." : "The owner or a manager records paying a supplier."}
      </p>
    </div>
  );
}
