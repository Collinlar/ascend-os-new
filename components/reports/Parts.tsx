// The pieces every Reports tab is built from (Reports & Intelligence
// amendment): the period and place line, the figures, and the one Business
// Insights panel per area. Free figures say what happened; Insights say why
// and what to do next. A business without Intelligence sees one panel, one
// price and one action; a business with it sees the reports and no price.

import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/shell/icons";
import { ghs } from "@/lib/billing/load";
import { areaHref, covered, statusOf, type Access, type AreaKey, type Coverage, type ReportDef } from "@/lib/reports/advanced";
import type { Period } from "@/lib/reports/basic";
import type { ReportsSearch } from "@/lib/reports/workspace";

export const card = "flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-[18px]";

const chip = (on: boolean) =>
  `tap inline-flex min-h-[44px] flex-none items-center whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
    on ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
  }`;

export function Figure({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="flex flex-col gap-[3px] rounded-[16px] border border-line-brand bg-white px-4 py-3.5">
      <span className="text-[13px] text-neutral-600">{label}</span>
      <span className="num font-heading text-[22px] font-extrabold text-ink-heading">{value}</span>
      <span className="text-[12.5px] text-neutral-600">{sub}</span>
    </div>
  );
}

export function Row({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-t border-neutral-100 pt-2.5 first:border-t-0 first:pt-0">
      <span className="flex min-w-0 flex-col">
        <span className="text-[13.5px] text-ink">{k}</span>
        {sub && <span className="text-[12.5px] text-neutral-600">{sub}</span>}
      </span>
      <strong className="num flex-none text-[14px] font-bold text-ink">{v}</strong>
    </div>
  );
}

