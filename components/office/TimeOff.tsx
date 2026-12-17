"use client";

import { useState } from "react";
import type { TimeOffRow } from "@/lib/office/load";
import { StatusPill, type Tone } from "@/components/shell/Parts";
import { Icon } from "@/components/shell/icons";
import { primaryAction, secondaryAction } from "@/components/shell/Page";
import { Toast, useToast } from "@/components/shell/Toast";
import { LEAVE_KINDS, LeaveForm } from "./OfficeForms";
import { fieldClass, useOfficeAction } from "./useOfficeAction";

// Time off (Office spec v1.0, 8.3). A manager sees what waits on them
// first, then who is away and who will be. Anyone else sees their own
// requests, can take back one nobody has decided, and asks for more.

const ACCRA = "Africa/Accra";
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: ACCRA, weekday: "short", day: "numeric", month: "short" });
function days(r: TimeOffRow): string {
  const a = day(r.startsAt);
  // The last day is the day the absence ends in, not the second after it.
  const b = day(new Date(new Date(r.endsAt).getTime() - 1000).toISOString());
  return a === b ? a : `${a} to ${b}`;
}
const kindLabel = (k: string | null) => LEAVE_KINDS.find((x) => x.key === k)?.label ?? "Time off";

const STATE: Record<TimeOffRow["status"], { text: string; tone: Tone }> = {
  requested: { text: "Waiting for a decision", tone: "warn" },
  approved: { text: "Agreed", tone: "ok" },
  declined: { text: "Turned down", tone: "bad" },
  cancelled: { text: "Taken back", tone: "mute" },
};

export default function TimeOff({ rows, me, manager, canDecide }: { rows: TimeOffRow[]; me: string; manager: boolean; canDecide: boolean }) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const now = new Date().toISOString();
  const mine = rows.filter((r) => r.membershipId === me);
  const waiting = rows.filter((r) => r.status === "requested" && r.membershipId !== me);
  const awayNow = rows.filter((r) => r.status === "approved" && r.startsAt <= now && r.endsAt > now);
  const coming = rows.filter((r) => r.status === "approved" && r.startsAt > now);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-neutral-600">
          {manager ? "Requests from your team, and who is away. Reasons are seen only by you and the person who asked." : "Ask for days off and follow your requests."}
        </p>
        {!asking && (
          <button type="button" onClick={() => setAsking(true)} className={primaryAction}>
            <Icon name="calendar" size={16} />
            Ask for days off
          </button>
        )}
      </div>
      {asking && (
        <LeaveForm
          onDone={(m) => {
            setAsking(false);
            toast.show(m);
          }}
          onCancel={() => setAsking(false)}
        />
      )}

      {manager && (
        <Section title="Waiting for a decision" empty="Nothing waiting. Every request has an answer.">
          {waiting.map((r) => (
            <Decide key={r.id} r={r} canDecide={canDecide} onDone={(m) => toast.show(m)} />
          ))}
        </Section>
      )}
      {manager && (
        <Section title="Away now" empty="Nobody is away today.">
          {awayNow.map((r) => (
            <Line key={r.id} r={r} who={r.name} />
          ))}
        </Section>
      )}
      {manager && (
        <Section title="Coming up" empty="No agreed time off ahead.">
          {coming.map((r) => (
            <Line key={r.id} r={r} who={r.name} />
          ))}
        </Section>
      )}

      <Section title={manager ? "Your own requests" : "Your requests"} empty="You have not asked for time off in the last 30 days.">
        {mine.map((r) => (
          <Mine key={r.id} r={r} onDone={(m) => toast.show(m)} />
        ))}
      </Section>
      <Toast message={toast.message} />
    </div>
  );
}

function Section({ title, empty, children }: { title: string; empty: string; children: React.ReactNode[] }) {
  return (
    <section className="flex flex-col gap-1 rounded-[20px] border border-line-brand bg-white px-4 py-3">
      <h2 className="font-sans text-[15px] font-semibold text-ink-heading">{title}</h2>
      {children.length === 0 ? <p className="py-1 text-[13px] text-neutral-600">{empty}</p> : children}
    </section>
  );
}

