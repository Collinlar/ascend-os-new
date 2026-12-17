"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatGHS } from "@/lib/money";
import type { Attention } from "@/lib/documents/workspace";
import { primaryAction } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { sendReminder } from "./RemindButton";

// Needs your attention (Documents spec v1.0, 4.1, item 3): overdue invoices,
// quotations accepted with no invoice, documents whose message did not go,
// purchase orders still waiting on a price, approvals, and drafts. Most
// urgent first, a few of each, and a link to the rest. "You're up to date"
// only when every one of these is empty.

const KIND: Record<string, string> = {
  quotation: "quotation",
  proforma: "proforma",
  invoice: "invoice",
  receipt: "receipt",
  purchase_order: "purchase order",
  delivery_note: "delivery note",
  credit_note: "credit note",
};

export default function NeedsAttention({ a, showAmounts, canAct }: { a: Attention; showAmounts: boolean; canAct: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [fallback, setFallback] = useState<Array<{ number: string | null; link: string }>>([]);
  const reachable = a.overdue.filter((o) => o.reachable);
  const overdueTotal = a.overdue.reduce((n, o) => n + o.outstanding, 0);

  async function remindAll() {
    setBusy(true);
    setSaid(null);
    setFallback([]);
    let sent = 0;
    let why: string | null = null;
    const own: Array<{ number: string | null; link: string }> = [];
    for (const o of reachable) {
      const r = await sendReminder(o.id);
      if (r.sent) sent += 1;
      else {
        why = why ?? r.error ?? r.why ?? null;
        if (r.ownWhatsApp) own.push({ number: o.number, link: r.ownWhatsApp });
      }
    }
    setBusy(false);
    setFallback(own);
    setSaid(
      sent === reachable.length
        ? `${sent} reminder${sent === 1 ? "" : "s"} on the way.`
        : sent > 0
          ? `${sent} sent. The rest did not go: ${why ?? "try again in a moment."}`
          : (why ?? "None of them went. Try again in a moment.")
    );
    if (sent > 0) router.refresh();
  }

  const empty =
    a.overdue.length === 0 &&
    a.accepted.length === 0 &&
    a.failedSends.length === 0 &&
    a.unpriced.length === 0 &&
    a.approvals.length === 0 &&
    a.drafts.length === 0;

  return (
    <section aria-labelledby="attention" className="flex flex-col gap-3 rounded-panel border border-line-brand bg-white px-[18px] py-4">
      <h2 id="attention" className="font-sans text-base font-semibold text-ink-heading">
        Needs your attention
      </h2>
      {empty && <p className="text-sm text-neutral-600">You&rsquo;re up to date. No documents currently need your action.</p>}

      {a.overdue.length > 0 && (
        <Group icon="alert" tone="bad" title={`${a.overdue.length} invoice${a.overdue.length === 1 ? "" : "s"} past the due date`} detail={showAmounts ? `${formatGHS(overdueTotal)} still owed` : "Still owed by the customer"}>
          {a.overdue.slice(0, 3).map((o) => (
            <Item key={o.id} href={`/documents/${o.id}`} left={o.number ?? "Invoice"} mid={o.customer ?? "Customer not recorded"} right={`${o.daysOverdue}d late`} bad />
          ))}
          {a.overdue.length > 3 && <More href="/documents/all?view=unpaid" text={`See all ${a.overdue.length}`} />}
          {canAct &&
            (reachable.length > 0 ? (
              <button type="button" onClick={remindAll} disabled={busy} className={`${primaryAction} min-h-[44px] justify-center disabled:opacity-60`}>
                <Icon name="send" size={15} />
                {busy ? "Sending the reminders..." : `Remind ${reachable.length} customer${reachable.length === 1 ? "" : "s"}`}
              </button>
            ) : (
              <p className="text-xs text-neutral-600">None of them has a WhatsApp number or email to remind.</p>
            ))}
          {said && (
            <p role="status" className="text-xs font-semibold text-gold-700">
              {said}
            </p>
          )}
          {fallback.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-neutral-600">Send them from your own WhatsApp instead:</span>
              {fallback.map((f) => (
                <a key={f.link} href={f.link} target="_blank" rel="noopener noreferrer" className="tap flex min-h-[44px] items-center text-[12.5px] font-bold text-teal-dark underline">
                  Remind about {f.number}
                </a>
              ))}
            </div>
          )}
        </Group>
      )}

      {a.accepted.length > 0 && (
        <Group icon="check" tone="teal" title={`${a.accepted.length} accepted quotation${a.accepted.length === 1 ? "" : "s"} with no invoice`} detail="Make the invoice from the quotation, so it keeps the same terms">
          {a.accepted.slice(0, 3).map((q) => (
            <Item key={q.id} href={`/documents/${q.id}`} left={q.number ?? "Quotation"} mid={q.customer ?? "Customer not recorded"} right={showAmounts && q.total !== null ? formatGHS(q.total) : "Make invoice"} />
          ))}
        </Group>
      )}

      {a.failedSends.length > 0 && (
        <Group icon="send" tone="warn" title={`${a.failedSends.length} document${a.failedSends.length === 1 ? "" : "s"} did not reach the customer`} detail={a.failedSends[0].why || "The message did not go"}>
          {a.failedSends.slice(0, 3).map((f) => (
            <Item key={f.id} href={`/documents/${f.id}`} left={f.number ?? KIND[f.type] ?? "Document"} mid={f.customer ?? "Customer not recorded"} right="Share again" />
          ))}
        </Group>
      )}

      {a.unpriced.length > 0 && (
        <Group icon="clipboard" tone="warn" title={`${a.unpriced.length} purchase order${a.unpriced.length === 1 ? "" : "s"} with prices to confirm`} detail="No cost was agreed. Add it when the supplier confirms or the goods arrive">
          {a.unpriced.slice(0, 3).map((p) => (
            <Item key={p.id} href={`/documents/${p.id}`} left={p.number ?? "Purchase order"} mid={p.supplier ?? "No supplier named"} right={`${p.lines} line${p.lines === 1 ? "" : "s"}`} />
          ))}
        </Group>
      )}

      {a.approvals.length > 0 && (
        <Group icon="clock" tone="warn" title={`${a.approvals.length} waiting for approval`} detail="Approve or decline them in Office">
          {a.approvals.slice(0, 3).map((d) => (
            <Item key={d.id} href={`/documents/${d.id}`} left={d.number ?? KIND[d.type] ?? "Document"} mid={d.customer ?? "Customer not recorded"} right="Open" />
          ))}
        </Group>
      )}

      {a.drafts.length > 0 && (
        <Group icon="file" tone="mute" title={`${a.drafts.length} draft${a.drafts.length === 1 ? "" : "s"} ready to finish`} detail="Drafts have no number until you issue them">
          {a.drafts.slice(0, 2).map((d) => (
            <Item key={d.id} href={`/documents/${d.id}`} left={`${(KIND[d.type] ?? "document").replace(/^./, (c) => c.toUpperCase())} draft`} mid={d.customer ?? "No one named yet"} right="Finish" />
          ))}
          {a.drafts.length > 2 && <More href="/documents/all?view=drafts" text={`See all ${a.drafts.length} drafts`} />}
        </Group>
      )}
    </section>
  );
}

