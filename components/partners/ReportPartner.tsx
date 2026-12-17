"use client";

// Reporting a field partner from the verify page (round 7, F5). Collapsed
// until asked for, or opened by a link ending in #report (the owner's
// partner card). The database decides whether it pauses the partner.

import { useEffect, useState } from "react";
import { COMPLAINT_KINDS } from "@/lib/partners/complaints";

const input = "min-h-[48px] w-full rounded-[12px] border border-neutral-300 bg-white px-3 text-base text-ink focus:border-teal-700 focus:outline-none";

export function ReportPartner({ agentCode, name, signedIn, whatsapp }: { agentCode: string; name: string; signedIn: boolean; whatsapp: string | null }) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState("");
  const [detail, setDetail] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ serious: boolean; paused: boolean } | null>(null);

  useEffect(() => {
    if (window.location.hash === "#report") setOpen(true);
  }, []);

  if (done) {
    return (
      <div role="status" className="mt-3 rounded-[14px] bg-teal-50 px-3.5 py-3 text-[14px] text-ink">
        {done.paused
          ? `Thank you. ${name} is paused while Ascend reviews this. Until then they cannot work in any business or bring new ones in.`
          : done.serious
            ? "Thank you. Ascend reads serious reports first, today. Do not pay them or let them into your business meanwhile."
            : "Thank you. A person at Ascend will read it and may call you."}
      </div>
    );
  }
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="tap mt-3 inline-flex min-h-[48px] w-full items-center justify-center rounded-[12px] border border-line-brand bg-white px-4 text-[14.5px] font-bold text-teal-800"
      >
        Report this partner to Ascend
      </button>
    );
  }
  return (
    <form
      id="report"
      className="mt-4 flex flex-col gap-3 border-t border-neutral-100 pt-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          const r = await fetch("/api/partners/report", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ agentCode, category, detail, phone }),
          });
          const data = (await r.json().catch(() => ({}))) as { error?: string; serious?: boolean; paused?: boolean };
          if (!r.ok) setError(data.error ?? "Your report did not go through. Tap send again.");
          else setDone({ serious: !!data.serious, paused: !!data.paused });
        } catch {
          setError("We could not reach Ascend just now. Your report is not sent yet. Tap send again.");
        }
        setBusy(false);
      }}
    >
      <h2 className="font-sans text-[16px] font-semibold text-ink-heading">Report {name}</h2>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 text-[14px] font-semibold text-ink">What happened?</legend>
        {COMPLAINT_KINDS.map((k) => (
          <label key={k.key} className="tap flex min-h-[44px] items-center gap-3 rounded-[12px] border border-neutral-200 px-3 text-[14.5px] text-ink has-[:checked]:border-teal-700 has-[:checked]:bg-teal-50">
            <input type="radio" name="category" value={k.key} checked={category === k.key} onChange={() => setCategory(k.key)} className="h-4 w-4 accent-teal-700" />
            {k.label}
          </label>
        ))}
      </fieldset>
      <label className="flex flex-col gap-1 text-[14px] font-semibold text-ink">
        Tell us what they did
        <textarea value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={1000} rows={4} className={`${input} py-2.5`} placeholder="When it happened and what they said" />
      </label>
      {signedIn ? (
        <p className="text-[13px] text-neutral-700">Sent from your Ascend account, so Ascend can follow up with you.</p>
      ) : (
        <label className="flex flex-col gap-1 text-[14px] font-semibold text-ink">
          Your WhatsApp number, if you want Ascend to call you back
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" className={input} placeholder="+233 24 000 0000" />
        </label>
      )}
      <button
        type="submit"
        disabled={busy || !category || detail.trim().length < 10}
        className="tap inline-flex min-h-[48px] w-full items-center justify-center rounded-[12px] bg-teal-700 px-4 text-[14.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60"
      >
        {busy ? "Sending your report" : "Send my report to Ascend"}
      </button>
      {error && <p role="alert" className="text-[13.5px] text-danger-ink">{error}</p>}
      {whatsapp && (
        <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-700">
          Or tell Ascend on WhatsApp
        </a>
      )}
    </form>
  );
}
