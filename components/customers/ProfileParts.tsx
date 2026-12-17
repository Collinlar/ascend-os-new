"use client";

import Link from "next/link";
import { useState } from "react";
import { formatGHS } from "@/lib/money";
import type { HistoryEntry, HistoryKind } from "@/lib/customers/profile";
import { Tag } from "@/components/shell/Parts";
import { Icon, type IconName } from "@/components/shell/icons";

// The customer's activity (Customers spec v1.0, 7.2): every source in one
// timeline, each entry keeping its own status and amount meaning. An order
// value, a payment, a credit note and a refund are different things, and a
// pending order stays pending.

const FILTERS: Array<{ key: string; label: string; kinds: HistoryKind[] }> = [
  { key: "all", label: "All", kinds: ["sale", "order", "booking", "document", "payment", "message"] },
  { key: "purchases", label: "Purchases and orders", kinds: ["sale", "order"] },
  { key: "money", label: "Money", kinds: ["payment"] },
  { key: "bookings", label: "Bookings", kinds: ["booking"] },
  { key: "documents", label: "Documents", kinds: ["document"] },
  { key: "messages", label: "Messages", kinds: ["message"] },
];

const ICON: Record<HistoryKind, IconName> = {
  sale: "sell",
  order: "store",
  booking: "calendar",
  document: "file",
  payment: "money",
  message: "send",
};

const DOT: Record<HistoryEntry["tone"], string> = {
  teal: "bg-teal-50 text-teal-700",
  ok: "bg-success-tint text-success-ink",
  warn: "bg-gold-100 text-gold-700",
  bad: "bg-danger-tint text-danger-ink",
  info: "bg-info-light text-info-ink",
  mute: "bg-neutral-100 text-neutral-600",
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });

export function History({ entries, limit, allHref, title = "Activity" }: { entries: HistoryEntry[]; limit?: number; allHref?: string; title?: string }) {
  const [filter, setFilter] = useState("all");
  const kinds = FILTERS.find((f) => f.key === filter)?.kinds ?? [];
  const filtered = entries.filter((e) => kinds.includes(e.kind));
  const shown = limit ? filtered.slice(0, limit) : filtered;
  const present = limit ? [] : FILTERS.filter((f) => f.key === "all" || entries.some((e) => f.kinds.includes(e.kind)));

  return (
    <section aria-labelledby="history" className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-[18px] py-4">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <h2 id="history" className="font-sans text-base font-semibold text-ink-heading">
          {title}
        </h2>
        <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {present.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={`tap flex h-9 flex-none items-center whitespace-nowrap rounded-full border-[1.5px] px-3 text-[12.5px] font-semibold ${
                filter === f.key ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-neutral-600">Nothing recorded yet.</p>
      ) : (
        <ol className="flex flex-col">
          {shown.map((e, i) => {
            const body = (
              <>
                <span className={`flex h-8 w-8 flex-none items-center justify-center rounded-[9px] ${DOT[e.tone]}`}>
                  <Icon name={ICON[e.kind]} size={15} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-baseline justify-between gap-2">
                    <strong className="text-[13.5px] text-ink">{e.title}</strong>
                    <span className="flex-none text-xs text-neutral-600">{day(e.at)}</span>
                  </span>
                  {e.detail && <span className="text-xs text-neutral-600">{e.detail}</span>}
                  <span className="flex items-center gap-2">
                    <Tag>{e.from}</Tag>
                    {e.amount !== null && e.kind !== "payment" && <span className="num text-xs font-semibold text-ink">{formatGHS(e.amount)}</span>}
                  </span>
                </span>
              </>
            );
            return (
              <li key={e.id} className={i > 0 ? "border-t border-neutral-100" : ""}>
                {e.href ? (
                  <Link href={e.href} className="tap flex gap-3 rounded-[10px] py-2.5 hover:bg-teal-50">
                    {body}
                  </Link>
                ) : (
                  <div className="flex gap-3 py-2.5">{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {allHref && filtered.length > shown.length && (
        <Link href={allHref} className="tap flex min-h-[40px] items-center self-start text-[13px] font-bold text-teal-800">
          View all activity ({filtered.length})
        </Link>
      )}
    </section>
  );
}
