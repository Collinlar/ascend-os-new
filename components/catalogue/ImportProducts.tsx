"use client";

// Import products from a spreadsheet (round 6, S4). Choose a CSV, match its
// columns, see the check (new, already here, problems), then bring the new
// ones in. Nothing is saved before the check, and a file that changes after
// its check has to be checked again. Free.

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FIELD_LABEL,
  IMPORT_FIELDS,
  MAX_BYTES,
  MAX_ROWS,
  guessColumns,
  mapRows,
  parseCsv,
  type CheckedRow,
  type ImportField,
} from "@/lib/catalogue/import";

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    const r = await fetch("/api/catalogue/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: controller.signal });
    clearTimeout(timer);
    return { ok: r.ok, data: await r.json().catch(() => ({})) };
  } catch {
    return { ok: false, data: { error: "We could not reach Ascend just now. Check your connection and tap again." } };
  }
}

const field = "min-h-[44px] w-full rounded-[12px] border border-neutral-300 bg-white px-3 text-[16px] text-ink focus:border-teal-700 focus:outline-none";
const primary = "tap inline-flex min-h-[48px] w-full items-center justify-center rounded-[12px] bg-teal-700 px-4 text-[14.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";

export interface PastImport {
  id: string;
  reference: string;
  fileName: string | null;
  createdAt: string;
  created: number;
  skipped: number;
  status: string;
}

