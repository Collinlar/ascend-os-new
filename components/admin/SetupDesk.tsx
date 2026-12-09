"use client";

// Ascend's controls on the setup desk (round 6, S1): write a quote for a
// request, or decline it with a reason the owner reads. A quote states what
// is included and not, what the owner provides, and an estimate for this
// job. Never a promise Ascend has not measured.

import { useState } from "react";
import { useRouter } from "next/navigation";

async function post(body: Record<string, unknown>) {
  try {
    const r = await fetch("/api/admin/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { ok: r.ok, data: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  } catch {
    return { ok: false, data: { error: "We could not reach the server. Try again." } as Record<string, unknown> };
  }
}

const input = "min-h-[44px] w-full rounded-[10px] border border-neutral-300 bg-white px-3 text-[15px] text-ink focus:border-teal-700 focus:outline-none";
const button = "tap inline-flex min-h-[44px] items-center justify-center rounded-control border border-line-brand bg-white px-3 text-[13px] font-bold text-teal-800 disabled:opacity-60";
const lines = (t: string) => t.split("\n").map((s) => s.trim()).filter(Boolean);

interface Line {
  label: string;
  amount: string;
  detail: string;
}

export function QuoteWriter({
  requestId,
  firstLine,
  requote = false,
}: {
  requestId: string;
  /** The offer's name and usual price, to start from. */
  firstLine: { label: string; amount: number };
  requote?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(!requote);
  const [rows, setRows] = useState<Line[]>([{ label: firstLine.label, amount: firstLine.amount > 0 ? String(firstLine.amount) : "", detail: "" }]);
  const [included, setIncluded] = useState("");
  const [excluded, setExcluded] = useState("");
  const [provides, setProvides] = useState("");
  const [estimate, setEstimate] = useState("");
  const [held, setHeld] = useState("7");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const total = rows.reduce((n, r) => n + (Number(r.amount) || 0), 0);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={button}>
        Write a new quote
      </button>
    );
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-[14px] bg-neutral-50 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await post({
          action: "write_quote",
          requestId,
          lines: rows.filter((x) => x.label.trim() || x.amount.trim()).map((x) => ({ label: x.label, amount: Number(x.amount), detail: x.detail })),
          included: lines(included),
          excluded: lines(excluded),
          ownerProvides: lines(provides),
          estimate,
          heldDays: parseInt(held, 10),
        });
        setBusy(false);
        if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
        router.refresh();
      }}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="text-[13px] font-bold text-ink">Lines</legend>
        {rows.map((row, k) => (
          <div key={k} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_120px_1fr]">
            <input aria-label={`Line ${k + 1}`} value={row.label} maxLength={80} placeholder="Products and Shop set up with you" onChange={(e) => setRows(rows.map((x, i) => (i === k ? { ...x, label: e.target.value } : x)))} className={input} />
            <input aria-label={`Line ${k + 1} amount in GHS`} value={row.amount} inputMode="decimal" placeholder="GHS" onChange={(e) => setRows(rows.map((x, i) => (i === k ? { ...x, amount: e.target.value } : x)))} className={input} />
            <input aria-label={`Line ${k + 1} detail`} value={row.detail} maxLength={120} placeholder="Up to 200 products" onChange={(e) => setRows(rows.map((x, i) => (i === k ? { ...x, detail: e.target.value } : x)))} className={input} />
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {rows.length < 8 && (
            <button type="button" onClick={() => setRows([...rows, { label: "", amount: "", detail: "" }])} className="tap min-h-[44px] text-[13px] font-semibold text-teal-700">
              Add a line
            </button>
          )}
          <span className="num text-[13.5px] font-bold text-ink">Total GHS {total.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
        </div>
      </fieldset>
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">Included, one per line</span>
        <textarea value={included} onChange={(e) => setIncluded(e.target.value)} rows={3} placeholder={"Up to 200 products entered from your Excel file\nYour Shop published"} className={`${input} py-2`} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">Not included, one per line</span>
        <textarea value={excluded} onChange={(e) => setExcluded(e.target.value)} rows={2} placeholder="Customer records and past sales" className={`${input} py-2`} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">What the owner provides, one per line</span>
        <textarea value={provides} onChange={(e) => setProvides(e.target.value)} rows={2} placeholder="Prices for every product" className={`${input} py-2`} />
      </label>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_140px]">
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Estimate for this job</span>
          <input value={estimate} onChange={(e) => setEstimate(e.target.value)} maxLength={120} placeholder="About 3 working days after you approve access" className={input} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Held for days</span>
          <input value={held} onChange={(e) => setHeld(e.target.value)} inputMode="numeric" className={input} />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60">
          {busy ? "Sending the quote" : requote ? "Replace the quote" : "Send the quote to the owner"}
        </button>
        {requote && (
          <button type="button" onClick={() => setOpen(false)} className="tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-600">
            Keep the current quote
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}

// Replacing an accepted quote the owner has not paid (0187). The owner reads
// the reason on the cancelled order; the request opens for a new quote.
export function ReopenQuote({ requestId, quoteLabel }: { requestId: string; quoteLabel: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="tap min-h-[44px] self-start text-[13px] font-semibold text-teal-700">
        Replace this unpaid quote
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-[14px] bg-neutral-50 p-3">
      <p className="text-[12.5px] text-ink">
        {quoteLabel} and its payment are cancelled. The request opens again for a new quote. Money that still arrives for the old one switches nothing on and comes to you to settle.
      </p>
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">Why, in words the owner reads</span>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={2} placeholder="We are sending a package instead, so the Bulk Setup you need switches on when you pay." className={`${input} py-2`} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const r = await post({ action: "reopen", requestId, reason });
            setBusy(false);
            if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
            router.refresh();
          }}
          className={button}
        >
          {busy ? "Cancelling the old quote" : "Cancel it and write a new quote"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-600">
          Keep the quote
        </button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </div>
  );
}

export function DeclineRequest({ requestId }: { requestId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="tap min-h-[44px] text-[13px] font-semibold text-neutral-600">
        We cannot take this on
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">Why, in words the owner reads</span>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={2} placeholder="We cannot visit Tamale yet. We can set you up by phone instead: ask again and choose Remotely." className={`${input} py-2`} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const r = await post({ action: "decline", requestId, reason });
            setBusy(false);
            if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
            router.refresh();
          }}
          className={button}
        >
          {busy ? "Declining" : "Decline and tell the owner"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-600">
          Keep it open
        </button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </div>
  );
}

// Naming who does the work (round 6, S2). The owner sees the proposal and
// decides; nothing opens until they do.
export function ProposeOperator({ requestId, staff }: { requestId: string; staff: Array<{ id: string; name: string }> }) {
  const router = useRouter();
  const [who, setWho] = useState(staff[0]?.id ?? "");
  const [days, setDays] = useState("5");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex flex-col gap-2 rounded-[14px] bg-neutral-50 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await post({ action: "propose_operator", requestId, operatorPersonId: who, days: parseInt(days, 10), note });
        setBusy(false);
        if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
        router.refresh();
      }}
    >
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_120px]">
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Who does the work</span>
          <select value={who} onChange={(e) => setWho(e.target.value)} className={input}>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Days, up to 14</span>
          <input value={days} onChange={(e) => setDays(e.target.value)} inputMode="numeric" className={input} />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">A note the owner reads</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Afua will call you on Monday to agree a time" className={input} />
      </label>
      <button type="submit" disabled={busy || !who} className="tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60">
        {busy ? "Sending to the owner" : "Ask the owner to let them in"}
      </button>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}

export function WithdrawOperator({ assignmentId }: { assignmentId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await post({ action: "withdraw_operator", assignmentId });
          setBusy(false);
          if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
          router.refresh();
        }}
        className="tap min-h-[44px] text-[13px] font-semibold text-neutral-600"
      >
        {busy ? "Withdrawing" : "Withdraw this proposal"}
      </button>
      {error && <span role="alert" className="text-[12.5px] text-danger-ink">{error}</span>}
    </span>
  );
}

// Saying the work is ready for the owner to check (round 6, S3). The owner
// sees a checklist read from their business and accepts or asks for a fix.
export function MarkReady({ requestId, again = false }: { requestId: string; again?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={button}>
        {again ? "Fixed, ready to check again" : "Ready for the owner to check"}
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-[14px] bg-neutral-50 p-3">
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">What was done, in words the owner reads</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} rows={3} placeholder="120 products and your Shop are in. Check the prices on drinks." className={`${input} py-2`} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const r = await post({ action: "mark_ready", requestId, note });
            setBusy(false);
            if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
            router.refresh();
          }}
          className="tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {busy ? "Telling the owner" : "Ask the owner to check it"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-600">
          Not yet
        </button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </div>
  );
}
