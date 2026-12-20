"use client";

// Recording money paid to Ascend (round 3, P4), and a business's Account
// Manager. Each form says what it will do before it does it.

import { useState } from "react";
import { useRouter } from "next/navigation";

const input = "min-h-[44px] w-full rounded-control border border-line bg-white px-3 text-base text-ink placeholder:text-ink-muted focus:border-teal focus:outline-none sm:text-sm";
const button = "tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal px-4 text-sm font-bold text-white disabled:opacity-60";

async function post(body: Record<string, unknown>) {
  try {
    const r = await fetch("/api/admin/billing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { ok: r.ok, data: await r.json().catch(() => ({})) };
  } catch {
    return { ok: false, data: { error: "We could not reach the server. Try again." } };
  }
}

function PaidWith({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={input} aria-label="How they paid">
      <option value="bank_transfer">Bank transfer</option>
      <option value="momo">MoMo</option>
      <option value="cash">Cash</option>
      <option value="card">Card</option>
    </select>
  );
}

export function RecordPayment({ orderId, amount, reference }: { orderId: string; amount: string; reference: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [paidWith, setPaidWith] = useState("bank_transfer");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" className={button} onClick={() => setOpen(true)}>
        Record the money
      </button>
    );
  }
  return (
    <div className="flex w-full flex-col gap-2">
      <p className="text-[13px] text-ink">
        Record {amount} received for {reference}. It switches on for the business straight away.
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <PaidWith value={paidWith} onChange={setPaidWith} />
        <input className={input} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Bank or MoMo reference" aria-label="Bank or MoMo reference" />
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const r = await post({ action: "record_payment", orderId, paidWith, reference: ref });
            setBusy(false);
            if (!r.ok) return setError(r.data.error ?? "That did not go through.");
            router.refresh();
          }}
        >
          {busy ? "Recording" : `Yes, ${amount} arrived`}
        </button>
        <button type="button" className="tap min-h-[44px] px-2 text-[13px] font-semibold text-ink-muted" onClick={() => setOpen(false)}>
          Not yet
        </button>
      </div>
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
    </div>
  );
}

