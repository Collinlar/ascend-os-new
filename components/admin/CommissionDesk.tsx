"use client";

// A new commission rate for an offer (round 7, F4). It applies from now on:
// what partners already earned keeps the rate it was earned under. Leaving
// both parts empty stops the offer earning.

import { useState } from "react";
import { useRouter } from "next/navigation";

const input = "min-h-[44px] w-full rounded-[10px] border border-neutral-300 bg-white px-3 text-base text-ink focus:border-teal-700 focus:outline-none sm:text-[15px]";
const primary = "tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";

type Kind = "" | "percent" | "fixed";

function Part({ label, kind, value, onKind, onValue }: { label: string; kind: Kind; value: string; onKind: (k: Kind) => void; onValue: (v: string) => void }) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1 text-[13px] font-semibold text-ink">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        <select value={kind} onChange={(e) => onKind(e.target.value as Kind)} className={input} aria-label={`${label}: how it is worked out`}>
          <option value="">Nothing</option>
          <option value="percent">A percent of the order</option>
          <option value="fixed">A fixed amount</option>
        </select>
        {kind && (
          <input
            className={input}
            inputMode="decimal"
            value={value}
            onChange={(e) => onValue(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder={kind === "percent" ? "Like 10" : "GHS, like 100"}
            aria-label={`${label}: ${kind === "percent" ? "percent" : "amount in GHS"}`}
          />
        )}
      </div>
    </fieldset>
  );
}

export function NewRate({ offers }: { offers: Array<{ sku: string; name: string }> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sku, setSku] = useState("");
  const [acqKind, setAcqKind] = useState<Kind>("percent");
  const [acq, setAcq] = useState("");
  const [actKind, setActKind] = useState<Kind>("percent");
  const [act, setAct] = useState("");
  const [cap, setCap] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!open) {
    return (
      <button type="button" className={primary} onClick={() => setOpen(true)}>
        Change a rate
      </button>
    );
  }
  const stops = !acqKind && !actKind;
  return (
    <div className="flex flex-col gap-3">
      <select value={sku} onChange={(e) => setSku(e.target.value)} className={input} aria-label="Which offer">
        <option value="">Which offer?</option>
        {offers.map((o) => (
          <option key={o.sku} value={o.sku}>
            {o.name}
          </option>
        ))}
      </select>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Part label="When the business pays" kind={acqKind} value={acq} onKind={setAcqKind} onValue={setAcq} />
        <Part label="When the work is delivered" kind={actKind} value={act} onKind={setActKind} onValue={setAct} />
      </div>
      <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
        Most a partner earns on one order, both parts together (optional)
        <input className={input} inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value.replace(/[^\d.]/g, ""))} placeholder="GHS, like 300" />
      </label>
      <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
        Why it changes
        <input className={input} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Like: Finance set the Kumasi pilot rate" />
      </label>
      <p className="text-[13px] text-neutral-700">
        {stops ? "With both parts at nothing, this offer stops earning from now on." : "The new rate applies to orders paid from now on. What partners already earned stays as it was."}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={primary}
          disabled={busy || !sku || note.trim().length < 8 || (!!acqKind && !acq) || (!!actKind && !act)}
          onClick={async () => {
            setBusy(true);
            setMsg(null);
            try {
              const r = await fetch("/api/admin/partners", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ action: "set_rule", sku, acquisitionKind: acqKind, acquisitionValue: acq, activationKind: actKind, activationValue: act, cap, note }),
              });
              const data = (await r.json().catch(() => ({}))) as { error?: string; version?: number };
              if (!r.ok) setMsg({ ok: false, text: data.error ?? "That did not go through." });
              else {
                setMsg({ ok: true, text: stops ? "Saved. This offer no longer earns commission." : `Saved as version ${data.version}.` });
                router.refresh();
              }
            } catch {
              setMsg({ ok: false, text: "We could not reach the server. Try again." });
            }
            setBusy(false);
          }}
        >
          {busy ? "Saving" : stops ? "Stop this offer earning" : "Save the new rate"}
        </button>
        <button type="button" className="tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-600" onClick={() => setOpen(false)}>
          Leave the rates as they are
        </button>
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[13px] ${msg.ok ? "text-success-ink" : "text-danger-ink"}`}>{msg.text}</p>}
    </div>
  );
}
