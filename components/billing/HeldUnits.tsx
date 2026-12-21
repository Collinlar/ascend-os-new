// What the business holds of one kind of unit, where it is used: how many
// are left, what each came from (a package, a purchase, a free allowance),
// what is used, and until when. Nothing shows when nothing is held.

import Link from "next/link";
import { packUnit } from "@/lib/billing/packs";
import { dayWords, type UnitsHeld } from "@/lib/billing/held";

const n = (x: number) => x.toLocaleString("en-GB");

export function HeldUnits({ held, title, compact = false }: { held: UnitsHeld | null | undefined; title?: string; compact?: boolean }) {
  if (!held || held.packs.length === 0) return null;
  const [one, many] = packUnit(held.capability);
  const word = (k: number) => (k === 1 ? one : many);
  return (
    <section aria-label={title ?? `Your ${many}`} className={`flex flex-col gap-2 rounded-[16px] border border-line-brand bg-white ${compact ? "px-4 py-3" : "px-5 py-4"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="font-heading text-[16px] font-bold text-ink-heading">
          {held.left > 0 ? `${n(held.left)} ${word(held.left)} left` : `All ${n(held.units)} ${many} used`}
        </p>
        <p className="text-[13px] text-neutral-600">
          {n(held.used)} used of {n(held.units)}
        </p>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-neutral-100" aria-hidden>
        <div className="h-full rounded-full bg-teal" style={{ width: `${held.units ? Math.round((held.left / held.units) * 100) : 0}%` }} />
      </div>
      <ul className="flex flex-col gap-1">
        {held.packs.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3 text-[13.5px] text-neutral-700">
            <span className="min-w-0">
              <span className="font-semibold text-ink">{p.source === "package" ? `From your ${p.from} package` : p.from}</span>
              {`: ${n(p.left)} of ${n(p.units)} left${p.until ? `, until ${dayWords(p.until)}` : ""}`}
            </span>
            {p.packageOrderId && (
              <Link href={`/billing/package/${p.packageOrderId}`} className="tap inline-flex min-h-[44px] items-center text-[13px] font-bold text-teal-700 hover:text-teal-800">
                See the package
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