export function Section({ id, title, aside, children, className = "" }: { id: string; title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={`${card} ${className}`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 id={id} className="font-heading text-base font-bold text-ink-heading">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** "Business Reports": the place, the period, and the free export. */
export function PeriodBar({
  base,
  placeName,
  period,
  href,
  exportHref,
}: {
  base: string;
  placeName: string;
  period: Period;
  href: (patch: Partial<ReportsSearch>) => string;
  exportHref?: string | null;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <p className="text-[13.5px] text-neutral-700">
          <span className="font-semibold text-ink">{placeName}</span> · {period.label}
        </p>
        {exportHref && (
          <a href={exportHref} className="tap inline-flex min-h-[44px] items-center gap-2 self-start rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand lg:self-auto">
            <Icon name="download" size={16} />
            Export this period&apos;s sales
          </a>
        )}
      </div>
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Period">
        {(
          [
            ["today", "Today"],
            ["week", "This week"],
            ["month", "This month"],
            ["custom", "Choose dates"],
          ] as Array<[Period["key"], string]>
        ).map(([k, l]) => (
          <Link key={k} href={href({ period: k === "month" ? undefined : k, from: undefined, to: undefined })} aria-current={period.key === k ? "page" : undefined} className={chip(period.key === k)}>
            {l}
          </Link>
        ))}
      </div>
      {period.key === "custom" && <CustomDates base={base} period={period} />}
    </div>
  );
}

function CustomDates({ base, period }: { base: string; period: Period }) {
  const input = "min-h-[44px] rounded-[10px] border border-neutral-300 bg-white px-3 text-base text-ink focus:border-teal-700 focus:outline-none";
  return (
    <form method="get" action={base} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="period" value="custom" />
      <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
        From
        <input type="date" name="from" defaultValue={period.from} className={input} />
      </label>
      <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
        To
        <input type="date" name="to" defaultValue={period.to} className={input} />
      </label>
      <button type="submit" className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800">
        Show these dates
      </button>
      <span className="w-full text-[12.5px] text-neutral-500">Up to a year at a time.</span>
    </form>
  );
}

export function UnsentNote({ unsent, tail }: { unsent: Array<{ label: string; count: number }>; tail: string }) {
  if (unsent.length === 0) return null;
  return (
    <p role="status" className="flex items-start gap-2 rounded-[12px] bg-gold-100 px-3.5 py-2.5 text-[13px] text-gold-700">
      <Icon name="alert" size={16} />
      <span>
        {unsent.map((u) => `${u.label} has ${u.count} sale${u.count === 1 ? "" : "s"}`).join(", ")} not sent yet. {tail}
      </span>
    </p>
  );
}

const reportHref = (def: ReportDef) => `/reports/advanced/${def.key}`;

/** One Business Insights panel for an area. Only released reports are named,
 *  so nothing is advertised that cannot be made. Null when the area has none. */
export function InsightsPanel({
  area,
  defs,
  access,
  coverage,
  placeName,
}: {
  area: AreaKey;
  defs: ReportDef[];
  access: Access;
  coverage: Coverage | null;
  placeName: string;
}) {
  if (defs.length === 0) return null;
  const held = defs.every((d) => covered(d, access) === "pass");

  if (held) {
    return (
      <section aria-labelledby={`insights-${area}`} className={card}>
        <div className="flex flex-col gap-0.5">
          <span className="text-[11px] font-bold uppercase tracking-eyebrow text-teal-800">Business Insights</span>
          <h2 id={`insights-${area}`} className="font-heading text-base font-bold text-ink-heading">
            In your {access.pass?.name}
          </h2>
          <span className="text-[12.5px] text-neutral-600">{placeName}, the last 90 days. Make each as often as you need.</span>
        </div>
        <ul className="flex flex-col divide-y divide-neutral-100">
          {defs.map((def) => {
            const s = statusOf(def, coverage);
            return (
              <li key={def.key} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                <span className="flex min-w-0 flex-col">
                  <span className="font-heading text-[15px] font-semibold text-ink">{def.question}</span>
                  <span className="text-[12.5px] text-neutral-600">{s.kind === "ready" ? def.name : s.label}</span>
                </span>
                {s.kind === "ready" ? (
                  <Link href={reportHref(def)} className="tap inline-flex min-h-[44px] flex-none items-center self-start rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 sm:self-auto">
                    Open {def.name.toLowerCase()}
                  </Link>
                ) : s.kind === "needs" ? (
                  <Link href={s.href} className="tap inline-flex min-h-[44px] flex-none items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800 sm:self-auto">
                    {s.fix}
                  </Link>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
    );
  }

  const units = access.units + access.reviewUnits;
  const price = access.prices.intelligenceOnSale && access.prices.intelligence !== null ? access.prices.intelligence : null;
  return (
    <section aria-labelledby={`insights-${area}`} className="flex flex-col gap-3 rounded-[16px] border border-line-brand bg-teal-50 px-5 py-[18px]">
      <div className="flex flex-col gap-0.5">
        <span className="text-[11px] font-bold uppercase tracking-eyebrow text-teal-800">Business Insights</span>
        <h2 id={`insights-${area}`} className="font-heading text-base font-bold text-ink-heading">Understand why, and what to do next.</h2>
      </div>
      <ul className="flex flex-col gap-0.5">
        {defs.slice(0, 3).map((def) => (
          <li key={def.key}>
            <Link href={reportHref(def)} className="tap flex min-h-[44px] items-center gap-2 text-[14px] font-semibold text-ink hover:text-teal-800">
              <Icon name="chev" size={14} />
              {def.question}
            </Link>
          </li>
        ))}
      </ul>
      {units > 0 && <p className="text-[13px] text-neutral-700">You have {units} paid report{units === 1 ? "" : "s"} ready to make. Open a question above.</p>}
      {price !== null ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Link href="/billing/get/intelligence_30d?from=reports" className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800">
            Explore Intelligence
          </Link>
          <span className="text-[13px] text-neutral-700">
            <span className="num font-bold text-ink">{ghs(price)}</span> for 30 days, does not renew
          </span>
        </div>
      ) : (
        <p className="text-[13px] text-neutral-700">Open a question to see what your records can show. Your reports here stay free.</p>
      )}
    </section>
  );
}

