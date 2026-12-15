"use client";

// Changing one booking from the business side (Services spec v1.0, wave 2;
// 0212): move it, cancel it with the money decided, decide the money after a
// cancellation or no-show, and plan payments for agreed work. The database
// checks every rule again; this only asks the questions in order.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { primaryAction, secondaryAction } from "@/components/shell/Page";
import { formatGHS } from "@/lib/money";

type Rule = "return" | "keep" | "decide";

export interface PlanPartView {
  id: string;
  kind: "deposit" | "instalment" | "balance" | "full";
  amountDue: number;
  paid: number;
  outstanding: number;
  dueDate: string | null;
}

interface Props {
  bookingId: string;
  businessId: string;
  itemId: string;
  status: string;
  start: string | null;
  providerId: string | null;
  team: Array<{ membershipId: string; name: string }>;
  /** Handles every booking; false for someone who handles only their own. */
  manageAll: boolean;
  ownMembershipId: string | null;
  seeMoney: boolean;
  paid: number;
  price: number | null;
  depositRequired: number;
  cancelledBy: string | null;
  moneySettled: boolean;
  updatedAt: string | null;
  terms: { lateCancel: Rule; noShow: Rule } | null;
  parts: PlanPartView[];
  ready: boolean;
  customerFirst: string;
}

const ACCRA = "Africa/Accra";
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: ACCRA, hour: "2-digit", minute: "2-digit" });
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: ACCRA, weekday: "short", day: "numeric", month: "short" });
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: ACCRA });

const chip = (on: boolean) =>
  `tap min-h-[44px] rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold disabled:opacity-50 ${
    on ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700"
  }`;
const input =
  "min-h-[44px] rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-base text-ink focus:border-teal focus:outline-none sm:text-[14px]";