const TONE = {
  bad: "bg-danger-tint text-danger-ink",
  warn: "bg-gold-100 text-gold-700",
  teal: "bg-teal-50 text-teal-700",
  mute: "bg-neutral-100 text-neutral-600",
};

function Group({
  icon,
  tone,
  title,
  detail,
  children,
}: {
  icon: "alert" | "check" | "send" | "clipboard" | "clock" | "file";
  tone: keyof typeof TONE;
  title: string;
  detail: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 border-t border-neutral-100 pt-3 first-of-type:border-t-0 first-of-type:pt-0">
      <div className="flex items-start gap-2.5">
        <span className={`flex h-8 w-8 flex-none items-center justify-center rounded-[9px] ${TONE[tone]}`}>
          <Icon name={icon} size={16} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[14px] font-semibold text-ink">{title}</span>
          <span className="text-xs text-neutral-600">{detail}</span>
        </span>
      </div>
      {children}
    </div>
  );
}

function Item({ href, left, mid, right, bad }: { href: string; left: string; mid: string; right: string; bad?: boolean }) {
  return (
    <Link href={href} className="tap flex min-h-[44px] items-center justify-between gap-2 rounded-[10px] bg-neutral-100 px-3 text-[13px] hover:bg-teal-50">
      <span className="min-w-0 truncate">
        <span className="mono font-semibold text-ink">{left}</span>
        <span className="text-neutral-600"> · {mid}</span>
      </span>
      <span className={`num flex-none font-semibold ${bad ? "text-danger-ink" : "text-teal-800"}`}>{right}</span>
    </Link>
  );
}

function More({ href, text }: { href: string; text: string }) {
  return (
    <Link href={href} className="tap inline-flex min-h-[44px] items-center self-start text-[13px] font-bold text-teal-700 hover:text-teal-800">
      {text}
    </Link>
  );
}
