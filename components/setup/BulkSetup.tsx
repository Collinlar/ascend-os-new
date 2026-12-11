"use client";

// A product list's assessment in the browser (round 8, R4): the column
// mapping the owner can correct, and removing a job. Reading the file is
// Upload a product list (UploadList.tsx). Nothing here creates a product.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BULK_FIELDS, BULK_LABEL, type BulkField, type Mapping } from "@/lib/setup/bulk";

const btn = "tap inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control bg-teal-700 px-4 text-[14px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const btn2 = "tap inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[14px] font-bold text-teal-700 hover:border-teal-brand disabled:opacity-60";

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
      router.push("/products/add/list");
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
