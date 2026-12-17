"use client";

// Customer Return's draft and its stop (round 8, R7b, design checkout).
// The owner picks who it reaches and the offer line, sees exactly what will
// happen, and approves it. Nothing is sent before that. Stop asks once.

import { useState } from "react";
import { useRouter } from "next/navigation";

const btn = "tap inline-flex min-h-[48px] w-full items-center justify-center rounded-control bg-teal-700 px-5 text-[14.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const btn2 = "tap inline-flex min-h-[44px] items-center justify-center rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand disabled:opacity-60";
const n = (v: number) => v.toLocaleString("en-GB");

type Days = 30 | 60 | 90;
interface Config {
  inactive_days: Days;
  follow_up: boolean;
  offer: string;
}

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  try {
    const r = await fetch("/api/workflows", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    return { ok: r.ok, data: await r.json().catch(() => ({})) };
  } catch {
    return { ok: false, data: { error: "We could not reach Ascend just now. Nothing changed. Tap again in a moment." } };
  }
}

export function WinBackDraft({
  businessId,
  workflowId,
  initial,
  audience,
  messages,
  businessName,
}: {
  businessId: string;
  workflowId: string;
  initial: Config;
  audience: Record<Days, { inactive: number; reachable: number }>;
  messages: number;
  businessName: string;
}) {
  const router = useRouter();
  const [c, setC] = useState<Config>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const a = audience[c.inactive_days];
  const most = Math.min(messages, a.reachable * (c.follow_up ? 2 : 1));
  const offer = c.offer.trim();

  async function approve() {
    setBusy(true);
    setError(null);
    const r = await post({ action: "approve_win_back", businessId, workflowId, config: { ...c, offer } });
    setBusy(false);
    if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. Nothing was turned on. Tap again.");
    router.refresh();
  }

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex min-w-0 flex-col gap-4 rounded-[16px] border border-line-brand bg-white px-5 py-[18px]">
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Who receives it</span>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Last purchase more than">
            {([30, 60, 90] as const).map((d) => {
              const on = c.inactive_days === d;
              return (
                <button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setC({ ...c, inactive_days: d })}
                  className={`tap flex min-h-[64px] flex-col items-start justify-center rounded-[14px] border-[1.5px] px-3 py-2 text-left ${on ? "border-teal-700 bg-teal-50" : "border-neutral-200 bg-white hover:border-teal-brand"}`}
                >
                  <strong className="text-[14px] text-ink">{d} days</strong>
                  <span className="text-[12.5px] text-neutral-600">{n(audience[d].reachable)} reachable</span>
                </button>
              );
            })}
          </div>
          <p className="text-[13px] text-neutral-700">
            Regulars, meaning two purchases or more, whose last purchase was over {c.inactive_days} days ago: <strong>{n(a.inactive)}</strong>. Of them, <strong>{n(a.reachable)}</strong> agreed to hear from you and have a phone number. Only they receive it.
          </p>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Your offer, if you want one</span>
          <input
            value={c.offer}
            maxLength={120}
            onChange={(e) => setC({ ...c, offer: e.target.value })}
            placeholder="Like: 10% off your next visit this month."
            className="min-h-[48px] rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-[16px] text-ink placeholder:text-neutral-500 focus:border-teal-700 focus:outline-none sm:text-[14px]"
          />
          <span className="text-[12px] text-neutral-500">{120 - c.offer.length} characters left. Words only, no links.</span>
        </label>

        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">The message</span>
          <p className="rounded-[14px] bg-neutral-50 px-4 py-3 text-[14px] leading-relaxed text-ink">
            Hello Esi, it has been a while since we saw you at {businessName}. {offer ? `${offer} ` : ""}Reply STOP if you would rather not hear from us.
          </p>
          <span className="text-[12px] text-neutral-500">Each customer&apos;s own name goes in. WhatsApp must approve the wording before anything is sent.</span>
        </div>

        <label className="flex min-h-[44px] cursor-pointer items-start gap-3">
          <input type="checkbox" checked={c.follow_up} onChange={(e) => setC({ ...c, follow_up: e.target.checked })} className="mt-1 h-5 w-5 flex-none accent-teal-700" />
          <span className="flex flex-col">
            <span className="text-[14px] font-semibold text-ink">Send one follow-up after 14 days</span>
            <span className="text-[12.5px] text-neutral-600">Only to customers who have not come back. Never a third message.</span>
          </span>
        </label>
      </div>

      <div className="flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-[18px]">
        <h3 className="font-sans text-[16px] font-semibold text-ink-heading">What happens when you approve</h3>
        <dl className="flex flex-col gap-2.5 text-[13px]">
          {(
            [
              ["What it does", c.follow_up ? "One message to each customer, and one follow-up 14 days later to anyone who has not come back." : "One message to each customer."],
              ["Who receives it", `${n(a.reachable)} now. Regulars who pass ${c.inactive_days} days later are added while it runs.`],
              ["When", "Between 9am and 7pm. Nothing is sent after 7pm."],
              ["Most it can cost", `Nothing beyond what you paid. Up to ${n(most)} of your ${n(messages)} messages now. Your Balance is never charged.`],
              ["Stops when", "A customer buys again or replies STOP, the messages run out, or you stop it."],
              ["Ends", "90 days after you approve it. Unused messages stay yours."],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="flex flex-col">
              <dt className="text-[12px] font-semibold text-neutral-500">{k}</dt>
              <dd className="text-ink">{v}</dd>
            </div>
          ))}
        </dl>
        {a.reachable === 0 && (
          <p className="rounded-[12px] bg-gold-100 px-3 py-2 text-[12.5px] text-gold-700">
            Nobody can be messaged yet. You can still approve it: anyone who agrees to hear from you and passes {c.inactive_days} days is added while it runs.
          </p>
        )}
        {error && <p role="alert" className="rounded-[12px] bg-danger-tint px-3 py-2 text-[13px] text-danger-ink">{error}</p>}
        <button type="button" className={btn} disabled={busy} onClick={approve}>
          {busy ? "Turning it on..." : "Approve and turn on"}
        </button>
        <span className="text-[12px] text-neutral-500">The 90 days start now, when you approve, not when you paid.</span>
      </div>
    </div>
  );
}

export function StopWinBack({ businessId, workflowId }: { businessId: string; workflowId: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!sure) {
    return (
      <button type="button" className={btn2} onClick={() => setSure(true)}>
        Stop workflow
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-[14px] bg-danger-tint px-4 py-3">
      <p className="text-[13px] text-danger-ink">Stop it for good? Nothing more is sent. It cannot be turned back on, and unused messages stay yours.</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const r = await post({ action: "stop", businessId, workflowId });
            setBusy(false);
            if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. It is still running. Tap again.");
            router.refresh();
          }}
          className="tap inline-flex min-h-[44px] items-center rounded-control bg-[#B91C1C] px-4 text-[13.5px] font-bold text-white disabled:opacity-60"
        >
          {busy ? "Stopping..." : "Yes, stop it"}
        </button>
        <button type="button" className={btn2} onClick={() => setSure(false)}>
          Keep it running
        </button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </div>
  );
}
