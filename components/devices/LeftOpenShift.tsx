"use client";

import { useState } from "react";
import { callApi } from "@/lib/http";
import { formatGHS } from "@/lib/money";
import { primaryAction, secondaryAction } from "@/components/shell/Page";

// A stopped till's shift, counted from the office. The till cannot be used
// to close it any more (app/api/devices/close-shift).
export default function LeftOpenShift({
  device,
  shift,
  onClosed,
}: {
  device: { label: string; pendingCount: number };
  shift: { shiftId: string; openedAt: string; cashier: string | null; expectedCash: number };
  onClosed: () => void;
}) {
  const [counting, setCounting] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const counted = amount.trim() === "" ? null : Number(amount);
  const off = counted === null || !Number.isFinite(counted) ? 0 : Math.round((counted - shift.expectedCash) * 100) / 100;
  const whose = shift.cashier ? `${shift.cashier}'s shift` : "A shift";
  const opened = new Date(shift.openedAt).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  async function close(withCount: boolean) {
    if (withCount && (counted === null || !Number.isFinite(counted) || counted < 0)) {
      setError("Enter what is in the drawer, like 250 or 250.50.");
      return;
    }
    setBusy(true);
    setError(null);
    const result = await callApi<{ expectedCash: number; difference: number | null }>("/api/devices/close-shift", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shiftId: shift.shiftId, declaredCash: withCount ? counted : null, note }),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const d = result.data.difference;
    setDone(
      d === null
        ? "Shift closed without a count."
        : d === 0
          ? "Shift closed. The drawer balanced."
          : `Shift closed. The drawer was ${formatGHS(Math.abs(d))} ${d < 0 ? "short" : "over"}.`
    );
    onClosed();
  }

  if (done) {
    return <p className="rounded-panel bg-teal-50 px-4 py-3 text-[13.5px] font-semibold text-teal-800" role="status">{done}</p>;
  }

  return (
    <div className="rounded-panel bg-gold-light px-4 py-3 text-[13.5px] text-gold-ink">
      <p className="font-bold">
        {whose} on {device.label} was left open when the till was stopped.
      </p>
      <p className="mt-1">
        Opened {opened}. The drawer should hold <span className="num font-bold">{formatGHS(shift.expectedCash)}</span>.
        {device.pendingCount > 0
          ? ` The till last said ${device.pendingCount} sale${device.pendingCount === 1 ? " was" : "s were"} waiting to send. If they still come in, this shift's figures are worked out again.`
          : ""}
      </p>

      {!counting ? (
        <button onClick={() => setCounting(true)} className={`${secondaryAction} mt-3`}>
          Count this drawer
        </button>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          <label className="flex flex-col gap-1 font-semibold">
            What is in the drawer, in GHS?
            <input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
              placeholder={shift.expectedCash.toFixed(2)}
              className="num h-11 w-40 rounded-control border-[1.5px] border-line-brand bg-white px-3 text-[16px] font-normal text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none"
            />
          </label>
          {counted !== null && off !== 0 && (
            <label className="flex flex-col gap-1 font-semibold">
              {formatGHS(Math.abs(off))} {off < 0 ? "short" : "over"}. Do you know why?
              <input
                value={note}
                onChange={(e) => setNote(e.target.value.slice(0, 300))}
                placeholder="A refund handed back, change given wrong..."
                className="h-11 rounded-control border-[1.5px] border-line-brand bg-white px-3 text-[16px] font-normal text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none"
              />
            </label>
          )}
          {error && <p className="font-semibold text-danger-ink" role="alert">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button onClick={() => close(true)} disabled={busy} className={`${primaryAction} disabled:opacity-60`}>
              {busy ? "Closing the shift..." : "Close the shift with this count"}
            </button>
            <button onClick={() => close(false)} disabled={busy} className={`${secondaryAction} disabled:opacity-60`}>
              I cannot count this drawer
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
