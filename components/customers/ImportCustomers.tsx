"use client";

// Bring customers in from a spreadsheet (20 December 2026). Free, no cap.
// Choose a CSV or Excel file, match the columns, see every row checked
// (new, already here, problems), then bring them in, a batch at a time so
// a long list shows its progress and a dropped connection loses one batch
// at most. Nobody is marked as agreeing to marketing.

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { parseCsv } from "@/lib/catalogue/import";
import {
  CUSTOMER_FIELDS,
  CUSTOMER_FIELD_LABEL,
  MAX_CUSTOMER_BYTES,
  MAX_CUSTOMER_ROWS,
  SAVE_BATCH,
  guessCustomerColumns,
  mapCustomerRows,
  type CheckedCustomer,
  type CustomerField,
} from "@/lib/customers/import";

const btn = "tap inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control bg-teal-700 px-5 text-[14.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const btn2 = "tap inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control border-[1.5px] border-neutral-200 bg-white px-5 text-[14.5px] font-bold text-teal-700 hover:border-teal-brand disabled:opacity-60";
const select = "min-h-[44px] w-full rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-[16px] text-ink focus:border-teal-700 focus:outline-none sm:text-[14px]";
const card = "flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-[18px]";
const n = (v: number) => v.toLocaleString("en-GB");

type Counts = { new: number; here: number; problem: number; repeat: number };

