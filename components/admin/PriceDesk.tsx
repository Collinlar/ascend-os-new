"use client";

// Prices and free allowances (0223). Each price opens in place: price, name,
// short description, on sale or not, and why. A new price is for new orders
// and quotes; an order already made keeps its amount.

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Allowance, PriceRow } from "@/lib/admin/prices";

const input = "min-h-[44px] w-full rounded-control border border-line bg-white px-3 text-base text-ink placeholder:text-ink-muted focus:border-teal focus:outline-none sm:text-sm";
const button = "tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal px-4 text-sm font-bold text-white disabled:opacity-60";

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; data: Record<string, unknown> & { error?: string } }> {
  try {
    const r = await fetch("/api/admin/prices", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    return { ok: r.ok, data: await r.json().catch(() => ({})) };
  } catch {
    return { ok: false, data: { error: "We could not reach Ascend just now. Check the connection and try again." } };
  }
}

const ghs = (n: number) => `GHS ${n.toLocaleString("en-GB", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

export function PriceLine({ row }: { row: PriceRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(row.amount));
  const [name, setName] = useState(row.name);
  const [blurb, setBlurb] = useState(row.blurb ?? "");
  const [active, setActive] = useState(row.active);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fixed = row.sku === "managed_package";

  const each = row.units && row.amount > 0 ? row.amount / row.units : null;
  const newEach = row.units && Number(amount) > 0 ? Number(amount) / row.units : null;

  async function save() {
    setBusy(true);
    setError(null);
    const body: Record<string, unknown> = { action: "set_price", entryId: row.id, reason };
    if (Number(amount) !== row.amount) body.amount = amount;
    if (name.trim() !== row.name) body.name = name;
    if (blurb.trim() !== (row.blurb ?? "")) body.blurb = blurb;
    if (active !== row.active) body.active = active;
    const r = await post(body);
    setBusy(false);
    if (!r.ok) return setError(r.data.error ?? "That did not save.");
    setOpen(false);
    setReason("");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2 px-5 py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <p className="text-[14px] font-semibold text-ink">
            {row.name}
            {!row.active && <span className="ml-2 rounded-full bg-neutral-100 px-2 py-0.5 text-[11.5px] font-semibold text-neutral-700">Off sale</span>}
            {row.offerMode === "coming" && <span className="ml-2 rounded-full bg-gold-100 px-2 py-0.5 text-[11.5px] font-semibold text-gold-700">Coming</span>}
            {row.offerMode === "ask" && <span className="ml-2 rounded-full bg-info-light px-2 py-0.5 text-[11.5px] font-semibold text-info-ink">By quote</span>}
          </p>
          <p className="num text-[12px] text-neutral-600">
            {[row.sku, row.durationDays ? `${row.durationDays} days` : null, row.units ? `${row.units.toLocaleString("en-GB")} units` : null, each ? `${ghs(Math.round(each * 100) / 100)} each` : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="num text-[15px] font-bold text-ink">{fixed ? "Each package" : ghs(row.amount)}</span>
          {!fixed && !open && (
            <button type="button" onClick={() => setOpen(true)} className="tap min-h-[44px] px-1 text-[13px] font-semibold text-teal-700" aria-label={`Change ${row.name}`}>
              Change
            </button>
          )}
        </div>
      </div>
      {open && (
        <div className="flex flex-col gap-2 rounded-control bg-neutral-50 p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[140px_minmax(0,1fr)]">
            <label className="text-[12.5px] font-semibold text-neutral-700">
              Price, GHS
              <input className={`num ${input} mt-1`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} />
            </label>
            <label className="text-[12.5px] font-semibold text-neutral-700">
              Name people see
              <input className={`${input} mt-1`} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
            </label>
          </div>
          <label className="text-[12.5px] font-semibold text-neutral-700">
            Short description
            <input className={`${input} mt-1`} value={blurb} onChange={(e) => setBlurb(e.target.value)} maxLength={160} placeholder="One line under the name" />
          </label>
          <label className="flex min-h-[44px] items-center gap-2 text-[13.5px] text-ink">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-5 w-5 accent-teal-700" />
            On sale
          </label>
          {newEach !== null && Number(amount) !== row.amount && <p className="num text-[12.5px] text-neutral-700">That is {ghs(Math.round(newEach * 100) / 100)} per unit.</p>}
          <input className={input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why, like: big pack was dearer per photo than the small one" aria-label="Why it is changing" maxLength={300} />
          <p className="text-[12px] text-neutral-600">New orders and quotes use it at once. Orders already made keep the price they were made at.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={busy || reason.trim().length < 8} onClick={save}>
              {busy ? "Saving the price..." : "Save this price"}
            </button>
            <button type="button" className="tap min-h-[44px] rounded-control border border-line px-4 text-sm font-semibold text-ink" onClick={() => setOpen(false)}>
              Leave it as it is
            </button>
          </div>
          {error && (
            <p role="alert" className="text-[13px] text-danger-ink">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function AllowanceLine({ a }: { a: Allowance }) {
  const router = useRouter();
  const [value, setValue] = useState(a.value === null ? "" : String(a.value));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = value !== "" && Number(value) !== a.value;

  async function save() {
    setBusy(true);
    setError(null);
    const r = await post({ action: "set_allowance", key: a.key, value: Number(value), reason });
    setBusy(false);
    if (!r.ok) return setError(r.data.error ?? "That did not save.");
    setReason("");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2 px-5 py-3">
      <div className="grid grid-cols-[minmax(0,1fr)_88px] items-center gap-3">
        <label htmlFor={`al-${a.key}`} className="text-[14px] font-semibold text-ink">
          {a.label}
          {a.changedAt && (
            <span className="block text-[12px] font-normal text-neutral-600">
              Set by {a.changedBy} on {new Date(a.changedAt).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" })}
            </span>
          )}
        </label>
        <input id={`al-${a.key}`} className={`num ${input}`} inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))} />
      </div>
      {changed && (
        <>
          <input className={input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why it is changing, in a full sentence" aria-label="Why it is changing" maxLength={300} />
          <p className="text-[12px] text-neutral-600">For businesses that have not had theirs yet. A business that already has its free ones keeps what it got.</p>
          <button type="button" className={`${button} self-start`} disabled={busy || reason.trim().length < 10} onClick={save}>
            {busy ? "Saving..." : `Make it ${Number(value).toLocaleString("en-GB")}`}
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}
