"use client";

// @contrast-surface navy
// The till is a dark screen. Everything below reads on navy, which is
// what npm run check:contrast measures against.
//
// Ascend POS Terminal Mode: fast, restricted, genuinely offline-capable
// (CHN-003, POS-002, POS PRD §17). The engine is lib/pos/useTill.ts; this
// page decides which screen the till is on (setup, who is at the till,
// the shift, a stopped till) and then hands over to the selling screen.
import { useEffect, useState } from "react";
import { describeWaiting, waitingCounts, waitingTotal, type WaitingCounts } from "@/lib/pos/outbox";
import { leaveThisTill, tillTitle } from "@/lib/pos/registration";
import TerminalSetup from "@/components/pos/TerminalSetup";
import ShiftGate from "@/components/pos/ShiftGate";
import ShiftClose from "@/components/pos/ShiftClose";
import StaffPin from "@/components/pos/StaffPin";
import CounterLayout from "@/components/pos/CounterLayout";
import TerminalLayout from "@/components/pos/TerminalLayout";
import TillStopped from "@/components/pos/TillStopped";
import OtherBusinessTill from "@/components/pos/OtherBusinessTill";
import { keptAsIs, tillForOtherBusiness, type OtherBusiness } from "@/lib/pos/other-business";
import { Eyebrow } from "@/components/brand/Mark";
import { useTill } from "@/lib/pos/useTill";

