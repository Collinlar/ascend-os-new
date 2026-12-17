"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { primaryAction, secondaryAction } from "@/components/shell/Page";
import { StatusPill, Tag } from "@/components/shell/Parts";
import type { FollowUp, Outcome } from "@/lib/customers/followups";
import type { Suggestion } from "@/lib/customers/suggestions";

// Follow-ups (Customers spec v1.0, 8): the next thing to do for a customer,
// on the same task Office shows. Finishing one asks how it went, and offers
// the next step in the same breath. Finishing never pays an invoice,
// accepts an order or sends a message.

const ACCRA = "Africa/Accra";
const OUTCOMES: Array<{ key: Outcome; label: string }> = [
  { key: "reached", label: "Spoke to them" },
  { key: "no_response", label: "No answer yet" },
  { key: "next_step_agreed", label: "Agreed a next step" },
  { key: "resolved", label: "Sorted out" },
  { key: "not_needed", label: "No longer needed" },
];
const OUTCOME_LABEL = Object.fromEntries(OUTCOMES.map((o) => [o.key, o.label])) as Record<Outcome, string>;

async function post(url: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, data };
  } catch {
    return { ok: false, data: { error: "We could not reach Ascend just now. Check the connection and tap again." } };
  }
}

const accraDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: ACCRA });
export function dueLabel(f: Pick<FollowUp, "dueAt" | "status">): { text: string; tone: "bad" | "warn" | "mute" | "teal" } {
  if (!f.dueAt) return { text: "No date", tone: "mute" };
  const today = accraDay(new Date());
  const day = accraDay(new Date(f.dueAt));
  const time = new Date(f.dueAt).toLocaleTimeString("en-GB", { timeZone: ACCRA, hour: "2-digit", minute: "2-digit" });
  const hasTime = time !== "00:00" && time !== "23:59";
  if (new Date(f.dueAt).getTime() < Date.now() && f.status !== "done") {
    return { text: day === today ? `Overdue, was due ${time}` : `Overdue since ${shortDay(f.dueAt)}`, tone: "bad" };
  }
  if (day === today) return { text: hasTime ? `Today, ${time}` : "Today", tone: "warn" };
  return { text: shortDay(f.dueAt) + (hasTime ? `, ${time}` : ""), tone: "teal" };
}
const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: ACCRA, weekday: "short", day: "numeric", month: "short" });

/** A date in Accra as the date field gives it. With no time, the end of that day (23:59), so a follow-up for today is never overdue the moment it is written. */
function dueAt(day: string, time: string): string | null {
  if (!day) return null;
  return new Date(`${day}T${time || "23:59"}:00+00:00`).toISOString();
}

export function FollowUpList({
  items,
  me,
  runsThePlace,
  showCustomer = true,
  emptyText,
}: {
  items: FollowUp[];
  me: string;
  runsThePlace: boolean;
  showCustomer?: boolean;
  emptyText: string;
}) {
  if (items.length === 0) return <p className="rounded-panel border border-line-brand bg-white px-4 py-6 text-center text-sm text-neutral-600">{emptyText}</p>;
  return (
    <ul className="flex flex-col overflow-hidden rounded-panel border border-line-brand bg-white">
      {items.map((f, i) => (
        <li key={f.id} className={i > 0 ? "border-t border-neutral-100" : ""}>
          <FollowUpRow
            f={f}
            canFinish={runsThePlace || !f.assigneeId || f.assigneeId === me}
            canMove={runsThePlace || f.assigneeId === me || (!f.assigneeId && f.createdBy === me)}
            showCustomer={showCustomer}
          />
        </li>
      ))}
    </ul>
  );
}

