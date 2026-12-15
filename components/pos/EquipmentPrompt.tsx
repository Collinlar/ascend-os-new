"use client";

// Asked once on a till that has not been set up for receipts and barcodes:
// the optional step of the readiness check (Devices spec v1.0, 8.2 step 5).
// Skipping is a real answer. Selling never waits on it.

import type { Till } from "@/lib/pos/useTill";

export default function EquipmentPrompt({ till, onOpen }: { till: Till; onOpen: () => void }) {
  if (!till.ready || till.equipment.settled) return null;
  return (
    <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-teal-200 bg-teal-50 px-3.5 py-1 text-[13.5px] text-teal-800">
      <span className="min-w-0 flex-1 py-2 font-semibold">Printing receipts or scanning barcodes on this till? Set it up now, it takes a minute.</span>
      <button type="button" onClick={onOpen} className="tap flex items-center rounded-control bg-teal-700 px-3.5 text-[13.5px] font-bold text-white">
        Set up printer and scanner
      </button>
      <button
        type="button"
        onClick={() => till.setEquipment({ ...till.equipment, settled: true })}
        className="tap flex items-center px-2 text-[13.5px] font-semibold text-teal-800 underline"
      >
        Not now
      </button>
    </div>
  );
}
