import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { PrintReceipt } from "@/components/billing/BillingActions";
import { DocumentsFrame } from "@/components/documents/DocumentsFrame";
import OldInvoiceAnswer from "@/components/documents/OldInvoiceAnswer";
import OlderRows from "@/components/documents/OlderRows";
import { EmptyState, secondaryAction } from "@/components/shell/Page";
import { StatusPill } from "@/components/shell/Parts";
import { Icon } from "@/components/shell/icons";
import { checkPageAccess } from "@/lib/authority/page";
import { documentsAccess } from "@/lib/documents/access";
import { OLDER_KIND, loadOlderRecord, needsAnswer, olderDay, olderMonth, olderState } from "@/lib/documents/older";
import { formatGHS } from "@/lib/money";

export const dynamic = "force-dynamic";

// One record from the older Ascend (0233), as it was. Read only, printable,
// with the rest of the same sale beside it: the order, its invoice, its
// receipt.

const METHOD: Record<string, string> = { cash: "Cash", momo: "Mobile money", bank: "Bank transfer", card: "Card" };
const words = (v: unknown) => { const s = String(v).replace(/_/g, " "); return s.charAt(0).toUpperCase() + s.slice(1); };
const localPhone = (p: string) => (p.startsWith("+233") && p.length === 13 ? `0${p.slice(4, 6)} ${p.slice(6, 9)} ${p.slice(9)}` : p);

