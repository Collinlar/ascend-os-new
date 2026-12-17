"use client";

import { useState, type ReactNode } from "react";

// A panel that says the one line that matters and keeps the rest folded
// away until asked for. Used for till PINs on Devices: the people live on
// Team, so here they are a summary first and a control second (spec 8, 10).

export default function Disclosure({
  id,
  title,
  summary,
  openLabel,
  closeLabel,
  children,
}: {
  id: string;
  title: string;
  summary: string;
  openLabel: string;
  closeLabel: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="rounded-[18px] border border-line-brand bg-white px-5 py-4">
      <h2 id={`${id}-title`} className="font-sans text-base font-semibold text-ink-heading">{title}</h2>
      <p className="mt-1 text-[13.5px] text-neutral-700">{summary}</p>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-body`}
        onClick={() => setOpen((v) => !v)}
        className="tap mt-1 flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-dark"
      >
        {open ? closeLabel : openLabel}
      </button>
      {open && (
        <div id={`${id}-body`} className="mt-2 border-t border-neutral-100 pt-4">
          {children}
        </div>
      )}
    </section>
  );
}
