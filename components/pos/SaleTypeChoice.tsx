"use client";

// How this sale is served, printed on its receipt (Collins, 21 Dec). In shop
// unless the cashier says otherwise; back to In shop after every sale.

import { SALE_TYPE_LABEL, type SaleType } from "@/lib/pos/sale";

const ORDER: SaleType[] = ["in_shop", "delivery", "phone_order"];

export default function SaleTypeChoice({ value, onChange }: { value: SaleType; onChange: (v: SaleType) => void }) {
  return (
    <div role="radiogroup" aria-label="Sale type" className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-[12.5px] text-neutral-600">Sale type</span>
      {ORDER.map((t) => {
        const on = value === t;
        return (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(t)}
            className={`tap flex min-h-[44px] items-center rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
              on ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700"
            }`}
          >
            {SALE_TYPE_LABEL[t]}
          </button>
        );
      })}
    </div>
  );
}
