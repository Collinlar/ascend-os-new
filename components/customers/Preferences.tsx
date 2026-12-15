"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { primaryAction, secondaryAction } from "@/components/shell/Page";
import { StatusPill, type Tone } from "@/components/shell/Parts";
import type { ConsentEntry } from "@/lib/customers/profile";
import type { MarketingStatus } from "@/lib/customers/metrics";

// Communication preferences (Customers spec v1.0, 11.2). Two purposes kept
// apart: updates about their own orders, bookings and invoices, and
// offers. A preference is recorded with the channel it covers, how the
// customer gave it, and who on the team says so. Buying never requires
// agreeing to offers.

const CHANNEL: Record<string, string> = { whatsapp: "WhatsApp", sms: "SMS", email: "Email" };
const METHOD: Record<string, string> = {
  in_person: "told you in person",
  whatsapp_message: "said so on WhatsApp",
  phone_call: "said so on a call",
  paper_form: "signed a paper form",
};
const SOURCE: Record<string, string> = {
  shop_checkout: "ticked it when ordering from your Shop",
  merchant_recorded: "recorded by your team",
  backfilled_from_flag: "carried over from an earlier setting",
  flag_set_directly: "recorded by your team",
};
/** How an agreement ended, for the history line. */
function endedHow(h: ConsentEntry): string {
  if (h.withdrawnSource === "whatsapp_reply") return ", they replied STOP on WhatsApp";
  if (h.withdrawnSource === "replaced_by_new_record") return ", replaced by a newer record";
  if (h.withdrawnMethod) return `, they ${METHOD[h.withdrawnMethod] ?? h.withdrawnMethod}`;
  return "";
}
const STATUS: Record<MarketingStatus, { label: string; tone: Tone }> = {
  opted_in: { label: "Opted in", tone: "ok" },
  not_opted_in: { label: "Not opted in", tone: "mute" },
  opted_out: { label: "Opted out", tone: "bad" },
  needs_checking: { label: "Needs checking", tone: "warn" },
};
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });

