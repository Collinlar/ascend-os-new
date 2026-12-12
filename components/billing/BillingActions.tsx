"use client";

// What a business does on Plans and billing (round 3, P4): dismiss a
// suggestion, ask Ascend for something or a top-up, cancel what it asked for.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { primaryAction, secondaryAction } from "@/components/shell/Page";

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const r = await fetch("/api/billing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: controller.signal });
    clearTimeout(timer);
    return { ok: r.ok, data: await r.json().catch(() => ({})) };
  } catch {
    return { ok: false, data: { error: "We could not reach Ascend just now. Check your connection and tap again." } };
  }
}

export function DismissSuggestion({ suggestionKey, businessId, ruleId, surface }: { suggestionKey: string; businessId: string; ruleId?: string; surface?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-end">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const r = await post({ action: "dismiss", businessId, key: suggestionKey, ruleId, surface });
          setBusy(false);
          if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. Tap again.");
          router.refresh();
        }}
        aria-label="Not for me. Hide this for 14 days"
        className="tap flex min-h-[44px] items-center px-1 text-[13px] font-semibold text-neutral-600 hover:text-ink"
      >
        {busy ? "Hiding it" : "Not for me"}
      </button>
      {error && <span role="alert" className="text-[12px] text-danger-ink">{error}</span>}
    </span>
  );
}

/** Off to Paystack for an order that is waiting (P5). */
async function payOnline(businessId: string, orderId: string, returnPath: string): Promise<string | null> {
  const r = await post({ action: "pay_online", businessId, orderId, returnPath });
  if (!r.ok || typeof r.data.checkoutUrl !== "string") return (r.data.error as string) ?? "Paystack did not start the payment just now. Tap again.";
  window.location.assign(r.data.checkoutUrl);
  return null;
}

export function PayOnline({ businessId, orderId, label, returnPath }: { businessId: string; orderId: string; label: string; returnPath: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const problem = await payOnline(businessId, orderId, returnPath);
          if (problem) {
            setError(problem);
            setBusy(false);
          }
        }}
        className={`${primaryAction} justify-center`}
      >
        {busy ? "Opening Paystack" : label}
      </button>
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
    </div>
  );
}

export function AskForIt({ businessId, sku, label, topUp, online, returnPath = "/billing/payments" }: { businessId: string; sku?: string; label: string; topUp?: number; online?: boolean; returnPath?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await post(sku ? { action: "request", businessId, sku } : { action: "request", businessId, topUp });
          if (!r.ok) {
            setBusy(false);
            return setError((r.data.error as string) ?? "That did not go through. Tap again.");
          }
          if (online && typeof r.data.order_id === "string") {
            const problem = await payOnline(businessId, r.data.order_id, returnPath);
            if (!problem) return;
            setError(`${problem} Your order ${r.data.reference ?? ""} is kept, so you can pay by transfer.`);
          }
          setBusy(false);
          router.refresh();
        }}
        className={`${primaryAction} justify-center`}
      >
        {busy ? (online ? "Opening Paystack" : "Sending it to Ascend") : label}
      </button>
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
    </div>
  );
}

/** The owner approves something that was paid but waits for them (K1). */
export function ApproveOrder({ businessId, orderId, label = "Approve it so it starts" }: { businessId: string; orderId: string; label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await post({ action: "approve", businessId, orderId });
          setBusy(false);
          if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. Tap again.");
          router.refresh();
        }}
        className={`${primaryAction} justify-center`}
      >
        {busy ? "Approving" : label}
      </button>
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
    </div>
  );
}

export function CancelOrder({ businessId, orderId }: { businessId: string; orderId: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!sure) {
    return (
      <button type="button" onClick={() => setSure(true)} className={`${secondaryAction} min-h-[40px] justify-center`}>
        I do not want it any more
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] text-neutral-700">Cancel this order? If you already paid, keep it and tell Ascend instead.</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const r = await post({ action: "cancel", businessId, orderId });
            setBusy(false);
            if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. Tap again.");
            router.refresh();
          }}
          className={`${secondaryAction} min-h-[40px]`}
        >
          {busy ? "Cancelling" : "Yes, cancel the order"}
        </button>
        <button type="button" onClick={() => setSure(false)} className="tap min-h-[40px] px-2 text-[13px] font-semibold text-neutral-600">
          Keep it
        </button>
      </div>
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
    </div>
  );
}

