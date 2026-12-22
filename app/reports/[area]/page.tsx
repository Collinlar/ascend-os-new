import Link from "next/link";
import { notFound } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { ghsExact } from "@/components/commercial/Kit";
import { Figure, InsightsPanel, PeriodBar, Row, Section, UnsentNote } from "@/components/reports/Parts";
import { MODULES, reportsTabs } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { METHOD_LABEL } from "@/lib/reporting/home";
import { AREA_NAME, areaHref, reportsFor, type AreaKey } from "@/lib/reports/advanced";
import { busiest, dayLabel, loadBasicReport, loadExpiryWatch, type BasicReport } from "@/lib/reports/basic";
import { loadCustomerReport, type CustomerReport } from "@/lib/reports/customers";
import { loadExpenseReport, type ExpenseReport } from "@/lib/reports/expenses";
import { loadSaleTypes, type SaleTypeRow } from "@/lib/reports/sale-types";
import { openReports, type ReportsSearch } from "@/lib/reports/workspace";

export const dynamic = "force-dynamic";

// One business area of Reports (Reports & Intelligence amendment): Sales,
// Inventory, Customers, Finance or Operations. "Business Reports" first, what
// happened, free for good; then one Business Insights panel naming the
// questions this area's released reports answer, why and what next. Every
// figure follows the place chosen in the top bar.

const AREAS: AreaKey[] = ["sales", "inventory", "customers", "finance", "operations"];
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const linkCls = "tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800";

export default async function ReportsArea({ params, searchParams }: { params: { area: string }; searchParams: ReportsSearch }) {
  const area = params.area as AreaKey;
  if (!AREAS.includes(area)) notFound();
  await checkPageAccess("/reports");
  const r = await openReports(area, searchParams);
  if (!r) {
    return (
      <ModulePage identity={MODULES.reports}>
        <EmptyState title="Reports are for the owner, managers and the accountant." detail="Ask the owner if you need to see them." />
      </ModulePage>
    );
  }
  const shown = area === "inventory" ? r.tabs.inventory : area === "operations" ? r.tabs.operations : true;
  const tabs = reportsTabs(areaHref(area), r.tabs);
  if (!shown) {
    return (
      <ModulePage identity={MODULES.reports} tabs={tabs} title={AREA_NAME[area]}>
        <EmptyState
          title={area === "inventory" ? "You are not counting stock yet." : "Operations shows tills and places."}
          detail={area === "inventory" ? "Once products track stock, what is low, out and expiring shows here." : "It appears once you sell from a till or run a second place."}
        />
      </ModulePage>
    );
  }

  const b = r.workspace.businessId;
  const places = r.workspace.places;
  const compare = area === "operations" && r.placeId === null && places.length > 1;
  const [report, expiry, customers, perPlace, spent, saleTypes] = await Promise.all([
    loadBasicReport(b, r.period, r.placeId),
    area === "inventory" ? loadExpiryWatch(b, r.placeId) : Promise.resolve(null),
    area === "customers" ? loadCustomerReport(b, r.period, r.placeId).catch(() => null) : Promise.resolve(null),
    compare ? Promise.all(places.slice(0, 8).map(async (p) => ({ place: p, report: await loadBasicReport(b, r.period, p.id) }))) : Promise.resolve([]),
    area === "finance" ? loadExpenseReport(b, r.period, r.placeId).catch(() => null) : Promise.resolve(null),
    area === "sales" ? loadSaleTypes(b, r.period, r.placeId).catch(() => null) : Promise.resolve(null),
  ]);
  const exportHref = r.canExport && area === "sales" ? `/api/reports/export?from=${r.period.from}&to=${r.period.to}${r.placeId ? `&place=${r.placeId}` : ""}` : null;
  const defs = reportsFor(area, r.access);

  return (
    <ModulePage identity={MODULES.reports} tabs={tabs} title={AREA_NAME[area]}>
      <div className="flex flex-col gap-4">
        <PeriodBar base={areaHref(area)} placeName={r.placeName} period={r.period} href={r.href} exportHref={exportHref} />
        <UnsentNote unsent={r.unsent} tail="They are missing from these figures, not zero, and appear once the till is back online." />

        {report === null ? (
          <EmptyState title="We could not work out your reports just now." detail="Your records are safe. Refresh in a moment." />
        ) : area === "sales" ? (
          <SalesArea r={report} saleTypes={saleTypes} />
        ) : area === "inventory" ? (
          <InventoryArea r={report} expiry={expiry} />
        ) : area === "customers" ? (
          <CustomersArea c={customers} />
        ) : area === "finance" ? (
          <FinanceArea
            r={report}
            spent={spent}
            ways={{ office: r.workspace.capabilities.has("office.work"), till: r.sells, stock: r.countsStock }}
            placeName={r.placeId ? r.placeName : null}
          />
        ) : (
          <OperationsArea r={report} sells={r.sells} perPlace={perPlace} />
        )}

        <InsightsPanel area={area} defs={defs} access={r.access} coverage={r.coverage} placeName={r.reportPlaceName} />
      </div>
    </ModulePage>
  );
}

