"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { formatGHS } from "@/lib/money";
import ReceiptAttach from "./ReceiptAttach";
import { AMOUNT_OK, chip, errorBox, input, longDay, newKey, primaryBtn, secondaryBtn, textarea } from "./form";

// Record a bill (Ascend Money spec v1.0, section 9, phase two): money the
// business owes and has not paid yet. It sits in Bills to pay until payments
// are recorded against it. It is not money out (MO24), and it pays nobody.

const QUICK: [string, string][] = [
  ["rent", "Rent"],
  ["utilities", "Electricity and water"],
  ["airtime_data", "Airtime and data"],
  ["repairs", "Repairs"],
  ["professional_fees", "Accountant or lawyer"],
  ["wages", "Staff wages"],
  ["other", "Other"],
];

export default function RecordBill({
  businessId,
  today,
  categories,
  places,
  defaultPlace,
  allowBusinessWide,
}: {
  businessId: string;
  today: string;
  categories: Array<{ key: string; label: string }>;
  places: Array<{ id: string; name: string }>;
  defaultPlace: string | null;
  allowBusinessWide: boolean;
}) {
  const router = useRouter();
  const [payee, setPayee] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [issued, setIssued] = useState(today);
  const [due, setDue] = useState("");
  const [place, setPlace] = useState<string>(defaultPlace ?? "");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [duplicate, setDuplicate] = useState<null | { kind: string; text: string }>(null);
  const [key, setKey] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<null | { id: string }>(null);

  const labelOf = useMemo(() => new Map([...categories.map((c) => [c.key, c.label] as const), ...QUICK]), [categories]);
  const quickKeys = new Set(QUICK.map(([k]) => k));
  const more = categories.filter((c) => !quickKeys.has(c.key));
  const value = Number(amount);
  const amountOk = AMOUNT_OK(amount);

  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setError(null);
    setDuplicate(null);
    if (reviewing) setReviewing(false);
    setKey(newKey());
  };

  function review() {
    if (!payee.trim()) return setError("Say who the bill is from, like ECG, the landlord or a repairer.");
    if (!amountOk) return setError("Enter how much the bill is for, in cedis and pesewas, like 300 or 300.50.");
    if (!category) return setError("Pick what the bill is for.");
    if (!issued || issued > today) return setError("The day the bill came cannot be after today.");
    if (due && due < issued) return setError("The due day cannot be before the day the bill came.");
    if (!allowBusinessWide && !place) return setError("Pick the place this bill is for.");
    setError(null);
    setReviewing(true);
  }

  async function record(confirmDuplicate = false) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/money/bills", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "record", businessId, idempotencyKey: key, payee, amount: amount.trim(), category, issuedOn: issued, dueOn: due, locationId: place || null, reference, note, confirmDuplicate }),
        signal: AbortSignal.timeout(20000),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 409 && body.duplicate) {
        setDuplicate({ kind: body.duplicate, text: body.error });
        return;
      }
      if (!res.ok) {
        setError(body.error ?? "This record could not be saved. Check its status before trying again.");
        return;
      }
      setDone({ id: body.billId });
      router.refresh();
    } catch {
      setError("We could not reach Ascend just now. Tap again: it will not be recorded twice.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <section className="rounded-panel border border-line-brand bg-white px-5 py-6" aria-live="polite">
        <h2 className="font-heading text-[22px] font-extrabold text-ink-heading">Bill recorded.</h2>
        <p className="mt-1 text-[14px] text-neutral-600">
          {formatGHS(value)} to {payee.trim()} is in Bills to pay{due ? `, due ${longDay(due)}` : ""}. It counts as money out only when you record paying it.
        </p>
        <div className="mt-3">
          <ReceiptAttach businessId={businessId} ownerType="bill" ownerId={done.id} receipts={[]} canEdit />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/money/bills" className={primaryBtn}>
            See bills to pay
          </Link>
          <button
            type="button"
            onClick={() => {
              setPayee("");
              setAmount("");
              setCategory(null);
              setIssued(today);
              setDue("");
              setReference("");
              setNote("");
              setReviewing(false);
              setDone(null);
              setKey(newKey());
            }}
            className={secondaryBtn}
          >
            Record another bill
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-panel border border-line-brand bg-white px-5 py-5 sm:px-6">
      <h2 className="font-heading text-[22px] font-extrabold text-ink-heading">Record a bill</h2>
      <p className="mt-0.5 text-[14px] text-neutral-600">Keep track of what the business owes and has not paid yet.</p>

      <div className="mt-5 flex flex-col gap-5">
        <label className="flex flex-col gap-1.5">
          <span className="text-[14px] font-semibold text-ink">Who is the bill from?</span>
          <input value={payee} maxLength={120} onChange={(e) => edit(setPayee)(e.target.value)} placeholder="ECG, the landlord, a repairer" className={input} />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-[14px] font-semibold text-ink">Amount (GH¢)</span>
          <input
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => edit(setAmount)(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder="How much is the bill?"
            className={`${input} num font-heading text-[20px] font-bold`}
            aria-invalid={amount !== "" && !amountOk}
          />
        </label>

        <fieldset>
          <legend className="mb-1.5 text-[14px] font-semibold text-ink">What is it for?</legend>
          <div className="flex flex-wrap gap-2">
            {QUICK.map(([k, label]) => (
              <button key={k} type="button" aria-pressed={category === k} onClick={() => edit(setCategory)(k)} className={chip(category === k)}>
                {label}
              </button>
            ))}
          </div>
          {more.length > 0 && (
            <label className="mt-2 flex flex-col gap-1">
              <span className="text-[13px] text-neutral-600">Something else</span>
              <select value={category && !quickKeys.has(category) ? category : ""} onChange={(e) => edit(setCategory)(e.target.value || null)} className={input}>
                <option value="">Choose from every category</option>
                {more.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="mt-2 text-[12.5px] text-neutral-600">
            Owe a supplier for stock? <Link href="/inventory" className="font-semibold text-teal-800 underline">Receive the delivery in Inventory</Link> and it shows here on its own.
          </p>
        </fieldset>

        <div className="grid gap-5 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold text-ink">When did the bill come?</span>
            <input type="date" value={issued} max={today} onChange={(e) => edit(setIssued)(e.target.value)} className={input} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold text-ink">When must it be paid?</span>
            <input type="date" value={due} min={issued || undefined} onChange={(e) => edit(setDue)(e.target.value)} className={input} />
            <span className="text-[12.5px] text-neutral-600">Leave empty if there is no due day.</span>
          </label>
        </div>

        {(places.length > 1 || !allowBusinessWide) && (
          <label className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold text-ink">Which place is this bill for?</span>
            <select value={place} onChange={(e) => edit(setPlace)(e.target.value)} className={input}>
              {allowBusinessWide && <option value="">The whole business</option>}
              {!allowBusinessWide && !place && <option value="">Pick a place</option>}
              {places.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <details className="rounded-control border border-neutral-200 px-3.5 py-1">
          <summary className="tap flex min-h-[44px] cursor-pointer items-center text-[14px] font-semibold text-teal-800">Add a bill number or a note</summary>
          <div className="flex flex-col gap-3 pb-3 pt-1">
            <label className="flex flex-col gap-1.5">
              <span className="text-[13.5px] font-semibold text-ink">Bill or account number</span>
              <input value={reference} maxLength={80} onChange={(e) => edit(setReference)(e.target.value)} placeholder="If the bill has one" className={`${input} font-mono`} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[13.5px] font-semibold text-ink">Anything to remember about it?</span>
              <textarea value={note} maxLength={500} rows={2} onChange={(e) => edit(setNote)(e.target.value)} className={textarea} />
            </label>
          </div>
        </details>

        <p className="text-[12.5px] text-neutral-600">Already paid it? Record it as an expense instead, so it is not owed twice.</p>

        {reviewing ? (
          <div className="rounded-control bg-teal-50 px-4 py-3.5">
            <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-teal-800">Check before you record</p>
            <p className="mt-1 text-[15px] text-ink">
              <strong className="num font-heading text-[20px] font-extrabold">{formatGHS(value)}</strong> owed to {payee.trim()} for {(labelOf.get(category ?? "") ?? "").toLowerCase()}, from {longDay(issued)}
              {due ? `, due ${longDay(due)}` : ", no due day"}
              {places.length > 1 ? (place ? `, for ${places.find((p) => p.id === place)?.name ?? ""}` : ", for the whole business") : ""}.
            </p>
            <p className="mt-1 text-[12.5px] text-neutral-600">Recording it does not pay it and is not money out. Ascend sends no money.</p>
            {duplicate ? (
              <div className="mt-3 rounded-control bg-gold-100 px-3 py-2.5 text-[13.5px] text-gold-700" role="alert">
                <p className="font-semibold">{duplicate.text}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" onClick={() => record(true)} disabled={busy} className={primaryBtn}>
                    {busy ? "Writing it into your books..." : "It is a different bill, record it"}
                  </button>
                  <Link href="/money/bills" className={secondaryBtn}>
                    See bills to pay
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => record(false)} disabled={busy} className={primaryBtn}>
                  {busy ? "Writing it into your books..." : "Record this bill"}
                </button>
                <button type="button" onClick={() => setReviewing(false)} disabled={busy} className={secondaryBtn}>
                  Change something
                </button>
              </div>
            )}
          </div>
        ) : (
          <button type="button" onClick={review} className="tap inline-flex min-h-[48px] items-center justify-center self-start rounded-control bg-teal px-5 text-[15px] font-bold text-white hover:bg-teal-hover">
            Review this bill
          </button>
        )}
        {error && (
          <p role="alert" className={errorBox}>
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
