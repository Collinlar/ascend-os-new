import Link from "next/link";
import { EmptyState } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { formatGHS } from "@/lib/money";
import { checkPageAccess } from "@/lib/authority/page";
import { OfferSlot } from "@/components/commercial/OfferSlot";
import { DocumentsFrame } from "@/components/documents/DocumentsFrame";
import DocumentRows from "@/components/documents/DocumentRows";
import NeedsAttention from "@/components/documents/NeedsAttention";
import { documentsAccess } from "@/lib/documents/access";
import { countOlder } from "@/lib/documents/older";
import { loadDocumentsOverview, type OverviewData } from "@/lib/documents/workspace";

export const dynamic = "force-dynamic";

// Documents · Overview (Ascend Documents, Commercial Transactions & Document
// Lifecycle Experience spec v1.0, 4.1): how to start, what needs the
// merchant, the invoice figures with what they count and when they are as
// of, and recent work. Till receipts are counted here, not listed: the full
// register has every one of them.

const ACCRA = "Africa/Accra";
const dayMonth = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short" });

const STARTS: Array<{ href: string; title: string; detail: string; icon: "file" | "money" | "check" | "clipboard" }> = [
  { href: "/documents/new?type=quotation", title: "Quotation", detail: "Send a price to a customer", icon: "file" },
  { href: "/documents/new?type=invoice", title: "Invoice", detail: "Request payment", icon: "money" },
  { href: "/documents/new?type=receipt", title: "Receipt", detail: "Confirm a payment received", icon: "check" },
  { href: "/documents/new?more=1", title: "Other documents", detail: "Purchase orders, proformas and more", icon: "clipboard" },
];

