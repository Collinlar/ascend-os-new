"use client";

// The one period picker on Balance & Payments (spec section 5.1). This
// month by default, in Accra time. Changing it keeps the activity filter.

import { useRouter } from "next/navigation";
import { useState } from "react";

export function PeriodPicker({ current, from, to, show }: { current: string; from: string; to: string; show: string }) {
  const router = useRouter();
  const [custom, setCustom] = useState(current === "custom");
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);
  const go = (period: string, extra: Record<string, string> = {}) => {
    const u = new URLSearchParams();
    if (period !== "this_month") u.set("period", period);
    if (show !== "all") u.set("show", show);
    for (const [k, v] of Object.entries(extra)) u.set(k, v);
    const s = u.toString();
    router.push(s ? `/billing/payments?${s}` : "/billing/payments", { scroll: false });
  };
  const bad = custom && (!start || !end || start > end);
  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      <label className="flex items-center gap-2 text-[13px] font-semibold text-neutral-600">
        <span className="sr-only">Period</span>
        <select
          value={custom ? "custom" : current}
          onChange={(e) => {
            if (e.target.value === "custom") return setCustom(true);
            setCustom(false);
            go(e.target.value);
          }}
          className="h-11 rounded-control border border-neutral-300 bg-white px-3 text-[16px] font-semibold text-ink sm:text-[14px]"
        >
          <option value="this_month">This month</option>
          <option value="last_month">Last month</option>
          <option value="this_year">This year</option>
          <option value="custom">Pick dates</option>
        </select>
      </label>
      {custom && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-[12.5px] font-semibold text-neutral-600">
            From
            <input type="date" value={start} max={end || undefined} onChange={(e) => setStart(e.target.value)} className="h-11 rounded-control border border-neutral-300 px-2 text-[16px] text-ink" />
          </label>
          <label className="flex flex-col gap-1 text-[12.5px] font-semibold text-neutral-600">
            To
            <input type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} className="h-11 rounded-control border border-neutral-300 px-2 text-[16px] text-ink" />
          </label>
          <button
            type="button"
            disabled={bad}
            onClick={() => go("custom", { from: start, to: end })}
            className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            Show these dates
          </button>
        </div>
      )}
    </div>
  );
}
