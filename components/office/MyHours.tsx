"use client";

import { useState } from "react";
import type { MyHours as Hours } from "@/lib/office/load";
import { StatusPill, type Tone } from "@/components/shell/Parts";
import { primaryAction, secondaryAction } from "@/components/shell/Page";
import { Toast, useToast } from "@/components/shell/Toast";
import { fieldClass, useOfficeAction } from "./useOfficeAction";

// Your own recorded hours for the last two weeks, and asking for them to be
// put right (Office spec v1.0, 8.2; OE30). The request goes to Approvals;
// an owner or a manager approves it, and the times as first recorded are
// kept beside the correction.

const ACCRA = "Africa/Accra";
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: ACCRA, hour: "2-digit", minute: "2-digit" });
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: ACCRA, weekday: "short", day: "numeric", month: "short" });
const accraDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: ACCRA });

const ASKED: Record<Hours["requests"][number]["status"], { text: string; tone: Tone }> = {
  requested: { text: "Waiting for your manager", tone: "warn" },
  approved: { text: "Corrected", tone: "ok" },
  declined: { text: "Turned down", tone: "bad" },
  cancelled: { text: "Taken back", tone: "mute" },
};

export default function MyHours({ hours }: { hours: Hours }) {
  const toast = useToast();
  const [fixing, setFixing] = useState<string | null>(null);
  const shown = hours.sessions.slice(0, 7);
  return (
    <div className="flex flex-col gap-2">
      {shown.length === 0 && <p className="text-[13px] text-neutral-600">No hours recorded in the last two weeks.</p>}
      {shown.map((s) =>
        fixing === s.id ? (
          <FixForm
            key={s.id}
            recordId={s.id}
            date={accraDay(s.checkIn)}
            start={clock(s.checkIn)}
            end={s.checkOut ? clock(s.checkOut) : ""}
            onDone={(m) => {
              setFixing(null);
              toast.show(m);
            }}
            onCancel={() => setFixing(null)}
          />
        ) : (
          <div key={s.id} className="flex items-center gap-3 border-t border-neutral-100 pt-2 first:border-t-0 first:pt-0">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[13.5px] font-semibold text-ink">{dayLabel(s.checkIn)}</span>
              <span className="text-xs text-neutral-600">
                {clock(s.checkIn)} to {s.checkOut ? clock(s.checkOut) : "still checked in"}
                {s.locationName ? ` · ${s.locationName}` : ""}
              </span>
            </span>
            {s.asked ? (
              <StatusPill tone="warn">Fix asked for</StatusPill>
            ) : (
              <button
                type="button"
                onClick={() => setFixing(s.id)}
                className="tap flex min-h-[44px] flex-none items-center rounded-[10px] border border-line-brand px-3 text-[12.5px] font-bold text-teal-800 hover:border-teal-brand"
              >
                These times are wrong
              </button>
            )}
          </div>
        )
      )}
      {fixing === "new" ? (
        <FixForm
          recordId=""
          date={new Date(Date.now() - 864e5).toLocaleDateString("en-CA", { timeZone: ACCRA })}
          start="08:00"
          end="17:00"
          onDone={(m) => {
            setFixing(null);
            toast.show(m);
          }}
          onCancel={() => setFixing(null)}
        />
      ) : (
        <button type="button" onClick={() => setFixing("new")} className="tap flex min-h-[44px] items-center self-start text-[13px] font-bold text-teal-dark">
          I worked a day that is not here
        </button>
      )}
      {hours.requests.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t border-neutral-100 pt-2">
          <span className="text-xs font-semibold text-neutral-600">What you asked to fix</span>
          {hours.requests.slice(0, 5).map((r) => (
            <Asked key={r.id} r={r} onDone={(m) => toast.show(m)} />
          ))}
        </div>
      )}
      <Toast message={toast.message} />
    </div>
  );
}

function Asked({ r, onDone }: { r: Hours["requests"][number]; onDone: (m: string) => void }) {
  const { run, busy, error } = useOfficeAction();
  const st = ASKED[r.status];
  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-center justify-between gap-2 text-[13px]">
        <span className="min-w-0 text-ink">
          {dayLabel(r.checkIn)}, {clock(r.checkIn)} to {r.checkOut ? clock(r.checkOut) : "still working"}
        </span>
        <StatusPill tone={st.tone}>{st.text}</StatusPill>
      </span>
      {r.status === "requested" && r.approvalId && (
        <button
          type="button"
          onClick={async () => {
            const ok = await run(r.id, { action: "withdraw_request", approvalId: r.approvalId });
            if (ok) onDone("Taken back.");
          }}
          disabled={busy === r.id}
          className="tap flex min-h-[44px] items-center self-start text-[12.5px] font-bold text-teal-dark disabled:opacity-60"
        >
          {busy === r.id ? "Taking it back..." : "Take this request back"}
        </button>
      )}
      {error && (
        <p role="alert" className="text-xs font-semibold text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}

function FixForm({
  recordId,
  date,
  start,
  end,
  onDone,
  onCancel,
}: {
  recordId: string;
  date: string;
  start: string;
  end: string;
  onDone: (m: string) => void;
  onCancel: () => void;
}) {
  const { run, busy, error, setError } = useOfficeAction();
  const [on, setOn] = useState(date);
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState(end);
  const [why, setWhy] = useState("");
  async function send() {
    if (!from) return setError("Say when you started.");
    if (why.trim().length < 3) return setError("Say what happened. Your manager sees it with the request.");
    // Accra is UTC all year. A finish at or before the start is the next morning.
    const checkIn = new Date(`${on}T${from}:00Z`);
    let checkOut = to ? new Date(`${on}T${to}:00Z`) : null;
    if (checkOut && checkOut.getTime() <= checkIn.getTime()) checkOut = new Date(checkOut.getTime() + 864e5);
    const ok = await run("fix", {
      action: "request_attendance_fix",
      recordId: recordId || undefined,
      checkIn: checkIn.toISOString(),
      checkOut: checkOut ? checkOut.toISOString() : null,
      reason: why.trim(),
    });
    if (ok) onDone("Sent. Your manager approves it on Approvals.");
  }
  return (
    <div className="flex flex-col gap-2.5 rounded-panel bg-neutral-100 px-3 py-3">
      <span className="text-[13.5px] font-semibold text-ink">{recordId ? `What should ${dayLabel(`${date}T12:00:00Z`)} say?` : "Which day did you work?"}</span>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {!recordId && (
          <label className="col-span-2 flex flex-col gap-1 text-xs font-semibold text-neutral-600 sm:col-span-1">
            Day
            <input type="date" value={on} onChange={(e) => setOn(e.target.value)} className={fieldClass} />
          </label>
        )}
        <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
          Started
          <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} className={fieldClass} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-neutral-600">
          Finished
          <input type="time" value={to} onChange={(e) => setTo(e.target.value)} className={fieldClass} />
        </label>
      </div>
      <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="What happened? Forgot to check out, phone was off" aria-label="What happened" className={fieldClass} />
      {error && (
        <p role="alert" className="text-[13px] font-semibold text-danger-ink">
          {error}
        </p>
      )}
      <span className="flex flex-wrap gap-2">
        <button type="button" onClick={send} disabled={busy === "fix"} className={`${primaryAction} disabled:opacity-60`}>
          {busy === "fix" ? "Sending..." : "Ask for this fix"}
        </button>
        <button type="button" onClick={onCancel} className={secondaryAction}>
          Not now
        </button>
      </span>
    </div>
  );
}
