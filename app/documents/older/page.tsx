import Link from "next/link";
import { EmptyState, Panel, secondaryAction } from "@/components/shell/Page";
import { DocumentsFrame } from "@/components/documents/DocumentsFrame";
import OldInvoiceAnswer from "@/components/documents/OldInvoiceAnswer";
import OlderRows from "@/components/documents/OlderRows";
import { checkPageAccess } from "@/lib/authority/page";
import { documentsAccess } from "@/lib/documents/access";
import { OLDER_VIEWS, loadOlder, olderDay, olderMonth, type OlderView } from "@/lib/documents/older";
import { formatGHS } from "@/lib/money";

export const dynamic = "force-dynamic";

// Documents · Older records (0233): what the business kept on the older
// Ascend, to look up and print. It is history: none of it is counted in
// Money, reports or the Sustainability Score. The one thing it asks is
// whether an invoice left unpaid there is still owed.

const ASK = 5;

function href(view: OlderView, q: string, page = 1): string {
  const sp = new URLSearchParams();
  if (view !== "all") sp.set("view", view);
  if (q) sp.set("q", q);
  if (page > 1) sp.set("page", String(page));
  const s = sp.toString();
  return s ? `/documents/older?${s}` : "/documents/older";
}

export default async function OlderRecords({ searchParams }: { searchParams: { view?: string; q?: string; page?: string } }) {
  await checkPageAccess("/documents");
  const access = await documentsAccess();
  if (!access) {
    return (
      <DocumentsFrame tab="all" canCreate={false} canSettings={false} title="Older records">
        <EmptyState title="Sign in to see your older records." detail="We send a code to the WhatsApp number your business is set up with." />
      </DocumentsFrame>
    );
  }
  const view = OLDER_VIEWS.find((v) => v.key === searchParams.view)?.key ?? "all";
  const q = (searchParams.q ?? "").trim().slice(0, 60);
  const data = await loadOlder(access.workspace.businessId, { view, q, page: Number(searchParams.page ?? 1), canSeeFigures: access.canSeeFigures }).catch(() => null);
  const views = OLDER_VIEWS.filter((v) => v.key === "all" || v.key === view || (data?.counts[v.key] ?? 0) > 0);
  const asking = data && access.canCreate && view === "all" && !q ? data.unanswered : [];

  return (
    <DocumentsFrame
      tab="all"
      canCreate={access.canCreate}
      canSettings={access.canSettings}
      title="Older records"
      search={{ action: "/documents/older", placeholder: "Search by number, customer or phone", defaultValue: q, keep: view !== "all" ? { view } : undefined }}
    >
      {data === null ? (
        <EmptyState title="We could not load your older records just now." detail="Nothing is lost. Refresh in a moment." />
      ) : !data.any ? (
        <EmptyState title="No older records for this business." detail="Everything you have made on Ascend is under All documents." />
      ) : (
        <div className="flex flex-col gap-4">
          <p className="max-w-[720px] text-[14px] leading-relaxed text-neutral-700">
            From the older Ascend, with the numbers and dates they had there. They are kept for you to look up and print, and are not counted in Money, reports or your Sustainability Score.
          </p>

          {asking.length > 0 && (
            <section aria-labelledby="ask" className="flex flex-col gap-2">
              <h2 id="ask" className="font-heading text-lg font-bold text-ink-heading">
                {asking.length === 1 ? "Is this invoice still owed?" : `Are these ${asking.length} invoices still owed?`}
              </h2>
              <p className="max-w-[720px] text-[13.5px] text-neutral-600">
                They were unpaid when you moved. Still owed opens a new invoice for you to check and send. Nothing is sent before that.
              </p>
              <Panel>
                {asking.slice(0, ASK).map((r, i) => (
                  <div key={r.id} className={`flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center ${i > 0 ? "border-t border-neutral-100" : ""}`}>
                    <Link href={`/documents/older/${r.id}`} className="tap flex min-h-[44px] min-w-0 flex-1 flex-col justify-center">
                      <span className="flex flex-wrap items-baseline gap-x-2">
                        <strong className="num font-heading text-[17px] text-ink-heading">{formatGHS(r.total ?? 0)}</strong>
                        <span className="min-w-0 truncate text-[14px] font-semibold text-ink">{r.party ?? "No name given"}</span>
                      </span>
                      <span className="text-[13px] text-neutral-600">
                        {r.number ? `${r.number}, ` : ""}
                        {olderDay(r.on)}
                        {r.period ? `, for ${olderMonth(r.period)}` : ""}
                      </span>
                    </Link>
                    <OldInvoiceAnswer id={r.id} answered={false} label={`${r.number ?? "the invoice"} for ${r.party ?? "no name"}`} />
                  </div>
                ))}
              </Panel>
              {asking.length > ASK && (
                <Link href={href("unpaid", "")} className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                  See all {asking.length} unpaid
                </Link>
              )}
            </section>
          )}

          {data.years && data.years.length > 0 && view === "all" && !q && (
            <section aria-labelledby="years" className="flex flex-col gap-1.5">
              <h2 id="years" className="font-heading text-base font-bold text-ink-heading">
                What the older Ascend recorded
              </h2>
              {data.years.map((y) => (
                <p key={y.year} className="num text-[14px] text-neutral-700">
                  <strong className="text-ink">{y.year}:</strong> {formatGHS(y.received)} received on receipts{y.spent > 0 ? `, ${formatGHS(y.spent)} spent` : ""}
                </p>
              ))}
              {data.repeats > 0 && (
                <p className="text-[13px] text-neutral-600">
                  {data.repeats === 1 ? "1 receipt was written twice for the same payment and is counted once." : `${data.repeats} receipts were written twice for the same payment and are counted once.`}
                </p>
              )}
            </section>
          )}

          <nav aria-label="Show" className="scr -mx-4 flex gap-2 overflow-x-auto px-4 print:hidden sm:mx-0 sm:flex-wrap sm:px-0">
            {views.map((v) => (
              <Link
                key={v.key}
                href={href(v.key, q)}
                aria-current={v.key === view ? "page" : undefined}
                className={`tap flex min-h-[44px] flex-none items-center gap-2 whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
                  v.key === view ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
                }`}
              >
                {v.label}
                <span className="num text-[12px] font-bold text-neutral-600">{data.counts[v.key]}</span>
              </Link>
            ))}
          </nav>
          {q && (
            <p className="text-[13px] text-neutral-600">
              {data.matched} {data.matched === 1 ? "record matches" : "records match"} &ldquo;{q}&rdquo;.{" "}
              <Link href={href(view, "")} className="font-semibold text-teal-700 underline">
                Clear the search
              </Link>
            </p>
          )}
          {data.rows.length === 0 ? (
            view === "unpaid" && !q ? (
              <EmptyState title="Every unpaid invoice is answered." detail="The ones still owed are now under All documents." />
            ) : (
              <EmptyState title="Nothing here matches." detail="Try a different word, or show All." />
            )
          ) : (
            <OlderRows rows={data.rows} back={href(view, q, data.page)} />
          )}
          {data.pages > 1 && (
            <nav aria-label="Pages" className="flex items-center justify-between gap-3 print:hidden">
              {data.page > 1 ? <Link href={href(view, q, data.page - 1)} className={`${secondaryAction} min-h-[44px]`}>Newer</Link> : <span />}
              <span className="text-[13px] text-neutral-600">Page {data.page} of {data.pages}</span>
              {data.page < data.pages ? <Link href={href(view, q, data.page + 1)} className={`${secondaryAction} min-h-[44px]`}>Older</Link> : <span />}
            </nav>
          )}
        </div>
      )}
    </DocumentsFrame>
  );
}