function Line({ r, who }: { r: TimeOffRow; who: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-neutral-100 py-2 first-of-type:border-t-0">
      <span className="flex min-w-0 flex-col">
        <span className="text-[13.5px] font-semibold text-ink">{who}</span>
        <span className="text-xs text-neutral-600">{days(r)}</span>
      </span>
      <span className="flex-none text-xs text-neutral-600">{kindLabel(r.kind)}</span>
    </div>
  );
}

function Decide({ r, canDecide, onDone }: { r: TimeOffRow; canDecide: boolean; onDone: (m: string) => void }) {
  const { run, busy, error, setError } = useOfficeAction();
  const [note, setNote] = useState("");
  const first = r.name.split(/\s+/)[0] || r.name;
  async function decide(approved: boolean) {
    if (!r.approvalId) return;
    if (!approved && note.trim().length < 2) return setError(`Say why you are turning it down. ${first} sees your note.`);
    const ok = await run(r.id, { action: "decide_approval", approvalId: r.approvalId, approved, note: note.trim() || undefined });
    if (ok) onDone(approved ? `Agreed. ${first} is off ${days(r)}.` : `Turned down. ${first} sees your note.`);
  }
  return (
    <div className="flex flex-col gap-2 border-t border-neutral-100 py-2.5 first-of-type:border-t-0">
      <span className="flex items-baseline justify-between gap-3">
        <span className="text-[13.5px] font-semibold text-ink">
          {r.name} <span className="font-normal text-neutral-600">· {kindLabel(r.kind)}</span>
        </span>
        <span className="flex-none text-xs text-neutral-600">{days(r)}</span>
      </span>
      {r.reason && <span className="text-[13px] text-neutral-700">&ldquo;{r.reason}&rdquo;</span>}
      {r.clashes > 0 && (
        <span className="rounded-panel bg-gold-100 px-3 py-2 text-[12.5px] text-gold-dark">
          {first} has {r.clashes} shift{r.clashes === 1 ? "" : "s"} planned on these days. Agreeing leaves {r.clashes === 1 ? "it" : "them"} to cover on Schedule.
        </span>
      )}
      {canDecide ? (
        <>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={`Note to ${first}, needed if you turn it down`} aria-label={`Note to ${first}`} className={fieldClass} />
          {error && (
            <p role="alert" className="text-[13px] font-semibold text-danger-ink">
              {error}
            </p>
          )}
          <span className="flex flex-wrap gap-2">
            <button type="button" onClick={() => decide(true)} disabled={busy === r.id} className={`${primaryAction} disabled:opacity-60`}>
              {busy === r.id ? "Saving your answer..." : "Agree these days"}
            </button>
            <button type="button" onClick={() => decide(false)} disabled={busy === r.id} className={`${secondaryAction} disabled:opacity-60`}>
              Turn it down
            </button>
          </span>
        </>
      ) : (
        <span className="text-xs text-neutral-600">Someone with approval rights decides this one.</span>
      )}
    </div>
  );
}

function Mine({ r, onDone }: { r: TimeOffRow; onDone: (m: string) => void }) {
  const { run, busy, error } = useOfficeAction();
  const st = STATE[r.status];
  async function withdraw() {
    if (!r.approvalId) return;
    const ok = await run(r.id, { action: "withdraw_request", approvalId: r.approvalId });
    if (ok) onDone("Taken back. Nobody needs to decide it now.");
  }
  return (
    <div className="flex flex-col gap-1.5 border-t border-neutral-100 py-2.5 first-of-type:border-t-0">
      <span className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 flex-col">
          <span className="text-[13.5px] font-semibold text-ink">{days(r)}</span>
          <span className="text-xs text-neutral-600">
            {kindLabel(r.kind)}
            {r.deciderName && r.status !== "requested" ? ` · decided by ${r.deciderName}` : ""}
          </span>
        </span>
        <StatusPill tone={st.tone}>{st.text}</StatusPill>
      </span>
      {r.decisionNote && <span className="text-[12.5px] text-neutral-700">&ldquo;{r.decisionNote}&rdquo;</span>}
      {r.status === "requested" && (
        <button type="button" onClick={withdraw} disabled={busy === r.id} className="tap flex min-h-[44px] items-center self-start text-[13px] font-bold text-teal-dark disabled:opacity-60">
          {busy === r.id ? "Taking it back..." : "Take this request back"}
        </button>
      )}
      {error && (
        <p role="alert" className="text-[13px] font-semibold text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}
