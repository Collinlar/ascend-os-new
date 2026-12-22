import Link from "next/link";
import { EmptyState, secondaryAction } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { checkPageAccess } from "@/lib/authority/page";
import { DocumentsFrame } from "@/components/documents/DocumentsFrame";
import DocumentRows from "@/components/documents/DocumentRows";
import { documentsAccess } from "@/lib/documents/access";
import { countOlder } from "@/lib/documents/older";
import { REGISTER_VIEWS, loadDocumentRegister, type RegisterData, type RegisterView } from "@/lib/documents/workspace";

export const dynamic = "force-dynamic";

// Documents · All documents (Documents spec v1.0, 4.2): every document the
// person may see, filtered and paged by the server. The views are filters
// over one register, not separate ledgers. Receipts are never hidden: they
// have their own view and are found by search like everything else. The
// filter is in the address, so coming back from a document keeps it.

function href(view: RegisterView, q: string, page = 1): string {
  const sp = new URLSearchParams();
  if (view !== "all") sp.set("view", view);
  if (q) sp.set("q", q);
  if (page > 1) sp.set("page", String(page));
  const s = sp.toString();
  return s ? `/documents/all?${s}` : "/documents/all";
}

export default async function AllDocuments({ searchParams }: { searchParams: { view?: string; q?: string; page?: string } }) {
  await checkPageAccess("/documents");
  const access = await documentsAccess();
  const view = (REGISTER_VIEWS.find((v) => v.key === searchParams.view)?.key ?? "all") as RegisterView;
  const q = (searchParams.q ?? "").trim().slice(0, 60);
  const page = Number(searchParams.page ?? 1) || 1;

  if (!access) {
    return (
      <DocumentsFrame tab="all" canCreate={false} canSettings={false}>
        <EmptyState title="Sign in to see your documents." detail="We send a code to the WhatsApp number your business is set up with." />
      </DocumentsFrame>
    );
  }
  const [data, older]: [RegisterData | null, { total: number; unanswered: number }] = await Promise.all([
    loadDocumentRegister(access.workspace.businessId, { view, q, page }).catch(() => null),
    countOlder(access.workspace.businessId).catch(() => ({ total: 0, unanswered: 0 })),
  ]);
  const here = href(view, q, page);

  return (
    <DocumentsFrame
      tab="all"
      canCreate={access.canCreate}
      canSettings={access.canSettings}
      search={{ action: "/documents/all", placeholder: "Search by number, customer or supplier", defaultValue: q, keep: view !== "all" ? { view } : undefined }}
    >
      {data === null ? (
        <EmptyState title="We could not load your documents just now." detail="Nothing is lost. Refresh in a moment." />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <nav aria-label="Show" className="scr -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
              {REGISTER_VIEWS.map((v) => {
                const on = v.key === view;
                const n = data.counts[v.key];
                return (
                  <Link
                    key={v.key}
                    href={href(v.key, q)}
                    aria-current={on ? "page" : undefined}
                    className={`tap flex min-h-[40px] flex-none items-center gap-2 whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
                      on ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
                    }`}
                  >
                    {v.label}
                    {n !== undefined && n > 0 && <span className="num text-[11.5px] font-bold text-neutral-600">{n.toLocaleString("en-GB")}</span>}
                  </Link>
                );
              })}
            </nav>
            <span className="hidden flex-1 sm:block" />
            {access.canExport && data.total > 0 && (
              <a href={`/api/documents/export?${new URLSearchParams({ view, ...(q ? { q } : {}) }).toString()}`} className={`${secondaryAction} min-h-[44px] flex-none self-start`}>
                Export these as CSV
              </a>
            )}
          </div>

          {q && (
            <p className="text-[13px] text-neutral-600">
              {data.total.toLocaleString("en-GB")} {data.total === 1 ? "document matches" : "documents match"} &ldquo;{q}&rdquo;.{" "}
              <Link href={href(view, "")} className="font-semibold text-teal-700 underline">
                Clear the search
              </Link>
            </p>
          )}

          {data.docs.length === 0 ? (
            q || view !== "all" ? (
              <EmptyState title="Nothing here matches." detail="Try a different word, or show All." />
            ) : (
              <EmptyState title="No documents yet." detail="Create your first quotation or invoice. It takes about a minute." />
            )
          ) : (
            <DocumentRows docs={data.docs} back={here} />
          )}

          {data.pages > 1 && (
            <nav aria-label="Pages" className="flex items-center justify-between gap-3 pt-1">
              {data.page > 1 ? (
                <Link href={href(view, q, data.page - 1)} className={`${secondaryAction} min-h-[44px]`}>
                  Newer
                </Link>
              ) : (
                <span />
              )}
              <span className="text-[13px] text-neutral-600">
                Page {data.page} of {data.pages.toLocaleString("en-GB")}, {data.total.toLocaleString("en-GB")} documents
              </span>
              {data.page < data.pages ? (
                <Link href={href(view, q, data.page + 1)} className={`${secondaryAction} min-h-[44px]`}>
                  Older
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
          {older.total > 0 && (
                  <Link
                    href={q ? `/documents/older?q=${encodeURIComponent(q)}` : "/documents/older"}
                    className="tap flex min-h-[52px] items-center gap-3 rounded-panel border border-neutral-200 bg-white px-4 hover:border-teal-brand"
                  >
                    <span aria-hidden className="flex h-8 w-8 flex-none items-center justify-center rounded-[9px] bg-neutral-100 text-neutral-600">
                      <Icon name="file" size={16} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col py-2">
                      <span className="text-[14px] font-semibold text-ink">
                        {q ? `Look for “${q}” in your older records` : `${older.total.toLocaleString("en-GB")} from the older Ascend`}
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
        </div>
      )}
    </DocumentsFrame>
  );
}
