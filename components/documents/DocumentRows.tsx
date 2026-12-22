import Link from "next/link";
import { formatGHS } from "@/lib/money";
import { Panel as Surface } from "@/components/shell/Page";
import { StatusPill, Tag, type Tone } from "@/components/shell/Parts";
import { commLabel } from "@/lib/documents/states";
import { TYPE_LABEL, type ListDoc } from "@/lib/documents/workspace";

// The document list (Documents spec v1.0, 4.2): number and kind, who, where
// it came from, amount, balance and state. A purchase order with no agreed
// price says so instead of showing a zero. A receipt with no customer says
// "Walk-in customer". The state is the document's own (paid, accepted,
// overdue); under it, how far it reached the other side, which is only ever
// what a message or the merchant's own share shows.

const ACCRA = "Africa/Accra";

function shortDay(iso: string): string {
  return new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short" });
}

export function docState(doc: ListDoc): { text: string; tone: Tone } {
  if (!doc.number && doc.status === "cancelled") return { text: "Cancelled", tone: "mute" };
  if (!doc.number) return { text: doc.status === "pending_approval" ? "Waiting for approval" : "Draft", tone: doc.status === "pending_approval" ? "warn" : "mute" };
  switch (doc.status) {
    case "paid":
      return { text: "Paid", tone: "ok" };
    case "credited":
      return { text: "Credited", tone: "mute" };
    case "refunded":
      return { text: "Refunded", tone: "mute" };
    case "cancelled":
      return { text: "Cancelled", tone: "mute" };
    case "expired":
      return { text: "Expired", tone: "mute" };
    case "accepted":
    case "approved":
      return { text: "Accepted", tone: "ok" };
    case "rejected":
      return { text: "Declined", tone: "mute" };
    case "pending_approval":
      return { text: "Waiting for approval", tone: "warn" };
    case "change_requested":
      return { text: "Change asked for", tone: "warn" };
  }
  if (doc.type === "invoice") {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: ACCRA });
    const owed = doc.outstanding ?? 0;
    if (owed > 0.005 && doc.dueDate && doc.dueDate < today) {
      const late = Math.round((new Date(`${today}T00:00:00Z`).getTime() - new Date(`${doc.dueDate}T00:00:00Z`).getTime()) / 864e5);
      return { text: `${late} day${late === 1 ? "" : "s"} overdue`, tone: late > 30 ? "bad" : "warn" };
    }
    if (doc.status === "partially_paid") return { text: "Part paid", tone: "info" };
    if (owed > 0.005) return { text: "Not paid yet", tone: "info" };
  }
  if (doc.type === "purchase_order" && doc.priceToConfirm) return { text: "Price to confirm", tone: "warn" };
  if (doc.type === "quotation" && doc.status === "viewed") return { text: "Opened by them", tone: "info" };
  return { text: "Issued", tone: "mute" };
}

const COLS = "lg:grid lg:grid-cols-[150px_minmax(0,1fr)_130px_110px_170px] lg:items-center lg:gap-3";

export default function DocumentRows({ docs, back }: { docs: ListDoc[]; back?: string }) {
  return (
    <Surface>
      <div aria-hidden className={`hidden bg-neutral-50 px-5 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-neutral-600 ${COLS}`}>
        <span>Document</span>
        <span>Customer or supplier</span>
        <span className="text-right">Amount</span>
        <span className="text-right">Balance</span>
        <span>State</span>
      </div>
      {docs.map((doc, i) => {
        const st = docState(doc);
        const reach = doc.number && doc.type !== "receipt" ? commLabel(doc.comm) : null;
        return (
          <Link
            key={doc.id}
            href={back ? `/documents/${doc.id}?back=${encodeURIComponent(back)}` : `/documents/${doc.id}`}
            className={`tap flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-[13.5px] hover:bg-teal-50 ${COLS} ${i > 0 ? "border-t border-neutral-100" : "lg:border-t lg:border-neutral-100"}`}
          >
            <span className="flex min-w-0 flex-col">
              <span className={`truncate font-semibold text-ink ${doc.number ? "mono text-[13px]" : ""}`}>{doc.number ?? "Draft"}</span>
              <span className="text-xs text-neutral-600">
                {TYPE_LABEL[doc.type] ?? doc.type} ·{" "}
                {doc.dueDate && doc.type === "invoice" && (doc.outstanding ?? 0) > 0.005
                  ? `due ${shortDay(doc.dueDate)}`
                  : doc.issuedAt
                    ? shortDay(doc.issuedAt)
                    : `started ${shortDay(doc.createdAt)}`}
              </span>
            </span>
            <span className="order-last flex min-w-0 basis-full flex-col items-start gap-1 lg:order-none lg:basis-auto">
              <span className={`max-w-full truncate ${doc.partyMissing ? "text-neutral-600" : "text-ink"}`}>
                <span className="sr-only">Who: </span>
                {doc.partyName}
              </span>
              <span className="max-w-full truncate">
                <span className="sr-only">Came from: </span>
                <Tag>{doc.cameFrom}</Tag>
              </span>
            </span>
            <span className="num ml-auto flex-none text-right font-bold text-ink lg:ml-0">
              <span className="sr-only">Amount: </span>
              {doc.priceToConfirm ? (
                <span className="text-[12.5px] font-semibold text-gold-700">Price to be confirmed</span>
              ) : doc.type === "delivery_note" ? (
                <span className="text-[12.5px] font-normal text-neutral-600">No prices</span>
              ) : doc.total !== null ? (
                `${doc.type === "credit_note" ? "− " : ""}${formatGHS(Math.abs(doc.total))}`
              ) : (
                "No amount"
              )}
            </span>
            <span className="num hidden text-right text-neutral-600 lg:block">
              <span className="sr-only">Balance: </span>
              {doc.outstanding === null ? "" : doc.outstanding > 0.005 ? formatGHS(doc.outstanding) : "Nothing"}
            </span>
            <span className="flex flex-none flex-col items-start gap-0.5">
              <span className="sr-only">State: </span>
              <StatusPill tone={st.tone}>{st.text}</StatusPill>
              {reach && <span className={`text-[11.5px] ${reach.tone === "warn" ? "font-semibold text-gold-700" : "text-neutral-600"}`}>{reach.text}</span>}
            </span>
          </Link>
        );
      })}
    </Surface>
  );
}
