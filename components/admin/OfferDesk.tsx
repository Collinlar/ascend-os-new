"use client";

// Ascend's controls for offers and delivery (round 5, K7): pause or resume
// an offer rule, and mark a prepared service delivered. Each says what it
// does before it does it.

import { useState } from "react";
import { useRouter } from "next/navigation";

const button = "tap inline-flex min-h-[44px] items-center justify-center rounded-control border border-line-brand bg-white px-3 text-[13px] font-bold text-teal-800 disabled:opacity-60";

async function post(body: Record<string, unknown>) {
  try {
    const r = await fetch("/api/admin/offers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { ok: r.ok, data: await r.json().catch(() => ({})) };
  } catch {
    return { ok: false, data: { error: "We could not reach the server. Try again." } };
  }
}

export function RuleSwitch({ ruleId, status, canChange }: { ruleId: string; status: string; canChange: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!canChange || (status !== "live" && status !== "paused")) return null;
  const pausing = status === "live";
  if (pausing && !sure) {
    return (
      <button type="button" onClick={() => setSure(true)} className={button}>
        Pause {ruleId}
      </button>
    );
  }
  return (
    <span className="flex flex-col items-start gap-1">
      {pausing && <span className="text-[12px] text-neutral-600">Stops new showings at once. Anything bought is kept.</span>}
      <span className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const r = await post({ action: pausing ? "pause_rule" : "resume_rule", ruleId });
            setBusy(false);
            if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
            setSure(false);
            router.refresh();
          }}
          className={button}
        >
          {busy ? (pausing ? "Pausing" : "Resuming") : pausing ? `Yes, pause ${ruleId}` : `Resume ${ruleId}`}
        </button>
        {pausing && (
          <button type="button" onClick={() => setSure(false)} className="tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-600">
            Keep it live
          </button>
        )}
      </span>
      {error && <span role="alert" className="text-[12.5px] text-danger-ink">{error}</span>}
    </span>
  );
}

export function MarkDelivered({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await post({ action: "mark_delivered", orderId });
          setBusy(false);
          if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
          router.refresh();
        }}
        className={button}
      >
        {busy ? "Marking it delivered" : "Mark it delivered"}
      </button>
      {error && <span role="alert" className="text-[12.5px] text-danger-ink">{error}</span>}
    </span>
  );
}