async function post(body: Record<string, unknown>) {
  const res = await fetch("/api/customers/import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "That did not go through. Tap again.");
  return data;
}

export default function ImportCustomers() {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; grid: string[][] } | null>(null);
  const [columns, setColumns] = useState<Partial<Record<CustomerField, number>>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<{ counts: Counts; rows: CheckedCustomer[] } | null>(null);
  const [done, setDone] = useState<{ created: number; updated: number; failed: number[] } | null>(null);

  const rows = useMemo(() => (file ? mapCustomerRows(file.grid.slice(1), columns) : []), [file, columns]);
  const hasWho = columns.name !== undefined || columns.first !== undefined || columns.phone !== undefined || columns.email !== undefined;

  async function take(f: File) {
    setError(null);
    setCheck(null);
    setDone(null);
    if (/\.(xls|xlsm|xlsb|numbers|ods)$/i.test(f.name)) {
      return setError("We read CSV and Excel .xlsx files. Open this file, choose Save as, pick Excel Workbook (.xlsx) or CSV, and choose that file.");
    }
    if (f.size > MAX_CUSTOMER_BYTES) return setError(`That file is larger than ${Math.round(MAX_CUSTOMER_BYTES / 1_000_000)} MB. Split it in two and bring each half.`);
    setBusy("Reading your list...");
    try {
      let grid: string[][];
      if (/\.xlsx$/i.test(f.name)) {
        const x = await import("@/lib/setup/xlsx");
        try {
          grid = (await x.readXlsx(await f.arrayBuffer())).rows;
        } catch (e) {
          return setError(x.excelProblem(e));
        }
      } else {
        grid = parseCsv(await f.text());
      }
      if (grid.length < 2) return setError("We found no customers under the header row. The first row should name the columns, like Name and Phone.");
      if (grid.length - 1 > MAX_CUSTOMER_ROWS) return setError(`That file has ${n(grid.length - 1)} rows. Split it into files of up to ${n(MAX_CUSTOMER_ROWS)}.`);
      setFile({ name: f.name, grid });
      setColumns(guessCustomerColumns(grid[0]));
    } catch {
      setError("We could not read that file. Choose it again.");
    } finally {
      setBusy(null);
    }
  }

  async function runCheck() {
    if (!hasWho) return setError("Choose the column with their names or their numbers.");
    if (rows.length === 0) return setError("Those columns are empty in every row. Choose different ones.");
    setBusy("Checking each customer against your list...");
    setError(null);
    try {
      setCheck(await post({ action: "check", rows }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not reach Ascend just now. Tap again.");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!check) return;
    const lines = new Set(check.rows.filter((r) => r.verdict === "new" || r.verdict === "here").map((r) => r.line));
    const send = rows.filter((r) => lines.has(r.line));
    const out = { created: 0, updated: 0, failed: [] as number[] };
    setError(null);
    for (let i = 0; i < send.length; i += SAVE_BATCH) {
      setBusy(`Bringing in customers ${n(i + 1)} to ${n(Math.min(i + SAVE_BATCH, send.length))} of ${n(send.length)}...`);
      try {
        const r = await post({ action: "save", rows: send.slice(i, i + SAVE_BATCH) });
        out.created += r.created ?? 0;
        out.updated += r.updated ?? 0;
        out.failed.push(...((r.failed ?? []) as number[]));
      } catch (e) {
        setBusy(null);
        setDone(out);
        return setError(
          `${e instanceof Error ? e.message : "The connection dropped."} ${n(out.created + out.updated)} customers are already in. Choose the file again to bring in the rest: the ones already in are matched, not doubled.`
        );
      }
    }
    setBusy(null);
    setDone(out);
  }

  if (done && !error) {
    return (
      <section className={card}>
        <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">{file?.name}</span>
        <h2 className="font-heading text-[22px] font-bold leading-tight text-ink-heading">
          {done.created === 1 ? "1 new customer is in." : `${n(done.created)} new customers are in.`}
        </h2>
        <p className="text-[14px] text-neutral-700">
          {done.updated > 0 ? `${n(done.updated)} you already had were matched, and only their empty details were filled in. ` : ""}
          None of them is marked as agreeing to marketing messages. Ask them when they next buy, book or pay.
        </p>
        {done.failed.length > 0 && (
          <p className="rounded-[12px] bg-gold-light px-3 py-2 text-[13px] text-ink">
            {done.failed.length === 1 ? "Row" : "Rows"} {done.failed.slice(0, 10).join(", ")}
            {done.failed.length > 10 ? ` and ${n(done.failed.length - 10)} more` : ""} did not go in. Choose the file again to try them: the rest are matched, not doubled.
          </p>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Link href="/customers" className={btn}>
            See my customers
          </Link>
          <button
            type="button"
            className={btn2}
            onClick={() => {
              setFile(null);
              setCheck(null);
              setDone(null);
            }}
          >
            Bring in another list
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="flex max-w-[760px] flex-col gap-3">
      <section className={card}>
        <h2 className="font-heading text-base font-bold text-ink-heading">1. Choose your list</h2>
        <p className="text-[13.5px] text-neutral-700">
          A CSV or Excel (.xlsx) file with a header row: names, phone or WhatsApp numbers, emails. Up to {n(MAX_CUSTOMER_ROWS)} customers in one file. Free, always.
        </p>
        <input
          ref={input}
          type="file"
          accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          aria-label="Choose your customer list"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void take(f);
            e.target.value = "";
          }}
        />
        <div className="flex flex-col gap-2 sm:flex-row">
          <button type="button" className={btn} disabled={!!busy} onClick={() => input.current?.click()}>
            {file ? "Choose a different file" : "Choose my customer list"}
          </button>
          <a href="/ascend-customer-template.csv" download className={btn2}>
            Download our customer template
          </a>
        </div>
        {file && <p className="text-[13px] text-neutral-700">{file.name} · {n(file.grid.length - 1)} rows</p>}
      </section>

      {file && (
        <section className={card}>
          <h2 className="font-heading text-base font-bold text-ink-heading">2. Match your columns</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {CUSTOMER_FIELDS.map((f) => (
              <label key={f} className="flex flex-col gap-1">
                <span className="text-[13px] font-semibold text-ink">{CUSTOMER_FIELD_LABEL[f]}</span>
                <select
                  className={select}
                  value={columns[f] === undefined ? "" : String(columns[f])}
                  onChange={(e) => {
                    setCheck(null);
                    setColumns({ ...columns, [f]: e.target.value === "" ? undefined : Number(e.target.value) });
                  }}
                >
                  <option value="">Not in my file</option>
                  {file.grid[0].map((h, i) => (
                    <option key={i} value={i}>
                      {h || `Column ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {rows[0] && (
            <p className="text-[13px] text-neutral-700">
              First customer: <strong className="text-ink">{rows[0].name || "no name"}</strong>
              {rows[0].phone ? `, ${rows[0].phone}` : ", no number"}
              {rows[0].email ? `, ${rows[0].email}` : ""}
            </p>
          )}
          {!check && (
            <button type="button" className={`${btn} self-start`} disabled={!!busy} onClick={runCheck}>
              {busy ?? "Check my customers"}
            </button>
          )}
        </section>
      )}

      {check && (
        <section className={card}>
          <h2 className="font-heading text-base font-bold text-ink-heading">3. Bring them in</h2>
          <ul className="grid grid-cols-2 gap-2 text-[13.5px] sm:grid-cols-4">
            <li className="rounded-[12px] bg-teal-50 px-3 py-2">
              <strong className="num block text-[18px] text-ink">{n(check.counts.new)}</strong>new
            </li>
            <li className="rounded-[12px] bg-neutral-100 px-3 py-2">
              <strong className="num block text-[18px] text-ink">{n(check.counts.here)}</strong>already yours
            </li>
            <li className="rounded-[12px] bg-neutral-100 px-3 py-2">
              <strong className="num block text-[18px] text-ink">{n(check.counts.repeat)}</strong>repeated in the file
            </li>
            <li className="rounded-[12px] bg-danger-tint px-3 py-2">
              <strong className="num block text-[18px] text-danger-ink">{n(check.counts.problem)}</strong>
              <span className="text-danger-ink">to fix</span>
            </li>
          </ul>
          {check.counts.problem + check.counts.repeat > 0 && (
            <details className="text-[13px] text-neutral-700">
              <summary className="tap min-h-[44px] cursor-pointer py-2 font-semibold text-teal-700">See the rows left out</summary>
              <ul className="flex flex-col divide-y divide-neutral-100">
                {check.rows
                  .filter((r) => r.verdict === "problem" || r.verdict === "repeat")
                  .slice(0, 100)
                  .map((r) => (
                    <li key={r.line} className="py-1.5">
                      Row {r.line}, {r.name || "no name"}: {r.why}
                    </li>
                  ))}
              </ul>
            </details>
          )}
          <p className="text-[13px] text-neutral-700">
            Customers you already have are matched by number, or by email when there is no number. Only their empty details are filled in. Nobody is marked as agreeing to marketing
            messages.
          </p>
          {error && (
            <p role="alert" className="rounded-[12px] bg-danger-tint px-3 py-2 text-[13px] text-danger-ink">
              {error}
            </p>
          )}
          <button type="button" className={`${btn} self-start`} disabled={!!busy || check.counts.new + check.counts.here === 0} onClick={save} aria-live="polite">
            {busy ??
              (check.counts.new > 0
                ? `Bring in ${n(check.counts.new)} new customer${check.counts.new === 1 ? "" : "s"}`
                : "Fill in the details of customers I have")}
          </button>
        </section>
      )}

      {error && !check && (
        <p role="alert" className="rounded-[12px] bg-danger-tint px-3.5 py-2.5 text-[13px] text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}
