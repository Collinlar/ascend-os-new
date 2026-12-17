// The commercial kit (round 5, K1), from the design's "How every Ascend
// page sells": one offer card, one Balance card, one purchase tracker and
// the six entitlement chips, the same on every page that offers a paid
// service. The quote sheet is in QuoteSheet.tsx (it is interactive).

import Link from "next/link";
import type { ReactNode } from "react";

export function ghsExact(n: number): string {
  const whole = Math.round(n * 100) % 100 === 0;
  return `GHS ${n.toLocaleString("en-GB", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

// ---------------------------------------------------------------------------
// Entitlement chips: the same six states on web, Business App and mobile.
// ---------------------------------------------------------------------------
export type EntitlementState = "free" | "active" | "awaiting_approval" | "sponsored" | "running_low" | "ended";

const CHIP: Record<EntitlementState, { label: string; tone: string; meaning: string }> = {
  free: { label: "Free", tone: "bg-teal-50 text-teal-800", meaning: "Part of every business. Never charged." },
  active: { label: "Active", tone: "bg-success-tint text-success-ink", meaning: "Paid and running within its dates." },
  awaiting_approval: { label: "Awaiting approval", tone: "bg-gold-light text-gold-ink", meaning: "Paid, but nothing runs until the owner approves." },
  sponsored: { label: "Sponsored", tone: "bg-info-light text-info-ink", meaning: "Paid by a programme, for stated services and dates." },
  running_low: { label: "Running low", tone: "bg-gold-light text-gold-ink", meaning: "Under 20% left. Pauses at zero, never charges." },
  ended: { label: "Ended", tone: "bg-neutral-100 text-neutral-700", meaning: "Records, reports and settings stay." },
};

export function EntitlementChip({ state, label }: { state: EntitlementState; label?: string }) {
  const c = CHIP[state];
  return (
    <span title={c.meaning} className={`inline-flex h-[22px] flex-none items-center whitespace-nowrap rounded-full px-2.5 text-[11.5px] font-bold ${c.tone}`}>
      {label ?? c.label}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Purchase status: payment, approval and delivery are separate steps.
// ---------------------------------------------------------------------------
export interface Step {
  title: string;
  detail: string;
}

/** The steps for an offer: Quote, Paid, (Your approval), then Running or Delivered. */
export function purchaseSteps(o: {
  delivery: string;
  paid: boolean;
  paidDetail?: string;
  deliveryStatus?: string | null;
  approvedAt?: string | null;
  quoteDetail?: string;
}): { steps: Step[]; current: number } {
  const steps: Step[] = [{ title: "Quote", detail: o.quoteDetail ?? "Price held 7 days" }];
  steps.push({ title: "Paid", detail: o.paid ? (o.paidDetail ?? "Receipt sent") : "From your Balance or directly" });
  if (o.delivery === "needs_approval") {
    steps.push({ title: "Your approval", detail: o.approvedAt ? "Approved" : o.paid ? "Waiting for you" : "Review the draft" });
  }
  const last = o.delivery === "prepared" ? "Delivered" : "Running";
  const lastDetail =
    o.deliveryStatus === "delivered"
      ? "Delivered"
      : o.deliveryStatus === "running"
        ? "Running now"
        : o.deliveryStatus === "preparing"
          ? "Ascend is preparing it"
          : o.delivery === "needs_approval"
            ? "After you approve"
            : "As soon as it is paid";
  steps.push({ title: last, detail: lastDetail });
  let current = 0;
  if (o.paid) current = 1;
  if (o.deliveryStatus === "awaiting_approval") current = steps.length - 2;
  else if (o.deliveryStatus === "preparing") current = steps.length - 1;
  else if (o.deliveryStatus === "running" || o.deliveryStatus === "delivered") current = steps.length;
  else if (o.paid) current = steps.length - 1;
  return { steps, current };
}

export function PurchaseStatus({ steps, current, label = "Where this purchase is" }: { steps: Step[]; current: number; label?: string }) {
  return (
    <ol aria-label={label} className="flex flex-col gap-0 sm:flex-row sm:gap-0">
      {steps.map((s, k) => {
        const done = k < current;
        const now = k === current;
        return (
          <li key={s.title} className="relative flex flex-1 gap-3 pb-4 sm:flex-col sm:gap-2 sm:pb-0 sm:pr-3">
            <span className="relative flex flex-none items-center sm:w-full">
              <span
                aria-hidden
                className={`z-[1] flex h-6 w-6 flex-none items-center justify-center rounded-full ${done ? "bg-teal-700" : now ? "border-2 border-teal-700 bg-white" : "border-2 border-neutral-300 bg-white"}`}
              >
                {done && (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>
                )}
              </span>
              {k < steps.length - 1 && <span aria-hidden className={`ml-0 hidden h-[2px] flex-1 sm:block ${done ? "bg-teal-500" : "bg-neutral-200"}`} />}
            </span>
            <span className="flex flex-col">
              <span className={`text-[13.5px] font-bold ${k <= current ? "text-ink" : "text-neutral-500"}`}>
                {s.title}
                <span className="sr-only">{done ? ", done" : now ? ", now" : ", to come"}</span>
              </span>
              <span className="text-[12.5px] text-neutral-500">{s.detail}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------------------
// The Balance card
// ---------------------------------------------------------------------------
export interface BalanceFigures {
  available: number;
  own: number;
  sponsored: number;
  reserved: number;
  sponsorName?: string | null;
  sponsorUntil?: string | null;
}

function dayShort(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });
}

export function BalanceCard({
  b,
  topUpHref = "/billing/get/top-up",
  historyHref = "/billing/payments",
  compact = false,
  showHistory = true,
}: {
  b: BalanceFigures;
  topUpHref?: string;
  historyHref?: string;
  compact?: boolean;
  /** Off on the page that already shows the history. */
  showHistory?: boolean;
}) {
  return (
    <section aria-label="Ascend Balance" className="rounded-[20px] border border-line-brand bg-white px-[18px] py-4 sm:px-5">
      <div className="flex items-center gap-2">
        <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-teal-50 text-teal-700">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 12V8H6a2 2 0 0 1 0-4h12v4" /><path d="M4 6v12a2 2 0 0 0 2 2h14v-4" /><path d="M18 12a2 2 0 0 0 0 4h4v-4z" /></svg>
        </span>
        <span className="flex flex-col">
          <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Ascend Balance</span>
          <span className="text-[12px] text-neutral-500">For Ascend services only</span>
        </span>
      </div>
      <p className="mt-3 flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-semibold text-neutral-600">Available</span>
        <span className="num font-heading text-[26px] font-extrabold text-ink-heading">{ghsExact(b.available)}</span>
      </p>
      <dl className="mt-2 flex flex-col gap-1.5 text-[13px]">
        <div className="flex justify-between gap-3"><dt className="text-neutral-600">Your money</dt><dd className="num font-semibold text-ink">{ghsExact(b.own)}</dd></div>
        {b.sponsored > 0 && (
          <div className="flex justify-between gap-3">
            <dt className="text-neutral-600">Sponsored, Discover only{b.sponsorUntil ? `, until ${dayShort(b.sponsorUntil)}` : ""}</dt>
            <dd className="num font-semibold text-ink">{ghsExact(b.sponsored)}</dd>
          </div>
        )}
        {b.reserved > 0 && (
          <div className="flex justify-between gap-3"><dt className="text-neutral-600">Reserved for live campaigns</dt><dd className="num font-semibold text-ink">{ghsExact(b.reserved)}</dd></div>
        )}
      </dl>
      {!compact && (
        <p className="mt-3 text-[12.5px] leading-relaxed text-neutral-500">
          GHS 1 here buys GHS 1 of Ascend services. It is never your sales money, and your own money does not expire.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href={topUpHref} className="tap inline-flex min-h-[44px] items-center rounded-[11px] border border-line-brand px-4 text-[13.5px] font-bold text-teal-800 hover:border-teal-500">
          Top up my Balance
        </Link>
        {showHistory && (
          <Link href={historyHref} className="tap inline-flex min-h-[44px] items-center px-2 text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
            See Balance history
          </Link>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// The offer card: evidence from the merchant's own records, the price, a
// free alternative and dismiss. Rules decide when one may show (K3).
// ---------------------------------------------------------------------------
export function OfferCard({
  title,
  line,
  evidence,
  what,
  price,
  priceNote,
  action,
  actionSlot,
  free,
  why,
  dismiss,
}: {
  /** One benefit-led title (PRD 7.1). */
  title: string;
  /** One short explanation. */
  line: string;
  /** From the business's own records; shown under "Why this?". */
  evidence?: string;
  /** What the service does, in full; shown under "Why this?". */
  what?: string;
  price?: string;
  priceNote?: string;
  action?: { label: string; href: string };
  /** In place of a link, for an action that is a button (ask the Account Manager). */
  actionSlot?: ReactNode;
  free?: { label: string; href: string };
  why: string;
  dismiss?: ReactNode;
}) {
  return (
    <article className="flex flex-col gap-2 rounded-[20px] border border-line-brand bg-white px-[18px] pb-1.5 pt-4 sm:px-5">
      <h3 className="font-heading text-[16px] font-bold leading-snug text-ink-heading">{title}</h3>
      <p className="text-[13.5px] leading-relaxed text-neutral-700">{line}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
        {action ? (
          <Link href={action.href} className="tap inline-flex min-h-[44px] items-center rounded-[11px] bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800">
            {action.label}
          </Link>
        ) : (
          actionSlot
        )}
        {price && (
          <span className="text-[13px] text-neutral-600">
            <span className="num font-bold text-ink">{price}</span>
            {priceNote ? ` ${priceNote}` : ""}
          </span>
        )}
        {free && (
          <Link href={free.href} className="tap inline-flex min-h-[44px] items-center text-[13px] font-semibold text-teal-700 hover:text-teal-800">
            {free.label}
          </Link>
        )}
      </div>
      <div className="flex items-start justify-between gap-3 border-t border-neutral-100">
        <details className="group min-w-0 flex-1">
          <summary className="tap flex min-h-[44px] cursor-pointer list-none items-center gap-1 text-[13px] font-semibold text-neutral-600 hover:text-ink">
            Why this?
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="transition-transform group-open:rotate-90 motion-reduce:transition-none">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </summary>
          <div className="flex flex-col gap-1.5 pb-3 text-[13px] leading-relaxed text-neutral-700">
            {evidence && <p>{evidence}</p>}
            {what && <p>{what}</p>}
            <p className="text-[12.5px] text-neutral-500">From {why}</p>
          </div>
        </details>
        {dismiss}
      </div>
    </article>
  );
}
