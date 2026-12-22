import Link from "next/link";
import { EmptyState } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import NewDocument, { type NewType } from "@/components/documents/NewDocument";
import { DocumentsFrame } from "@/components/documents/DocumentsFrame";
import { checkPageAccess } from "@/lib/authority/page";
import { documentsAccess } from "@/lib/documents/access";
import { loadNewDocument } from "@/lib/documents/new";
import { olderInvoiceStart } from "@/lib/documents/older";

export const dynamic = "force-dynamic";

// New document (Documents spec v1.0, 5 and 6.1): choose the kind first, then
// the editor opens for that kind. Quotation, invoice and receipt come first;
// the other released kinds sit under "More document types", never hidden.
// A start from a sale, booking, Shop order, invoice or customer keeps its
// source in the address, so the kind can be changed without losing it.

const TYPES: NewType[] = ["quotation", "invoice", "proforma", "receipt", "purchase_order", "delivery_note", "credit_note"];
const FROM = new Set(["sale", "shop_order", "service_booking", "invoice", "copy", "old_record"]);

const FIRST: Array<{ type: NewType; title: string; detail: string; icon: "file" | "money" | "check" }> = [
  { type: "quotation", title: "Quotation", detail: "Send a price to a customer", icon: "file" },
  { type: "invoice", title: "Invoice", detail: "Request payment", icon: "money" },
  { type: "receipt", title: "Receipt", detail: "Confirm a payment received", icon: "check" },
];
const MORE: Array<{ type: NewType; title: string; detail: string }> = [
  { type: "proforma", title: "Proforma", detail: "A price before the order is confirmed. Not a tax invoice" },
  { type: "purchase_order", title: "Purchase order", detail: "Order from a supplier, priced or with prices to confirm" },
  { type: "delivery_note", title: "Delivery note", detail: "What left with the goods, made from an invoice or Shop order" },
  { type: "credit_note", title: "Credit note", detail: "Correct an invoice that went out" },
];

export default async function NewDocumentPage({
  searchParams,
}: {
  searchParams: { type?: string; from?: string; customer?: string; more?: string };
}) {
  await checkPageAccess("/documents");
  const access = await documentsAccess();
  const type = TYPES.includes(searchParams.type as NewType) ? (searchParams.type as NewType) : null;

  // ?from=sale:<id> fills the form from that sale; the page checks it is
  // one of this business's own before using it.
  const [fromKind, fromId] = (searchParams.from ?? "").split(":");
  const from = FROM.has(fromKind) && /^[0-9a-f-]{36}$/i.test(fromId ?? "") ? { kind: fromKind, id: fromId } : null;
  const customer = /^[0-9a-f-]{36}$/i.test(searchParams.customer ?? "") ? searchParams.customer! : null;
  const keep = (t: NewType) => {
    const sp = new URLSearchParams({ type: t });
    if (from) sp.set("from", `${from.kind}:${from.id}`);
    if (customer) sp.set("customer", customer);
    return `/documents/new?${sp.toString()}`;
  };

  if (!access) {
    return (
      <DocumentsFrame tab="overview" canCreate={false} canSettings={false} title="New document">
        <EmptyState title="Sign in to make a document." detail="We send a code to the WhatsApp number your business is set up with." />
      </DocumentsFrame>
    );
  }
  if (!access.canCreate) {
    return (
      <DocumentsFrame tab="overview" canCreate={false} canSettings={access.canSettings} title="New document">
        <EmptyState title="Making documents is not part of your role." detail="Ask the owner if you need to make quotations or invoices." />
      </DocumentsFrame>
    );
  }

  if (!type) {
    return (
      <DocumentsFrame tab="overview" canCreate={false} canSettings={access.canSettings} title="New document">
        <div className="flex max-w-[860px] flex-col gap-4">
          <h2 className="font-heading text-lg font-bold text-ink-heading">What are you making?</h2>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {FIRST.map((t) => (
              <Link key={t.type} href={keep(t.type)} className="tap flex min-h-[72px] items-center gap-3 rounded-panel border border-line-brand bg-white px-4 py-3 hover:border-teal-brand">
                <span aria-hidden className="flex h-10 w-10 flex-none items-center justify-center rounded-[11px] bg-teal-50 text-teal-700">
                  <Icon name={t.icon} size={19} />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="font-heading text-[16px] font-bold text-ink-heading">{t.title}</span>
                  <span className="text-[13px] text-neutral-600">{t.detail}</span>
                </span>
              </Link>
            ))}
          </div>
          <details open={searchParams.more === "1"} className="group rounded-panel border border-neutral-200 bg-white">
            <summary className="tap flex min-h-[52px] cursor-pointer list-none items-center justify-between px-4 text-[14px] font-bold text-teal-800">
              More document types
              <span className="transition-transform group-open:rotate-90">
                <Icon name="chev" size={16} />
              </span>
            </summary>
            <div className="flex flex-col">
              {MORE.map((t) => (
                <Link key={t.type} href={keep(t.type)} className="tap flex min-h-[56px] items-center gap-3 border-t border-neutral-100 px-4 py-2.5 hover:bg-teal-50">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[14px] font-semibold text-ink">{t.title}</span>
                    <span className="text-[13px] text-neutral-600">{t.detail}</span>
                  </span>
                  <Icon name="chev" size={16} />
                </Link>
              ))}
            </div>
          </details>
        </div>
      </DocumentsFrame>
    );
  }

  const [data, older] = await Promise.all([
    loadNewDocument(access.workspace.businessId).catch(() => null),
    from?.kind === "old_record" && type === "invoice" ? olderInvoiceStart(access.workspace.businessId, from.id).catch(() => null) : null,
  ]);
  if (data && older) data.starts.old_record = [older];
  return (
    <DocumentsFrame tab="overview" canCreate={false} canSettings={access.canSettings} title="New document">
      {data === null ? (
        <EmptyState title="We could not open the editor just now." detail="Nothing is lost. Refresh in a moment." />
      ) : (
        <NewDocument data={data} initialType={type} initialFrom={from} initialCustomer={customer} />
      )}
    </DocumentsFrame>
  );
}