/** Tell Ascend about a checkout problem (K3, T07): the only thing that suggests a dedicated till. */
export function ReportCheckout({ businessId, places }: { businessId: string; places: Array<{ id: string; name: string }> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState(places[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (done) return <p role="status" className="text-[13px] text-success-ink">Thank you. Ascend will look at it with you.</p>;
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${secondaryAction} min-h-[44px]`}>
        Tell us about a checkout problem
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {places.length > 1 && (
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-neutral-700">
          Which place?
          <select value={place} onChange={(e) => setPlace(e.target.value)} className="h-11 rounded-control border border-neutral-300 bg-white px-3 text-[16px] font-normal text-ink">
            {places.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1 text-[13px] font-semibold text-neutral-700">
        What slows checkout down?
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value.slice(0, 300))}
          rows={3}
          placeholder="Two cashiers share one phone on Saturdays"
          className="rounded-control border border-neutral-300 px-3 py-2 text-[16px] font-normal text-ink"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || note.trim().length < 3}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const r = await post({ action: "report_checkout", businessId, locationId: place || undefined, note: note.trim() });
            setBusy(false);
            if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. Tap again.");
            setDone(true);
            router.refresh();
          }}
          className={`${primaryAction} min-h-[44px]`}
        >
          {busy ? "Sending it to Ascend" : "Send it to Ascend"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-600">
          Not now
        </button>
      </div>
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
    </div>
  );
}

// Convenience presets, not offers or a minimum (spec 7.1). The server
// accepts GHS 20 to GHS 20,000 (request_ascend_order), so GHS 10 is left out.
const AMOUNTS = [25, 50, 100, 200, 500];
const cedis = (n: number) => `GHS ${n.toLocaleString("en-GB", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

/**
 * Top up Ascend Balance, screen 1 (spec 7.1): an amount, a preview of what
 * is credited and an estimate of what is available after, then "Continue
 * to payment", which makes the top-up order that the payment methods
 * below then pay. Nothing is added to the Balance until Ascend confirms
 * the money.
 */
export function TopUpPicker({ businessId, available }: { businessId: string; available: number | null }) {
  const router = useRouter();
  const [amount, setAmount] = useState(100);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const value = custom ? Number(custom) : amount;
  const precise = !custom || /^\d+(\.\d{1,2})?$/.test(custom);
  const bad = !precise || !Number.isFinite(value) || value < 20 || value > 20000;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Suggested amounts">
        {AMOUNTS.map((a) => (
          <button
            key={a}
            type="button"
            aria-pressed={!custom && amount === a}
            onClick={() => {
              setAmount(a);
              setCustom("");
              setError(null);
            }}
            className={`tap min-h-[44px] rounded-full border-[1.5px] px-4 text-[14px] font-bold ${!custom && amount === a ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 text-neutral-700"}`}
          >
            GHS {a}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="topup-amount" className="text-[13px] font-semibold text-neutral-700">
          Enter amount (GHS)
        </label>
        <input
          id="topup-amount"
          inputMode="decimal"
          value={custom}
          onChange={(e) => {
            setCustom(e.target.value.replace(/[^\d.]/g, ""));
            setError(null);
          }}
          placeholder="How much would you like to add?"
          aria-describedby="topup-limits"
          className="h-11 rounded-control border border-neutral-300 px-3 text-[16px] font-normal text-ink"
        />
        <span id="topup-limits" className={`text-[12.5px] font-normal ${custom && bad ? "text-danger-ink" : "text-neutral-600"}`}>
          {custom && !precise ? "Use cedis and pesewas only, like 75 or 75.50." : "Between GHS 20 and GHS 20,000."}
        </span>
      </div>
      <dl className="flex flex-col gap-1.5 rounded-[14px] bg-neutral-50 px-4 py-3 text-[13.5px]">
        {available !== null && (
          <div className="flex justify-between gap-3">
            <dt className="text-neutral-600">Available now</dt>
            <dd className="num text-ink">{cedis(available)}</dd>
          </div>
        )}
        <div className="flex justify-between gap-3">
          <dt className="text-neutral-600">You pay</dt>
          <dd className="num text-ink">{bad ? "Pick an amount" : cedis(value)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-neutral-600">Added to your Balance</dt>
          <dd className="num font-semibold text-ink">{bad ? "Pick an amount" : cedis(value)}</dd>
        </div>
        {available !== null && !bad && (
          <div className="mt-1 flex justify-between gap-3 border-t border-neutral-200 pt-2">
            <dt className="text-ink">Available after it is confirmed (estimate)</dt>
            <dd className="num font-bold text-ink">{cedis(Math.round((available + value) * 100) / 100)}</dd>
          </div>
        )}
      </dl>
      <p className="-mt-2 text-[12.5px] text-neutral-600">No fee is added. The estimate can change if a campaign spends in the meantime. A top-up only adds money; it buys nothing by itself.</p>
      <div className="flex flex-col gap-2">
        <button
          type="button"
          disabled={busy || bad}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const r = await post({ action: "request", businessId, topUp: value });
            setBusy(false);
            if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. Tap again.");
            router.refresh();
          }}
          className="tap inline-flex min-h-[48px] items-center justify-center rounded-control bg-teal-700 px-5 text-[14.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-50"
        >
          {busy ? "Getting your payment ready..." : "Continue to payment"}
        </button>
        {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
      </div>
    </div>
  );
}

export function PrintReceipt() {
  return (
    <button type="button" onClick={() => window.print()} className={`${secondaryAction} min-h-[44px] print:hidden`}>
      Print or save as PDF
    </button>
  );
}

/** Tell me when (round 8, R7a): a service that is coming soon. Asking twice changes nothing. */
export function NotifyMe({ businessId, serviceKey, noted }: { businessId: string; serviceKey: string; noted: boolean }) {
  const [done, setDone] = useState(noted);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (done) return <span className="inline-flex min-h-[44px] items-center text-[13px] font-semibold text-success-ink">We will tell you on WhatsApp</span>;
  return (
    <span className="flex flex-col items-start">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await post({ action: "notify_me", businessId, key: serviceKey });
          setBusy(false);
          if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. Tap again.");
          setDone(true);
        }}
        className="tap inline-flex min-h-[44px] items-center text-[13px] font-bold text-teal-700 hover:text-teal-800 disabled:opacity-60"
      >
        {busy ? "Noting it..." : "Tell me when"}
      </button>
      {error && <span role="alert" className="text-[12.5px] text-danger-ink">{error}</span>}
    </span>
  );
}
