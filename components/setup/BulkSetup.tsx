"use client";

// Bulk Setup in the browser (round 8, R4): the drop zone that reads a file
// and hands its cells over for the free analysis, the column mapping the
// owner can correct, and removing a job. Nothing here creates a product.

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { parseCsv } from "@/lib/catalogue/import";
import { BULK_FIELDS, BULK_LABEL, MAX_BULK_BYTES, MAX_BULK_ROWS, type BulkField, type Mapping } from "@/lib/setup/bulk";

async function sha256(data: string | ArrayBuffer): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", typeof data === "string" ? new TextEncoder().encode(data) : data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const btn = "tap inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control bg-teal-700 px-4 text-[14px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const btn2 = "tap inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[14px] font-bold text-teal-700 hover:border-teal-brand disabled:opacity-60";

export function SetupDrop({ businessId, places, canSetUp }: { businessId: string; places: Array<{ id: string; name: string }>; canSetUp: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [place, setPlace] = useState(places[0]?.id ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  async function take(file: File) {
    setError(null);
    const excel = /\.xlsx$/i.test(file.name);
    if (/\.(xls|xlsm|xlsb|numbers|ods)$/i.test(file.name)) {
      setError("Bulk Setup reads CSV and Excel .xlsx files. Open this file, choose Save as, pick Excel Workbook (.xlsx) or CSV, and drop that file here.");
      return;
    }
    if (/\.(jpe?g|png|webp|heic|pdf)$/i.test(file.name)) {
      setError("Photos and PDF catalogues come with AI Bulk Setup, which is not open yet. For photos today, use Add products from photos.");
      return;
    }
    if (file.size > MAX_BULK_BYTES) {
      setError("That file is larger than 4 MB. Split it in two, or ask Ascend to do it for you.");
      return;
    }
    setBusy("Reading your file...");
    try {
      let rows: string[][];
      let hash: string;
      if (excel) {
        const bytes = await file.arrayBuffer();
        try {
          rows = (await (await import("@/lib/setup/xlsx")).readXlsx(bytes)).rows;
        } catch (e) {
          const code = (e as { code?: string }).code;
          setError(
            code === "locked"
              ? "This Excel file is locked with a password, or it is an older .xls saved as .xlsx. Open it in Excel, remove the password, save it as .xlsx, and drop it here."
              : code === "unsupported_browser"
                ? "This browser cannot open Excel files. Update Chrome, or save the file as CSV and drop that here."
                : code === "empty"
                  ? "We could not find products in that workbook. The first row of a sheet should name each column, with one product on each row under it."
                  : "We could not open that Excel file. Save it again as Excel Workbook (.xlsx) or CSV, and drop it here.",
          );
          return;
        }
        hash = await sha256(bytes);
      } else {
        const text = await file.text();
        rows = parseCsv(text);
        hash = await sha256(text);
      }
      if (rows.length < 2) {
        setError("We could not find products in that file. The first row should name each column, with one product on each row under it.");
        return;
      }
      if (rows.length - 1 > MAX_BULK_ROWS) {
        setError(`That file has ${(rows.length - 1).toLocaleString("en-GB")} rows. Bulk Setup reads up to ${MAX_BULK_ROWS.toLocaleString("en-GB")} at a time, so split it in two.`);
        return;
      }
      setBusy(`Counting ${(rows.length - 1).toLocaleString("en-GB")} rows for free...`);
      const res = await fetch("/api/setup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "analyse", businessId, fileName: file.name, fileBytes: file.size, fileHash: hash, headers: rows[0], cells: rows.slice(1), locationId: place }),
        signal: AbortSignal.timeout(60000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "That did not go through. Choose the file again.");
        return;
      }
      router.push(`/products/setup/${data.id}`);
    } catch {
      setError("We could not reach Ascend just now. Check your connection and drop the file again.");
    } finally {
      setBusy(null);
    }
  }

  if (!canSetUp) {
    return (
      <div className="flex flex-col items-center gap-1 rounded-[20px] border-2 border-dashed border-line-brand bg-white px-6 py-7 text-center">
        <strong className="text-[15px] text-ink">Bulk Setup is for whoever manages your products</strong>
        <span className="text-[13px] text-neutral-600">Ask the owner to bring the file in.</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        id="drop"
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
        className={`flex flex-col items-center gap-2 rounded-[20px] border-2 border-dashed px-6 py-7 text-center ${over ? "border-teal-700 bg-teal-50" : "border-line-brand bg-white"}`}
      >
        <strong className="text-[15px] text-ink">Drop your POS export or spreadsheet</strong>
        <span className="text-[13px] text-neutral-600">A CSV or Excel (.xlsx) file, up to {MAX_BULK_ROWS.toLocaleString("en-GB")} rows. We count everything for free. Nothing is created until you review and approve it.</span>
        {places.length > 1 && (
          <label className="mt-1 flex flex-col items-center gap-1 text-[13px] text-neutral-700">
            <span>Which place is the stock in this file at?</span>
            <select value={place} onChange={(e) => setPlace(e.target.value)} className="min-h-[44px] rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-[16px] text-ink">
              {places.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
        )}
        <input
          ref={input}
          type="file"
          accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          aria-label="Choose your file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void take(f);
            e.target.value = "";
          }}
        />
        <button type="button" className={`${btn} mt-1`} disabled={!!busy} onClick={() => input.current?.click()}>
          {busy ?? "Choose my file"}
        </button>
      </div>
      {error && (
        <p role="alert" className="rounded-[12px] bg-danger-tint px-3.5 py-2.5 text-[13px] text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}

export function MappingEditor({ businessId, jobId, headers, mapping, open }: { businessId: string; jobId: string; headers: string[]; mapping: Mapping; open: boolean }) {
  const router = useRouter();
  const [m, setM] = useState<Mapping>(mapping);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function pick(f: BulkField, v: string) {
    const next: Mapping = { ...m };
    for (const k of BULK_FIELDS) if (v !== "" && next[k] === Number(v)) delete next[k];
    if (v === "") delete next[f];
    else next[f] = Number(v);
    setM(next);
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/setup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "remap", businessId, jobId, mapping: m }),
        signal: AbortSignal.timeout(60000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "That did not go through. Tap again.");
        return;
      }
      setEditing(false);
      router.refresh();
    } catch {
      setError("We could not reach Ascend just now. Tap again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;
  if (!editing) {
    return (
      <button type="button" className={btn2} onClick={() => setEditing(true)}>
        Change a column
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-3 rounded-[14px] bg-neutral-50 p-3.5">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {BULK_FIELDS.map((f) => (
          <label key={f} className="flex flex-col gap-1 text-[12.5px] font-semibold text-neutral-700">
            {BULK_LABEL[f]}
            <select value={m[f] ?? ""} onChange={(e) => pick(f, e.target.value)} className="min-h-[44px] rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-[16px] font-normal text-ink">
              <option value="">Not in this file</option>
              {headers.map((h, i) => (
                <option key={i} value={i}>{h || `Column ${i + 1}`}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {m.name === undefined && <p className="text-[13px] text-gold-700">Choose the column with the product name. Without it nothing can be counted.</p>}
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn} disabled={busy || m.name === undefined} onClick={save}>
          {busy ? "Counting again..." : "Count again with these columns"}
        </button>
        <button type="button" className={btn2} disabled={busy} onClick={() => { setM(mapping); setEditing(false); }}>
          Keep the columns as they were
        </button>
      </div>
    </div>
  );
}

export function RemoveJob({ businessId, jobId }: { businessId: string; jobId: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "cancel", businessId, jobId }), signal: AbortSignal.timeout(20000) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "That did not go through. Tap again.");
        return;
      }
      router.push("/products/setup");
    } catch {
      setError("We could not reach Ascend just now. Tap again in a moment.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-1">
      {sure ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-neutral-700">Remove this file? Its rows are deleted; nothing in your catalogue changes.</span>
          <button type="button" className={btn2} disabled={busy} onClick={go}>{busy ? "Removing the file..." : "Yes, remove the file"}</button>
          <button type="button" className={btn2} disabled={busy} onClick={() => setSure(false)}>Keep it</button>
        </div>
      ) : (
        <button type="button" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-semibold text-neutral-600 hover:text-danger-ink" onClick={() => setSure(true)}>
          Remove this file
        </button>
      )}
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
    </div>
  );
}