export default function BookingChanges(p: Props) {
  const router = useRouter();
  const [open, setOpen] = useState<"move" | "cancel" | "plan" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/services/bookings/${p.bookingId}/manage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "That did not save. Tap again.");
        return false;
      }
      setOpen(null);
      router.refresh();
      return true;
    } catch {
      setError("We could not reach Ascend just now. Check your connection and tap again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const movable = ["requested", "quoted", "confirmed"].includes(p.status);
  const cancellable = ["requested", "quoted", "confirmed", "in_progress"].includes(p.status);
  const needsDecision = ["cancelled", "no_show"].includes(p.status) && p.paid > 0.005 && !p.moneySettled && p.manageAll;
  const planable = p.ready && p.manageAll && p.seeMoney && (p.price ?? 0) > 0 && ["quoted", "confirmed", "in_progress"].includes(p.status);

  if (!p.ready && !cancellable) return null;

  return (
    <div className="flex flex-col gap-2.5">
      {needsDecision && <DecideMoney {...p} busy={busy} onSend={send} />}

      {p.ready && open === null && (
        <div className="flex flex-col gap-2">
          {movable && (
            <button type="button" onClick={() => setOpen("move")} className={`${secondaryAction} min-h-[44px] justify-center`}>
              {p.start ? "Move to another time" : "Give it a time"}
            </button>
          )}
          {planable && (
            <button type="button" onClick={() => setOpen("plan")} className={`${secondaryAction} min-h-[44px] justify-center`}>
              {p.parts.some((x) => x.kind === "instalment") ? "Change the payment plan" : "Plan the payments"}
            </button>
          )}
          {cancellable && (
            <button type="button" onClick={() => setOpen("cancel")} className={`${secondaryAction} min-h-[44px] justify-center`}>
              Cancel this booking
            </button>
          )}
        </div>
      )}

      {open === "move" && <Move {...p} busy={busy} onSend={send} onClose={() => setOpen(null)} />}
      {open === "cancel" && <Cancel {...p} busy={busy} onSend={send} onClose={() => setOpen(null)} />}
      {open === "plan" && <Plan {...p} busy={busy} onSend={send} onClose={() => setOpen(null)} />}

      {error && (
        <p role="alert" className="text-[13px] font-semibold text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}

type Send = (body: Record<string, unknown>) => Promise<boolean>;

function Move(p: Props & { busy: boolean; onSend: Send; onClose: () => void }) {
  const people = p.manageAll ? p.team : p.team.filter((m) => m.membershipId === p.ownMembershipId);
  const [who, setWho] = useState(p.providerId ?? p.ownMembershipId ?? people[0]?.membershipId ?? "");
  const [day, setDay] = useState(p.start ? p.start.slice(0, 10) >= today() ? p.start.slice(0, 10) : today() : today());
  const [slots, setSlots] = useState<Array<{ start: string }> | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!who || !day) return;
    let live = true;
    setSlots(null);
    setPick(null);
    setLoadError(null);
    const q = new URLSearchParams({ businessId: p.businessId, itemId: p.itemId, membershipId: who, date: day });
    fetch(`/api/services/bookings?${q.toString()}`)
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (!live) return;
        if (!ok) setLoadError(d.error ?? "We could not check that day. Tap another day.");
        else setSlots(d.slots ?? []);
      })
      .catch(() => live && setLoadError("We could not reach Ascend just now. Tap another day to try again."));
    return () => {
      live = false;
    };
  }, [who, day, p.businessId, p.itemId]);

  return (
    <div className="flex flex-col gap-3 rounded-panel border border-line-brand p-3">
      <strong className="text-[14px] text-ink">{p.start ? "Move this booking" : "Give this request a time"}</strong>
      {people.length > 1 && (
        <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
          Who does it
          <select value={who} onChange={(e) => setWho(e.target.value)} className={input}>
            {people.map((m) => (
              <option key={m.membershipId} value={m.membershipId}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
        Day
        <input type="date" value={day} min={today()} onChange={(e) => setDay(e.target.value)} className={input} />
      </label>
      {loadError ? (
        <p className="text-[13px] text-danger-ink">{loadError}</p>
      ) : slots === null ? (
        <p className="text-[13px] text-neutral-600">Checking free times on {dayLabel(`${day}T12:00:00Z`)}...</p>
      ) : slots.length === 0 ? (
        <p className="text-[13px] text-neutral-600">No free time that day for this service. Try another day or person.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Free times">
          {slots.map((s) => (
            <button key={s.start} type="button" role="radio" aria-checked={pick === s.start} onClick={() => setPick(s.start)} className={chip(pick === s.start)}>
              {clock(s.start)}
            </button>
          ))}
        </div>
      )}
      {p.status === "requested" && !p.start && <span className="text-[12px] text-neutral-600">It stays a request until you accept it. Accepting confirms the time with {p.customerFirst}.</span>}
      <span className="text-[12px] text-neutral-600">Any money already paid stays on the booking. Tell {p.customerFirst} about the new time on WhatsApp.</span>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={p.busy || !pick}
          onClick={() => pick && p.onSend({ action: "reschedule", newStart: pick, membershipId: who, expectedUpdatedAt: p.updatedAt })}
          className={`${primaryAction} flex-1 justify-center disabled:opacity-60`}
        >
          {p.busy ? "Moving..." : pick ? `Move it to ${dayLabel(pick)}, ${clock(pick)}` : "Pick a free time"}
        </button>
        <button type="button" onClick={p.onClose} className={secondaryAction}>
          Keep it
        </button>
      </div>
    </div>
  );
}

function Cancel(p: Props & { busy: boolean; onSend: Send; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [by, setBy] = useState<"customer" | "business">("customer");
  const [money, setMoney] = useState<"return" | "keep" | "later" | null>(null);
  const [note, setNote] = useState("");
  const hasMoney = p.paid > 0.005;
  const rule = p.terms?.lateCancel ?? null;
  const pickedKeepAfterBusiness = by === "business" && money === "keep";

  return (
    <div className="flex flex-col gap-3 rounded-panel border border-line-brand p-3">
      <strong className="text-[14px] text-ink">Cancel this booking</strong>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Who asked to cancel">
        <button type="button" role="radio" aria-checked={by === "customer"} onClick={() => setBy("customer")} className={chip(by === "customer")}>
          {p.customerFirst} asked
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={by === "business"}
          onClick={() => {
            setBy("business");
            if (money === "keep") setMoney(null);
          }}
          className={chip(by === "business")}
        >
          We called it off
        </button>
      </div>
      <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is it cancelled?" aria-label="Why it is cancelled" className={input} />
      {hasMoney && p.seeMoney && (
        <span className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-ink">{p.customerFirst} has paid {formatGHS(p.paid)}. What happens to it?</span>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="What happens to the money">
            <button type="button" role="radio" aria-checked={money === "return"} onClick={() => setMoney("return")} className={chip(money === "return")}>
              Give it back
            </button>
            {by === "customer" && (
              <button type="button" role="radio" aria-checked={money === "keep"} onClick={() => setMoney("keep")} className={chip(money === "keep")}>
                Keep it
              </button>
            )}
            <button type="button" role="radio" aria-checked={money === "later"} onClick={() => setMoney("later")} className={chip(money === "later")}>
              Decide later
            </button>
          </div>
          <span className="text-[12px] text-neutral-600">
            {by === "business"
              ? "You called it off, so the money goes back to them."
              : rule === "keep"
                ? "The terms they booked under: a late cancellation keeps the deposit. A cancellation before the change deadline gets it back."
                : rule === "return"
                  ? "The terms they booked under: the deposit comes back even on a late cancellation."
                  : p.terms
                    ? "The terms they booked under leave this to you."
                    : "No terms were recorded when this was booked, so decide fairly and say why."}
          </span>
          {money === "keep" && <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why the deposit is kept" aria-label="Why the deposit is kept" className={input} />}
          {money === "return" && <span className="text-[12px] text-neutral-600">Cancelling does not send the money. Send it by MoMo, cash or bank, then mark it returned on this page.</span>}
        </span>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={p.busy || reason.trim().length < 3 || (hasMoney && p.seeMoney && !money) || pickedKeepAfterBusiness}
          onClick={() => p.onSend({ action: "cancel", reason, initiatedBy: by, money: hasMoney && p.seeMoney ? money : undefined, note })}
          className={`${primaryAction} flex-1 justify-center disabled:opacity-60`}
        >
          {p.busy ? "Cancelling..." : "Cancel the booking"}
        </button>
        <button type="button" onClick={p.onClose} className={secondaryAction}>
          Keep it
        </button>
      </div>
    </div>
  );
}

function DecideMoney(p: Props & { busy: boolean; onSend: Send }) {
  const [money, setMoney] = useState<"return" | "keep" | null>(null);
  const [note, setNote] = useState("");
  const keepAllowed = !(p.status === "cancelled" && p.cancelledBy === "business");
  const rule = p.status === "no_show" ? p.terms?.noShow : p.terms?.lateCancel;
  return (
    <div className="flex flex-col gap-2.5 rounded-panel border border-gold bg-gold-light px-3.5 py-3">
      <strong className="text-[14px] text-gold-ink">
        {formatGHS(p.paid)} paid. {p.status === "no_show" ? `${p.customerFirst} did not come.` : "The booking is cancelled."} Decide what happens to it.
      </strong>
      <span className="text-[12.5px] text-gold-ink">
        {rule === "keep" ? "Their terms say the deposit is kept." : rule === "return" ? "Their terms say the deposit comes back." : "Their terms leave it to you."}
      </span>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => setMoney("return")} className={chip(money === "return")}>
          Give it back
        </button>
        {keepAllowed && (
          <button type="button" onClick={() => setMoney("keep")} className={chip(money === "keep")}>
            Keep it
          </button>
        )}
      </div>
      {money === "keep" && <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why the deposit is kept" aria-label="Why the deposit is kept" className={input} />}
      <button
        type="button"
        disabled={p.busy || !money}
        onClick={() => p.onSend({ action: "decide_money", money, note })}
        className={`${primaryAction} justify-center disabled:opacity-60`}
      >
        {p.busy ? "Saving..." : money === "keep" ? "Keep the deposit" : money === "return" ? "Mark it to give back" : "Choose one"}
      </button>
    </div>
  );
}

function Plan(p: Props & { busy: boolean; onSend: Send; onClose: () => void }) {
  const paidParts = p.parts.filter((x) => x.kind === "instalment" && x.paid > 0.005);
  const openParts = p.parts.filter((x) => x.kind === "instalment" && x.paid <= 0.005);
  const [rows, setRows] = useState<Array<{ amount: string; dueDate: string }>>(
    openParts.length ? openParts.map((x) => ({ amount: x.amountDue.toFixed(2), dueDate: x.dueDate ?? "" })) : [{ amount: "", dueDate: "" }]
  );
  const kept = paidParts.reduce((n, x) => n + x.amountDue, 0);
  const room = Math.max(0, (p.price ?? 0) - p.depositRequired - kept);
  const planned = rows.reduce((n, r) => n + (Number(r.amount) || 0), 0);
  const left = room - planned;
  const valid = rows.every((r) => Number(r.amount) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(r.dueDate)) && left >= -0.005;

  return (
    <div className="flex flex-col gap-3 rounded-panel border border-line-brand p-3">
      <strong className="text-[14px] text-ink">Payment plan</strong>
      <span className="text-[12.5px] text-neutral-700">
        Agreed {formatGHS(p.price ?? 0)}
        {p.depositRequired > 0 ? `, deposit ${formatGHS(p.depositRequired)}` : ""}
        {kept > 0 ? `, ${formatGHS(kept)} in parts already paid into` : ""}. Payments fill the deposit first, then each part by its date.
      </span>
      {rows.map((r, i) => (
        <div key={i} className="flex items-end gap-2">
          <label className="flex flex-1 flex-col gap-1 text-xs font-semibold text-neutral-600">
            Part {paidParts.length + i + 1}, GHS
            <input inputMode="decimal" value={r.amount} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value.replace(/[^\d.]/g, "") } : x)))} className={`${input} num`} />
          </label>
          <label className="flex flex-1 flex-col gap-1 text-xs font-semibold text-neutral-600">
            Due
            <input type="date" value={r.dueDate} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, dueDate: e.target.value } : x)))} className={input} />
          </label>
          {rows.length > 1 && (
            <button type="button" aria-label={`Remove part ${paidParts.length + i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))} className="tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-600">
              Remove
            </button>
          )}
        </div>
      ))}
      {rows.length + paidParts.length < 6 && (
        <button type="button" onClick={() => setRows([...rows, { amount: "", dueDate: "" }])} className="tap self-start text-[13px] font-bold text-teal-800">
          Add a part
        </button>
      )}
      <span className={`text-[12.5px] ${left < -0.005 ? "font-semibold text-danger-ink" : "text-neutral-600"}`}>
        {left < -0.005 ? `That is ${formatGHS(-left)} more than the price allows.` : `${formatGHS(left)} is left as the balance when the work is done.`}
      </span>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={p.busy || !valid}
          onClick={() => p.onSend({ action: "plan", parts: rows.map((r) => ({ amount: Number(r.amount), dueDate: r.dueDate })) })}
          className={`${primaryAction} flex-1 justify-center disabled:opacity-60`}
        >
          {p.busy ? "Saving..." : "Save the payment plan"}
        </button>
        <button type="button" onClick={p.onClose} className={secondaryAction}>
          Not now
        </button>
      </div>
    </div>
  );
}