export default async function DocumentsOverview() {
  await checkPageAccess("/documents");
  const access = await documentsAccess();
  if (!access) {
    return (
      <DocumentsFrame tab="overview" canCreate={false} canSettings={false}>
        <EmptyState title="Sign in to see your documents." detail="We send a code to the WhatsApp number your business is set up with." />
      </DocumentsFrame>
    );
  }
  const [data, older]: [OverviewData | null, { total: number; unanswered: number }] = await Promise.all([
    loadDocumentsOverview(access.workspace.businessId).catch(() => null),
    countOlder(access.workspace.businessId).catch(() => ({ total: 0, unanswered: 0 })),
  ]);
  const f = data?.figures;
  const several = access.workspace.places.length > 1;

  return (
    <DocumentsFrame tab="overview" canCreate={access.canCreate} canSettings={access.canSettings}>
      {data === null || !f ? (
        <EmptyState title="We could not load your documents just now." detail="Nothing is lost. Refresh in a moment." />
      ) : (
        <div className="flex flex-col gap-5">
          {access.canCreate && (
            <section aria-labelledby="start">
              <h2 id="start" className="sr-only">
                Start a document
              </h2>
              {data.totalDocuments === 0 && <p className="mb-2.5 font-heading text-lg font-bold text-ink-heading">Create your first quotation or invoice.</p>}
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                {STARTS.map((s, i) => (
                  <Link
                    key={s.href}
                    href={s.href}
                    className={`tap flex min-h-[64px] items-center gap-3 rounded-panel border bg-white px-4 py-3 hover:border-teal-brand ${i < 2 ? "border-line-brand" : "border-neutral-200"}`}
                  >
                    <span aria-hidden className="flex h-9 w-9 flex-none items-center justify-center rounded-[10px] bg-teal-50 text-teal-700">
                      <Icon name={s.icon} size={18} />
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span className="font-heading text-[15px] font-bold text-ink-heading">{s.title}</span>
                      <span className="text-xs leading-snug text-neutral-600">{s.detail}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="flex min-w-0 flex-col gap-4">
              {access.canSeeFigures && (
                <section aria-labelledby="figures" className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <h2 id="figures" className="font-heading text-base font-bold text-ink-heading">
                      Invoices
                    </h2>
                    <span className="text-xs text-neutral-600">
                      Balances as of today, {dayMonth(f.asOf)}. Collected from {dayMonth(f.periodStart)}.
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
                    <Figure
                      label="Outstanding invoices"
                      value={formatGHS(f.outstanding)}
                      sub={f.openCount ? `${f.openCount} open invoice${f.openCount === 1 ? "" : "s"}` : "No invoice is waiting on payment"}
                    />
                    <Figure
                      label="Overdue invoices"
                      value={formatGHS(f.overdue)}
                      sub={f.overdueCount ? `${f.overdueCount} invoice${f.overdueCount === 1 ? "" : "s"}, oldest ${f.oldestOverdueDays} day${f.oldestOverdueDays === 1 ? "" : "s"}` : "None past the due date"}
                      bad={f.overdueCount > 0}
                    />
                    <Figure
                      label="Collected on invoices"
                      value={formatGHS(f.collectedThisMonth)}
                      sub={f.paymentsThisMonth === 0 ? "No invoice payments this month" : f.viaPayLinks > 0 ? `${f.viaPayLinks}% through pay links` : `${f.paymentsThisMonth} payment${f.paymentsThisMonth === 1 ? "" : "s"}, less refunds`}
                    />
                    <Figure
                      label="Average time to payment"
                      value={f.avgDaysToPay === null ? "Not yet" : `${f.avgDaysToPay} day${f.avgDaysToPay === 1 ? "" : "s"}`}
                      sub={f.avgDaysToPay === null ? "Not enough paid invoices to calculate this yet." : `${f.paidInvoices90} invoice${f.paidInvoices90 === 1 ? "" : "s"} paid in full, last 90 days`}
                    />
                  </div>
                  <p className="text-xs leading-relaxed text-neutral-600">
                    Invoices only. Money also counts sales on credit, Shop orders and bookings that have no invoice, so its total owed can be higher.
                  </p>
                </section>
              )}

              <section aria-labelledby="recent" className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 id="recent" className="font-heading text-base font-bold text-ink-heading">
                    Recent documents
                  </h2>
                  <Link href="/documents/all" className="tap inline-flex min-h-[44px] items-center text-[13px] font-bold text-teal-700 hover:text-teal-800">
                    All documents
                  </Link>
                </div>
                {data.recent.length === 0 ? (
                  <EmptyState title="No quotations or invoices yet." detail="Your first one takes about a minute, with your own wording and prices." />
                ) : (
                  <DocumentRows docs={data.recent} />
                )}
                {data.receipts.total > 0 && (
                  <Link
                    href="/documents/all?view=receipts"
                    className="tap flex min-h-[52px] items-center gap-3 rounded-panel border border-neutral-200 bg-white px-4 hover:border-teal-brand"
                  >
                    <span aria-hidden className="flex h-8 w-8 flex-none items-center justify-center rounded-[9px] bg-neutral-100 text-neutral-600">
                      <Icon name="sell" size={16} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[14px] font-semibold text-ink">
                        {data.receipts.total.toLocaleString("en-GB")} receipt{data.receipts.total === 1 ? "" : "s"}
                      </span>
                      <span className="text-xs text-neutral-600">
                        {data.receipts.last30.toLocaleString("en-GB")} in the last 30 days, most made by the till. Search them by number or customer.
                      </span>
                    </span>
                    <Icon name="chev" size={16} />
                  </Link>
                )}
                {older.total > 0 && (
                  <Link
                    href="/documents/older"
                    className="tap flex min-h-[52px] items-center gap-3 rounded-panel border border-neutral-200 bg-white px-4 hover:border-teal-brand"
                  >
                    <span aria-hidden className="flex h-8 w-8 flex-none items-center justify-center rounded-[9px] bg-neutral-100 text-neutral-600">
                      <Icon name="file" size={16} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col py-2">
                      <span className="text-[14px] font-semibold text-ink">
                        {older.total.toLocaleString("en-GB")} from the older Ascend
                      </span>
                      <span className="text-xs text-neutral-600">
                        {older.unanswered > 0
                          ? `${older.unanswered} unpaid ${older.unanswered === 1 ? "invoice needs" : "invoices need"} your answer. The rest are kept to look up and print.`
                          : "Your earlier invoices, receipts and orders, kept to look up and print."}
                      </span>
                    </span>
                    <Icon name="chev" size={16} />
                  </Link>
                )}
              </section>
            </div>

            <div className="flex flex-col gap-4">
              <NeedsAttention a={data.attention} showAmounts={access.canSeeFigures} canAct={access.canCreate} />
              {several && (
                <p className="rounded-panel bg-white px-4 py-3 text-xs leading-relaxed text-neutral-600 ring-1 ring-line-brand">
                  Documents belong to the whole business. Choosing a place at the top does not filter them, and a document is never given a place just because it was open while that place was chosen.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
      {/* At most one offer, after the work, never before it (spec 4.1 and 13.2). */}
      <OfferSlot surface="documents" className="mt-4" />
    </DocumentsFrame>
  );
}

function Figure({ label, value, sub, bad }: { label: string; value: string; sub: string; bad?: boolean }) {
  return (
    <div className="flex flex-col gap-1 rounded-panel border border-line-brand bg-white px-4 py-3.5">
      <span className="text-[13px] text-neutral-600">{label}</span>
      <span className={`num font-heading text-[22px] font-extrabold ${bad ? "text-danger-ink" : "text-ink-heading"}`}>{value}</span>
      <span className={`text-xs leading-snug ${bad ? "text-danger-ink" : "text-neutral-600"}`}>{sub}</span>
    </div>
  );
}
