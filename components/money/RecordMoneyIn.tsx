"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatGHS } from "@/lib/money";
import ReceiptAttach from "./ReceiptAttach";
import { AMOUNT_OK, METHODS, METHOD_WORDS, chip, errorBox, input, longDay, newKey, primaryBtn, secondaryBtn, textarea, type Method } from "./form";

// Record money in that is not a sale (Ascend Money spec v1.0, 7.1; MO17).
// Money the owner put in, a loan, other income, money paid back: counted in
// money in, never as a sale or profit. Sales are recorded where they happen.

const HINT: Record<string, string> = {
  "in.owner_capital": "Your own money, put into the business",
  "in.loan": "From a bank, a susu group, family or a friend",
  "in.other_income": "Rent from a tenant, interest, a grant",
  "in.money_back": "A supplier refund, a deposit returned",
};

export default function RecordMoneyIn({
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
  const [day, setDay] = useState(today);
  const [method, setMethod] = useState<Method | null>(null);
  const [place, setPlace] = useState<string>(defaultPlace ?? "");
  const [from, setFrom] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const [key, setKey] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<null | { id: string }>(null);

  const labelOf = new Map(categories.map((c) => [c.key, c.label] as const));
  const value = Number(amount);
  const amountOk = AMOUNT_OK(amount);
  const placeName = place ? places.find((p) => p.id === place)?.name ?? "" : "the whole business";

  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setError(null);
    setDuplicate(false);
    if (reviewing) setReviewing(false);
    setKey(newKey());
  };

  function review() {
    if (!amountOk) return setError("Enter how much came in, in cedis and pesewas, like 500 or 500.50.");
    if (!category) return setError("Pick where the money came from.");
    if (!method) return setError("Say how it came in: cash, MoMo, bank, card or other.");
    if (!day || day > today) return setError("The day it came in cannot be after today.");
    if (!allowBusinessWide && !place) return setError("Pick the place this is for.");
    setError(null);
    setReviewing(true);
  }

  async function record(confirmDuplicate = false) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/money/money-in", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ businessId, idempotencyKey: key, amount: amount.trim(), category, receivedOn: day, method, locationId: place || null, fromName: from, reference, note, confirmDuplicate }),
        signal: AbortSignal.timeout(20000),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 409 && body.duplicate) {
        setDuplicate(true);
        return;
      }
      if (!res.ok) {
        setError(body.error ?? "This record could not be saved. Check its status before trying again.");
        return;
      }
      setDone({ id: body.moneyInId });
      router.refresh();
    } catch {
      setError("We could not reach Ascend just now. Tap again: it will not be recorded twice.");
    } finally {
      setBusy(false);
    }
  }

  function another() {
    setAmount("");
    setCategory(null);
    setMethod(null);
    setFrom("");
    setReference("");
    setNote("");
    setDay(today);
    setReviewing(false);
    setDuplicate(false);
    setDone(null);
    setKey(newKey());
  }

  if (done) {
    return (
      <section className="rounded-panel border border-line-brand bg-white px-5 py-6" aria-live="polite">
        <h2 className="font-heading text-[22px] font-extrabold text-ink-heading">Money in recorded.</h2>
        <p className="mt-1 text-[14px] text-neutral-600">
          {formatGHS(value)}, {(labelOf.get(category ?? "") ?? "money in").toLowerCase()}, is in your money in. It is not counted as a sale. Totals can take a moment to update.
        </p>
        <div className="mt-3">
          <ReceiptAttach businessId={businessId} ownerType="other_money_in" ownerId={done.id} receipts={[]} canEdit />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/money/transactions?dir=in" className={primaryBtn}>
            View transaction
          </Link>
          <button type="button" onClick={another} className={secondaryBtn}>
            Record more money in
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
      <h2 className="font-heading text-[22px] font-extrabold text-ink-heading">Record money in</h2>
      <p className="mt-0.5 text-[14px] text-neutral-600">For money that came into the business and is not a sale. Sales are recorded at the till, in the shop or on an invoice.</p>

      <div className="mt-5 flex flex-col gap-5">
        <label className="flex flex-col gap-1.5">
          <span className="text-[14px] font-semibold text-ink">Amount (GH¢)</span>
          <input
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => edit(setAmount)(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder="How much came in?"
            className={`${input} num font-heading text-[20px] font-bold`}
            aria-invalid={amount !== "" && !amountOk}
          />
        </label>

        <fieldset>
          <legend className="mb-1.5 text-[14px] font-semibold text-ink">Where did it come from?</legend>
          <div className="flex flex-col gap-2 sm:grid sm:grid-cols-2">
            {categories.map((c) => (
              <button
                key={c.key}
                type="button"
                aria-pressed={category === c.key}
                onClick={() => edit(setCategory)(c.key)}
                className={`tap flex min-h-[56px] flex-col items-start justify-center rounded-control px-3.5 py-2 text-left ${
                  category === c.key ? "bg-teal text-white" : "border-[1.5px] border-line-brand bg-white text-ink hover:border-teal-brand"
                }`}
              >
                <span className="text-[14px] font-semibold">{c.label}</span>
                {HINT[c.key] && <span className={`text-[12.5px] ${category === c.key ? "" : "text-neutral-600"}`}>{HINT[c.key]}</span>}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-5 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold text-ink">When did it come in?</span>
            <input type="date" value={day} max={today} onChange={(e) => edit(setDay)(e.target.value)} className={input} />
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
          <legend className="mb-1.5 text-[14px] font-semibold text-ink">How did it come in?</legend>
          <div className="flex flex-wrap gap-2">
            {METHODS.map(([m, label]) => (
              <button key={m} type="button" aria-pressed={method === m} onClick={() => edit(setMethod)(m)} className={chip(method === m)}>
                {label}
              </button>
            ))}
          </div>
        </fieldset>

        <details className="rounded-control border border-neutral-200 px-3.5 py-1">
          <summary className="tap flex min-h-[44px] cursor-pointer items-center text-[14px] font-semibold text-teal-800">Add who it came from, a reference or a note</summary>
          <div className="flex flex-col gap-3 pb-3 pt-1">
            <label className="flex flex-col gap-1.5">
              <span className="text-[13.5px] font-semibold text-ink">Who did it come from?</span>
              <input value={from} maxLength={120} onChange={(e) => edit(setFrom)(e.target.value)} placeholder="Your name, the bank, a family member" className={input} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[13.5px] font-semibold text-ink">MoMo or bank reference</span>
              <input value={reference} maxLength={80} onChange={(e) => edit(setReference)(e.target.value)} placeholder="If you have one" className={`${input} font-mono`} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[13.5px] font-semibold text-ink">Anything to remember about it?</span>
              <textarea value={note} maxLength={500} rows={2} onChange={(e) => edit(setNote)(e.target.value)} placeholder="For a loan: when and how it is paid back" className={textarea} />
            </label>
          </div>
        </details>

        {reviewing ? (
          <div className="rounded-control bg-teal-50 px-4 py-3.5">
            <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-teal-800">Check before you record</p>
            <p className="mt-1 text-[15px] text-ink">
              <strong className="num font-heading text-[20px] font-extrabold">{formatGHS(value)}</strong>, {(labelOf.get(category ?? "") ?? "").toLowerCase()}, came in by{" "}
              {METHOD_WORDS[method ?? "other"]} on {longDay(day)}
              {places.length > 1 ? `, for ${placeName}` : ""}
              {from.trim() ? `, from ${from.trim()}` : ""}.
            </p>
            <p className="mt-1 text-[12.5px] text-neutral-600">It is added to your money in, recorded by you. It is not a sale and does not count as profit.</p>
            {duplicate ? (
              <div className="mt-3 rounded-control bg-gold-100 px-3 py-2.5 text-[13.5px] text-gold-700" role="alert">
                <p className="font-semibold">You already recorded {formatGHS(value)} of {(labelOf.get(category ?? "") ?? "this").toLowerCase()} on that day.</p>
                <p className="mt-0.5">If this is a second, separate amount, record it again. If not, you are done.</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" onClick={() => record(true)} disabled={busy} className={primaryBtn}>
                    {busy ? "Writing it into your books..." : "Yes, record it again"}
                  </button>
                  <Link href="/money/transactions?dir=in" className={secondaryBtn}>
                    See what is recorded
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => record(false)} disabled={busy} className={primaryBtn}>
                  {busy ? "Writing it into your books..." : "Record this money in"}
                </button>
                <button type="button" onClick={() => setReviewing(false)} disabled={busy} className={secondaryBtn}>
                  Change something
                </button>
              </div>
            )}
          </div>
        ) : (
          <button type="button" onClick={review} className="tap inline-flex min-h-[48px] items-center justify-center self-start rounded-control bg-teal px-5 text-[15px] font-bold text-white hover:bg-teal-hover">
            Review this money in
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