export default function PosTerminal() {
  const till = useTill();
  const {
    ready,
    unavailable,
    blockedByOtherTab,
    registered,
    setRegistered,
    device,
    revoked,
    locked,
    shift,
    status,
    cashier,
    setCashier,
    boot,
    syncNow,
    afterShiftClosed,
  } = till;
  const [closing, setClosing] = useState(false);
  // A pairing code arriving in the address on a till that is already paired.
  // Someone opened the link meaning "make this device that till", and
  // ignoring it silently is how an owner concludes the link is broken.
  const [codeInLink, setCodeInLink] = useState<string | null>(null);
  const [switchUnsent, setSwitchUnsent] = useState<WaitingCounts | null>(null);
  const [switchNote, setSwitchNote] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  // Which layout: the handheld Terminal below 1024px, the big screen above.
  // By width, not by how the device was set up, because a till set up as a
  // terminal may be a handheld or a counter screen.
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const follow = () => setWide(query.matches);
    follow();
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, []);

  // Signed in here to another business than this till's (lib/pos/other-business).
  // Asked before the PIN pad, where a PIN from that business would fail.
  const [other, setOther] = useState<OtherBusiness | null>(null);
  useEffect(() => {
    if (!ready || !registered || revoked || cashier) return;
    let live = true;
    tillForOtherBusiness()
      .then((found) => {
        if (live) setOther(found && !keptAsIs(found) ? found : null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [ready, registered, revoked, cashier]);

  useEffect(() => {
    const linked = new URLSearchParams(window.location.search).get("code");
    if (linked) setCodeInLink(linked.toUpperCase());
  }, []);

  // Nothing is shown as sellable until the till knows where it stands: set
  // up or not, stopped or not, and who is at it. It used to fall through to
  // the selling screen for that moment after every reload.
  if (!ready && !unavailable) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-navy px-6 text-white">
        <p className="text-sm text-on-dark" role="status">Opening your till...</p>
      </main>
    );
  }

  if (ready && registered === false) {
    return (
      <TerminalSetup
        onPaired={() => {
          // The code in the address has just been used. Left there, it made a
          // till that had paired a second ago ask whether to pair again.
          setCodeInLink(null);
          window.history.replaceState({}, "", "/pos");
          setRegistered(true);
          boot();
        }}
      />
    );
  }

  // Stopped by the owner. Ahead of everything else, including a pairing code
  // in the address: its unsent sales can never go, so the swap below (which
  // waits for them) would never let this device be set up again.
  if (ready && registered && revoked) {
    return <TillStopped label={device?.label} codeInLink={codeInLink} />;
  }

  // Arrived with a pairing code on a till that is already set up. Offer the
  // swap rather than pretending the code was not there.
  if (ready && registered && codeInLink) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-navy px-6 text-white">
        <div className="w-full max-w-sm text-center">
          <Eyebrow tone="mint">{tillTitle(device) ?? "Ascend POS"}</Eyebrow>
          <h1 className="mt-3 text-xl font-extrabold">
            This device is already {device?.businessName ? `${device.businessName}'s ` : ""}{device?.label ?? "a till"}.
          </h1>
          <p className="mt-2 text-sm text-on-dark">
            You opened a pairing code here. Setting this device up as the new
            till stops it being {device?.label ?? "this one"}, which shows as
            retired on Devices.
          </p>
          {switchNote && (
            <p className="mt-4 rounded-panel bg-gold-light px-4 py-3 text-sm text-gold-ink">{switchNote}</p>
          )}

          {switchUnsent && waitingTotal(switchUnsent) > 0 ? (
            <p className="mt-4 rounded-panel bg-gold-light px-4 py-3 text-sm text-gold-ink">
              It still has {describeWaiting(switchUnsent)} to
              send. Get back on network first, or those are lost.
            </p>
          ) : (
            <button
              onClick={async () => {
                const waiting = await waitingCounts().catch(() => null);
                if (waiting && waitingTotal(waiting) > 0) {
                  setSwitchUnsent(waiting);
                  return;
                }
                setLeaving(true);
                setSwitchNote(null);
                const left = await leaveThisTill(cashier?.membershipId);
                if (left.ok) {
                  window.location.href = `/pos?code=${encodeURIComponent(codeInLink)}`;
                  return;
                }
                setLeaving(false);
                setSwitchNote(
                  left.reason === "shift_open"
                    ? `A shift is still open on ${device?.label ?? "this till"}. Keep selling as it, count the drawer and close the shift, then open the link again.`
                    : "This needs network, the same as setting up the new till. Connect, then tap again."
                );
              }}
              disabled={leaving}
              className="tap mt-5 w-full rounded-control bg-teal py-3.5 font-semibold disabled:opacity-60"
            >
              {leaving ? "Setting this till aside..." : "Set this device up as the new till"}
            </button>
          )}

          <button
            onClick={() => {
              setCodeInLink(null);
              window.history.replaceState({}, "", "/pos");
            }}
            className="tap mt-3 w-full rounded-control border border-white/25 py-3 text-sm font-bold"
          >
            No, keep selling as {device?.label ?? "this till"}
          </button>
        </div>
      </main>
    );
  }

  if (ready && registered && !cashier && !locked && other) {
    return (
      <OtherBusinessTill
        other={other}
        tone="till"
        onMoved={() => {
          setOther(null);
          window.location.href = "/pos";
        }}
        onKept={() => setOther(null)}
      />
    );
  }

  // Who is at the till, before anything is sold in their name (POS-014).
  if (ready && registered && !cashier && !locked) {
    return (
      <StaffPin
        businessLabel={tillTitle(device)}
        notice={till.signedOutNote ?? till.lockedNote}
        onSignedIn={async (signedIn) => {
          // Settled before boot reads the device again, so a sale kept for
          // the person who locked is not picked up twice.
          await till.signedIn(signedIn);
          boot();
        }}
      />
    );
  }

  // Sales belong to a shift, so the drawer can be reconciled at the end of
  // the day (POS-SHF-001).
  if (ready && registered && !shift && !locked) {
    return <ShiftGate onOpened={boot} cashierMembershipId={cashier?.membershipId} tillLabel={device?.label} />;
  }

  if (ready && shift && closing) {
    return (
      <ShiftClose
        cashierMembershipId={cashier?.membershipId}
        shift={shift}
        onCancel={() => setClosing(false)}
        onClosed={async () => {
          setClosing(false);
          await afterShiftClosed();
        }}
      />
    );
  }

  if (ready && locked) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-navy px-5 text-white">
        <div className="max-w-sm text-center">
          <h1 className="text-xl font-semibold">This till needs to check in.</h1>
          <p className="mt-3 text-white/70">
            It has been selling offline for a while. Connect to network once and it will keep going.
          </p>
          {status.pending > 0 && (
            <p className="mt-3 text-gold">
              {describeWaiting(status.waiting)} still saved here.
            </p>
          )}
          <button
            onClick={syncNow}
            className="tap mt-6 w-full bg-teal py-3.5 font-semibold"
          >
            Check in now
          </button>
        </div>
      </main>
    );
  }

  if (unavailable) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-navy px-5 text-white">
        <div className="max-w-sm text-center">
          {blockedByOtherTab ? (
            <>
              <h1 className="text-xl font-semibold">
                The till is open somewhere else.
              </h1>
              <p className="mt-3 text-white/70">
                Close the other tab or window showing this till, then tap
                below. Your sales are safe.
              </p>
              <button
                onClick={() => window.location.reload()}
                className="tap mt-5 w-full rounded-control bg-teal py-3.5 font-semibold"
              >
                I have closed it, open the till
              </button>
            </>
          ) : (
            <>
              <h1 className="text-xl font-semibold">
                This till cannot save sales here.
              </h1>
              <p className="mt-3 text-white/70">
                The browser is blocking local storage, so a sale could be lost.
                Open the till in the Ascend app, or turn off private browsing.
              </p>
            </>
          )}
        </div>
      </main>
    );
  }

  return wide ? (
    <CounterLayout till={till} onCloseShift={() => setClosing(true)} />
  ) : (
    <TerminalLayout till={till} onCloseShift={() => setClosing(true)} />
  );
}
