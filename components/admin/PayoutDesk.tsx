"use client";

// Paying partners and handling complaints (round 7, F5). A payout needs two
// people: one prepares, a different admin approves, then whoever sent the
// MoMo records its reference. Each step says what it will do first.

import { useState } from "react";
import { useRouter } from "next/navigation";

const input = "min-h-[44px] w-full rounded-[10px] border border-neutral-300 bg-white px-3 text-base text-ink focus:border-teal-700 focus:outline-none sm:text-[15px]";
const primary = "tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const quiet = "tap inline-flex min-h-[44px] items-center px-2 text-[13px] font-semibold text-neutral-600";

function useSend() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send(body: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/admin/partners", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setError(data.error ?? "That did not go through.");
        return false;
      }
      router.refresh();
      return true;
    } catch {
      setError("We could not reach the server. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, send };
}

const Err = ({ text }: { text: string | null }) => (text ? <p role="alert" className="text-[13px] text-danger-ink">{text}</p> : null);

export function PreparePayout({ partnerId, name, amount, payTo }: { partnerId: string; name: string; amount: string; payTo: string }) {
  const { busy, error, send } = useSend();
  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState(payTo);
  if (!open) {
    return (
      <button type="button" className={primary} onClick={() => setOpen(true)}>
        Prepare {amount} for {name}
      </button>
    );
  }
  return (
    <div className="flex w-full flex-col gap-2">
      <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
        Their MoMo number
        <input className={input} value={number} onChange={(e) => setNumber(e.target.value)} inputMode="tel" />
      </label>
      <p className="text-[13px] text-neutral-700">A different admin approves it next. Nothing is sent from Ascend.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={busy} onClick={() => send({ action: "prepare_payout", partnerId, payTo: number })}>
          {busy ? "Preparing" : `Prepare the ${amount} payout`}
        </button>
        <button type="button" className={quiet} onClick={() => setOpen(false)}>
          Not now
        </button>
      </div>
      <Err text={error} />
    </div>
  );
}

export function PayoutSteps({ payoutId, status, preparedByMe, amount, payTo }: { payoutId: string; status: "prepared" | "approved"; preparedByMe: boolean; amount: string; payTo: string }) {
  const { busy, error, send } = useSend();
  const [ref, setRef] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <div className="flex w-full flex-col gap-2">
      {status === "prepared" &&
        (preparedByMe ? (
          <p className="text-[13px] text-neutral-700">You prepared this, so another admin must approve it.</p>
        ) : (
          <button type="button" className={`${primary} self-start`} disabled={busy} onClick={() => send({ action: "approve_payout", payoutId })}>
            {busy ? "Approving" : `Approve ${amount} to ${payTo}`}
          </button>
        ))}
      {status === "approved" && (
        <>
          <p className="text-[13px] text-ink">
            Send {amount} by MoMo to {payTo}, then type the MoMo reference here.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input className={input} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="MoMo reference" aria-label="MoMo reference" />
            <button type="button" className={primary} disabled={busy || ref.trim().length < 4} onClick={() => send({ action: "record_paid", payoutId, momoReference: ref })}>
              {busy ? "Recording" : `I sent ${amount}`}
            </button>
          </div>
        </>
      )}
      {cancelling ? (
        <div className="flex flex-col gap-2">
          <input className={input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why it is cancelled" aria-label="Why the payout is cancelled" maxLength={300} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primary} disabled={busy || reason.trim().length < 8} onClick={() => send({ action: "cancel_payout", payoutId, reason })}>
              Cancel it; the amounts go back to payable
            </button>
            <button type="button" className={quiet} onClick={() => setCancelling(false)}>
              Keep the payout
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className={`${quiet} self-start`} onClick={() => setCancelling(true)}>
          Cancel this payout
        </button>
      )}
      <Err text={error} />
    </div>
  );
}

export function DecideComplaint({ complaintId, partnerId, name, canPause }: { complaintId: string; partnerId: string; name: string; canPause: boolean }) {
  const { busy, error, send } = useSend();
  const [outcome, setOutcome] = useState<"" | "upheld" | "not_upheld">("");
  const [note, setNote] = useState("");
  return (
    <div className="flex w-full flex-col gap-2">
      {canPause && (
        <button
          type="button"
          className={`${primary} self-start`}
          disabled={busy}
          onClick={() => send({ action: "status", partnerId, status: "paused", reason: "A serious complaint is being reviewed" })}
        >
          Pause {name} while you review it
        </button>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[200px_1fr]">
        <select value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)} className={input} aria-label="What you found">
          <option value="">What did you find?</option>
          <option value="upheld">It happened (upheld)</option>
          <option value="not_upheld">It did not happen (not upheld)</option>
        </select>
        <input className={input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you checked and found" aria-label="What you checked and found" maxLength={600} />
      </div>
      <button
        type="button"
        className={`${primary} self-start`}
        disabled={busy || !outcome || note.trim().length < 8}
        onClick={() => send({ action: "decide_complaint", complaintId, outcome, note })}
      >
        {busy ? "Saving" : "Record the outcome"}
      </button>
      <p className="text-[12.5px] text-neutral-600">Recording it does not change {name}&apos;s status. Pause, reactivate or switch them off on the partner.</p>
      <Err text={error} />
    </div>
  );
}
