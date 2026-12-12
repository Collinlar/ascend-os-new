import { formatGHS } from "@/lib/money";
import type { MonthFlow } from "@/lib/reporting/money";

// Money movement, the last six months (Ascend Money spec v1.0, section 4).
// Free. Paired bars from one baseline, money in and money out, one axis.
// Colours checked with the dataviz validator (#00A99D and #9A6B1F: every
// check passes; the brand teal is under 3:1 on white, so the legend names
// both series and every figure is one tap away in the table).

const IN = "#00A99D";
const OUT = "#9A6B1F";

function compact(v: number): string {
  if (v >= 1000) return `GH¢${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}K`;
  return `GH¢${Math.round(v)}`;
}

export function MovementChart({ months }: { months: MonthFlow[] }) {
  const max = Math.max(...months.flatMap((m) => [m.in, m.out]), 1);
  const top = niceCeil(max);
  const H = 160;
  return (
    <figure className="m-0">
      <div className="mb-3 flex flex-wrap items-center gap-4 text-[12.5px] text-neutral-600" aria-hidden>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: IN }} /> Money in
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: OUT }} /> Money out
        </span>
      </div>
      <div className="relative">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between text-[11px] text-neutral-500">
          <span className="num">{compact(top)}</span>
        </div>
        <div className="pointer-events-none absolute inset-x-0 top-[8px] border-t border-dashed border-neutral-200" />
        <div className="flex items-end gap-2 border-b border-neutral-300 pt-4 sm:gap-4" style={{ height: H + 16 }}>
          {months.map((m) => (
            <div
              key={m.key}
              tabIndex={0}
              role="img"
              aria-label={`${m.label}: ${formatGHS(m.in)} in, ${formatGHS(m.out)} out`}
              title={`${m.label}: ${formatGHS(m.in)} in, ${formatGHS(m.out)} out`}
              className="group relative flex h-full flex-1 items-end justify-center gap-[2px] rounded-t-[6px] outline-none hover:bg-teal-50 focus-visible:ring-2 focus-visible:ring-teal"
            >
              <span aria-hidden className="w-full max-w-[22px] rounded-t-[4px]" style={{ background: IN, height: `${Math.max(m.in > 0 ? 2 : 0, (m.in / top) * H)}px` }} />
              <span aria-hidden className="w-full max-w-[22px] rounded-t-[4px]" style={{ background: OUT, height: `${Math.max(m.out > 0 ? 2 : 0, (m.out / top) * H)}px` }} />
              <span aria-hidden className="pointer-events-none absolute -top-2 left-1/2 z-10 hidden -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-control bg-[#0A0E1A] px-2.5 py-1.5 text-[11.5px] text-white shadow-float group-hover:block group-focus-visible:block">
                <strong className="block">{m.label}</strong>
                In <span className="num">{formatGHS(m.in)}</span> · Out <span className="num">{formatGHS(m.out)}</span>
              </span>
            </div>
          ))}
        </div>
        <div aria-hidden className="mt-1.5 flex gap-2 sm:gap-4">
          {months.map((m) => (
            <span key={m.key} className="flex-1 text-center text-[11.5px] text-neutral-500">
              {m.label}
            </span>
          ))}
        </div>
      </div>
      <details className="mt-3 text-[13px]">
        <summary className="tap inline-flex min-h-[44px] cursor-pointer items-center font-semibold text-teal-800">See the figures</summary>
        <table className="mt-1 w-full text-left">
          <caption className="sr-only">Recorded money in and money out by month</caption>
          <thead>
            <tr className="text-[11.5px] uppercase tracking-[0.06em] text-neutral-500">
              <th scope="col" className="py-1.5 font-semibold">Month</th>
              <th scope="col" className="py-1.5 text-right font-semibold">Money in</th>
              <th scope="col" className="py-1.5 text-right font-semibold">Money out</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.key} className="border-t border-neutral-100">
                <th scope="row" className="py-1.5 font-medium text-ink">{m.label}</th>
                <td className="num py-1.5 text-right text-ink">{formatGHS(m.in)}</td>
                <td className="num py-1.5 text-right text-ink">{formatGHS(m.out)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function niceCeil(v: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const s of [1, 2, 2.5, 5, 10]) if (s * p >= v) return s * p;
  return 10 * p;
}
