"use client";

// Asking Ascend for a quote (round 6, S1). Setup asks what should be ready,
// how many products, where the records are now, how many places and how
// Ascend should work; a device or a bundle asks only where and anything to
// add. Nothing is charged by asking: Ascend writes a quote first.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { primaryAction } from "@/components/shell/Page";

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

type Choice = { key: string; label: string };

const field = "min-h-[44px] w-full rounded-[12px] border border-neutral-300 bg-white px-3 text-[16px] text-ink focus:border-teal-700 focus:outline-none";

function Radios({ name, legend, options, value, onChange }: { name: string; legend: string; options: Choice[]; value: string; onChange: (v: string) => void }) {
  return (
    <fieldset>
      <legend className="text-[14px] font-bold text-ink">{legend}</legend>
      <div className="mt-2 flex flex-col gap-1.5">
        {options.map((o) => (
          <label key={o.key} className={`tap flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[12px] border px-3 ${value === o.key ? "border-teal-700 bg-teal-50" : "border-neutral-200"}`}>
            <input type="radio" name={name} value={o.key} checked={value === o.key} onChange={() => onChange(o.key)} className="h-4 w-4 accent-teal-700" />
            <span className="text-[14px] text-ink">{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function SetupRequestForm({
  businessId,
  sku,
  setup,
  wantsOptions,
  defaultWants,
  counts,
  recordsNow,
  ways,
  from,
}: {
  businessId: string;
  sku: string;
  /** Setup asks the full intake; a device or bundle asks less. */
  setup: boolean;
  wantsOptions: Choice[];
  defaultWants: string[];
  counts: Choice[];
  recordsNow: Choice[];
  ways: Choice[];
  from?: string;
}) {
  const router = useRouter();
  const [wants, setWants] = useState<string[]>(defaultWants);
  const [count, setCount] = useState("");
  const [records, setRecords] = useState("");
  const [places, setPlaces] = useState("1");
  const [way, setWay] = useState("either");
  const [city, setCity] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (setup && wants.length === 0) return setError("Pick at least one thing you want ready.");
    setBusy(true);
    setError(null);
    const n = parseInt(places, 10);
    const r = await post({
      action: "ask_quote",
      businessId,
      sku,
      wants: setup ? wants : [],
      productCount: setup ? count : "",
      recordsNow: setup ? records : "",
      places: setup && n >= 1 && n <= 50 ? n : undefined,
      deliveryWay: setup ? way : "",
      city,
      note,
      from,
    });
    setBusy(false);
    if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. Tap again.");
    router.refresh();
  }

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {setup && (
        <>
          <fieldset>
            <legend className="text-[14px] font-bold text-ink">What do you want ready?</legend>
            <p className="text-[12.5px] text-neutral-600">Pick all that apply.</p>
            <div className="mt-2 flex flex-col gap-1.5">
              {wantsOptions.map((o) => {
                const on = wants.includes(o.key);
                return (
                  <label key={o.key} className={`tap flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[12px] border px-3 ${on ? "border-teal-700 bg-teal-50" : "border-neutral-200"}`}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => setWants(on ? wants.filter((w) => w !== o.key) : [...wants, o.key])}
                      className="h-4 w-4 accent-teal-700"
                    />
                    <span className="text-[14px] text-ink">{o.label}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          <Radios name="count" legend="Roughly how many products or services?" options={counts} value={count} onChange={setCount} />
          <Radios name="records" legend="Where are your records now?" options={recordsNow} value={records} onChange={setRecords} />
          <label className="flex flex-col gap-1.5">
            <span className="text-[14px] font-bold text-ink">How many places do you sell from?</span>
            <input type="number" inputMode="numeric" min={1} max={50} value={places} onChange={(e) => setPlaces(e.target.value)} className={`${field} max-w-[120px]`} />
          </label>
          <Radios name="way" legend="How should Ascend work with you?" options={ways} value={way} onChange={setWay} />
        </>
      )}
      <label className="flex flex-col gap-1.5">
        <span className="text-[14px] font-bold text-ink">Which town or city are you in?</span>
        <input value={city} onChange={(e) => setCity(e.target.value)} maxLength={60} placeholder="Kumasi, Adum" className={field} />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[14px] font-bold text-ink">Anything Ascend should know?</span>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={600}
          rows={3}
          placeholder={setup ? "We sell phones and accessories, and our stock list is in Excel" : "What will you use it for?"}
          className={`${field} py-2`}
        />
      </label>
      <div className="flex flex-col gap-2">
        <button type="submit" disabled={busy} className={`${primaryAction} justify-center`}>
          {busy ? "Sending your request to Ascend" : "Ask Ascend for my quote"}
        </button>
        <p className="text-[12.5px] text-neutral-600">Nothing is charged by asking. Ascend writes your quote, and you decide.</p>
        {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
      </div>
    </form>
  );
}

export function WithdrawRequest({ businessId, requestId }: { businessId: string; requestId: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!sure) {
    return (
      <button type="button" onClick={() => setSure(true)} className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-neutral-600 hover:text-ink">
        I no longer need this
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] text-ink">Ascend stops working on it, and any quote for it is cancelled.</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const r = await post({ action: "withdraw_request", businessId, requestId });
            setBusy(false);
            if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. Tap again.");
            router.refresh();
          }}
          className="tap inline-flex min-h-[44px] items-center rounded-[11px] border border-line-brand bg-white px-3 text-[13px] font-bold text-teal-800"
        >
          {busy ? "Withdrawing" : "Yes, withdraw my request"}
        </button>
        <button type="button" onClick={() => setSure(false)} className="tap inline-flex min-h-[44px] items-center px-2 text-[13px] font-semibold text-neutral-600">
          Keep it
        </button>
      </div>
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
    </div>
  );
}

// Letting an Ascend operator in, or not (round 6, S2). The owner sees who,
// for how long, and what they can and cannot do, before anything opens.
export function OperatorDecision({ businessId, assignmentId, name, until }: { businessId: string; assignmentId: string; name: string; until: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"approve" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function decide(decision: "approve" | "decline") {
    setBusy(decision);
    setError(null);
    const r = await post({ action: "decide_operator", businessId, assignmentId, decision });
    setBusy(null);
    if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. Tap again.");
    router.refresh();
  }
  return (
    <div className="flex flex-col gap-2">
      <button type="button" disabled={busy !== null} onClick={() => decide("approve")} className={`${primaryAction} justify-center`}>
        {busy === "approve" ? `Letting ${name} in` : `Let ${name} in until ${until}`}
      </button>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => decide("decline")}
        className="tap inline-flex min-h-[44px] items-center justify-center text-[13.5px] font-semibold text-neutral-600 hover:text-ink"
      >
        {busy === "decline" ? "Saying no" : "Not now"}
      </button>
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
    </div>
  );
}

export function RemoveOperator({ businessId, assignmentId, name }: { businessId: string; assignmentId: string; name: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!sure) {
    return (
      <button type="button" onClick={() => setSure(true)} className="tap inline-flex min-h-[44px] items-center rounded-[11px] border border-line-brand bg-white px-3 text-[13px] font-bold text-teal-800">
        Remove {name}&apos;s access now
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] text-ink">{name} stops at once. What they already did stays, and is in your audit log.</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const r = await post({ action: "revoke_operator", businessId, assignmentId });
            setBusy(false);
            if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. Tap again.");
            router.refresh();
          }}
          className="tap inline-flex min-h-[44px] items-center rounded-[11px] border border-line-brand bg-white px-3 text-[13px] font-bold text-teal-800"
        >
          {busy ? "Removing" : `Yes, remove ${name}`}
        </button>
        <button type="button" onClick={() => setSure(false)} className="tap inline-flex min-h-[44px] items-center px-2 text-[13px] font-semibold text-neutral-600">
          Keep their access
        </button>
      </div>
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
    </div>
  );
}

// Checking the work (round 6, S3): accept it, which records delivery and
// ends any Ascend access at once, or say what needs fixing.
export function CheckWork({ businessId, requestId, operatorName }: { businessId: string; requestId: string; operatorName: string | null }) {
  const router = useRouter();
  const [fixing, setFixing] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"accept" | "fix" | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function send(action: "accept_setup" | "request_correction") {
    setBusy(action === "accept_setup" ? "accept" : "fix");
    setError(null);
    const r = await post({ action, businessId, requestId, note });
    setBusy(null);
    if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. Tap again.");
    router.refresh();
  }
  if (fixing) {
    return (
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send("request_correction");
        }}
      >
        <label className="flex flex-col gap-1.5">
          <span className="text-[14px] font-bold text-ink">What needs fixing?</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} rows={3} placeholder="Drinks are GHS 2 too high. Malt should be GHS 10." className={`${field} py-2`} />
        </label>
        <button type="submit" disabled={busy !== null} className={`${primaryAction} justify-center`}>
          {busy === "fix" ? "Sending to Ascend" : "Send this to Ascend"}
        </button>
        <button type="button" onClick={() => setFixing(false)} className="tap inline-flex min-h-[44px] items-center justify-center text-[13.5px] font-semibold text-neutral-600">
          Back
        </button>
        {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
      </form>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <button type="button" disabled={busy !== null} onClick={() => send("accept_setup")} className={`${primaryAction} justify-center`}>
        {busy === "accept" ? "Recording it as done" : "It is done, accept the work"}
      </button>
      <p className="text-[12.5px] text-neutral-600">
        {operatorName ? `${operatorName}'s access ends the moment you accept.` : "Accepting marks it delivered."}
      </p>
      <button type="button" onClick={() => setFixing(true)} className="tap inline-flex min-h-[44px] items-center justify-center text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
        Something needs fixing
      </button>
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
    </div>
  );
}
