"use client";

// "Who helped you set up?" (round 7, F2): the owner types the Agent ID on
// their partner's card. Once, in the business's first 14 days.
// preset: the partner who did the setup is known, so one tap credits them.
// collapsed: Ascend's team did the setup, so the box only opens on request.

import { useState } from "react";
import { useRouter } from "next/navigation";

export function HelpedByForm({ businessId, preset, collapsed = false }: { businessId: string; preset?: { code: string; name: string }; collapsed?: boolean }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [typing, setTyping] = useState(!preset && !collapsed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (done) return <p className="text-[13.5px] font-semibold text-success-ink">Thank you. {done} is credited with helping you set up.</p>;

  async function credit(agentCode: string) {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/business/attribution", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ businessId, agentCode }) });
      const d = await r.json().catch(() => ({}));
      setBusy(false);
      if (!r.ok) return setError((d.error as string) ?? "That did not go through. Tap again.");
      setDone(d.credited as string);
      router.refresh();
    } catch {
      setBusy(false);
      setError("We could not reach Ascend just now. Check your connection and tap again.");
    }
  }

  if (!typing) {
    return (
      <div className="flex flex-col gap-1.5">
        {preset ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <button type="button" disabled={busy} onClick={() => credit(preset.code)} className="tap inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-teal-700 px-4 text-[14px] font-bold text-white hover:bg-teal-800 disabled:opacity-60">
              {busy ? `Crediting ${preset.name}` : `Credit ${preset.name}`}
            </button>
            <button type="button" onClick={() => setTyping(true)} className="tap min-h-[44px] text-[13.5px] font-semibold text-teal-700">
              It was another partner
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setTyping(true)} className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-semibold text-teal-700">
            A partner helped too? Add their Agent ID
          </button>
        )}
        {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-2 sm:flex-row sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        void credit(code);
      }}
    >
      <label className="flex flex-1 flex-col gap-1">
        <span className="text-[13.5px] font-bold text-ink">Their Agent ID</span>
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoCapitalize="characters"
          placeholder="AG-7K3PM"
          className="min-h-[44px] rounded-[12px] border border-neutral-300 bg-white px-3 font-mono text-[16px] uppercase text-ink focus:border-teal-700 focus:outline-none"
        />
      </label>
      <button type="submit" disabled={busy || code.trim().length < 5} className="tap inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-teal-700 px-4 text-[14px] font-bold text-white hover:bg-teal-800 disabled:opacity-60">
        {busy ? "Checking their Agent ID" : "Credit my partner"}
      </button>
      {error && <p role="alert" className="text-[13px] text-danger-ink sm:basis-full">{error}</p>}
    </form>
  );
}
