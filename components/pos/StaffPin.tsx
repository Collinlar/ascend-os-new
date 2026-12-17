"use client";

// @contrast-surface navy
// The till is a dark screen. Everything below reads on navy, which is
// what npm run check:contrast measures against.
import { useEffect, useState } from "react";
import { Eyebrow } from "@/components/brand/Mark";
import {
  getRoster,
  lockRemainingMs,
  pullRoster,
  signInWithPin,
  chooseSharedPin,
  type ActiveCashier,
} from "@/lib/pos/staff";
import TillNotReady from "./TillNotReady";
import OwnTillPin from "./OwnTillPin";
import { leaveThisTill } from "@/lib/pos/registration";
import { describeWaiting, waitingCounts, waitingTotal, type WaitingCounts } from "@/lib/pos/outbox";

// Who is at the till. Four taps and they are selling — a cashier changing
// mid-rush should not be a workflow (POS-014).

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "back"];

export default function StaffPin({
  onSignedIn,
  businessLabel,
  notice,
}: {
  onSignedIn: (cashier: ActiveCashier) => void;
  businessLabel?: string | null;
  /** Why the till brought everyone back here, if it did it itself. */
  notice?: string | null;
}) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [lockedFor, setLockedFor] = useState(0);
  // Whether anyone can open this till at all. Checked up front, because
  // making a cashier tap four digits and wait on a hash before telling them
  // nobody has a PIN is a cruel way to deliver that news.
  const [hasRoster, setHasRoster] = useState<boolean | null>(null);
  const [recheckingRoster, setRecheckingRoster] = useState(false);
  // Until the first check answers, show nothing rather than the PIN pad. On
  // a till set up a moment ago the list is fetched first, and an owner was
  // shown a pad asking for a PIN they had not picked yet, which then turned
  // into "Pick your till PIN" a few seconds later.
  const [rosterChecked, setRosterChecked] = useState(false);
  // Turning this device into a different till. Rare, consequential, and the
  // only way out of a device paired to the wrong till.
  const [switching, setSwitching] = useState(false);
  const [unsent, setUnsent] = useState<WaitingCounts | null>(null);
  const [leaving, setLeaving] = useState(false);
  // The people a PIN belongs to, when it is more than one.
  const [sharedBy, setSharedBy] = useState<ActiveCashier[] | null>(null);
  const [switchNote, setSwitchNote] = useState<string | null>(null);

  // Count a lockout down in front of the cashier rather than leaving them
  // tapping a dead pad.
  useEffect(() => {
    lockRemainingMs().then(setLockedFor).catch(() => {});
    getRoster()
      .then(async (r) => {
        if (r.length > 0) return setHasRoster(true);
        // Nothing on the device yet, which is every till straight after it
        // is set up: the staff list is still on its way. Fetch it now rather
        // than telling the owner nobody can open a till they just gave
        // themselves a PIN for.
        const pulled = await pullRoster().catch(() => false);
        setHasRoster(pulled ? (await getRoster()).length > 0 : false);
      })
      .catch(() => setHasRoster(null))
      .finally(() => setRosterChecked(true));
  }, []);

  // The owner sets a PIN on their phone while the cashier waits at the
  // counter, so this has to be re-checkable without restarting the app.
  async function recheck() {
    setRecheckingRoster(true);
    try {
      await pullRoster();
      setHasRoster((await getRoster()).length > 0);
    } catch {
      // Offline. The roster cannot have changed for us either way.
    } finally {
      setRecheckingRoster(false);
    }
  }

  // The owner just picked their PIN on this till (OwnTillPin). Open it as
  // them with that PIN rather than asking for it again. If anything about
  // it does not work out (the staff list has not arrived, say), they get the
  // PIN pad as before.
  async function openAsOwner(pin: string) {
    try {
      await pullRoster();
      const result = await signInWithPin(pin);
      if (result.ok) {
        onSignedIn(result.cashier);
        return;
      }
    } catch {
      // Offline or the list did not come: the PIN pad below copes with both.
    }
    await recheck();
  }

  useEffect(() => {
    if (lockedFor <= 0) return;
    const timer = setInterval(() => {
      setLockedFor((ms) => Math.max(0, ms - 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [lockedFor]);

  async function submit(fullPin: string) {
    setChecking(true);
    setError(null);
    try {
      const result = await signInWithPin(fullPin);
      if (result.ok) {
        onSignedIn(result.cashier);
        return;
      }
      setPin("");
      if (result.reason === "shared") {
        setSharedBy(result.people);
        return;
      }
      if (result.reason === "locked") {
        setLockedFor(result.waitMs ?? 60_000);
        setError("Too many wrong tries. Wait a moment, then try again.");
      } else if (result.reason === "no_roster") {
        setError("This till does not know anyone yet. Connect to network once.");
      } else {
        setError(
          result.triesLeft === 1
            ? "Wrong PIN. One try left before the till locks."
            : `Wrong PIN. ${result.triesLeft} tries left.`
        );
      }
    } catch {
      setPin("");
      setError("We could not check that PIN. Tap the numbers again.");
    } finally {
      setChecking(false);
    }
  }

  // Digits are appended functionally, never from the closed-over `pin`.
  // A cashier taps a PIN faster than React re-renders, and reading state
  // from the closure loses or doubles digits under exactly that speed.
  function press(key: string) {
    if (checking || lockedFor > 0) return;
    setError(null);

    if (key === "back") {
      setPin((prev) => prev.slice(0, -1));
      return;
    }
    if (key === "") return;

    setPin((prev) => (prev.length >= 4 ? prev : prev + key));
  }

  // The fourth digit signs them in. Submitting from an effect rather than
  // from the tap handler means it fires once, on the state that actually
  // landed, however fast the taps arrived.
  useEffect(() => {
    if (pin.length === 4 && !checking && lockedFor <= 0) {
      submit(pin);
    }
    // submit is stable for the lifetime of this screen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin]);

  async function beginSwitch() {
    // Unpairing throws away the device's local store, so anything still
    // queued is money that never reaches the business. Refuse while the
    // till is holding some.
    setUnsent(await waitingCounts().catch(() => null));
    setSwitchNote(null);
    setSwitching(true);
  }

  async function confirmSwitch() {
    setLeaving(true);
    setSwitchNote(null);
    const left = await leaveThisTill();
    if (left.ok) {
      window.location.href = "/pos";
      return;
    }
    setLeaving(false);
    setSwitchNote(
      left.reason === "shift_open"
        ? "A shift is still open on this till. Sign in, count the drawer and close the shift first."
        : "This needs network, the same as setting up the new till. Connect, then tap again."
    );
  }

  const locked = lockedFor > 0;

  // A PIN two people share: they say which of them is here, so the sales
  // carry the right name, and the owner is asked to separate them.
  if (sharedBy) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-navy px-6 text-white">
        <div className="w-full max-w-[320px]">
          <Eyebrow tone="mint">{businessLabel ?? "Ascend POS"}</Eyebrow>
          <h1 className="mt-3 text-title font-extrabold">Which one are you?</h1>
          <p className="mt-2 text-sm text-on-dark">
            {sharedBy.length === 2 ? "Two people" : `${sharedBy.length} people`} have this PIN. Tap your name so your sales carry it.
          </p>
          <div className="mt-6 flex flex-col gap-3">
            {sharedBy.map((person) => (
              <button
                key={person.membershipId}
                onClick={async () => onSignedIn(await chooseSharedPin(person))}
                className="tap w-full rounded-control bg-white/10 px-4 py-3.5 text-left font-semibold active:bg-teal"
              >
                {person.displayName}
              </button>
            ))}
          </div>
          <p className="mt-5 rounded-panel bg-gold-light px-4 py-3 text-sm text-gold-ink">
            Ask the owner to give one of you a new PIN on the Ascend dashboard, under Devices.
          </p>
          <button
            onClick={() => setSharedBy(null)}
            className="tap mt-3 w-full rounded-control border border-white/25 py-3 text-sm font-bold"
          >
            That is not me, back to the PIN pad
          </button>
        </div>
      </main>
    );
  }

  if (!rosterChecked) {
    return <main className="flex min-h-screen flex-col bg-navy text-white" aria-busy="true" />;
  }

  if (hasRoster === false) {
    return (
      <main className="flex min-h-screen flex-col bg-navy text-white">
        <OwnTillPin
          businessLabel={businessLabel}
          onSaved={openAsOwner}
          fallback={
            <TillNotReady
              reason="no_roster"
              businessLabel={businessLabel}
              onRetry={recheck}
              retrying={recheckingRoster}
            />
          }
        />
      </main>
    );
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-navy px-6 text-white">
      <div className="w-full max-w-[320px]">
        <Eyebrow tone="mint">{businessLabel ?? "Ascend POS"}</Eyebrow>
        <h1 className="mt-3 text-title font-extrabold">Who is on the till?</h1>
        <p className="mt-2 text-sm text-on-dark">
          Enter your 4 digit PIN to start selling.
        </p>
        {notice && (
          <p className="mt-4 rounded-panel bg-gold-light px-4 py-3 text-sm text-gold-ink">{notice}</p>
        )}

        {/* Filled dots, so the cashier can see progress without seeing digits */}
        <div className="mt-8 flex justify-center gap-4">
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              className={`h-3.5 w-3.5 rounded-full transition-colors ${
                i < pin.length ? "bg-teal-mint" : "bg-white/20"
              }`}
            />
          ))}
        </div>

        <p className="mt-4 min-h-[20px] text-center text-sm text-gold">
          {locked
            ? `Locked for ${Math.ceil(lockedFor / 1000)}s`
            : checking
              ? "Checking..."
              : (error ?? "")}
        </p>

        <div className="mt-4 grid grid-cols-3 gap-3">
          {KEYS.map((key, i) => (
            <button
              key={i}
              onClick={() => press(key)}
              disabled={key === "" || locked || checking}
              className={`num tap h-16 rounded-panel text-2xl font-bold transition-colors ${
                key === ""
                  ? "invisible"
                  : "bg-white/10 active:bg-teal disabled:opacity-40"
              }`}
              aria-label={key === "back" ? "Delete" : key}
            >
              {key === "back" ? "←" : key}
            </button>
          ))}
        </div>

        <p className="mono mt-6 text-center text-[11px] text-white/60">
          Your PIN identifies you on this till. It is not your account password.
        </p>

        {/* The way out of a device paired as the wrong till. Deliberately
            quiet: a cashier mid-shift has no reason to be here. */}
        {switching ? (
          <div className="mt-4 rounded-panel bg-white/10 p-4 text-center">
            {unsent && waitingTotal(unsent) > 0 ? (
              <>
                <p className="text-sm font-bold">
                  This till still has {describeWaiting(unsent)} to send.
                </p>
                <p className="mt-1 text-sm text-on-dark">
                  Setting it up as a different till would lose them. Get back on
                  network first, then try again.
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-bold">
                  Use this device as a different till?
                </p>
                <p className="mt-1 text-sm text-on-dark">
                  It stops being {businessLabel ?? "this till"}, which shows as
                  retired on Devices, and asks for a new pairing code. Nothing
                  already sent is affected.
                </p>
                {switchNote && <p className="mt-2 text-sm text-gold">{switchNote}</p>}
                <button
                  onClick={confirmSwitch}
                  disabled={leaving}
                  className="tap mt-3 w-full rounded-control bg-teal py-3 font-semibold disabled:opacity-60"
                >
                  {leaving ? "Setting this till aside..." : "Yes, set up a different till"}
                </button>
              </>
            )}
            <button
              onClick={() => setSwitching(false)}
              className="tap mt-2 w-full rounded-control border border-white/25 py-2.5 text-sm font-bold"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            onClick={beginSwitch}
            className="tap mt-3 w-full text-center text-[11px] text-white/60 underline"
          >
            This device should be a different till
          </button>
        )}
      </div>
    </main>
  );
}