function SalesArea({ r, saleTypes }: { r: BasicReport; saleTypes: SaleTypeRow[] | null }) {
  const avg = r.saleCount > 0 ? r.net / r.saleCount : null;
  const max = Math.max(...r.days.map((d) => d.sales), 1);
  const line = busiest(r.days);
  const many = r.days.length > 31;
  return (
    <>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
        <Figure label="Net sales" value={ghsExact(r.net)} sub={r.refundCount === 0 ? "No refunds" : `After ${count(r.refundCount, "refund")}`} />
        <Figure label="Sales" value={r.saleCount.toLocaleString("en-GB")} sub="Completed sales" />
        <Figure label="Average sale" value={avg === null ? "None yet" : ghsExact(Math.round(avg * 100) / 100)} sub="Net sales divided by sales" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Section id="by-day" title="Sales by day">
          <span className="-mt-2 text-[13px] text-neutral-600">{line ?? "Every channel, after refunds"}</span>
          {r.saleCount === 0 ? (
            <p className="text-[13.5px] text-neutral-600">No sales recorded in this period.</p>
          ) : r.days.length === 1 ? (
            <p className="text-[13.5px] text-neutral-700">
              {count(r.saleCount, "sale")} on {dayLabel(r.days[0].day)}, {ghsExact(r.days[0].sales)} after refunds. Choose This week or This month to see days side by side.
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
        </Section>
        {saleTypes && saleTypes.length > 0 && <SaleTypes rows={saleTypes} />}
        <Section id="top" title="Top products">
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
          <Link href="/sales" className={linkCls}>
            Open Sales
          </Link>
        </Section>
      </div>
    </>
  );
}

function InventoryArea({ r, expiry }: { r: BasicReport; expiry: Awaited<ReturnType<typeof loadExpiryWatch>> }) {
  return (
    <div className={`grid grid-cols-1 gap-4 ${expiry && !expiry.untracked ? "lg:grid-cols-2" : ""}`}>
      <Section id="stock" title="Stock" aside={<span className="text-[12.5px] text-neutral-600">now</span>}>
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
        <Link href="/inventory" className={linkCls}>
          See your stock
        </Link>
      </Section>
      {expiry && !expiry.untracked && (
        <Section id="expiry" title="Expiry dates" aside={<span className="rounded-full bg-teal-50 px-2 py-0.5 text-[12px] font-bold text-teal-800">Always free</span>}>
          <div className="flex flex-col gap-2.5">
            <Row
              k="Expire in the next 30 days"
              sub={expiry.soonNames.length ? expiry.soonNames.join(", ") + (expiry.soonProducts > expiry.soonNames.length ? " and others" : "") : undefined}
              v={count(expiry.soonProducts, "product")}
            />
            <Row k="Already expired" sub={expiry.expiredProducts > 0 ? "Take them off sale until you check them" : undefined} v={count(expiry.expiredProducts, "product")} />
          </div>
          <p className="text-[12.5px] text-neutral-600">Safety warnings never need a paid report.</p>
        </Section>
      )}
    </div>
  );
}

function CustomersArea({ c }: { c: CustomerReport | null }) {
  if (!c) return <EmptyState title="Customer figures switch on after this week's update." detail="Your customer list is in Customers and stays free." />;
  const linked = c.sales > 0 ? Math.round((c.salesWithCustomer / c.sales) * 100) : null;
  return (
    <>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Figure label="Customers who bought" value={c.buying.toLocaleString("en-GB")} sub="In this period" />
        <Figure label="New" value={c.fresh.toLocaleString("en-GB")} sub="First recorded purchase" />
        <Figure label="Came back" value={c.returning.toLocaleString("en-GB")} sub="Bought before this period too" />
        <Figure label="Not back in 90 days" value={c.inactive90.toLocaleString("en-GB")} sub="Bought before, nothing since" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section id="top-customers" title="Top customers">
          {c.top.length === 0 ? (
            <p className="text-[13.5px] text-neutral-600">No sale in this period has a customer on it.</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {c.top.map((t) => (
                <Row key={t.name} k={t.name} sub={count(t.count, "sale")} v={ghsExact(t.amount)} />
              ))}
            </div>
          )}
          <Link href="/customers" className={linkCls}>
            Open Customers
          </Link>
        </Section>
        <Section id="linked" title="Sales with a customer">
          <div className="flex flex-col gap-2.5">
            <Row k="Sales in this period" v={c.sales.toLocaleString("en-GB")} />
            <Row k="With a customer on them" v={linked === null ? "None yet" : `${linked}%`} />
            <Row k="Customers on record" v={c.onRecord.toLocaleString("en-GB")} />
          </div>
          <p className="text-[12.5px] text-neutral-600">
            {linked !== null && linked < 50
              ? "Most sales here have no customer on them, so these figures cover only the customers you recorded. Adding the customer at the till makes them fuller."
              : "Figures cover sales that have a customer on them."}
          </p>
        </Section>
      </div>
    </>
  );
}

function FinanceArea({
  r,
  spent,
  ways,
  placeName,
}: {
  r: BasicReport;
  spent: ExpenseReport | null;
  ways: { office: boolean; till: boolean; stock: boolean };
  placeName: string | null;
}) {
  const received = r.paymentMix.reduce((n, m) => n + m.amount, 0);
  return (
    <>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
        <Figure label="Money received" value={ghsExact(Math.round(received * 100) / 100)} sub="Payments in this period" />
        <Figure label="Owed to you" value={ghsExact(r.owed.amount)} sub={r.owed.count === 0 ? "Nothing open" : `${count(r.owed.count, "invoice")} open, today`} />
        <Figure label="Taken back" value={ghsExact(r.takeback)} sub={r.refundCount === 0 ? "No refunds" : count(r.refundCount, "refund")} />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section id="received" title="How you were paid">
          {r.paymentMix.length === 0 ? (
            <p className="text-[13.5px] text-neutral-600">No payments recorded in this period.</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {r.paymentMix.map((m) => (
                <Row key={m.method} k={METHOD_LABEL[m.method] ?? m.method} sub={count(m.count, "payment")} v={ghsExact(m.amount)} />
              ))}
            </div>
          )}
          <p className="text-[12.5px] text-neutral-600">Payments received in this period. Payments are never counted as sales.</p>
        </Section>
        <Section id="owed" title="Owed to you">
          <div className="flex flex-col gap-2.5">
            <Row k="Unpaid" v={ghsExact(r.owed.amount)} sub={count(r.owed.count, "invoice")} />
            <Row k="Past the due date" v={ghsExact(r.owed.overdueAmount)} sub={count(r.owed.overdueCount, "invoice")} />
          </div>
          <Link href="/money" className={linkCls}>
            Open Money
          </Link>
        </Section>
      </div>
      <MoneySpent spent={spent} ways={ways} placeName={placeName} />
    </>
  );
}

// Money spent sits apart from money received and is never taken from it, so
// nothing on this tab reads as profit.
function MoneySpent({ spent, ways, placeName }: { spent: ExpenseReport | null; ways: { office: boolean; till: boolean; stock: boolean }; placeName: string | null }) {
  if (!spent) {
    return (
      <Section id="spent" title="Money spent">
        <p className="text-[13.5px] text-neutral-600">We could not read your spending just now. Your records are safe. Refresh in a moment.</p>
      </Section>
    );
  }
  const where = [
    ways.till && "pay out cash from the till",
    ways.stock && "pay for a stock delivery",
    ways.office && "record money spent in Office",
  ].filter((x): x is string => !!x);
  const how =
    where.length === 0
      ? "Spending shows here once it is recorded in Ascend."
      : `Spending shows here when you ${where.length === 1 ? where[0] : `${where.slice(0, -1).join(", ")} or ${where[where.length - 1]}`}.`;
  const placeNote = spent.placeless && placeName ? `Spending recorded without a place, such as in Office, is left out while ${placeName} is chosen.` : null;

  if (spent.count === 0) {
    return (
      <Section id="spent" title="Money spent">
        <p className="text-[13.5px] text-neutral-600">No spending recorded in this period.</p>
        <p className="text-[12.5px] text-neutral-600">{how}</p>
        {placeNote && <p className="text-[12.5px] text-neutral-600">{placeNote}</p>}
        {ways.office && (
          <Link href="/work" className={linkCls}>
            Record money spent
          </Link>
        )}
      </Section>
    );
  }
  return (
    <Section id="spent" title="Money spent">
      <div className="flex flex-col gap-2.5">
        {spent.categories.map((c) => (
          <Row key={c.key} k={c.label} sub={count(c.count, "payment")} v={ghsExact(c.amount)} />
        ))}
        {spent.tillPaidOuts.count > 0 && (
          <Row k="Paid out from the till" sub={count(spent.tillPaidOuts.count, "payment")} v={ghsExact(spent.tillPaidOuts.amount)} />
        )}
        <div className="border-t border-neutral-200 pt-2.5">
          <Row k="All spending" sub={count(spent.count, "payment")} v={ghsExact(spent.total)} />
        </div>
      </div>
      <p className="text-[12.5px] text-neutral-600">Shown on its own, never taken away from money received. {how}</p>
      {placeNote && <p className="text-[12.5px] text-neutral-600">{placeNote}</p>}
      <Link href="/money" className={linkCls}>
        See each payment in Money
      </Link>
    </Section>
  );
}

function OperationsArea({ r, sells, perPlace }: { r: BasicReport; sells: boolean; perPlace: Array<{ place: { id: string; name: string }; report: BasicReport | null }> }) {
  const last = r.shifts.last;
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {sells && (
        <Section id="shifts" title="Shifts">
          <div className="flex flex-col gap-2.5">
            <Row k="Shifts closed" v={r.shifts.count.toLocaleString("en-GB")} />
            <Row k="With a cash difference" v={r.shifts.withDifference.toLocaleString("en-GB")} sub={r.shifts.withDifference > 0 ? "Counted cash did not match what was expected" : undefined} />
            <Row
              k="Last closed"
              v={last ? new Date(last.closedAt).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", weekday: "short", day: "numeric", month: "short" }) : "None yet"}
              sub={last?.cashier ?? undefined}
            />
          </div>
          <Link href="/devices" className={linkCls}>
            Open Devices
          </Link>
        </Section>
      )}
      {perPlace.length > 1 && (
        <Section id="places" title="Your places side by side">
          <div className="flex flex-col gap-2.5">
            {perPlace.map(({ place, report }) => (
              <Row key={place.id} k={place.name} sub={report ? count(report.saleCount, "sale") : "Could not be read just now"} v={report ? ghsExact(report.net) : ""} />
            ))}
          </div>
          <p className="text-[12.5px] text-neutral-600">Net sales at each place in this period. Pick a place in the top bar to see only its figures.</p>
        </Section>
      )}
    </div>
  );
}

// Till sales by how they were served (0230). Shown once a till has sold in
// the period; "Not recorded" covers sales from before the till kept it.
function SaleTypes({ rows }: { rows: SaleTypeRow[] }) {
  const total = rows.reduce((t, x) => t + x.amount, 0);
  const onlyOld = rows.every((x) => x.key === "not_recorded");
  return (
    <Section id="sale-types" title="How till sales were served">
      <p className="text-[13px] text-neutral-600">As the cashier chose on the charge screen. Completed till sales, before refunds.</p>
      <ul className="flex flex-col gap-2.5">
        {rows.map((x) => {
          const share = total > 0 ? Math.round((x.amount / total) * 100) : 0;
          return (
            <li key={x.key} className="flex flex-col gap-1">
              <span className="flex items-baseline justify-between gap-3">
                <span className={`text-[13.5px] ${x.key === "not_recorded" ? "text-neutral-600" : "text-ink"}`}>{x.label}</span>
                <span className="num flex-none text-[13px] font-semibold text-neutral-700">
                  {ghsExact(x.amount)} · {count(x.sales, "sale")}
                </span>
              </span>
              <span className="h-1.5 rounded-full bg-neutral-100" aria-hidden>
                <span className={`block h-1.5 rounded-full ${x.key === "not_recorded" ? "bg-neutral-300" : "bg-teal-400"}`} style={{ width: `${share}%` }} />
              </span>
            </li>
          );
        })}
      </ul>
      {onlyOld && <p className="text-[13px] text-neutral-600">These sales were made before the till kept the sale type. New sales show by type.</p>}
    </Section>
  );
}
