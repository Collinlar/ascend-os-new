"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { secondaryAction } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";

// The secondary actions beside Receive stock (Inventory Experience spec,
// section 4.2): Count, Transfer, Adjust and Create purchase order, in one
// menu rather than five equal buttons.
//
// Each row is the trigger of a sheet that keeps its own state, so the menu
// never unmounts its rows: closing it only hides the panel. A sheet that
// opens is marked `visible`, so it shows even while the panel it came from
// is hidden, and the panel carries no z-index while closed, so the sheet
// layers above the page as it does anywhere else.
export default function StockActions({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={secondaryAction}
      >
        Stock actions
        <Icon name="down" size={16} />
      </button>
      <div
        role="menu"
        aria-label="Stock actions"
        aria-hidden={!open}
        // A row's own click opens its sheet first; then the menu closes.
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("[data-sheet]")) return;
          if ((e.target as HTMLElement).closest('[role="menuitem"]')) setOpen(false);
        }}
        className={`absolute left-0 top-[calc(100%+6px)] lg:left-auto lg:right-0 flex w-[240px] flex-col gap-0.5 rounded-[14px] border border-line-brand bg-white p-1.5 shadow-[0_12px_32px_-12px_rgba(0,95,87,0.28)] ${
          open ? "visible z-40" : "invisible"
        }`}
      >
        {children}
      </div>
    </div>
  );
}
