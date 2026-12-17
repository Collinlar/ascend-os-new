"use client";

// "This device is a till for CLASmart" when the person signed in here is
// working in another business (lib/pos/other-business.ts). On the till it
// comes before the PIN pad; on Devices it replaces "This device is
// connected", which read as though the device were the signed-in
// business's till.

import { useState } from "react";
import { describeWaiting } from "@/lib/pos/outbox";
import { keepAsIs, moveTillTo, type OtherBusiness } from "@/lib/pos/other-business";
import { tillTitle } from "@/lib/pos/registration";
import TillFrame, { tillPrimary, tillSecondary } from "@/components/pos/TillFrame";

export default function OtherBusinessTill({
  other,
  tone,
  onMoved,
  onKept,
}: {
  other: OtherBusiness;
  tone: "till" | "light";
  onMoved: () => void;
  onKept?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const oldName = other.till.businessName ?? "another business";
  const newName = other.signedIn.businessName ?? "the business you are signed in to";
  const tillName = other.till.label ?? "this till";

  async function move() {
    setBusy(true);
    setProblem(null);
    const result = await moveTillTo(other.signedIn);
    if (result.ok) {
      onMoved();
      return;
    }
    setBusy(false);
    if (result.reason === "unsent") {
      setProblem(`It still has ${describeWaiting(result.waiting)} to send to ${oldName}. Get on network and let them send first, or they are lost.`);
    } else if (result.reason === "shift_open") {
      setProblem(`A shift is still open on ${tillName}. Sign in with a ${oldName} PIN, count the drawer and close the shift, then come back here.`);
    } else if (result.reason === "no_network") {
      setProblem("This needs network. Connect, then tap again.");
    } else if (result.reason === "pair_failed") {
      setProblem(result.error);
    }
  }

  const explain = (
    <>
      <p>
        You are signed in to <span className="font-semibold">{newName}</span> on this browser, but this device is still the till{" "}
        <span className="font-semibold">{tillTitle(other.till) ?? tillName}</span>. Its products and staff PINs are {oldName}&apos;s, so a{" "}
        {newName} PIN will not open it.
      </p>
      <p className="mt-1.5 text-[13.5px] text-neutral-600">
        Moving it retires {tillName} on {oldName}&apos;s Devices page. Sales it already sent stay with {oldName}.
      </p>
    </>
  );

  const actions = (
    <>
      {problem && (
        <p role="alert" className="mt-4 rounded-panel bg-gold-light px-4 py-3 text-[13.5px] font-semibold text-gold-ink">
          {problem}
        </p>
      )}
      <button type="button" onClick={move} disabled={busy} className={`mt-5 ${tillPrimary}`}>
        {busy ? `Moving this device to ${newName}...` : `Make it a till for ${newName}`}
      </button>
      {onKept && (
        <button
          type="button"
          onClick={() => {
            keepAsIs(other);
            onKept();
          }}
          disabled={busy}
          className={`mt-3 ${tillSecondary}`}
        >
          Keep it as {oldName}&apos;s till
        </button>
      )}
    </>
  );

  if (tone === "till") {
    return (
      <TillFrame eyebrow={tillTitle(other.till) ?? "Ascend POS"} title={`This device is a till for ${oldName}`} intro={explain}>
        {actions}
      </TillFrame>
    );
  }

  return (
    <div className="rounded-[18px] border border-gold-rule bg-gold-light px-5 py-4">
      <p className="text-[15px] font-bold text-gold-ink">This device is a till for {oldName}, not {newName}</p>
      <div className="mt-1.5 text-[13.5px] text-ink">{explain}</div>
      {actions}
    </div>
  );
}
