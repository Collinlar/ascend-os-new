"use client";

// Money's one period control (Ascend Money spec v1.0, 4.1). This month by
// default, in Accra time. Changing it keeps the page and its other filters.

import { useRouter } from "next/navigation";
import { useState } from "react";

export function MoneyPeriodPicker({
  path,
  current,
  from,
  to,
  today,
  keep = {},
}: {
  path: string;
  current: string;
  from: string;
  to: string;
  today: string;
  /** Other query values to keep, such as the direction filter. */
  keep?: Record<string, string>;
}) {
  const router = useRouter();
  const [custom, setCustom] = useState(current === "custom");
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);
  const go = (period: string, extra: Record<string, string> = {}) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(keep)) if (v) u.set(k, v);
    if (period !== "this_month") u.set("period", period);
    for (const [k, v] of Object.entries(extra)) u.set(k, v);
    const s = u.toString();
    router.push(s ? `${path}?${s}` : path, { scroll: false });
  };
  const bad = custom && (!start || !end || start > end || end > today);
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="flex flex-col gap-1">
        <span className="sr-only">Money moving during</span>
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
          <option value="last_30">Last 30 days</option>
          <option value="custom">Pick dates</option>
        </select>
      </label>
      {custom && (
        <>
          <label className="flex flex-col gap-1 text-[12.5px] font-semibold text-neutral-600">
            From
            <input type="date" value={start} max={end || today} onChange={(e) => setStart(e.target.value)} className="h-11 rounded-control border border-neutral-300 bg-white px-2 text-[16px] text-ink" />
          </label>
          <label className="flex flex-col gap-1 text-[12.5px] font-semibold text-neutral-600">
            To
            <input type="date" value={end} min={start || undefined} max={today} onChange={(e) => setEnd(e.target.value)} className="h-11 rounded-control border border-neutral-300 bg-white px-2 text-[16px] text-ink" />
          </label>
          <button
            type="button"
            disabled={bad}
            onClick={() => go("custom", { from: start, to: end })}
            className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            Show these dates
          </button>
        </>
      )}
    </div>
  );
}
