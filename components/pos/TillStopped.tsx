"use client";

// @contrast-surface navy
// A till the owner stopped from Devices.
//
// It cannot sell. What it made before the owner stopped it still goes to
// the office, by itself, as soon as this screen opens with network
// (/api/pos/sync-before-stop); anything made after the stop is refused. What
// is left is to say so plainly, name the sales that could not be sent, and
// let the device be set up again without wiping the browser (which used to
// be the only way out, and lost the sales' record with it).
import { useEffect, useState } from "react";
import { Eyebrow } from "@/components/brand/Mark";
import { formatGHS } from "@/lib/money";
import { sendMadeBeforeStop, type BeforeStopOutcome } from "@/lib/pos/outbox";
import {
  clearRegistration,
  pullCatalogue,
  setAsideForNewTill,
  unsentHere,
} from "@/lib/pos/registration";

const SHOWN = 8;

export default function TillStopped({
  label,
  codeInLink,
}: {
  label?: string | null;
  /** A pairing code the device was opened with, kept for after the reset. */
  codeInLink: string | null;
}) {
  const [unsent, setUnsent] = useState<Array<{ receiptNumber: string; total: number }> | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentNote, setSentNote] = useState<string | null>(null);

  // Sends what was made before the stop, then counts what is still here.
  async function sendWhatWeCan() {
    setSending(true);
    try {
      const outcome = await sendMadeBeforeStop().catch(() => ({ sent: 0, refused: 0, problem: "office" }) as BeforeStopOutcome);
      setSentNote(describe(outcome));
    } finally {
      setUnsent(await unsentHere().catch(() => []));
      setSending(false);
    }
  }

  useEffect(() => {
    sendWhatWeCan();
  }, []);

  const name = label ?? "This till";
  const owed = (unsent ?? []).reduce((sum, s) => sum + s.total, 0);

  async function checkAgain() {
    setChecking(true);
    setNote(null);
    try {
      await sendWhatWeCan();
      // An accepted answer marks the till working again and this screen
      // goes away on its own (lib/pos/registration, markActive).
      const { ok } = await pullCatalogue();
      if (!ok) {
        setNote(
          navigator.onLine
            ? "Still stopped. Only the owner can set it up again, with a new code."
            : "No network just now. Connect, then tap again."
        );
      }
    } finally {
      setChecking(false);
    }
  }

  async function setUpAgain() {
    setBusy(true);
    try {
      await setAsideForNewTill();
      await clearRegistration();
      window.location.href = codeInLink ? `/pos?code=${encodeURIComponent(codeInLink)}` : "/pos";
    } catch {
      setBusy(false);
      setNote("That did not go through on this device. Tap again.");
    }
  }

  const hasUnsent = (unsent?.length ?? 0) > 0;

  return (
    <main className="flex min-h-screen items-center justify-center bg-navy px-6 py-10 text-white">
      <div className="w-full max-w-sm text-center">
        <Eyebrow tone="mint">{name}</Eyebrow>
        <h1 className="mt-3 text-xl font-extrabold">The owner stopped this till.</h1>
        <p className="mt-2 text-sm text-on-dark">
          It cannot sell any more. Sales it made before it was stopped go to the office.
        </p>

        <p className="mt-3 text-sm text-on-dark" role="status">
          {sending ? "Sending the sales made before the stop..." : sentNote}
        </p>

        {hasUnsent && (
          <div className="mt-5 rounded-panel bg-gold-light px-4 py-3 text-left text-sm text-gold-ink">
            <p className="font-bold">
              {unsent!.length} sale{unsent!.length === 1 ? "" : "s"} never reached the office ({formatGHS(owed)}).
            </p>
            <p className="mt-1">
              They are kept on this device. Give the owner these receipt numbers:
            </p>
            <ul className="num mt-2 space-y-0.5">
              {unsent!.slice(0, SHOWN).map((s) => (
                <li key={s.receiptNumber} className="flex justify-between gap-3">
                  <span>{s.receiptNumber}</span>
                  <span>{formatGHS(s.total)}</span>
                </li>
              ))}
            </ul>
            {unsent!.length > SHOWN && <p className="mt-1">and {unsent!.length - SHOWN} more.</p>}
          </div>
        )}

        {note && <p className="mt-4 text-sm text-on-dark">{note}</p>}

        {confirming ? (
          <div className="mt-5 rounded-panel bg-white/10 p-4">
            <p className="text-sm font-bold">
              {hasUnsent
                ? `Set this device up as a new till? The ${unsent!.length} unsent sale${unsent!.length === 1 ? "" : "s"} stay on it, marked not sent, and will not reach the office.`
                : "Set this device up as a new till? You will need a new code from the owner."}
            </p>
            <button
              onClick={setUpAgain}
              disabled={busy}
              className="tap mt-4 w-full rounded-control bg-teal py-3.5 font-semibold disabled:opacity-60"
            >
              {busy ? "Clearing this till..." : hasUnsent ? "Yes, set it up without them" : "Yes, set it up again"}
            </button>
            <button
              onClick={() => setConfirming(false)}
              className="tap mt-3 w-full rounded-control border border-white/25 py-3 text-sm font-bold"
            >
              Not yet
            </button>
          </div>
        ) : (
          <>
            <button
              onClick={() => setConfirming(true)}
              disabled={unsent === null || sending}
              className="tap mt-6 w-full rounded-control bg-teal py-3.5 font-semibold disabled:opacity-60"
            >
              Set this device up as a new till
            </button>
            <button
              onClick={checkAgain}
              disabled={checking}
              className="tap mt-3 w-full rounded-control border border-white/25 py-3 text-sm font-bold disabled:opacity-60"
            >
              {checking ? "Asking the office..." : "Ask the office again"}
            </button>
          </>
        )}
      </div>
    </main>
  );
}

function describe(outcome: BeforeStopOutcome): string | null {
  const sales = (n: number) => `${n} sale${n === 1 ? "" : "s"}`;
  if (outcome.problem === "no_network") return "No network just now. Sales made before the stop go to the office once you connect.";
  if (outcome.problem === "too_late") return "This till was stopped too long ago to send anything now.";
  if (outcome.problem === "office") return "We could not reach the office just now. Tap Ask the office again.";
  if (outcome.problem === "not_stopped") return null;
  const parts: string[] = [];
  if (outcome.sent > 0) parts.push(`${sales(outcome.sent)} made before the stop reached the office.`);
  if (outcome.refused > 0) parts.push(`${sales(outcome.refused)} came after the stop and were refused.`);
  return parts.length > 0 ? parts.join(" ") : null;
}