export function RecordTopUp({ businesses }: { businesses: Array<{ id: string; name: string }> }) {
  const router = useRouter();
  const [businessId, setBusinessId] = useState("");
  const [amount, setAmount] = useState("");
  const [paidWith, setPaidWith] = useState("bank_transfer");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <select value={businessId} onChange={(e) => setBusinessId(e.target.value)} className={input} aria-label="Which business">
        <option value="">Which business paid?</option>
        {businesses.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input className={input} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="Amount in GHS" aria-label="Amount in GHS" />
        <PaidWith value={paidWith} onChange={setPaidWith} />
        <input className={input} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Bank or MoMo reference" aria-label="Bank or MoMo reference" />
      </div>
      <button
        type="button"
        className={`${button} self-start`}
        disabled={busy || !businessId || !amount}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          const r = await post({ action: "record_payment", businessId, amount: Number(amount), paidWith, reference: ref });
          setBusy(false);
          if (!r.ok) return setMsg({ ok: false, text: r.data.error ?? "That did not go through." });
          setMsg({ ok: true, text: `GHS ${amount} added to their Balance. Receipt ${r.data.reference}.` });
          setAmount("");
          setRef("");
          router.refresh();
        }}
      >
        {busy ? "Adding it" : "Add to their Balance"}
      </button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[13px] ${msg.ok ? "text-success-ink" : "text-danger-ink"}`}>{msg.text}</p>}
    </div>
  );
}

export function ManagerForm({ businessId, current }: { businessId: string; current: { name: string; whatsapp: string } | null }) {
  const router = useRouter();
  const [name, setName] = useState(current?.name ?? "");
  const [whatsapp, setWhatsapp] = useState(current?.whatsapp ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (action: "set_manager" | "remove_manager") => {
    setBusy(true);
    setError(null);
    const r = await post({ action, businessId, name, whatsapp });
    setBusy(false);
    if (!r.ok) return setError(r.data.error ?? "That did not go through.");
    if (action === "remove_manager") {
      setName("");
      setWhatsapp("");
    }
    router.refresh();
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <input className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Their name, like Ama K." aria-label="Account Manager name" />
        <input className={input} value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="Their WhatsApp, +233..." aria-label="Account Manager WhatsApp" inputMode="tel" />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy} onClick={() => send("set_manager")}>
          {current ? "Save the Account Manager" : "Assign the Account Manager"}
        </button>
        {current && (
          <button type="button" className="tap min-h-[44px] px-2 text-[13px] font-semibold text-ink-muted" disabled={busy} onClick={() => send("remove_manager")}>
            Remove them
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
    </div>
  );
}

// Setup units given by hand (0221): to put right a failed import, help a
// first setup, or as agreed in a sale. Always with a reason.
export function GiveUnits({ businessId }: { businessId: string }) {
  const router = useRouter();
  const [capability, setCapability] = useState("smart_setup");
  const [units, setUnits] = useState("10");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const give = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    const r = await post({ action: "give_units", businessId, capability, units: Number(units), reason });
    setBusy(false);
    if (!r.ok) return setError(r.data.error ?? "That did not go through.");
    setDone(`Given. They now have ${Number(r.data.left).toLocaleString("en-GB")} ${capability === "bulk_setup" ? "Bulk Setup products" : "photo products"} left.`);
    setReason("");
    router.refresh();
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-2">
        <select className={input} value={capability} onChange={(e) => setCapability(e.target.value)} aria-label="What to give">
          <option value="smart_setup">Photo products</option>
          <option value="bulk_setup">Bulk Setup, 90 days</option>
        </select>
        <input className={input} value={units} onChange={(e) => setUnits(e.target.value)} inputMode="numeric" aria-label="How many" />
      </div>
      <input className={input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why, like: import failed on 20 Dec" aria-label="Why you are giving them" maxLength={160} />
      <button type="button" className={`${button} self-start`} disabled={busy || reason.trim().length < 8 || !(Number(units) >= 1)} onClick={give}>
        {busy ? "Giving..." : `Give ${Number(units) >= 1 ? Number(units).toLocaleString("en-GB") : ""} units`}
      </button>
      {done && <p role="status" className="text-[13px] text-success-ink">{done}</p>}
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
    </div>
  );
}

// Money going back on a paid order (round 7, F4): to the business's Balance,
// or sent back by Finance with a reference. Once per order. Any partner
// commission on it is taken back in proportion. It does not switch off what
// was bought.
export function RecordRefund({ orderId, amount, reference }: { orderId: string; amount: number; reference: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(String(amount));
  const [way, setWay] = useState("balance");
  const [ref, setRef] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" className="tap min-h-[44px] px-1 text-[13px] font-semibold text-teal-700" onClick={() => setOpen(true)}>
        Record a refund
      </button>
    );
  }
  const n = Number(value);
  return (
    <div className="flex w-full flex-col gap-2 rounded-control bg-neutral-50 p-3">
      <p className="text-[13px] text-ink">
        Money going back on {reference}. Recording it does not switch off what they bought. Any partner commission on this order is taken back in proportion.
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input className={input} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ""))} aria-label="Amount going back, in GHS" placeholder="Amount in GHS" />
        <select value={way} onChange={(e) => setWay(e.target.value)} className={input} aria-label="How the money goes back">
          <option value="balance">To their Ascend Balance</option>
          <option value="momo">Sent back by MoMo</option>
          <option value="bank_transfer">Sent back by bank transfer</option>
          <option value="card">Back to their card</option>
        </select>
        {way !== "balance" && <input className={input} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="MoMo or bank reference" aria-label="MoMo or bank reference" />}
      </div>
      <input className={input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is it going back?" aria-label="Why the money is going back" maxLength={300} />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={button}
          disabled={busy || !(n > 0) || n > amount || reason.trim().length < 8}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const r = await post({ action: "record_refund", orderId, amount: n, way, reference: ref, reason });
            setBusy(false);
            if (!r.ok) return setError(r.data.error ?? "That did not go through.");
            setOpen(false);
            router.refresh();
          }}
        >
          {busy ? "Recording" : way === "balance" ? `Put GHS ${value || 0} back on their Balance` : `Record GHS ${value || 0} sent back`}
        </button>
        <button type="button" className="tap min-h-[44px] px-2 text-[13px] font-semibold text-ink-muted" onClick={() => setOpen(false)}>
          Keep it as it is
        </button>
      </div>
      {n > amount && <p className="text-[13px] text-danger-ink">No more than the GHS {amount.toLocaleString("en-GB")} they paid.</p>}
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
    </div>
  );
}
