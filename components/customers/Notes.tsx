"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { primaryAction, secondaryAction } from "@/components/shell/Page";
import type { CustomerNote } from "@/lib/customers/profile";

// Notes about a customer (Customers spec v1.0, 7.3). For the team only:
// they never reach a receipt, the Shop or a campaign. Its writer, an owner
// or a manager can change or remove a note; the earlier words are kept.

const ACCRA = "Africa/Accra";
const when = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short", year: "numeric" });

async function save(customerId: string, body: Record<string, unknown>): Promise<string | null> {
  try {
    const res = await fetch(`/api/customers/${customerId}/notes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return null;
    const data = await res.json().catch(() => ({}));
    return (data as { error?: string }).error ?? "That did not go through. Tap save again.";
  } catch {
    return "We could not reach Ascend just now. Check the connection and tap save again.";
  }
}

export default function Notes({ customerId, notes, me, runsThePlace }: { customerId: string; notes: CustomerNote[]; me: string; runsThePlace: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setBusy(true);
    setError(null);
    const e = await save(customerId, { body: text });
    setBusy(false);
    if (e) setError(e);
    else {
      setText("");
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <label htmlFor="new-note" className="text-[13px] font-semibold text-ink">
          Add a note
        </label>
        <textarea
          id="new-note"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={2000}
          rows={3}
          placeholder="Prefers delivery after 4pm. Pays by MoMo."
          className="rounded-control border border-neutral-200 px-3 py-2.5 text-base text-ink"
        />
        <p className="text-xs text-neutral-600">Only your team sees notes. Keep to what helps you serve them; leave out health, religion and other private matters.</p>
        {error && (
          <p role="alert" className="text-[13px] font-semibold text-danger-ink">
            {error}
          </p>
        )}
        <button type="button" onClick={add} disabled={busy || !text.trim()} className={`${primaryAction} self-start disabled:opacity-60`}>
          {busy ? "Saving the note..." : "Save note"}
        </button>
      </div>
      {notes.length > 0 && (
        <ul className="flex flex-col overflow-hidden rounded-panel border border-line-brand bg-white">
          {notes.map((n, i) => (
            <li key={n.id} className={i > 0 ? "border-t border-neutral-100" : ""}>
              <NoteRow customerId={customerId} n={n} canChange={runsThePlace || n.createdBy === me} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function NoteRow({ customerId, n, canChange }: { customerId: string; n: CustomerNote; canChange: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(n.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    const e = await save(customerId, { noteId: n.id, expectedUpdatedAt: n.updatedAt, ...body });
    setBusy(false);
    if (e) setError(e);
    else {
      setEditing(false);
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-1.5 px-4 py-3">
      {editing ? (
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} rows={3} aria-label="Edit note" className="rounded-control border border-neutral-200 px-3 py-2.5 text-base text-ink" />
      ) : (
        <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-ink">{n.body}</p>
      )}
      <span className="text-xs text-neutral-600">
        {n.authorName ?? "A team member"}, {when(n.createdAt)}
        {n.edited ? `, edited ${when(n.updatedAt)}` : ""}
      </span>
      {error && (
        <p role="alert" className="text-[13px] font-semibold text-danger-ink">
          {error}
        </p>
      )}
      {canChange && (
        <span className="flex gap-2">
          {editing ? (
            <>
              <button type="button" disabled={busy} onClick={() => run({ body: text })} className={`${primaryAction} min-h-[40px] disabled:opacity-60`}>
                {busy ? "Saving..." : "Save changes"}
              </button>
              <button type="button" onClick={() => { setEditing(false); setText(n.body); }} className={`${secondaryAction} min-h-[40px]`}>
                Keep as it was
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => setEditing(true)} className="tap min-h-[40px] px-1 text-[13px] font-bold text-teal-800">
                Edit
              </button>
              <button type="button" disabled={busy} onClick={() => run({ remove: true })} className="tap min-h-[40px] px-1 text-[13px] font-bold text-danger-ink disabled:opacity-60">
                Remove
              </button>
            </>
          )}
        </span>
      )}
    </div>
  );
}
