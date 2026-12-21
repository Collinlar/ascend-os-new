"use client";

// Upload a product list (Products, Catalogue & Setup spec v1.0, section 7).
// Every spreadsheet goes through Bulk Setup: Ascend counts it for free (the
// analysis creates nothing), then the assessment shows what it needs and
// what the business already has to cover it. There is no free import of a
// spreadsheet any more (Collins, 20 December 2026): bringing many products
// at once is what Bulk Setup sells. One product at a time by hand stays free.
//
// No location is asked here: a catalogue needs none, and the review asks
// for one only when the file carries stock.

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { parseCsv } from "@/lib/catalogue/import";
import { MAX_BULK_BYTES, MAX_BULK_ROWS } from "@/lib/setup/bulk";

async function sha256(data: string | ArrayBuffer): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", typeof data === "string" ? new TextEncoder().encode(data) : data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const btn = "tap inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control bg-teal-700 px-5 text-[14.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const btn2 = "tap inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control border-[1.5px] border-neutral-200 bg-white px-5 text-[14.5px] font-bold text-teal-700 hover:border-teal-brand disabled:opacity-60";
const n = (v: number) => v.toLocaleString("en-GB");

type Read = { name: string; bytes: number; hash: string; grid: string[][] };

export default function UploadList({
  businessId,
  canPrepare,
  coveredLeft = 0,
}: {
  businessId: string;
  /** Bulk Setup is switched on (its packs are priced) and this person may start it. */
  canPrepare: boolean;
  /** Products to set up already paid for (a package or a pack). */
  coveredLeft?: number;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  const maxRows = MAX_BULK_ROWS;
  const maxBytes = MAX_BULK_BYTES;

  async function assess(file: Read) {
    setBusy(`Counting ${n(file.grid.length - 1)} rows for free...`);
    setError(null);
    try {
      const res = await fetch("/api/setup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "analyse", businessId, fileName: file.name, fileBytes: file.bytes, fileHash: file.hash, headers: file.grid[0], cells: file.grid.slice(1), locationId: "" }),
        signal: AbortSignal.timeout(60000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "That did not go through. Choose the file again.");
        return;
      }
      router.push(`/products/setup/${data.id}`);
    } catch {
      setError("We could not reach Ascend just now. Check your connection and choose the file again.");
    } finally {
      setBusy(null);
    }
  }

  async function take(file: File) {
    setError(null);
    if (!canPrepare) {
      setError("Bringing a product list is part of Bulk Setup, which is not open on your business yet. Add products one at a time for now, or from photos.");
      return;
    }
    if (/\.(xls|xlsm|xlsb|numbers|ods)$/i.test(file.name)) {
      setError("We read CSV and Excel .xlsx files. Open this file, choose Save as, pick Excel Workbook (.xlsx) or CSV, and choose that file. In Google Sheets: File, Download, then .xlsx or CSV.");
      return;
    }
    if (/\.(jpe?g|png|webp|heic)$/i.test(file.name)) {
      setError("That is a photo. To turn photos into products, go back and choose Add from photos.");
      return;
    }
    if (/\.pdf$/i.test(file.name)) {
      setError("We cannot read PDF lists yet. Export the list from your supplier or POS as Excel or CSV, or ask Ascend to help from Add products.");
      return;
    }
    if (file.size > maxBytes) {
      setError(`That file is larger than ${Math.round(maxBytes / 1_000_000)} MB. Split it in two and bring each half.`);
      return;
    }
    setBusy("Reading your file...");
    try {
      let grid: string[][];
      let hash: string;
      if (/\.xlsx$/i.test(file.name)) {
        const bytes = await file.arrayBuffer();
        const x = await import("@/lib/setup/xlsx");
        try {
          grid = (await x.readXlsx(bytes)).rows;
        } catch (e) {
          setError(x.excelProblem(e));
          return;
        }
        hash = await sha256(bytes);
      } else {
        const text = await file.text();
        grid = parseCsv(text);
        hash = await sha256(text);
      }
      if (grid.length < 2) {
        setError("We could not find products in that file. The first row should name each column, with one product on each row under it.");
        return;
      }
      const rows = grid.length - 1;
      if (rows > maxRows) {
        setError(`That file has ${n(rows)} rows. We read up to ${n(maxRows)} at a time, so split it in two.`);
        return;
      }
      await assess({ name: file.name, bytes: file.size, hash, grid });
    } catch {
      setError("We could not read that file. Choose it again.");
    } finally {
      setBusy((b) => (b === "Reading your file..." ? null : b));
    }
  }

  return (
    <div className="flex max-w-[720px] flex-col gap-3">
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void take(f);
        }}
        className={`flex flex-col gap-4 rounded-[16px] border-2 border-dashed px-5 py-6 sm:px-6 ${over ? "border-teal-700 bg-teal-50" : "border-line-brand bg-white"}`}
      >
        <div className="flex flex-col gap-1.5">
          <h2 className="font-heading text-[22px] font-bold leading-tight text-ink-heading">Upload your product list</h2>
          <p className="text-[14px] text-neutral-700">
            {coveredLeft > 0
              ? `Choose a spreadsheet or supported POS export. Ascend counts it for free. Your ${coveredLeft.toLocaleString("en-GB")} products to set up are already paid for, so a list up to that size costs nothing more. You see what it uses before anything is added.`
              : "Choose a spreadsheet or supported POS export. Ascend counts it for free and shows you the price before anything is added."}
          </p>
        </div>
        <input
          ref={input}
          type="file"
          accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          aria-label="Choose your product list"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void take(f);
            e.target.value = "";
          }}
        />
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <button type="button" className={btn} disabled={!!busy} onClick={() => input.current?.click()} aria-live="polite">
            {busy ?? "Choose file"}
          </button>
          <a href="/ascend-product-template.csv" download className={btn2}>
            Download our free template
          </a>
        </div>
        <p className="text-[12.5px] text-neutral-600">
          CSV or Excel (.xlsx), up to {n(maxRows)} rows. Names, prices, barcodes and stock all come in. Nothing is added until you review it.
        </p>
      </section>
      {error && (
        <p role="alert" className="rounded-[12px] bg-danger-tint px-3.5 py-2.5 text-[13px] text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}