export default function Preferences({
  customerId,
  status,
  history,
  canRecord,
  hasPhone,
}: {
  customerId: string;
  status: MarketingStatus;
  history: ConsentEntry[];
  canRecord: boolean;
  hasPhone: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [granted, setGranted] = useState<boolean | null>(null);
  const [channel, setChannel] = useState(hasPhone ? "whatsapp" : "email");
  const [method, setMethod] = useState("");
  const [note, setNote] = useState("");
  const [attested, setAttested] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const s = STATUS[status];

  async function record() {
    if (granted === null) {
      setError("Pick what they told you.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/customers/${customerId}/consent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ granted, channel, method, note, attested }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError((data as { error?: string }).error ?? "That did not go through. Tap again.");
      else {
        setOpen(false);
        setGranted(null);
        setMethod("");
        setNote("");
        setAttested(false);
        router.refresh();
      }
    } catch {
      setError("We could not reach Ascend just now. Check your connection and tap again.");
    } finally {
      setBusy(false);
    }
  }

  const standing = history.find((h) => !h.withdrawnAt) ?? null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <span className="flex flex-col">
          <span className="text-[13.5px] font-semibold text-ink">Order and service updates</span>
          <span className="text-xs text-neutral-600">Receipts, reminders and news about their own orders, bookings and invoices.</span>
        </span>
        <StatusPill tone="ok">Allowed where applicable</StatusPill>
      </div>
      <div className="flex items-start justify-between gap-3">
        <span className="flex flex-col">
          <span className="text-[13.5px] font-semibold text-ink">Marketing offers</span>
          <span className="text-xs text-neutral-600">Promotions, new products and campaigns.</span>
        </span>
        <StatusPill tone={s.tone}>{s.label}</StatusPill>
      </div>
      <p className="text-xs leading-relaxed text-neutral-600">
        {status === "opted_in" && standing
          ? `Since ${day(standing.grantedAt)}${standing.channel ? ` on ${CHANNEL[standing.channel] ?? standing.channel}` : ""}; ${standing.method ? `they ${METHOD[standing.method] ?? standing.method}` : SOURCE[standing.source ?? ""] ?? "recorded"}.`
          : status === "needs_checking"
            ? "An earlier agreement was kept without how they gave it. Ask them again and record their answer before sending offers."
            : status === "opted_out"
              ? "They do not want offers. Growth and automated messages skip them."
              : "Nothing recorded. They get only messages about their own orders, bookings and invoices."}
      </p>

      {canRecord && !open && (
        <button type="button" onClick={() => setOpen(true)} className={`${secondaryAction} min-h-[40px] self-start`}>
          Record their preference
        </button>
      )}
      {open && (
        <div className="flex flex-col gap-2.5 rounded-control border border-line-brand bg-canvas px-3 py-3">
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1 text-[13px] font-semibold text-ink">What did they tell you?</legend>
            <div className="flex flex-wrap gap-1.5">
              {[
                { v: true, label: "They want offers" },
                { v: false, label: "No offers, please" },
              ].map((o) => (
                <label key={String(o.v)} className={`tap flex min-h-[40px] cursor-pointer items-center rounded-full border-[1.5px] px-3 text-[13px] font-semibold ${granted === o.v ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700"}`}>
                  <input type="radio" name="pref-choice" checked={granted === o.v} onChange={() => setGranted(o.v)} className="sr-only" />
                  {o.label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
              On which channel
              <select value={channel} onChange={(e) => setChannel(e.target.value)} className="min-h-[44px] rounded-control border border-neutral-200 bg-white px-3 text-base font-normal text-ink">
                <option value="whatsapp">WhatsApp</option>
                <option value="sms">SMS</option>
                <option value="email">Email</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
              How they told you
              <select value={method} onChange={(e) => setMethod(e.target.value)} className="min-h-[44px] rounded-control border border-neutral-200 bg-white px-3 text-base font-normal text-ink">
                <option value="">Pick one</option>
                <option value="in_person">In person</option>
                <option value="whatsapp_message">In a WhatsApp message</option>
                <option value="phone_call">On a phone call</option>
                <option value="paper_form">On a paper form</option>
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
            Anything to add? (optional)
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Asked at the counter on 7 December" className="min-h-[44px] rounded-control border border-neutral-200 bg-white px-3 text-base font-normal text-ink" />
          </label>
          {granted !== false && (
            <label className="flex min-h-[44px] items-start gap-2 text-[13px] text-ink">
              <input type="checkbox" checked={attested} onChange={(e) => setAttested(e.target.checked)} className="mt-1 h-4 w-4" />
              <span>The customer told me this themselves. I am recording it under my name.</span>
            </label>
          )}
          {error && (
            <p role="alert" className="text-[13px] font-semibold text-danger-ink">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={record} disabled={busy} className={`${primaryAction} disabled:opacity-60`}>
              {busy ? "Saving their choice..." : "Save their preference"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className={secondaryAction}>
              Close
            </button>
          </div>
        </div>
      )}

      {history.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <button type="button" onClick={() => setShowHistory((x) => !x)} aria-expanded={showHistory} className="tap min-h-[40px] self-start text-[13px] font-bold text-teal-800">
            {showHistory ? "Hide preference history" : `Preference history (${history.length})`}
          </button>
          {showHistory && (
            <ol className="flex flex-col gap-1.5 text-xs text-neutral-700">
              {history.map((h) => (
                <li key={h.id} className="rounded-control bg-canvas px-3 py-2">
                  {h.kind === "refusal" ? (
                    <>
                      Said no to offers {day(h.grantedAt)}
                      {h.withdrawnMethod ? `, they ${METHOD[h.withdrawnMethod] ?? h.withdrawnMethod}` : ""}
                      {h.note ? `. "${h.note}"` : ""}.
                    </>
                  ) : (
                    <>
                      Agreed to offers {day(h.grantedAt)}
                      {h.channel ? ` on ${CHANNEL[h.channel] ?? h.channel}` : ""}, {h.method ? `they ${METHOD[h.method] ?? h.method}` : SOURCE[h.source ?? ""] ?? "recorded"}
                      {h.note ? `. "${h.note}"` : ""}
                      {h.withdrawnAt ? `. Ended ${day(h.withdrawnAt)}${endedHow(h)}.` : ". Still standing."}
                    </>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
