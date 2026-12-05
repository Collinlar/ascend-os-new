// What was asked for, read from the business itself (round 6, S3). Done,
// not yet, or something Ascend cannot see and the owner confirms.

import type { CheckItem } from "@/lib/billing/setup-check";

export function SetupChecklist({ items }: { items: CheckItem[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2" aria-label="What was asked for">
      {items.map((i) => (
        <li key={i.label} className="flex items-start gap-3">
          <span
            aria-hidden
            className={`mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full ${i.done === true ? "bg-teal-700" : i.done === false ? "border-2 border-gold" : "border-2 border-neutral-300"}`}
          >
            {i.done === true && (
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
            )}
          </span>
          <span className="flex flex-col">
            <span className="text-[13.5px] font-semibold text-ink">
              {i.label}
              <span className="sr-only">{i.done === true ? ", done" : i.done === false ? ", not yet" : ", you confirm this"}</span>
            </span>
            <span className="text-[12.5px] text-neutral-600">{i.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
