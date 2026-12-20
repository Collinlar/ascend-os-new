"use client";

// Barcode labels to print (0224): A4 sheets of 24 (3 across, 8 down, 63.5 by
// 38.1 mm, the common label sheet sold in Accra's stationery shops), or one
// label at a time on a label printer. Each label: the product, its price and
// the barcode with its number. Printing is free.

import { useState } from "react";
import Link from "next/link";
import { ean13Bars } from "@/lib/catalogue/ean13";
import { formatGHS } from "@/lib/money";

type Item = { id: string; name: string; price: number; barcode: string };

function Bars({ code }: { code: string }) {
  const bars = ean13Bars(code);
  if (!bars) return <p className="num text-center text-[13px] font-semibold tracking-wide text-black">{code}</p>;
  // 95 modules plus a quiet zone of 9 each side.
  return (
    <svg viewBox="0 0 113 40" className="h-[15mm] w-full" role="img" aria-label={`Barcode ${code}`} preserveAspectRatio="none">
      {bars.map(([x, w]) => (
        <rect key={x} x={x + 9} y={0} width={w} height={40} fill="#000" />
      ))}
    </svg>
  );
}

function Label({ item }: { item: Item }) {
  return (
    <div className="flex h-[38.1mm] w-[63.5mm] flex-col justify-between overflow-hidden px-[3mm] py-[2mm] text-black [break-inside:avoid]">
      <div className="flex items-start justify-between gap-2">
        <p className="line-clamp-2 text-[10.5pt] font-semibold leading-tight">{item.name}</p>
        {item.price > 0 && <p className="num flex-none text-[10.5pt] font-bold">{formatGHS(item.price)}</p>}
      </div>
      <div>
        <Bars code={item.barcode} />
        {ean13Bars(item.barcode) && <p className="num text-center text-[9pt] leading-none tracking-[0.12em]">{item.barcode}</p>}
      </div>
    </div>
  );
}

export default function LabelSheet({ items }: { items: Item[] }) {
  const [copies, setCopies] = useState(1);
  const [roll, setRoll] = useState(false);
  const all = items.flatMap((it) => Array.from({ length: copies }, () => it));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-4 print:hidden">
        <Link href="/products/barcodes" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
          Back to Barcodes
        </Link>
        <h1 className="font-heading text-[22px] font-bold leading-tight text-ink-heading">
          {items.length === 1 ? "A label for 1 product" : `Labels for ${items.length.toLocaleString("en-GB")} products`}
        </h1>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-[12.5px] font-semibold text-neutral-700">
            Labels for each product
            <input
              value={copies}
              onChange={(e) => setCopies(Math.max(1, Math.min(100, Number(e.target.value.replace(/\D/g, "")) || 1)))}
              inputMode="numeric"
              className="num mt-1 block min-h-[44px] w-[96px] rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-[16px] text-ink focus:border-teal-700 focus:outline-none sm:text-[14px]"
            />
          </label>
          <label className="flex min-h-[44px] items-center gap-2 text-[13.5px] text-ink">
            <input type="checkbox" checked={roll} onChange={(e) => setRoll(e.target.checked)} className="h-5 w-5 accent-teal-700" />
            One label per page, for a label printer
          </label>
        </div>
        <p className="text-[12.5px] text-neutral-600">
          {roll ? "Set the printer's paper to 63.5 by 38 mm." : "A4 label sheets of 24 (3 across, 8 down). In the print window set margins to none and scale to 100%."}{" "}
          {all.length.toLocaleString("en-GB")} {all.length === 1 ? "label" : "labels"}
          {roll ? "." : `, ${Math.ceil(all.length / 24)} ${Math.ceil(all.length / 24) === 1 ? "sheet" : "sheets"}.`}
        </p>
        <button type="button" onClick={() => window.print()} className="tap min-h-[44px] self-start rounded-control bg-teal-700 px-5 text-[14px] font-bold text-white hover:bg-teal-800">
          Print the labels
        </button>
      </div>

      <style>{roll ? "@page { size: 63.5mm 38.1mm; margin: 0 }" : "@page { size: A4; margin: 0 }"}</style>
      <div className="overflow-x-auto print:overflow-visible">
        <div
          className={
            roll
              ? "flex flex-col items-start gap-2 print:gap-0 [&>*]:print:[break-after:page]"
              : "grid w-[210mm] grid-cols-[repeat(3,63.5mm)] content-start justify-center gap-x-[2.5mm] bg-white px-[7.2mm] py-[13.5mm] print:p-[13.5mm_7.2mm]"
          }
        >
          {all.map((it, i) => (
            <div key={`${it.id}-${i}`} className="border border-dashed border-neutral-200 print:border-0">
              <Label item={it} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
