"use client";

// The owner's controls for a workflow (round 5, K5): change its settings,
// approve them, pause, resume or stop. A change waits for approval; the
// approved settings keep running until then.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { primaryAction, secondaryAction } from "@/components/shell/Page";

type Key = "invoice.reminders" | "booking.reminders" | "invoice.recurring_draft";

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const r = await fetch("/api/workflows", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: controller.signal });
    clearTimeout(timer);
    return { ok: r.ok, data: await r.json().catch(() => ({})) };
  } catch {
    return { ok: false, data: { error: "We could not reach Ascend just now. Check your connection and tap again." } };
  }
}

const field = "h-11 w-full rounded-control border border-neutral-300 bg-white px-3 text-[16px] text-ink";
const label = "flex flex-col gap-1 text-[13px] font-semibold text-neutral-700";

export function WorkflowControls({
  businessId,
  templateKey,
  workflowId,
  status,
  config,
  awaitingApproval,
  plus,
  invoices = [],
}: {
  businessId: string;
  templateKey: Key;
  workflowId: string | null;
  status: string;
  config: Record<string, unknown>;
  awaitingApproval: boolean;
  plus: boolean;
  invoices?: Array<{ id: string; number: string; customer: string; total: number }>;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [c, setC] = useState<Record<string, unknown>>(config);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sure, setSure] = useState(false);

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action);
    setError(null);
    const r = await post({ action, businessId, templateKey, workflowId: workflowId ?? undefined, ...extra });
    setBusy(null);
    if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. Tap again.");
    setEditing(false);
    setSure(false);
    router.refresh();
  }

  const num = (k: string) => (c[k] === null || c[k] === undefined ? "" : String(c[k]));
  const set = (k: string, v: string, nullable = false) => setC((x) => ({ ...x, [k]: v === "" && nullable ? null : Number(v) }));
  const canEditTiming = templateKey !== "invoice.reminders" || plus;

  return (
    <div className="flex flex-col gap-3">
      {editing && (
        <div className="flex flex-col gap-3 rounded-[14px] bg-neutral-50 p-3">
          {templateKey === "invoice.reminders" && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className={label}>
                  Remind every
                  <select className={field} value={num("every_days")} onChange={(e) => set("every_days", e.target.value)}>
                    {[3, 5, 7, 10, 14, 21, 30].map((d) => <option key={d} value={d}>{d} days</option>)}
                  </select>
                </label>
                <label className={label}>
                  At most
                  <select className={field} value={num("max_reminders")} onChange={(e) => set("max_reminders", e.target.value)}>
                    {[1, 2, 3, 4, 5, 6].map((d) => <option key={d} value={d}>{d} reminder{d === 1 ? "" : "s"}</option>)}
                  </select>
                </label>
                <label className={label}>
                  A nudge before the due date
                  <select className={field} value={num("before_due_days")} onChange={(e) => set("before_due_days", e.target.value)}>
                    <option value={0}>No nudge</option>
                    {[1, 2, 3].map((d) => <option key={d} value={d}>{d} day{d === 1 ? "" : "s"} before</option>)}
                  </select>
                </label>
                <label className={label}>
                  Stop sending after
                  <select className={field} value={num("quiet_after_hour")} onChange={(e) => set("quiet_after_hour", e.target.value, true)}>
                    <option value="">Any time of day</option>
                    {[17, 18, 19, 20, 21].map((h) => <option key={h} value={h}>{h - 12}pm</option>)}
                  </select>
                </label>
              </div>
            </>
          )}
          {templateKey === "booking.reminders" && (
            <label className={label}>
              Remind them
              <select className={field} value={num("hours_before")} onChange={(e) => set("hours_before", e.target.value)}>
                {[2, 4, 12, 24, 48].map((h) => <option key={h} value={h}>{h} hours before</option>)}
              </select>
            </label>
          )}
          {templateKey === "invoice.recurring_draft" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className={label}>
                Copy this invoice
                <select className={field} value={String(c.source_document_id ?? "")} onChange={(e) => setC((x) => ({ ...x, source_document_id: e.target.value }))}>
                  <option value="">Choose a sent invoice</option>
                  {invoices.map((i) => <option key={i.id} value={i.id}>{i.number}, {i.customer}, GHS {i.total.toLocaleString("en-GB")}</option>)}
                </select>
              </label>
              <label className={label}>
                Prepare it on the
                <select className={field} value={num("day_of_month")} onChange={(e) => set("day_of_month", e.target.value)}>
                  {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}{d === 1 || d === 21 ? "st" : d === 2 || d === 22 ? "nd" : d === 3 || d === 23 ? "rd" : "th"} of each month</option>)}
                </select>
              </label>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy !== null} onClick={() => act("save", { config: c })} className={`${primaryAction} min-h-[44px]`}>
              {busy === "save" ? "Saving" : "Save these settings"}
            </button>
            <button type="button" onClick={() => { setEditing(false); setC(config); }} className="tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-600">
              Keep things as they are
            </button>
          </div>
          <p className="text-[12.5px] text-neutral-600">Saving does not change anything yet. You approve the new settings next, and until then the approved ones keep running.</p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {awaitingApproval && workflowId && status !== "stopped" && (
          <button type="button" disabled={busy !== null} onClick={() => act("approve", { expectedConfig: config })} className={`${primaryAction} min-h-[44px]`}>
            {busy === "approve" ? "Approving" : status === "draft" ? "Approve and switch it on" : "Approve the new settings"}
          </button>
        )}
        {!editing && canEditTiming && status !== "stopped" && (
          <button type="button" onClick={() => setEditing(true)} className={`${secondaryAction} min-h-[44px]`}>
            {workflowId || templateKey === "invoice.reminders" ? "Change the settings" : "Set it up"}
          </button>
        )}
        {status === "active" && (
          <button type="button" disabled={busy !== null} onClick={() => act("pause")} className={`${secondaryAction} min-h-[44px]`}>
            {busy === "pause" ? "Pausing" : "Pause it"}
          </button>
        )}
        {status === "paused" && (
          <button type="button" disabled={busy !== null} onClick={() => act("resume")} className={`${secondaryAction} min-h-[44px]`}>
            {busy === "resume" ? "Starting it again" : "Start it again"}
          </button>
        )}
        {status === "stopped" && workflowId && (
          <button type="button" disabled={busy !== null} onClick={() => act("approve", { expectedConfig: config })} className={`${secondaryAction} min-h-[44px]`}>
            {busy === "approve" ? "Switching it on" : "Switch it on again"}
          </button>
        )}
        {(status === "active" || status === "paused" || status === "draft") && (workflowId || templateKey === "invoice.reminders") && !sure && (
          <button type="button" onClick={() => setSure(true)} className="tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-600 hover:text-ink">
            Stop it
          </button>
        )}
      </div>
      {sure && (
        <div className="flex flex-col gap-2 rounded-[12px] bg-gold-light px-3 py-2.5">
          <p className="text-[13px] text-ink">
            {templateKey === "invoice.reminders"
              ? "Stop automatic invoice reminders? You can still send a reminder yourself from any invoice."
              : templateKey === "booking.reminders"
                ? "Stop booking reminders? Your bookings stay as they are."
                : "Stop preparing this draft each month? Drafts already made stay in Documents."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy !== null} onClick={() => act("stop")} className={`${secondaryAction} min-h-[44px]`}>
              {busy === "stop" ? "Stopping" : "Yes, stop it"}
            </button>
            <button type="button" onClick={() => setSure(false)} className="tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-600">
              Keep it running
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
    </div>
  );
}
