"use client";

// Signs one person out on every phone and computer (0230), for a lost or
// stolen phone or someone who has left. They sign in again with a WhatsApp
// code; the business's paired tills keep working, as they use their own
// device sign-in. Admins and moderators, with a reason for the audit log.

import { useState } from "react";
import { useRouter } from "next/navigation";

const REASONS = ["Lost or stolen phone, the owner called us.", "They have left the business.", "The owner asked us to."];

export default function SignOutEverywhere({ personId, businessId, name, open }: { personId: string; businessId: string; name: string; open: number }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ personId, businessId, reason }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "That did not go through. Tap again.");
      setDone(Number(j.sessions ?? 0));
      setAsking(false);
      router.refresh();
    } catch (e) {
      setError((e as Error).message === "Failed to fetch" ? "We could not reach Ascend just now. Tap again." : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (done !== null) {
    return <span role="status" className="text-[12.5px] font-semibold text-teal-800">Signed out on {done === 1 ? "1 phone or computer" : `${done} phones or computers`}.</span>;
  }
  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className="tap flex min-h-[44px] items-center self-start text-[13px] font-semibold text-neutral-700 underline underline-offset-2">
        Sign {name.split(" ")[0]} out everywhere
      </button>
    );
  }
  return (
    <span className="mt-1 flex flex-col gap-2">
      <span className="text-[13px] text-neutral-700">
        Ends {open === 1 ? "the 1 open sign-in" : `all ${open} open sign-ins`}. They sign in again with a WhatsApp code. The business&apos;s tills keep working.
      </span>
      <span className="flex flex-wrap gap-2">
        {REASONS.map((t) => (
          <button key={t} type="button" onClick={() => setReason(t)} className="tap min-h-[44px] rounded-full border border-neutral-200 px-3 text-[13px] text-neutral-700 hover:bg-neutral-50">
            {t.split(",")[0].replace(/\.$/, "")}
          </button>
        ))}
      </span>
      <label className="flex flex-col gap-1">
        <span className="text-[12.5px] font-semibold text-ink">Why, for the record</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-[44px] rounded-control border border-neutral-300 px-3 text-[16px]" />
      </label>
      <span className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || reason.trim().length < 8} onClick={go} className="tap min-h-[44px] rounded-control bg-[#DC2626] px-4 text-[14px] font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50">
          {busy ? "Signing out..." : "Sign out on every phone"}
        </button>
        <button type="button" onClick={() => setAsking(false)} className="tap min-h-[44px] rounded-control border border-neutral-200 px-4 text-[14px] font-semibold text-neutral-700 hover:bg-neutral-50">
          Keep them signed in
        </button>
      </span>
      {error && <span role="alert" className="text-[13px] font-semibold text-[#B91C1C]">{error}</span>}
    </span>
  );
}
