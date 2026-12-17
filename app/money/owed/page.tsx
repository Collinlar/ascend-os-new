import Link from "next/link";
import { redirect } from "next/navigation";
import { currentWorkspace } from "@/lib/nav/workspace";
import { currentPersonId } from "@/lib/auth/session";
import { resolveAuthority } from "@/lib/authority/context";
import { checkPageAccess } from "@/lib/authority/page";
import { formatGHS } from "@/lib/money";
import { loadOwed, type OwedRow } from "@/lib/reporting/money";
import { resolvePeriod, shortDay, todayInAccra } from "@/lib/reporting/money-period";
import { EmptyState, Panel } from "@/components/shell/Page";
import { MoneyFrame, canRecordExpense } from "@/components/money/MoneyFrame";

export const dynamic = "force-dynamic";

// Money · Owed to you (Ascend Money spec v1.0, section 8): every amount a
// customer still owes, as of today, from receivables_aging: what was due,
// less credits and confirmed payments. Drafts and cancelled invoices are
// never in it. Most overdue first, so the next call is at the top.

const COLS = "lg:grid lg:grid-cols-[minmax(0,1fr)_140px_120px_150px_120px_150px] lg:items-center lg:gap-4";

const BUCKET: Record<string, { text: string; cls: string }> = {
  not_yet_due: { text: "Not due yet", cls: "bg-teal-50 text-teal-800" },
  no_due_date: { text: "No due date", cls: "bg-neutral-100 text-neutral-700" },
  "1_30": { text: "1 to 30 days late", cls: "bg-gold-100 text-gold-700" },
  "31_60": { text: "31 to 60 days late", cls: "bg-danger-tint text-danger-ink" },
  "61_90": { text: "61 to 90 days late", cls: "bg-danger-tint text-danger-ink" },
  over_90: { text: "Over 90 days late", cls: "bg-danger-tint text-danger-ink" },
};

const ORIGIN: Record<string, string> = { sale: "Till sale on credit", shop_order: "Shop order", service_booking: "Booking", document: "Invoice" };

export default async function MoneyOwed({ searchParams }: { searchParams: { period?: string; from?: string; to?: string; asof?: string } }) {
  await checkPageAccess("/money");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/signin");
  const ctx = await resolveAuthority(await currentPersonId(), workspace.businessId).catch(() => null);
  const perms = ctx?.permissions ?? new Set<string>();
  const today = todayInAccra();
  const period = resolvePeriod(searchParams, today);
  const allowed = perms.has("payments.view") || perms.has("*");
  const rows = allowed ? await loadOwed(workspace.businessId, workspace.placeFilter).catch(() => null) : null;
  const owner = perms.has("business.settings") || perms.has("*");
  const canExport = perms.has("data.export") || perms.has("*");

  return (
    <MoneyFrame workspace={workspace} tab="owed" period={period} canRecord={canRecordExpense(perms)} periodPicker={false} today={today}>
      {!allowed ? (
        <EmptyState title="You do not have permission to view this information." detail="The owner can give you access to Money from Team." />
      ) : rows === null ? (
        <EmptyState title="We could not load who owes you just now." detail="Nothing is lost. Refresh in a moment." />
      ) : rows.length === 0 ? (
        <EmptyState title="Nobody owes you money." detail="Invoices, sales on credit and bookings that are still unpaid show here, with when each is due." />
      ) : (
        <OwedList rows={rows} owner={owner} />
      )}
      {allowed && (
        <div className="mt-4 flex flex-col gap-1 text-[12.5px] text-neutral-600">
          {canExport && rows && rows.length > 0 && (
            <a href="/api/money/export?what=owed" className="tap inline-flex min-h-[44px] items-center self-start font-semibold text-teal-800 hover:underline">
              Download as a spreadsheet
            </a>
          )}
          <p id="as-of">
            {searchParams.asof ? "What customers owed on an earlier day cannot be shown. " : ""}
            Owed to you is shown as of today only. Ascend does not keep when an invoice was cancelled or written off, so an earlier day could not be worked out exactly.
          </p>
        </div>
      )}
    </MoneyFrame>
  );
}

