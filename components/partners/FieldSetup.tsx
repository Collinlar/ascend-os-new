"use client";

// The partner's side of a setup (round 7, F3): ask to do it, take the ask
// back, or open the business once the owner let them in.

import { useState } from "react";
import { useRouter } from "next/navigation";

const input = "min-h-[44px] w-full rounded-[11px] border border-neutral-300 bg-white px-3 text-[16px] text-ink";
const primary = "tap inline-flex min-h-[48px] w-full items-center justify-center rounded-[12px] bg-teal-700 px-4 text-[14.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const quiet = "tap inline-flex min-h-[44px] items-center rounded-[11px] border border-line-brand bg-white px-3 text-[13px] font-bold text-teal-800 disabled:opacity-60";

async function post(body: Record<string, unknown>) {
  try {
    const r = await fetch("/api/field/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { ok: r.ok, data: (await r.json().catch(() => ({}))) as { error?: string } };
  } catch {
    return { ok: false, data: { error: "We could not reach Ascend just now. Check your connection and tap again." } };
  }
}

export function AskSetup({ requestId, business }: { requestId: string; business: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState("5");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={quiet}>
        Ask to do their setup
      </button>
    );
  }
  return (
    <form
      className="flex flex-col gap-2 rounded-[14px] bg-neutral-50 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await post({ action: "ask", requestId, days: parseInt(days, 10), note });
        setBusy(false);
        if (!r.ok) return setError(r.data.error ?? "That did not go through. Tap again.");
        router.refresh();
      }}
    >
      <p className="text-[13px] text-ink">
        The owner of {business} sees your photo and Agent ID and decides in their app. If they agree, you can add products and count stock, nothing else, until the days run out
        or they accept the work.
      </p>
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">How many days you need, up to 14</span>
        <select value={days} onChange={(e) => setDays(e.target.value)} className={input}>
          {[1, 2, 3, 4, 5, 6, 7, 10, 14].map((d) => (
            <option key={d} value={d}>
              {d} day{d === 1 ? "" : "s"}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">A note for the owner</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="I can come on Monday morning" className={input} />
      </label>
      <button type="submit" disabled={busy} className={primary}>
        {busy ? "Sending to the owner" : "Send my ask to the owner"}
      </button>
      <button type="button" onClick={() => setOpen(false)} className="tap inline-flex min-h-[44px] items-center justify-center text-[13px] font-semibold text-neutral-600">
        Not now
      </button>
      {error && (
        <p role="alert" className="text-[13px] text-danger-ink">
          {error}
        </p>
      )}
    </form>
  );
}

export function WithdrawAsk({ assignmentId }: { assignmentId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await post({ action: "withdraw", assignmentId });
          setBusy(false);
          if (!r.ok) return setError(r.data.error ?? "That did not go through. Tap again.");
          router.refresh();
        }}
        className={quiet}
      >
        {busy ? "Taking it back" : "Take my ask back"}
      </button>
      {error && (
        <span role="alert" className="text-[13px] text-danger-ink">
          {error}
        </span>
      )}
    </span>
  );
}

export function OpenBusiness({ businessId, name }: { businessId: string; name: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const r = await fetch("/api/auth/current-business", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ businessId }) });
            if (!r.ok) {
              setBusy(false);
              return setError(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "That did not go through. Tap again.");
            }
            window.location.href = "/products";
          } catch {
            setBusy(false);
            setError("We could not reach Ascend just now. Check your connection and tap again.");
          }
        }}
        className={primary}
      >
        {busy ? `Opening ${name}` : `Open ${name} to set it up`}
      </button>
      {error && (
        <span role="alert" className="text-[13px] text-danger-ink">
          {error}
        </span>
      )}
    </span>
  );
}
