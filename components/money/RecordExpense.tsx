"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { formatGHS } from "@/lib/money";
import ReceiptAttach from "./ReceiptAttach";

// Record expense (Ascend Money spec v1.0, 7.1). Writes down money the
// business already spent; nothing is paid from here. Fill in, review, then
// record. One key per review, so a retry never records it twice.

type Method = "cash" | "mobile_money" | "bank_transfer" | "card" | "other";
const METHODS: [Method, string][] = [
  ["cash", "Cash"],
  ["mobile_money", "MoMo"],
  ["bank_transfer", "Bank"],
  ["card", "Card"],
  ["other", "Other"],
];

const PAID_BY: Record<Method, string> = { cash: "cash", mobile_money: "MoMo", bank_transfer: "bank transfer", card: "card", other: "another method" };

// The quick picks, in the words owners use; every category is in "More".
const QUICK: [string, string][] = [
  ["transport", "Transport and delivery"],
  ["rent", "Rent"],
  ["utilities", "Electricity and water"],
  ["wages", "Staff wages"],
  ["marketing", "Marketing"],
  ["materials", "Materials and supplies"],
  ["other", "Other"],
];

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function RecordExpense({
  businessId,
  today,
  categories,
  places,
  defaultPlace,
  allowBusinessWide,
  back,
}: {
  businessId: string;
  today: string;
  categories: Array<{ key: string; label: string }>;
  places: Array<{ id: string; name: string }>;
  defaultPlace: string | null;
  allowBusinessWide: boolean;
  back: string;
}) {
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [paidOn, setPaidOn] = useState(today);
  const [method, setMethod] = useState<Method | null>(null);
  const [place, setPlace] = useState<string>(defaultPlace ?? "");
  const [payee, setPayee] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [key, setKey] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<null | { needsApproval: boolean; expenseId: string | null }>(null);

  const labelOf = useMemo(() => new Map([...categories.map((c) => [c.key, c.label] as const), ...QUICK]), [categories]);
  const quickKeys = new Set(QUICK.map(([k]) => k));
  const more = categories.filter((c) => !quickKeys.has(c.key));
  const value = Number(amount);
  const amountOk = /^\d{1,9}(\.\d{1,2})?$/.test(amount.trim()) && value > 0;
  const placeName = place ? places.find((p) => p.id === place)?.name ?? "" : "The whole business";

  // Any change after a review is a new expense: a new key.
  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setError(null);
    if (reviewing) setReviewing(false);
    setKey(newKey());
  };

  function review() {
    if (!amountOk) return setError("Enter how much you paid, in cedis and pesewas, like 45 or 45.50.");
    if (!category) return setError("Pick what you paid for.");
    if (!method) return setError("Say how you paid: cash, MoMo, bank, card or other.");
    if (!paidOn || paidOn > today) return setError("The day you paid cannot be after today.");
    if (!allowBusinessWide && !place) return setError("Pick the place this is for.");
    setError(null);
    setReviewing(true);
  }

  async function record() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/money/expense", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ businessId, idempotencyKey: key, amount: amount.trim(), category, paidOn, method, locationId: place || null, payee, reference, note }),
        signal: AbortSignal.timeout(20000),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "This record could not be saved. Check its status before trying again.");
        return;
      }
      setDone({ needsApproval: Boolean(body.needsApproval), expenseId: body.expenseId ?? null });
      router.refresh();
    } catch {
      // The same key goes again on the next tap, so a retry cannot double it.
      setError("We could not reach Ascend just now. Tap again: it will not be recorded twice.");
    } finally {
      setBusy(false);
    }
  }

  function another() {
    setAmount("");
    setCategory(null);
    setMethod(null);
    setPayee("");
    setReference("");
    setNote("");
    setPaidOn(today);
    setReviewing(false);
    setDone(null);
    setKey(newKey());
  }

  const chip = (on: boolean) =>
    `tap min-h-[44px] rounded-chip px-3.5 text-[14px] font-semibold ${on ? "bg-teal text-white" : "border-[1.5px] border-line-brand bg-white text-ink hover:border-teal-brand"}`;
  const input = "h-12 w-full rounded-control border border-neutral-300 bg-white px-3 text-[16px] text-ink focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/30";

  if (done) {
    return (
      <section className="rounded-panel border border-line-brand bg-white px-5 py-6" aria-live="polite">
        <h2 className="font-heading text-[22px] font-extrabold text-ink-heading">Expense recorded.</h2>
        <p className="mt-1 text-[14px] text-neutral-600">
          {done.needsApproval
            ? `${formatGHS(value)} for ${labelOf.get(category ?? "") ?? "your expense"} is waiting for approval in Office. It counts as money out once it is approved.`
            : `${formatGHS(value)} for ${labelOf.get(category ?? "") ?? "your expense"} is in your money out. Totals can take a moment to update.`}
        </p>
        {done.expenseId && (
          <div className="mt-3">
            <ReceiptAttach businessId={businessId} ownerType="expense" ownerId={done.expenseId} receipts={[]} canEdit />
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/money/transactions?dir=out" className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal px-4 text-[14px] font-bold text-white hover:bg-teal-hover">
            View transaction
          </Link>
          <button type="button" onClick={another} className="tap inline-flex min-h-[44px] items-center rounded-control border-[1.5px] border-line-brand bg-white px-4 text-[14px] font-bold text-teal-800">
            Record another expense
          </button>
          <Link href={back} className="tap inline-flex min-h-[44px] items-center px-2 text-[14px] font-semibold text-teal-800 hover:underline">
            Back to Money
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-panel border border-line-brand bg-white px-5 py-5 sm:px-6">
      <h2 className="font-heading text-[22px] font-extrabold text-ink-heading">Record expense</h2>
      <p className="mt-0.5 text-[14px] text-neutral-600">Keep track of money you spend on your business.</p>

      <div className="mt-5 flex flex-col gap-5">
        <label className="flex flex-col gap-1.5">
          <span className="text-[14px] font-semibold text-ink">Amount (GH¢)</span>
          <input
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => edit(setAmount)(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder="How much did you pay?"
            className={`${input} num font-heading text-[20px] font-bold`}
            aria-invalid={amount !== "" && !amountOk}
          />
        </label>

        <fieldset>
          <legend className="mb-1.5 text-[14px] font-semibold text-ink">What did you pay for?</legend>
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
            Bought stock to sell? <Link href="/inventory" className="font-semibold text-teal-800 underline">Receive it in Inventory</Link> so your stock and its cost stay right.
          </p>
        </fieldset>

        <div className="grid gap-5 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold text-ink">When was it paid?</span>
            <input type="date" value={paidOn} max={today} onChange={(e) => edit(setPaidOn)(e.target.value)} className={input} />
          </label>
          {(places.length > 1 || !allowBusinessWide) && (
            <label className="flex flex-col gap-1.5">
              <span className="text-[14px] font-semibold text-ink">Which place is this for?</span>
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
        </div>

        <fieldset>
          <legend className="mb-1.5 text-[14px] font-semibold text-ink">How did you pay?</legend>
          <div className="flex flex-wrap gap-2">
            {METHODS.map(([m, label]) => (
              <button key={m} type="button" aria-pressed={method === m} onClick={() => edit(setMethod)(m)} className={chip(method === m)}>
                {label}
              </button>
            ))}
          </div>
        </fieldset>

        <details className="rounded-control border border-neutral-200 px-3.5 py-1">
          <summary className="tap flex min-h-[44px] cursor-pointer items-center text-[14px] font-semibold text-teal-800">Add who you paid, a reference or a note</summary>
          <div className="flex flex-col gap-3 pb-3 pt-1">
            <label className="flex flex-col gap-1.5">
              <span className="text-[13.5px] font-semibold text-ink">Who did you pay?</span>
              <input value={payee} maxLength={120} onChange={(e) => edit(setPayee)(e.target.value)} placeholder="The landlord, ECG, a driver" className={input} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[13.5px] font-semibold text-ink">Receipt or MoMo reference</span>
              <input value={reference} maxLength={80} onChange={(e) => edit(setReference)(e.target.value)} placeholder="If you have one" className={`${input} font-mono`} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[13.5px] font-semibold text-ink">Anything to remember about it?</span>
              <textarea value={note} maxLength={500} rows={2} onChange={(e) => edit(setNote)(e.target.value)} className="w-full rounded-control border border-neutral-300 bg-white px-3 py-2.5 text-[16px] text-ink focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/30" />
            </label>
          </div>
        </details>

        <p className="text-[12.5px] text-neutral-600">Not paid yet? Record it once the money has left the business, so your money out stays true.</p>

        {reviewing ? (
          <div className="rounded-control bg-teal-50 px-4 py-3.5">
            <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-teal-800">Check before you record</p>
            <p className="mt-1 text-[15px] text-ink">
              <strong className="num font-heading text-[20px] font-extrabold">{formatGHS(value)}</strong> for {labelOf.get(category ?? "")}, paid by{" "}
              {PAID_BY[method ?? "other"]} on {new Date(`${paidOn}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}
              {places.length > 1 ? (place ? `, for ${placeName}` : ", for the whole business") : ""}
              {payee.trim() ? `, to ${payee.trim()}` : ""}.
            </p>
            <p className="mt-1 text-[12.5px] text-neutral-600">Recording it writes it down as money out, recorded by you. It does not send any money.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={record} disabled={busy} className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal px-4 text-[14px] font-bold text-white hover:bg-teal-hover disabled:opacity-60">
                {busy ? "Writing it into your books..." : "Record this expense"}
              </button>
              <button type="button" onClick={() => setReviewing(false)} disabled={busy} className="tap inline-flex min-h-[44px] items-center rounded-control border-[1.5px] border-line-brand bg-white px-4 text-[14px] font-bold text-teal-800">
                Change something
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={review} className="tap inline-flex min-h-[48px] items-center justify-center self-start rounded-control bg-teal px-5 text-[15px] font-bold text-white hover:bg-teal-hover">
            Review this expense
          </button>
        )}
        {error && (
          <p role="alert" className="rounded-control bg-danger-tint px-3 py-2 text-[13.5px] text-danger-ink">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