export default function ImportProducts({
  businessId,
  places,
  canStock,
  past,
  initial = null,
}: {
  businessId: string;
  places: Array<{ id: string; name: string }>;
  canStock: boolean;
  past: PastImport[] | null;
  /** A file already read on Upload a product list, or a counted file's
   *  rows: the column match starts straight away, no second choosing. */
  initial?: { grid: string[][]; name: string } | null;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState(initial?.name ?? "");
  const [grid, setGrid] = useState<string[][] | null>(initial?.grid ?? null);
  const [columns, setColumns] = useState<Partial<Record<ImportField, number>>>(() => (initial ? guessColumns(initial.grid[0] ?? []) : {}));
  const [check, setCheck] = useState<{ hash: string; counts: { new: number; update: number; skip: number; problem: number }; rows: CheckedRow[] } | null>(null);
  const [place, setPlace] = useState(places[0]?.id ?? "");
  const [busy, setBusy] = useState<"check" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [apply, setApply] = useState(true);
  const [saved, setSaved] = useState<{ reference: string | null; created: number; skipped: number; existing: boolean; updated: number; priceLeft: number; failed: number } | null>(null);

  const headers = grid?.[0] ?? [];
  const rows = useMemo(() => (grid ? mapRows(grid, columns) : []), [grid, columns]);
  const withStock = check ? check.rows.some((r) => r.verdict === "new" && r.stock !== null && r.stock > 0) : false;

  function take(g: string[][], name: string) {
    if (g.length < 2) return setError("We found no products under the header row. The first row should name the columns.");
    if (g.length - 1 > MAX_ROWS) return setError(`That file has ${(g.length - 1).toLocaleString("en-GB")} rows. Split it into files of up to ${MAX_ROWS.toLocaleString("en-GB")}.`);
    setFileName(name);
    setGrid(g);
    setColumns(guessColumns(g[0]));
  }

  async function choose(file: File) {
    setError(null);
    setCheck(null);
    setSaved(null);
    if (/\.(xls|xlsm|xlsb|numbers|ods)$/i.test(file.name)) {
      setGrid(null);
      return setError("We read CSV and Excel .xlsx files. Open this file, choose Save as, pick Excel Workbook (.xlsx) or CSV, and choose that file. In Google Sheets: File, Download, then .xlsx or CSV.");
    }
    if (file.size > MAX_BYTES) return setError("That file is over 1 MB. Split it into smaller files of up to 2,000 products.");
    if (/\.xlsx$/i.test(file.name)) {
      setGrid(null);
      const x = await import("@/lib/setup/xlsx");
      try {
        return take((await x.readXlsx(await file.arrayBuffer())).rows, file.name);
      } catch (e) {
        return setError(x.excelProblem(e));
      }
    }
    const reader = new FileReader();
    reader.onload = () => take(parseCsv(String(reader.result ?? "")), file.name);
    reader.onerror = () => setError("We could not read that file. Choose it again.");
    reader.readAsText(file);
  }

  async function runCheck() {
    if (columns.name === undefined) return setError("Choose which column has the product names.");
    setBusy("check");
    setError(null);
    const r = await post({ action: "check", businessId, fileName, rows });
    setBusy(null);
    if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. Tap again.");
    setCheck(r.data as typeof check);
  }

  async function save() {
    if (!check) return;
    if (withStock && !place) return setError("Choose the place this stock is at.");
    setBusy("save");
    setError(null);
    const r = await post({ action: "save", businessId, fileName, rows, hash: check.hash, locationId: withStock ? place : "", applyUpdates: apply });
    setBusy(null);
    if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. Tap again.");
    setSaved({
      reference: (r.data.reference as string | null) ?? null,
      created: Number(r.data.created_count ?? 0),
      skipped: Number(r.data.skipped_count ?? 0),
      existing: r.data.existing === true,
      updated: Number(r.data.updated_count ?? 0),
      priceLeft: Number(r.data.price_left ?? 0),
      failed: Array.isArray(r.data.failed_rows) ? r.data.failed_rows.length : 0,
    });
    setGrid(null);
    setCheck(null);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      {saved && (
        <section className="rounded-[20px] border border-success-ink/30 bg-success-tint px-[18px] py-4">
          <h2 className="font-heading text-[17px] font-bold text-success-ink">
            {saved.existing
              ? "This file was already brought in"
              : [
                  saved.created > 0 ? `${saved.created.toLocaleString("en-GB")} product${saved.created === 1 ? "" : "s"} brought in` : null,
                  saved.updated > 0 ? `${saved.updated.toLocaleString("en-GB")} updated` : null,
                ]
                  .filter(Boolean)
                  .join(", ")}
          </h2>
          <p className="mt-1 text-[13.5px] text-ink">
            {saved.reference ? `Import ${saved.reference}. ` : ""}
            {saved.skipped > 0 ? `${saved.skipped} became duplicates since the check and were left out. ` : ""}
            {saved.priceLeft > 0 ? `${saved.priceLeft} price change${saved.priceLeft === 1 ? " waits" : "s wait"} for the owner, who can change prices. ` : ""}
            {saved.failed > 0 ? `${saved.failed} change${saved.failed === 1 ? "" : "s"} did not go through. Check those products. ` : ""}
            {saved.created > 0 ? "New products are on your till now. Choose which show in your Shop from Products." : "Each change is in the product's history."}
          </p>
          <Link href="/products" className="tap mt-2 inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700">
            See my products
          </Link>
        </section>
      )}

      <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-4 sm:px-5">
        <h2 className="font-heading text-base font-bold text-ink-heading">1. Choose your file</h2>
        <p className="mt-1 text-[13.5px] text-neutral-700">
          A CSV or Excel (.xlsx) file with a header row. Up to {MAX_ROWS.toLocaleString("en-GB")} products in one file.
        </p>
        <input
          ref={input}
          type="file"
          accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) choose(f);
            e.target.value = "";
          }}
        />
        <button type="button" onClick={() => input.current?.click()} className="tap mt-3 inline-flex min-h-[48px] w-full items-center justify-center rounded-[12px] border-2 border-dashed border-teal-700 bg-teal-50 px-4 text-[14.5px] font-bold text-teal-800">
          {grid ? `Change file (${fileName})` : "Choose my spreadsheet"}
        </button>
      </section>

      {grid && (
        <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-4 sm:px-5">
          <h2 className="font-heading text-base font-bold text-ink-heading">2. Match your columns</h2>
          <p className="mt-1 text-[13.5px] text-neutral-700">
            We guessed from your header row. Change any that are wrong. {(grid.length - 1).toLocaleString("en-GB")} rows found.
          </p>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {IMPORT_FIELDS.map((f) => (
              <label key={f} className="flex flex-col gap-1">
                <span className="text-[13.5px] font-bold text-ink">
                  {FIELD_LABEL[f]}
                  {f === "name" && <span className="text-danger-ink"> (needed)</span>}
                </span>
                <select
                  value={columns[f] === undefined ? "" : String(columns[f])}
                  onChange={(e) => {
                    setCheck(null);
                    setColumns({ ...columns, [f]: e.target.value === "" ? undefined : Number(e.target.value) });
                  }}
                  className={field}
                >
                  <option value="">Not in my file</option>
                  {headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h.trim() || `Column ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {rows[0] && (
            <p className="mt-3 rounded-[12px] bg-neutral-50 px-3 py-2 text-[13px] text-ink">
              First row: <strong>{rows[0].name || "no name"}</strong>
              {rows[0].price ? `, price ${rows[0].price}` : ", no price"}
              {rows[0].stock ? `, stock ${rows[0].stock}` : ", no stock"}
            </p>
          )}
          <div className="mt-4">
            <button type="button" disabled={busy !== null} onClick={runCheck} className={primary}>
              {busy === "check" ? "Checking every row against your catalogue" : "Check my file"}
            </button>
            <p className="mt-2 text-[12.5px] text-neutral-600">Nothing is saved yet.</p>
          </div>
        </section>
      )}

      {check && (
        <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-4 sm:px-5">
          <h2 className="font-heading text-base font-bold text-ink-heading">3. What we found</h2>
          <dl className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
            <div className="rounded-[14px] bg-teal-50 px-2 py-3">
              <dt className="text-[12px] font-bold text-teal-800">New</dt>
              <dd className="num font-heading text-[24px] font-extrabold text-ink-heading">{check.counts.new.toLocaleString("en-GB")}</dd>
            </div>
            <div className="rounded-[14px] bg-info-light px-2 py-3">
              <dt className="text-[12px] font-bold text-info-ink">Changes</dt>
              <dd className="num font-heading text-[24px] font-extrabold text-ink-heading">{(check.counts.update ?? 0).toLocaleString("en-GB")}</dd>
            </div>
            <div className="rounded-[14px] bg-neutral-100 px-2 py-3">
              <dt className="text-[12px] font-bold text-neutral-700">Already here</dt>
              <dd className="num font-heading text-[24px] font-extrabold text-ink-heading">{check.counts.skip.toLocaleString("en-GB")}</dd>
            </div>
            <div className="rounded-[14px] bg-danger-tint px-2 py-3">
              <dt className="text-[12px] font-bold text-danger-ink">Problems</dt>
              <dd className="num font-heading text-[24px] font-extrabold text-ink-heading">{check.counts.problem.toLocaleString("en-GB")}</dd>
            </div>
          </dl>
          <p className="mt-3 text-[12.5px] text-neutral-600">
            Problems and rows already here are left out. Missing prices and stock stay missing: they are never filled in as zero. A product with the same name as one you have is never merged.
          </p>

          {(["problem", "update", "skip", "new"] as const).map((v) => {
            const list = check.rows.filter((r) => r.verdict === v);
            if (list.length === 0) return null;
            return (
              <details key={v} open={v === "problem" || v === "update"} className="mt-3 rounded-[14px] border border-neutral-200">
                <summary className="tap flex min-h-[44px] cursor-pointer items-center px-3 text-[13.5px] font-bold text-ink">
                  {v === "problem" ? "Problems to fix in your file" : v === "update" ? "Changes to products you have" : v === "skip" ? "Already in your catalogue" : "Coming in"} ({list.length.toLocaleString("en-GB")})
                </summary>
                <ul className="flex flex-col border-t border-neutral-100">
                  {list.slice(0, 200).map((r) => (
                    <li key={r.line} className="flex flex-col gap-0.5 border-b border-neutral-100 px-3 py-2 last:border-b-0">
                      <span className="text-[13px] text-ink">
                        <span className="num text-neutral-500">Row {r.line}</span> · <strong>{r.name || "No name"}</strong>
                        {v === "new" && r.price !== null ? ` · GHS ${r.price.toLocaleString("en-GB", { minimumFractionDigits: 2 })}` : ""}
                        {v === "new" && r.stock !== null ? ` · ${r.stock.toLocaleString("en-GB")} in stock` : ""}
                      </span>
                      {v === "update" &&
                        (r.changes ?? []).map((c) => (
                          <span key={c.field} className="text-[12.5px] text-ink">
                            <span className="font-semibold capitalize">{c.field}</span>: <span className="text-neutral-600 line-through">{c.from}</span> → <strong>{c.to}</strong>
                          </span>
                        ))}
                      {r.notes.length > 0 && <span className={`text-[12.5px] ${v === "problem" ? "text-danger-ink" : "text-neutral-600"}`}>{r.notes.join(". ")}</span>}
                    </li>
                  ))}
                  {list.length > 200 && <li className="px-3 py-2 text-[12.5px] text-neutral-600">And {(list.length - 200).toLocaleString("en-GB")} more.</li>}
                </ul>
              </details>
            );
          })}

          {(check.counts.new > 0 || (check.counts.update ?? 0) > 0) && (
            <div className="mt-4 flex flex-col gap-3">
              {(check.counts.update ?? 0) > 0 && (
                <label className="tap flex min-h-[44px] cursor-pointer items-start gap-3 rounded-[12px] border border-neutral-200 px-3 py-2.5">
                  <input type="checkbox" checked={apply} onChange={(e) => setApply(e.target.checked)} className="mt-1 h-4 w-4 accent-teal-700" />
                  <span className="text-[13.5px] text-ink">
                    Apply the {check.counts.update.toLocaleString("en-GB")} change{check.counts.update === 1 ? "" : "s"} above to products you have. Empty cells never clear anything, and stock is not changed.
                  </span>
                </label>
              )}
              {withStock && (
                canStock ? (
                  <label className="flex flex-col gap-1">
                    <span className="text-[13.5px] font-bold text-ink">Which place is this stock at?</span>
                    <select value={place} onChange={(e) => setPlace(e.target.value)} className={field}>
                      {places.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p className="rounded-[12px] bg-gold-light px-3 py-2 text-[13px] text-ink">This file has stock figures. Only someone who manages stock can bring them in. Ask the owner or a manager.</p>
                )
              )}
              {(() => {
                const n = check.counts.new;
                const u = apply ? check.counts.update ?? 0 : 0;
                const label = [n > 0 ? `bring in ${n.toLocaleString("en-GB")} product${n === 1 ? "" : "s"}` : null, u > 0 ? `apply ${u.toLocaleString("en-GB")} change${u === 1 ? "" : "s"}` : null]
                  .filter(Boolean)
                  .join(" and ");
                return (
                  <button type="button" disabled={busy !== null || (withStock && !canStock) || (n === 0 && u === 0)} onClick={save} className={primary}>
                    {busy === "save" ? "Saving your catalogue" : label ? label.charAt(0).toUpperCase() + label.slice(1) : "Tick the changes to apply them"}
                  </button>
                );
              })()}
              <p className="text-[12.5px] text-neutral-600">
                {check.counts.new > 0 ? "You can undo the new products until any of them has been sold. " : ""}
                {(check.counts.update ?? 0) > 0 ? "Changes are kept in each product's history; change a product back from Products." : ""}
              </p>
            </div>
          )}
        </section>
      )}

      {error && <p role="alert" className="rounded-[12px] bg-danger-tint px-3 py-2 text-[13.5px] text-danger-ink">{error}</p>}

      {past && past.length > 0 && <PastImports businessId={businessId} past={past} />}
    </div>
  );
}

export function PastImports({ businessId, past }: { businessId: string; past: PastImport[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  return (
    <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-4 sm:px-5">
      <h2 className="font-heading text-base font-bold text-ink-heading">Your imports</h2>
      <ul className="mt-2 flex flex-col">
        {past.map((p) => (
          <li key={p.id} className="flex flex-col gap-2 border-t border-neutral-100 py-3 first:border-t-0">
            <span className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-[13.5px] text-ink">
                <span className="num font-mono text-[12px] text-neutral-500">{p.reference}</span> · {p.fileName ?? "A spreadsheet"} ·{" "}
                {new Date(p.createdAt).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short" })}
              </span>
              <span className="text-[12.5px] text-neutral-600">
                {p.status === "undone" ? "Undone" : `${p.created.toLocaleString("en-GB")} brought in${p.skipped ? `, ${p.skipped} left out` : ""}`}
              </span>
            </span>
            {p.status === "saved" &&
              (sure === p.id ? (
                <span className="flex flex-col gap-2">
                  <span className="text-[13px] text-ink">Its products are switched off and their stock counted back to zero. The history stays.</span>
                  <span className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={async () => {
                        setBusy(p.id);
                        setError(null);
                        const r = await post({ action: "undo", businessId, importId: p.id });
                        setBusy(null);
                        if (!r.ok) return setError({ id: p.id, text: (r.data.error as string) ?? "That did not go through." });
                        setSure(null);
                        router.refresh();
                      }}
                      className="tap inline-flex min-h-[44px] items-center rounded-[11px] border border-line-brand bg-white px-3 text-[13px] font-bold text-teal-800"
                    >
                      {busy === p.id ? "Undoing" : `Yes, undo ${p.reference}`}
                    </button>
                    <button type="button" onClick={() => setSure(null)} className="tap inline-flex min-h-[44px] items-center px-2 text-[13px] font-semibold text-neutral-600">
                      Keep it
                    </button>
                  </span>
                </span>
              ) : (
                <button type="button" onClick={() => setSure(p.id)} className="tap inline-flex min-h-[44px] items-center self-start text-[13px] font-semibold text-teal-700">
                  Undo this import
                </button>
              ))}
            {error?.id === p.id && <p role="alert" className="text-[12.5px] text-danger-ink">{error.text}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
