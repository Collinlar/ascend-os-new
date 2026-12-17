"use client";

// Upload a product list (Products, Catalogue & Setup spec v1.0, section 7).
// One intake for what used to be two choices, the free spreadsheet import
// and Bulk Setup. The merchant brings what they have; Ascend reads it first
// and picks the route:
//
//   A prepared file (a name and a price column we recognise, within the
//   free import's size) goes straight to the free review. No offer.
//   Anything else is counted by Ascend for free (the Bulk Setup analysis,
//   which creates nothing) and the assessment page shows what it needs,
//   what the business already has to cover it, and the free way still open.
//
// No location is asked here: a catalogue needs none, and the review asks
// for one only when the file carries stock.

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ImportProducts from "@/components/catalogue/ImportProducts";
import { MAX_BYTES, MAX_ROWS, guessColumns, parseCsv, type ImportField } from "@/lib/catalogue/import";
import { MAX_BULK_BYTES, MAX_BULK_ROWS } from "@/lib/setup/bulk";

async function sha256(data: string | ArrayBuffer): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", typeof data === "string" ? new TextEncoder().encode(data) : data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const btn = "tap inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control bg-teal-700 px-5 text-[14.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const btn2 = "tap inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control border-[1.5px] border-neutral-200 bg-white px-5 text-[14.5px] font-bold text-teal-700 hover:border-teal-brand disabled:opacity-60";
const n = (v: number) => v.toLocaleString("en-GB");

// How a found column reads in a sentence: "We found names, prices and SKUs."
const FOUND: Record<ImportField, string> = {
  name: "names",
  category: "categories",
  price: "selling prices",
  cost: "costs",
  sku: "SKUs",
  barcode: "barcodes",
  stock: "stock",
  description: "descriptions",
};

function list(words: string[]): string {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

type Read = { name: string; bytes: number; hash: string; grid: string[][] };

export default function UploadList({
  businessId,
  places,
  canStock,
  canPrepare,
  coveredLeft,
  initial = null,
}: {
  businessId: string;
  places: Array<{ id: string; name: string }>;
  canStock: boolean;
  /** Ascend's preparation (Bulk Setup) is switched on and this person may start it. */
  canPrepare: boolean;
  /** Bulk Setup capacity the business already holds. */
  coveredLeft: number;
  /** Rows of a file already counted, when the merchant chose to import it themselves. */
  initial?: { grid: string[][]; name: string } | null;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [ready, setReady] = useState<Read | null>(null);
  const [self, setSelf] = useState<{ grid: string[][]; name: string } | null>(initial);

  const maxRows = canPrepare ? MAX_BULK_ROWS : MAX_ROWS;
  const maxBytes = canPrepare ? MAX_BULK_BYTES : MAX_BYTES;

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
    setReady(null);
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
      const read: Read = { name: file.name, bytes: file.size, hash, grid };
      const cols = guessColumns(grid[0]);
      const prepared = cols.name !== undefined && cols.price !== undefined && rows <= MAX_ROWS && file.size <= MAX_BYTES;
      if (prepared || !canPrepare) {
        if (rows > MAX_ROWS) {
          setError(`That file has ${n(rows)} rows. You can import up to ${n(MAX_ROWS)} at a time yourself, so split it, or ask the owner to let Ascend prepare it.`);
          return;
        }
        setReady(read);
        return;
      }
      await assess(read);
    } catch {
      setError("We could not read that file. Choose it again.");
    } finally {
      setBusy((b) => (b === "Reading your file..." ? null : b));
    }
  }

  // The free review: the file is ready, or the merchant chose to do it themselves.
  if (self) {
    return (
      <div className="flex max-w-[860px] flex-col gap-3">
        <ImportProducts businessId={businessId} places={places} canStock={canStock} past={null} initial={self} />
      </div>
    );
  }

  if (ready) {
    const cols = guessColumns(ready.grid[0]);
    const found = (Object.keys(cols) as ImportField[]).map((f) => FOUND[f]);
    return (
      <section className="flex max-w-[720px] flex-col gap-4 rounded-[16px] border border-line-brand bg-white px-5 py-5">
        <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">{ready.name}</span>
        <h2 className="font-heading text-[22px] font-medium leading-tight text-ink-heading">Your file is ready to review.</h2>
        <p className="text-[14px] text-neutral-700">
          <strong className="num text-ink">{n(ready.grid.length - 1)}</strong> rows. We found {list(found)}. You check every row before anything is added, and importing it yourself is free.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <button type="button" className={btn} onClick={() => setSelf({ grid: ready.grid, name: ready.name })}>
            Review and import
          </button>
          <button type="button" className={btn2} onClick={() => setReady(null)}>
            Choose a different file
          </button>
        </div>
        {/* Already paid for: the merchant may still hand it over. Never a sale. */}
        {canPrepare && coveredLeft >= ready.grid.length - 1 && (
          <p className="border-t border-neutral-100 pt-3 text-[13px] text-neutral-700">
            Your package covers Ascend preparing this list for you.{" "}
            <button type="button" disabled={!!busy} onClick={() => assess(ready)} className="tap inline-flex min-h-[44px] items-center font-bold text-teal-700 hover:text-teal-800 disabled:opacity-60">
              {busy ?? "Let Ascend prepare it instead"}
            </button>
          </p>
        )}
        {error && <p role="alert" className="rounded-[12px] bg-danger-tint px-3.5 py-2.5 text-[13px] text-danger-ink">{error}</p>}
      </section>
    );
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
          <h2 className="font-heading text-[22px] font-medium leading-tight text-ink-heading">Upload your product list</h2>
          <p className="text-[14px] text-neutral-700">Choose a spreadsheet or supported POS export. We&apos;ll check it before anything is added.</p>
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
          CSV or Excel (.xlsx), up to {n(maxRows)} rows. Nothing is added until you review it.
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
