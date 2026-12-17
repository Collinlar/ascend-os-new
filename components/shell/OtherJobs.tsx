import Link from "next/link";
import { Icon, type IconName } from "@/components/shell/icons";
import type { ProductSetKey } from "@/lib/domains/types";

// "Do something else" (Onboarding spec v1.0, 6): the jobs this business has
// not taken on yet, under its first step, so a mixed business (a salon that
// also sells products, a shop that also invoices) finds them in its first
// days. Each goes to its sheet in the Grow room, which says what changes
// and what carries over before anything is switched on. Shown only while
// Home still shows a first step: once the business is running, nothing
// follows it home, and the Grow room stays in the menu.

const JOBS: Array<{ key: ProductSetKey; title: string; detail: string; icon: IconName }> = [
  { key: "pos", title: "Sell in person", detail: "Record sales and give receipts", icon: "device" },
  { key: "shop", title: "Sell online", detail: "Your own Shop for WhatsApp orders", icon: "store" },
  { key: "services", title: "Offer services", detail: "Let customers book your time", icon: "calendar" },
  { key: "documents", title: "Send quotes and invoices", detail: "Get paid and follow what is owed", icon: "file" },
];

// Literal classes, so Tailwind keeps them: as many columns as jobs.
const WIDE: Record<number, string> = { 1: "", 2: "", 3: "lg:grid-cols-3", 4: "lg:grid-cols-4" };

export default function OtherJobs({ held }: { held: ProductSetKey[] }) {
  const others = JOBS.filter((j) => !held.includes(j.key));
  if (others.length === 0) return null;
  return (
    <section aria-labelledby="other-jobs" className="flex flex-col gap-2.5">
      <h2 id="other-jobs" className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-600 font-sans">
        Do something else
      </h2>
      <ul className={`grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 ${WIDE[others.length]}`}>
        {others.map((j) => (
          <li key={j.key}>
            <Link
              href={`/grow#${j.key}`}
              className="tap flex min-h-[56px] items-center gap-3 rounded-card border border-line-brand bg-white px-3.5 py-3 hover:border-teal-brand"
            >
              <span aria-hidden className="flex h-9 w-9 flex-none items-center justify-center rounded-[10px] bg-teal-50 text-teal-700">
                <Icon name={j.icon} size={18} />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-[14px] font-semibold text-ink">{j.title}</span>
                <span className="text-[13px] leading-snug text-neutral-600">{j.detail}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
