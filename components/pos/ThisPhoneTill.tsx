"use client";

import { useEffect, useState } from "react";
import { getDeviceContext, isRegistered, isStopped, pairThisPhone, pullCatalogue, tillTitle } from "@/lib/pos/registration";
import { tillForOtherBusiness, type OtherBusiness } from "@/lib/pos/other-business";
import OtherBusinessTill from "@/components/pos/OtherBusinessTill";
import { tillPrimary } from "@/components/pos/TillFrame";

// "Sell from this phone": the owner or manager signed in on the phone in
// their hand makes it a till in one tap, instead of making a pairing code on
// Devices and typing it back into the same phone. Shows nothing for anyone
// else, or on a browser that is already a till.

type Lookup = {
  canUse: boolean;
  businessId?: string;
  locationId?: string;
  placeName?: string;
  places?: number;
};

export default function ThisPhoneTill({
  onPaired,
  onShown,
  tone = "light",
}: {
  /** Told when the one-tap offer is on screen, so the page can quieten its own button. */
  onShown?: () => void;
  /** Called once the phone is a till. Without it, the phone opens the till. */
  onPaired?: () => void;
  /** "till" inside the till's own setup card, "light" on the dashboard. */
  tone?: "light" | "till";
}) {
  const [lookup, setLookup] = useState<Lookup | null>(null);
  // This browser is a till already: its name, and whether it was stopped.
  const [already, setAlready] = useState<{ label: string | null; stopped: boolean } | null>(null);
  // A till, but for a different business from the one signed in here.
  const [other, setOther] = useState<OtherBusiness | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      if (await isRegistered()) {
        const [context, stopped] = await Promise.all([getDeviceContext(), isStopped()]);
        if (live) setAlready({ label: tillTitle(context) ?? null, stopped });
        if (!stopped) {
          const found = await tillForOtherBusiness();
          if (live) setOther(found);
        }
        return;
      }
      try {
        const response = await fetch("/api/devices/this-phone", { cache: "no-store" });
        const data = (await response.json()) as Lookup;
        const ok = response.ok && data.canUse;
        if (live) setLookup(ok ? data : { canUse: false });
        if (live && ok) onShown?.();
      } catch {
        if (live) setLookup({ canUse: false });
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  async function makeTill() {
    if (!lookup?.businessId || !lookup.locationId) return;
    setBusy(true);
    setError(null);
    const result = await pairThisPhone(lookup.businessId, lookup.locationId);
    if (!result.ok) {
      setError(result.error);
      setBusy(false);
      return;
    }
    await pullCatalogue();
    if (onPaired) {
      setBusy(false);
      onPaired();
    } else {
      window.location.href = "/pos";
    }
  }

  const dark = tone === "till";

  if (already) {
    if (dark) return null;
    if (other && !already.stopped) {
      return <OtherBusinessTill other={other} tone="light" onMoved={() => (window.location.href = "/pos")} />;
    }
    // A stopped device must not be offered a till it can no longer open
    // (Devices spec 5.1).
    if (already.stopped) {
      return (
        <div className="rounded-[18px] border border-line bg-white px-5 py-4">
          <p className="text-sm font-semibold text-ink">
            This device was {already.label ? <>{already.label}, until it was stopped</> : "a till, until it was stopped"}.
          </p>
          <p className="mt-1 text-[13px] text-neutral-600">To sell from it again, connect it as a new till.</p>
        </div>
      );
    }
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-line bg-white px-5 py-4">
        <p className="text-sm font-semibold text-ink">
          This device is connected{already.label ? <> as <span className="text-teal-dark">{already.label}</span></> : " as a till"}.
        </p>
        <a href="/pos" className="tap inline-flex min-h-[44px] items-center text-sm font-bold text-teal-dark underline">
          Open till
        </a>
      </div>
    );
  }
  if (!lookup?.canUse) return null;

  const where = lookup.places && lookup.places > 1 && lookup.placeName ? ` for ${lookup.placeName}` : "";

  return (
    <div
      className={
        dark
          ? "mt-6 border-b border-neutral-200 pb-6"
          : "rounded-[18px] border border-teal-pale bg-teal-light px-5 py-5"
      }
    >
      <p className={`text-[15px] font-bold ${dark ? "text-ink" : "text-teal-dark"}`}>
        Selling from the phone in your hand?
      </p>
      <p className={`mt-1 text-[13.5px] ${dark ? "text-neutral-600" : "text-teal-dark"}`}>
        Make it a till{where} in one tap. No code to type. Your staff still sign in with their own PIN.
      </p>
      <button
        type="button"
        onClick={makeTill}
        disabled={busy}
        className={dark ? `mt-4 ${tillPrimary}` : "tap mt-4 w-full rounded-control bg-teal px-5 py-3 text-[15px] font-bold text-white hover:bg-teal-dark disabled:opacity-60"}
      >
        {busy ? "Making this phone a till..." : "Sell from this phone"}
      </button>
      {error && (
        <p role="alert" className={`mt-3 text-[13.5px] font-semibold ${dark ? "text-gold-700" : "text-gold-dark"}`}>
          {error}
        </p>
      )}
    </div>
  );
}
