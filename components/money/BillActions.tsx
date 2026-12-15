"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatGHS } from "@/lib/money";
import { AMOUNT_OK, METHODS, chip, errorBox, input, newKey, primaryBtn, secondaryBtn, textarea, type Method } from "./form";

// What can be done with one bill (spec 9): record a payment already made
// (in full or in part; money out once, it sends nothing), mark it disputed
// or not, and, for the owner or a manager, cancel what is left with a reason.

type Open = null | "pay" | "dispute" | "cancel";

export default function BillActions({
  businessId,
  billId,
  payee,
  outstanding,
  disputed,
  canCancel,
  today,
}: {
  businessId: string;
  billId: string;
  payee: string;
  outstanding: number;
  disputed: boolean;
  canCancel: boolean;
  today: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<Open>(null);
  const [amount, setAmount] = useState(outstanding.toFixed(2));
  const [method, setMethod] = useState<Method | null>(null);
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [key, setKey] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  async function send(payload: Record<string, unknown>, ok: (body: Record<string, unknown>) => string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/money/bills", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ businessId, billId, ...payload }),
        signal: AbortSignal.timeout(20000),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "That did not go through. Check the bill before trying again.");
        return;
      }
      setSaid(ok(body));
      setOpen(null);
      setKey(newKey());
      router.refresh();
    } catch {
      setError("We could not reach Ascend just now. Tap again: it will not be recorded twice.");
    } finally {
      setBusy(false);
    }
  }

  function pay() {
    if (!AMOUNT_OK(amount)) return setError("Enter how much you paid, like 150 or 150.50.");
    if (Number(amount) > outstanding) return setError(`That is more than the ${formatGHS(outstanding)} left to pay.`);
    if (!method) return setError("Say how you paid: cash, MoMo, bank, card or other.");
    if (!paidOn || paidOn > today) return setError("The day you paid cannot be after today.");
    send({ action: "pay", idempotencyKey: key, amount: amount.trim(), method, paidOn, reference }, (b) =>
      Number(b.leftToPay) > 0 ? `Payment recorded. ${formatGHS(Number(b.leftToPay))} is left to pay.` : "Payment recorded. This bill is paid."
    );
  }

  const toggle = (o: Open) => {
    setError(null);
    setSaid(null);
    setOpen(open === o ? null : o);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-x-2 gap-y-1">
        <button type="button" onClick={() => toggle("pay")} aria-expanded={open === "pay"} className={open === "pay" ? secondaryBtn : primaryBtn}>
          Record a payment
        </button>
        {disputed ? (
          <button type="button" disabled={busy} onClick={() => send({ action: "undispute", note: "" }, () => "No longer disputed.")} className={secondaryBtn}>
            It is not disputed now
          </button>
        ) : (
          <button type="button" onClick={() => toggle("dispute")} aria-expanded={open === "dispute"} className="tap inline-flex min-h-[44px] items-center px-2 text-[13.5px] font-semibold text-teal-800 hover:underline">
            Something is wrong with it
          </button>
        )}
        {canCancel && (
          <button type="button" onClick={() => toggle("cancel")} aria-expanded={open === "cancel"} className="tap inline-flex min-h-[44px] items-center px-2 text-[13.5px] font-semibold text-neutral-700 hover:underline">
            Cancel this bill
          </button>
        )}
      </div>

      {open === "pay" && (
        <div className="rounded-control border border-neutral-200 bg-neutral-50 px-3.5 py-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-[13.5px] font-semibold text-ink">How much did you pay? (GH¢)</span>
              <input inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value.replace(/[^\d.]/g, "")); setKey(newKey()); }} className={`${input} num font-bold`} />
              <span className="text-[12px] text-neutral-600">{formatGHS(outstanding)} left to pay. Pay part of it if that is what you paid.</span>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[13.5px] font-semibold text-ink">When did you pay?</span>
              <input type="date" value={paidOn} max={today} onChange={(e) => { setPaidOn(e.target.value); setKey(newKey()); }} className={input} />
            </label>
          </div>
          <fieldset className="mt-3">
            <legend className="mb-1.5 text-[13.5px] font-semibold text-ink">How did you pay?</legend>
            <div className="flex flex-wrap gap-2">
              {METHODS.map(([m, label]) => (
                <button key={m} type="button" aria-pressed={method === m} onClick={() => { setMethod(m); setKey(newKey()); }} className={chip(method === m)}>
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="mt-3 flex flex-col gap-1">
            <span className="text-[13.5px] font-semibold text-ink">MoMo or receipt reference</span>
            <input value={reference} maxLength={80} onChange={(e) => { setReference(e.target.value); setKey(newKey()); }} placeholder="If you have one" className={`${input} font-mono`} />
          </label>
          <p className="mt-2 text-[12.5px] text-neutral-600">This writes down a payment you already made to {payee}. It does not send money.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={pay} disabled={busy} className={primaryBtn}>
              {busy ? "Writing it into your books..." : `Record paying ${AMOUNT_OK(amount) ? formatGHS(Number(amount)) : ""}`}
            </button>
          </div>
        </div>
      )}

      {open === "dispute" && (
        <div className="rounded-control border border-neutral-200 bg-neutral-50 px-3.5 py-3">
          <label className="flex flex-col gap-1">
            <span className="text-[13.5px] font-semibold text-ink">What is wrong with it?</span>
            <textarea value={note} maxLength={500} rows={2} onChange={(e) => setNote(e.target.value)} placeholder="The meter reading is too high, we were charged twice" className={textarea} />
          </label>
          <p className="mt-1 text-[12.5px] text-neutral-600">It stays in what you owe, marked disputed, until you sort it out.</p>
          <button type="button" disabled={busy} onClick={() => send({ action: "dispute", note }, () => "Marked as disputed.")} className={`${primaryBtn} mt-2`}>
            {busy ? "Saving..." : "Mark it disputed"}
          </button>
        </div>
      )}

      {open === "cancel" && (
        <div className="rounded-control border border-neutral-200 bg-neutral-50 px-3.5 py-3">
          <label className="flex flex-col gap-1">
            <span className="text-[13.5px] font-semibold text-ink">Why is nothing more owed?</span>
            <textarea value={note} maxLength={500} rows={2} onChange={(e) => setNote(e.target.value)} placeholder="Recorded by mistake, the landlord waived the rest" className={textarea} />
          </label>
          <p className="mt-1 text-[12.5px] text-neutral-600">The {formatGHS(outstanding)} left comes off what you owe. Payments already recorded stay in your money out.</p>
          <button type="button" disabled={busy} onClick={() => (note.trim().length < 5 ? setError("Say why, in a few words.") : send({ action: "cancel", note }, () => "Bill cancelled."))} className={`${secondaryBtn} mt-2`}>
            {busy ? "Saving..." : "Cancel what is left"}
          </button>
        </div>
      )}

      {said && (
        <p className="text-[13px] font-semibold text-teal-800" aria-live="polite">
          {said}
        </p>
      )}
      {error && (
        <p role="alert" className={errorBox}>
          {error}
        </p>
      )}
    </div>
  );
}