function FollowUpRow({ f, canFinish, canMove, showCustomer }: { f: FollowUp; canFinish: boolean; canMove: boolean; showCustomer: boolean }) {
  const router = useRouter();
  const [finishing, setFinishing] = useState(false);
  const [moving, setMoving] = useState(false);
  const [moveDay, setMoveDay] = useState("");
  const [outcome, setOutcome] = useState<Outcome | "">("");
  const [note, setNote] = useState("");
  const [nextTitle, setNextTitle] = useState("");
  const [nextDay, setNextDay] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const due = dueLabel(f);
  const done = f.status === "done";

  async function finish() {
    if (!outcome) {
      setError("Say how it went before finishing it.");
      return;
    }
    setBusy(true);
    setError(null);
    const r = await post("/api/customers/follow-ups", {
      action: "complete",
      taskId: f.id,
      outcome,
      outcomeNote: note,
      nextTitle: outcome === "next_step_agreed" || outcome === "no_response" ? nextTitle : "",
      nextDueAt: nextDay ? dueAt(nextDay, "") : "",
    });
    setBusy(false);
    if (!r.ok) {
      setError((r.data.error as string) ?? "That did not go through. Tap again.");
      return;
    }
    setFinishing(false);
    router.refresh();
  }

  // Moving keeps any time it had; a day-only follow-up stays due by the end
  // of the new day.
  async function move() {
    setBusy(true);
    setError(null);
    const time = f.dueAt ? new Date(f.dueAt).toLocaleTimeString("en-GB", { timeZone: ACCRA, hour: "2-digit", minute: "2-digit" }) : "";
    const keep = time && time !== "00:00" && time !== "23:59" ? time : "";
    const r = await post("/api/customers/follow-ups", { action: "move", taskId: f.id, dueAt: moveDay ? dueAt(moveDay, keep) : "", expectedUpdatedAt: f.updatedAt });
    setBusy(false);
    if (!r.ok) {
      setError((r.data.error as string) ?? "That did not go through. Tap again.");
      if (/changed this follow-up/.test(String(r.data.error ?? ""))) router.refresh();
      return;
    }
    setMoving(false);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2 px-4 py-3">
      <div className="flex flex-col gap-1.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <strong className="text-[14px] text-ink">{f.title}</strong>
          <span className="text-xs text-neutral-600">
            {showCustomer && (
              <>
                <Link href={`/customers/${f.customerId}?tab=notes`} className="font-semibold text-teal-800 hover:underline">
                  {f.customerName}
                </Link>
                {" · "}
              </>
            )}
            {f.assigneeName ? `With ${f.assigneeName}` : "Anyone on the team"}
          </span>
          {f.detail && <span className="text-[13px] text-neutral-700">{f.detail}</span>}
          {done && f.outcome && (
            <span className="text-[13px] text-neutral-700">
              <Tag>{OUTCOME_LABEL[f.outcome]}</Tag>
              {f.outcomeNote ? ` ${f.outcomeNote}` : ""}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {done ? (
            <StatusPill tone="ok">Completed {f.doneAt ? shortDay(f.doneAt) : ""}</StatusPill>
          ) : (
            <StatusPill tone={due.tone}>{due.text}</StatusPill>
          )}
          {!done && canFinish && !finishing && !moving && (
            <button type="button" onClick={() => setFinishing(true)} className={`${secondaryAction} min-h-[40px]`}>
              Mark as done
            </button>
          )}
          {!done && canMove && !finishing && !moving && (
            <button
              type="button"
              onClick={() => {
                setMoveDay(f.dueAt ? accraDay(new Date(f.dueAt)) : "");
                setError(null);
                setMoving(true);
              }}
              className="tap min-h-[40px] px-2 text-[13px] font-bold text-teal-800"
            >
              Change the day
            </button>
          )}
        </div>
      </div>
      {moving && (
        <div className="flex flex-col gap-2.5 rounded-control border border-line-brand bg-canvas px-3 py-3">
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
            New day (leave empty for no day)
            <input type="date" value={moveDay} min={accraDay(new Date())} onChange={(e) => setMoveDay(e.target.value)} className="min-h-[44px] rounded-control border border-neutral-200 bg-white px-3 text-base font-normal text-ink sm:max-w-[220px]" />
          </label>
          {error && (
            <p role="alert" className="text-[13px] font-semibold text-danger-ink">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={move} disabled={busy} className={`${primaryAction} disabled:opacity-60`}>
              {busy ? "Moving it..." : moveDay ? `Move to ${shortDay(dueAt(moveDay, "12:00") as string)}` : "Keep it with no day"}
            </button>
            <button type="button" onClick={() => setMoving(false)} className={secondaryAction}>
              Leave it
            </button>
          </div>
        </div>
      )}
      {finishing && (
        <div className="flex flex-col gap-2.5 rounded-control border border-line-brand bg-canvas px-3 py-3">
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1 text-[13px] font-semibold text-ink">How did it go?</legend>
            <div className="flex flex-wrap gap-1.5">
              {OUTCOMES.map((o) => (
                <label
                  key={o.key}
                  className={`tap flex min-h-[40px] cursor-pointer items-center rounded-full border-[1.5px] px-3 text-[13px] font-semibold ${
                    outcome === o.key ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700"
                  }`}
                >
                  <input type="radio" name={`outcome-${f.id}`} value={o.key} checked={outcome === o.key} onChange={() => setOutcome(o.key)} className="sr-only" />
                  {o.label}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
            Anything to remember? (optional)
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="They will pay on Friday" className="min-h-[44px] rounded-control border border-neutral-200 bg-white px-3 text-base font-normal text-ink" />
          </label>
          {(outcome === "next_step_agreed" || outcome === "no_response") && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_180px]">
              <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
                Next follow-up (optional)
                <input value={nextTitle} onChange={(e) => setNextTitle(e.target.value)} maxLength={200} placeholder={outcome === "no_response" ? "Try calling again" : "Check the payment came in"} className="min-h-[44px] rounded-control border border-neutral-200 bg-white px-3 text-base font-normal text-ink" />
              </label>
              <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
                When
                <input type="date" value={nextDay} min={accraDay(new Date())} onChange={(e) => setNextDay(e.target.value)} className="min-h-[44px] rounded-control border border-neutral-200 bg-white px-3 text-base font-normal text-ink" />
              </label>
            </div>
          )}
          {error && (
            <p role="alert" className="text-[13px] font-semibold text-danger-ink">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={finish} disabled={busy} className={`${primaryAction} disabled:opacity-60`}>
              {busy ? "Saving how it went..." : "Finish follow-up"}
            </button>
            <button type="button" onClick={() => setFinishing(false)} className={secondaryAction}>
              Not yet
            </button>
          </div>
          <p className="text-xs text-neutral-600">This only closes the follow-up. Invoices, orders and bookings stay as they are.</p>
        </div>
      )}
    </div>
  );
}

export function NewFollowUp({
  customer,
  team,
  me,
  runsThePlace,
  startOpen = false,
}: {
  /** Fixed when written from a customer's profile. */
  customer?: { id: string; name: string };
  team: Array<{ id: string; name: string }>;
  me: string;
  runsThePlace: boolean;
  startOpen?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(startOpen);
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(customer ?? null);
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<Array<{ id: string; name: string; hint: string }>>([]);
  const [title, setTitle] = useState("");
  const [day, setDay] = useState(accraDay(new Date()));
  const [time, setTime] = useState("");
  const [assignee, setAssignee] = useState(me);
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => setOpen(startOpen), [startOpen]);
  useEffect(() => {
    if (customer || search.trim().length < 2) {
      setFound([]);
      return;
    }
    const t = setTimeout(async () => {
      const res = await fetch(`/api/customers/search?q=${encodeURIComponent(search.trim())}`).catch(() => null);
      const data = res ? await res.json().catch(() => null) : null;
      setFound((data?.customers as typeof found) ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [search, customer]);

  async function save() {
    if (!picked) {
      setError("Pick the customer this is about.");
      return;
    }
    setBusy(true);
    setError(null);
    const r = await post("/api/customers/follow-ups", {
      action: "create",
      customerId: picked.id,
      title,
      detail,
      dueAt: dueAt(day, time),
      ...(runsThePlace ? { assignTo: assignee } : {}),
    });
    setBusy(false);
    if (!r.ok) {
      setError((r.data.error as string) ?? "That did not go through. Tap again.");
      return;
    }
    setSaved(
      r.data.duplicate
        ? "That follow-up was already on the list."
        : `Saved. Due ${day ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "with no date"}.`
    );
    setTitle("");
    setDetail("");
    if (!customer) setPicked(null);
    router.refresh();
  }

  if (!open) {
    return (
      <button type="button" onClick={() => { setOpen(true); setSaved(null); }} className={`${secondaryAction} self-start`}>
        New follow-up
      </button>
    );
  }
  return (
    <div className="flex w-full flex-col gap-2.5 rounded-panel border border-line-brand bg-white p-4 sm:max-w-[520px]">
      <p className="font-sans text-base font-semibold text-ink-heading">New follow-up</p>
      {!customer && (
        <div className="flex flex-col gap-1">
          <label htmlFor="fu-customer" className="text-[13px] font-semibold text-ink">
            Customer
          </label>
          {picked ? (
            <span className="flex items-center justify-between rounded-control border border-neutral-200 px-3 py-2 text-[14px]">
              <strong className="text-ink">{picked.name}</strong>
              <button type="button" onClick={() => setPicked(null)} className="tap min-h-[36px] px-2 text-[13px] font-bold text-teal-800">
                Change
              </button>
            </span>
          ) : (
            <>
              <input id="fu-customer" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Who is it about? Name or number" className="min-h-[44px] rounded-control border border-neutral-200 px-3 text-base text-ink" autoComplete="off" />
              {found.length > 0 && (
                <ul className="overflow-hidden rounded-control border border-neutral-200">
                  {found.map((c) => (
                    <li key={c.id}>
                      <button type="button" onClick={() => { setPicked({ id: c.id, name: c.name }); setSearch(""); }} className="tap flex min-h-[44px] w-full items-center justify-between px-3 text-left text-[14px] hover:bg-teal-50">
                        <span className="text-ink">{c.name}</span>
                        <span className="text-xs text-neutral-600">{c.hint}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}
      <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
        What needs doing?
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Ask whether they want to go ahead with the quotation" className="min-h-[44px] rounded-control border border-neutral-200 px-3 text-base font-normal text-ink" />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
          Day
          <input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="min-h-[44px] rounded-control border border-neutral-200 px-3 text-base font-normal text-ink" />
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
          Time (optional)
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="min-h-[44px] rounded-control border border-neutral-200 px-3 text-base font-normal text-ink" />
        </label>
      </div>
      {runsThePlace && team.length > 1 && (
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
          Who does it
          <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className="min-h-[44px] rounded-control border border-neutral-200 bg-white px-3 text-base font-normal text-ink">
            {team.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id === me ? `${m.name} (you)` : m.name}
              </option>
            ))}
            <option value="">Anyone on the team</option>
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
        Note (optional)
        <input value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={500} placeholder="They asked for the price in bulk" className="min-h-[44px] rounded-control border border-neutral-200 px-3 text-base font-normal text-ink" />
      </label>
      {error && (
        <p role="alert" className="text-[13px] font-semibold text-danger-ink">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="rounded-control bg-teal-50 px-3 py-2 text-[13px] font-semibold text-teal-800">
          {saved}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={save} disabled={busy} className={`${primaryAction} disabled:opacity-60`}>
          {busy ? "Saving the follow-up..." : "Save follow-up"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={secondaryAction}>
          Close
        </button>
      </div>
    </div>
  );
}

/** Follow-ups Ascend suggests from overdue invoices and quotations with no
 *  answer (0212). Taking one makes it yours, due by the end of today; the
 *  same document is never suggested twice while one is open. */
export function SuggestedFollowUps({ items, showCustomer = true }: { items: Suggestion[]; showCustomer?: boolean }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="suggested-heading" className="flex flex-col gap-2">
      <div>
        <h2 id="suggested-heading" className="font-sans text-[15px] font-semibold text-ink-heading">
          Suggested from your invoices and quotations
        </h2>
        <p className="text-xs text-neutral-600">Nothing is added until you take one. Taking one does not message the customer.</p>
      </div>
      <ul className="flex flex-col overflow-hidden rounded-panel border border-gold-500/40 bg-white">
        {items.map((s, i) => (
          <li key={s.documentId} className={i > 0 ? "border-t border-neutral-100" : ""}>
            <SuggestionRow s={s} showCustomer={showCustomer} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function SuggestionRow({ s, showCustomer }: { s: Suggestion; showCustomer: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function take() {
    setBusy(true);
    setError(null);
    const r = await post("/api/customers/follow-ups", {
      action: "create",
      customerId: s.customerId,
      title: s.title,
      dueAt: dueAt(accraDay(new Date()), ""),
      aboutType: "document",
      aboutId: s.documentId,
    });
    setBusy(false);
    if (!r.ok) {
      setError((r.data.error as string) ?? "That did not go through. Tap again.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-1.5 px-4 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <strong className="text-[14px] text-ink">{s.title}</strong>
        <span className="text-xs text-neutral-600">
          {showCustomer && (
            <>
              <Link href={`/customers/${s.customerId}?tab=notes`} className="font-semibold text-teal-800 hover:underline">
                {s.customerName}
              </Link>
              {" · "}
            </>
          )}
          {s.why}
        </span>
      </div>
      {error && (
        <p role="alert" className="text-[13px] font-semibold text-danger-ink">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={take} disabled={busy} className={`${secondaryAction} min-h-[40px] disabled:opacity-60`}>
          {busy ? "Adding it..." : "Add to my follow-ups"}
        </button>
        <Link href={`/documents/${s.documentId}`} className="tap flex min-h-[40px] items-center px-2 text-[13px] font-bold text-teal-800">
          Open {s.kind === "overdue_invoice" ? "the invoice" : "the quotation"}
        </Link>
      </div>
    </div>
  );
}
