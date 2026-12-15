import Link from "next/link";
import type { ReactNode } from "react";
import { ModulePage } from "@/components/shell/Module";
import { primaryAction } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { MODULES } from "@/lib/nav/modules";
import type { Workspace } from "@/lib/nav/workspace";
import { moneyHref, periodQuery, type MoneyPeriod } from "@/lib/reporting/money-period";
import { MoneyPeriodPicker } from "./MoneyPeriodPicker";

// Money's frame (Ascend Money spec v1.0, section 3): four destinations, the
// one primary action, and the scope said plainly above the figures, in
// place of the old explanatory banner. The place comes from the top bar's
// place switcher, so Money never contradicts it (MO02).

export type MoneyTab = "overview" | "transactions" | "owed" | "bills";

const TABS: Array<{ key: MoneyTab; label: string; path: string; keepsPeriod: boolean }> = [
  { key: "overview", label: "Overview", path: "/money", keepsPeriod: true },
  { key: "transactions", label: "Transactions", path: "/money/transactions", keepsPeriod: true },
  { key: "owed", label: "Owed to you", path: "/money/owed", keepsPeriod: true },
  { key: "bills", label: "Bills to pay", path: "/money/bills", keepsPeriod: true },
];

/** Where the figures are from: every place, one place, or a member's places. */
export function scopeLabel(w: Workspace): string {
  if (!w.placeFilter) return w.places.length > 1 ? "All places" : w.locationName ?? "Your business";
  return w.locationName ?? "This place";
}

export function MoneyFrame({
  workspace,
  tab,
  period,
  canRecord,
  /** Show the period picker: money moving. Owed amounts are as of today. */
  periodPicker,
  today,
  keep,
  asOfLabel,
  children,
}: {
  workspace: Workspace;
  tab: MoneyTab;
  period: MoneyPeriod;
  canRecord: boolean;
  periodPicker: boolean;
  today: string;
  keep?: Record<string, string>;
  /** For amounts owed: "As of today" unless a past day is shown. */
  asOfLabel?: string;
  children: ReactNode;
}) {
  const pq = periodQuery(period);
  const tabs = TABS.map((t) => ({ label: t.label, href: moneyHref(t.path, t.keepsPeriod ? pq : {}), current: t.key === tab }));
  const limited = !workspace.canSeeAll && workspace.places.length > 1;
  return (
    <ModulePage
      identity={MODULES.money}
      tabs={tabs}
      action={
        canRecord ? (
          <Link href={moneyHref("/money/expense", { from: tab === "overview" ? null : tab })} className={primaryAction}>
            <Icon name="plus" size={17} />
            Record expense
          </Link>
        ) : undefined
      }
    >
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="inline-flex min-h-[32px] items-center gap-1.5 rounded-chip bg-white px-3 font-semibold text-ink ring-1 ring-line-brand">
            <Icon name="pin" size={15} />
            {scopeLabel(workspace)}
          </span>
          <span className="text-neutral-600">
            {limited
              ? "Showing the places you work at."
              : workspace.places.length > 1
                ? workspace.placeFilter
                  ? "Change the place at the top of the page."
                  : "Every place, and money not tied to one."
                : null}
          </span>
        </div>
        {periodPicker ? (
          <MoneyPeriodPicker path={TABS.find((t) => t.key === tab)!.path} current={period.key} from={period.from} to={period.to} today={today} keep={keep} />
        ) : (
          <span className="text-[13px] font-semibold text-neutral-600">{asOfLabel ?? "As of today"}</span>
        )}
      </div>
      {children}
    </ModulePage>
  );
}

/** Who may record an expense: owner, manager or accountant (payments.view, 0205). */
export function canRecordExpense(permissions: Set<string>): boolean {
  return permissions.has("payments.view") || permissions.has("*");
}
