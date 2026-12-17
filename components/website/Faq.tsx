"use client";

import { useState } from "react";

export default function Faq({ items }: { items: Array<[string, string]> }) {
  const [open, setOpen] = useState(0);

  return (
    <div className="border-t border-site-line">
      {items.map(([q, a], i) => {
        const on = open === i;
        return (
          <div key={q} className="border-b border-site-line">
            <h3 className="m-0 font-sans text-[17px] font-medium tracking-normal">
              <button
                type="button"
                aria-expanded={on}
                aria-controls={`faq-${i}`}
                onClick={() => setOpen(on ? -1 : i)}
                className="flex w-full items-center justify-between gap-4 py-[22px] text-left"
              >
                <span>{q}</span>
                <span aria-hidden="true" className="text-[22px] font-light text-site-muted">{on ? "−" : "+"}</span>
              </button>
            </h3>
            {on && (
              <p id={`faq-${i}`} className="m-0 animate-fadein pb-[22px] pr-10 text-[16px] leading-[1.6] text-site-muted">
                {a}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