export default async function OlderRecordPage({ params, searchParams }: { params: { id: string }; searchParams: { back?: string } }) {
  await checkPageAccess("/documents");
  const access = await documentsAccess();
  if (!access) {
    return (
      <DocumentsFrame tab="all" canCreate={false} canSettings={false} title="Older record">
        <EmptyState title="Sign in to see this record." detail="We send a code to the WhatsApp number your business is set up with." />
      </DocumentsFrame>
    );
  }
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) notFound();
  const r = await loadOlderRecord(access.workspace.businessId, params.id, access.canSeeFigures);
  if (!r) notFound();
  // Only back into this list or a customer, never to an address from outside.
  const back = /^\/(documents\/older(\?|$)|customers\/)/.test(searchParams.back ?? "") ? searchParams.back! : "/documents/older";
  const st = olderState(r);
  const d = r.details;
  const facts: Array<[string, string]> = [];
  const fact = (k: string, v: unknown, show: (v: unknown) => string = String) => { if (v !== undefined && v !== null && v !== "") facts.push([k, show(v)]); };
  const cash = (v: unknown) => formatGHS(Number(v));
  fact("For", d.period, (v) => olderMonth(String(v)));
  fact("Due", d.due, (v) => olderDay(String(v)));
  fact("Valid until", d.valid_until, (v) => olderDay(String(v)));
  fact("Paid by", d.method, (v) => METHOD[String(v)] ?? words(v));
  fact("Payment reference", d.reference);
  fact("Payment", d.payment, words);
  fact("Time", d.time);
  fact("Deposit", d.deposit, cash);
  fact("Delivery", d.delivery, words);
  fact("Address", d.address);
  fact("Category", d.category);
  fact("Paid from", d.paid_from, words);
  fact("Note", d.note);
  const priced = r.lines.some((l) => l.price !== null);

  return (
    <DocumentsFrame tab="all" canCreate={false} canSettings={access.canSettings} title={r.number ?? `${OLDER_KIND[r.kind]}, ${olderDay(r.on)}`}>
      <div className="flex max-w-[860px] flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
          <Link href={back} className="tap flex min-h-[44px] items-center gap-1.5 text-[13.5px] font-bold text-teal-800">
            <Icon name="back" size={15} />
            {back.startsWith("/customers") ? "Back to the customer" : "Back to older records"}
          </Link>
          <PrintReceipt />
        </div>

        {needsAnswer(r) && access.canCreate && (
          <Card>
            <h2 className="font-heading text-lg font-bold text-ink-heading">Is this invoice still owed?</h2>
            <p className="text-[14px] text-neutral-700">Still owed opens a new invoice, already filled in, for you to check and send. It counts from the day you send it.</p>
            <OldInvoiceAnswer id={r.id} answered={false} label={r.number ?? "this invoice"} />
          </Card>
        )}
        {r.answer && (
          <Card>
            <p className="text-[14px] text-ink">
              {r.answer === "not_owed"
                ? `Marked not owed${r.answeredAt ? ` on ${olderDay(r.answeredAt)}` : ""}.`
                : r.document?.number
                  ? `Billed again as ${r.document.number}${r.document.status === "cancelled" ? ", which was cancelled" : ""}.`
                  : "A new invoice is started for this one. It has not been sent."}
            </p>
            <div className="flex flex-wrap items-start gap-2 print:hidden">
              {r.document && (
                <Link href={`/documents/${r.document.id}`} className={`${secondaryAction} min-h-[44px]`}>
                  {r.document.number ? `Open ${r.document.number}` : "Open the draft"}
                </Link>
              )}
              {access.canCreate && (!r.document || !r.document.number || r.document.status === "cancelled") && (
                <OldInvoiceAnswer id={r.id} answered hasDraft={Boolean(r.document && !r.document.number && r.document.status !== "cancelled")} label={r.number ?? "this invoice"} />
              )}
            </div>
          </Card>
        )}

        <article className="flex flex-col gap-5 rounded-[18px] border border-line-brand bg-white px-5 py-5 sm:px-7">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[13px] font-semibold text-teal-800">From the older Ascend</span>
              <strong className="font-heading text-[20px] text-ink-heading">{access.workspace.businessName}</strong>
              <span className="text-[14px] text-neutral-700">
                {OLDER_KIND[r.kind]}
                {r.number ? <span className="mono"> {r.number}</span> : null}, {olderDay(r.on)}
              </span>
            </span>
            <StatusPill tone={st.tone}>{st.text}</StatusPill>
          </header>
          {r.repeat && <p className="text-[14px] text-neutral-700">This is a second receipt for a payment that already has one, so it is left out of the yearly total.</p>}

          {r.kind !== "expense" && (
            <div className="flex flex-col gap-0.5 text-[14px] text-ink">
              <strong>{r.customerId ? <Link href={`/customers/${r.customerId}`} className="text-teal-700 underline print:no-underline">{r.party ?? "No name given"}</Link> : r.party ?? "No name given"}</strong>
              {r.phone && <span>{localPhone(r.phone)}</span>}
              {r.email && <span className="break-words">{r.email}</span>}
            </div>
          )}

          {r.lines.length > 0 && (
            <table className="w-full text-[14px] text-ink">
              <thead>
                <tr className="border-b border-neutral-200 text-left text-[13px] text-neutral-600">
                  <th scope="col" className="py-2 pr-3 font-semibold">Item</th>
                  <th scope="col" className="py-2 pr-3 text-right font-semibold">Qty</th>
                  {priced && <th scope="col" className="py-2 text-right font-semibold">Amount</th>}
                </tr>
              </thead>
              <tbody>
                {r.lines.map((l, i) => (
                  <tr key={i} className="border-b border-neutral-100 align-top">
                    <td className="break-words py-2.5 pr-3">
                      {l.description}
                      {l.price !== null && l.quantity !== 1 && <span className="num block text-[13px] text-neutral-600">{formatGHS(l.price)} each</span>}
                    </td>
                    <td className="num py-2.5 pr-3 text-right">{l.quantity}</td>
                    {priced && <td className="num whitespace-nowrap py-2.5 text-right">{l.price === null ? "" : formatGHS(l.price * l.quantity)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {r.total !== null && (
            <div className="flex flex-col gap-1 self-end text-right text-[14px] text-neutral-700">
              {d.delivery_fee !== undefined && <span className="num">Delivery {cash(d.delivery_fee)}</span>}
              {d.discount !== undefined && <span className="num">Discount {cash(d.discount)}</span>}
              <span className="num font-heading text-[20px] font-extrabold text-ink-heading">{formatGHS(r.total)}</span>
            </div>
          )}

          {facts.length > 0 && (
            <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-[14px] sm:grid-cols-2">
              {facts.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt className="flex-none text-neutral-600">{k}</dt>
                  <dd className="min-w-0 break-words text-right font-semibold text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          {r.photoUrl && (
            <a href={r.photoUrl} target="_blank" rel="noopener noreferrer" className={`${secondaryAction} min-h-[44px] self-start print:hidden`}>
              Open the proof of payment
            </a>
          )}
        </article>

        {r.related.length > 0 && (
          <section aria-labelledby="same" className="flex flex-col gap-2 print:hidden">
            <h2 id="same" className="font-heading text-base font-bold text-ink-heading">
              Part of the same sale
            </h2>
            <OlderRows rows={r.related} back={back} showParty={false} />
          </section>
        )}
      </div>
    </DocumentsFrame>
  );
}

function Card({ children }: { children: ReactNode }) {
  return <section className="flex flex-col gap-3 rounded-[18px] border border-teal-100 bg-teal-50 px-5 py-4">{children}</section>;
}
