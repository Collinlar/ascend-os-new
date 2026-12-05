"use client";

// "Who helped you set up?" (round 7, F2): the owner types the Agent ID on
// their partner's card. Once, in the business's first 14 days.

import { useState } from "react";
import { useRouter } from "next/navigation";

export function HelpedByForm({ businessId }: { businessId: string }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (done) return <p className="text-[13.5px] font-semibold text-success-ink">Thank you. {done} is credited with helping you set up.</p>;
  return (
    <form
      className="flex flex-col gap-2 sm:flex-row sm:items-end"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          const r = await fetch("/api/business/attribution", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ businessId, agentCode: code }) });
          const d = await r.json().catch(() => ({}));
          setBusy(false);
          if (!r.ok) return setError((d.error as string) ?? "That did not go through. Tap again.");
          setDone(d.credited as string);
          router.refresh();
        } catch {
          setBusy(false);
          setError("We could not reach Ascend just now. Check your connection and tap again.");
        }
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