function OwedList({ rows, owner }: { rows: OwedRow[]; owner: boolean }) {
  const total = sum(rows);
  const late = rows.filter((r) => (r.daysOverdue ?? 0) > 0);
  const notDue = rows.filter((r) => r.bucket === "not_yet_due");
  const customers = new Set(rows.map((r) => r.customer ?? r.id)).size;
  return (
    <>
      <div className="mb-4 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[13.5px] font-semibold text-neutral-600">Owed to you, as of today</p>
          <p className="num font-heading text-[34px] font-medium leading-[1.1] text-ink-heading">{formatGHS(total)}</p>
          <p className="mt-0.5 text-[13px] text-neutral-600">
            {rows.length} unpaid {rows.length === 1 ? "amount" : "amounts"} from {customers === 1 ? "one customer" : `${customers} customers`}
          </p>
        </div>
        <dl className="flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
          <div>
            <dt className="text-neutral-500">Overdue</dt>
            <dd className={`num font-sans text-[18px] font-semibold ${late.length ? "text-danger-ink" : "text-ink-heading"}`}>{formatGHS(sum(late))}</dd>
          </div>
          <div>
            <dt className="text-neutral-500">Not due yet</dt>
            <dd className="num font-sans text-[18px] font-semibold text-ink-heading">{formatGHS(sum(notDue))}</dd>
          </div>
          <div>
            <dt className="text-neutral-500">No due date</dt>
            <dd className="num font-sans text-[18px] font-semibold text-ink-heading">{formatGHS(sum(rows.filter((r) => r.bucket === "no_due_date")))}</dd>
          </div>
        </dl>
      </div>

      <Panel>
        <div aria-hidden className={`hidden bg-neutral-50 px-5 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-neutral-500 ${COLS}`}>
          <span>Customer</span>
          <span>For</span>
          <span>Due</span>
          <span>Status</span>
          <span className="text-right">Owed</span>
          <span className="text-right">Next step</span>
        </div>
        {rows.map((r, i) => {
          const b = BUCKET[r.bucket] ?? { text: r.bucket, cls: "bg-neutral-100 text-neutral-700" };
          return (
            <div key={r.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-[13.5px] ${COLS} ${i > 0 ? "border-t border-neutral-100" : "lg:border-t lg:border-neutral-100"}`}>
              <span className="min-w-0 basis-full truncate font-semibold text-ink lg:basis-auto">
                {r.customer ?? "No customer named"}
                <span className="block text-xs font-normal text-neutral-500 lg:hidden">
                  {[r.document ?? ORIGIN[r.origin] ?? r.origin, r.dueDate ? `due ${shortDay(r.dueDate)}` : null].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="hidden truncate text-neutral-600 lg:block">
                <span className="sr-only">For: </span>
                {r.document ? <span className="font-mono text-[12.5px]">{r.document}</span> : ORIGIN[r.origin] ?? r.origin}
              </span>
              <span className="hidden text-neutral-600 lg:block">
                <span className="sr-only">Due: </span>
                {r.dueDate ? shortDay(r.dueDate) : "None set"}
              </span>
              <span className="flex-none">
                <span className="sr-only">Status: </span>
                <span className={`whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11.5px] font-bold ${b.cls}`}>{b.text}</span>
              </span>
              <span className="num ml-auto flex-none text-right font-bold text-ink lg:ml-0 lg:block">
                <span className="sr-only">Owed: </span>
                {formatGHS(r.outstanding)}
              </span>
              <span className="w-full text-right lg:w-auto">
                {r.document ? (
                  <Link href={`/documents?q=${encodeURIComponent(r.document)}`} className="tap inline-flex min-h-[44px] items-center text-[13px] font-semibold text-teal-800 hover:underline">
                    View invoice
                  </Link>
                ) : r.origin === "sale" ? (
                  <Link href="/sales" className="tap inline-flex min-h-[44px] items-center text-[13px] font-semibold text-teal-800 hover:underline">
                    View the sale
                  </Link>
                ) : r.origin === "shop_order" ? (
                  <Link href="/orders" className="tap inline-flex min-h-[44px] items-center text-[13px] font-semibold text-teal-800 hover:underline">
                    View the order
                  </Link>
                ) : r.origin === "service_booking" ? (
                  <Link href="/bookings" className="tap inline-flex min-h-[44px] items-center text-[13px] font-semibold text-teal-800 hover:underline">
                    View the booking
                  </Link>
                ) : null}
              </span>
            </div>
          );
        })}
      </Panel>
      <p className="mt-3 text-[12.5px] text-neutral-600">
        A payment lowers what is owed once it is recorded against the invoice, sale or booking. A payment still being confirmed is not taken off.
      </p>

      {owner && rows.some((r) => r.origin === "document") && (
        <section className="mt-5 flex flex-col gap-3 rounded-panel border border-line-brand bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-sans text-[16px] font-semibold text-ink-heading">Spend less time chasing payments.</h2>
            <p className="mt-0.5 text-[13px] text-neutral-600">Choose when Ascend should remind customers about unpaid invoices. Invoice reminders are free; you approve every message before any is sent.</p>
          </div>
          <Link href="/automation" className="tap inline-flex min-h-[44px] flex-none items-center rounded-control border-[1.5px] border-line-brand bg-white px-4 text-[13.5px] font-bold text-teal-800 hover:border-teal-brand">
            Review automation
          </Link>
        </section>
      )}
    </>
  );
}

function sum(rows: OwedRow[]): number {
  return Math.round(rows.reduce((s, r) => s + r.outstanding, 0) * 100) / 100;
}
