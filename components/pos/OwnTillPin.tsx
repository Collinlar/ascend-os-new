"use client";

// @contrast-surface navy
import { useEffect, useState, type ReactNode } from "react";
import { Eyebrow } from "@/components/brand/Mark";
import { getDeviceContext } from "@/lib/pos/registration";
import { saveTillPin } from "@/lib/pos/till-pin";

// A till nobody can open yet, with the owner (or a manager) signed in on it:
// usually the owner who has just made their own phone a till. They pick
// their own PIN here instead of going to Devices and coming back. Anyone
// else, or a till of a different business, sees the fallback, which says
// who has to do it and where.
//
// Saving the PIN opens the till as them (onSaved gets the PIN). They used
// to be shown the PIN pad straight after and asked for the four digits they
// had just typed. Show lets them check it once instead, since nothing asks
// for it twice now.

type Lookup = { canUse: boolean; businessId?: string; membershipId?: string };

export default function OwnTillPin({
  businessLabel,
  onSaved,
  fallback,
}: {
  businessLabel?: string | null;
  onSaved: (pin: string) => Promise<void> | void;
  fallback: ReactNode;
}) {
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [pin, setPin] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [device, response] = await Promise.all([
          getDeviceContext(),
          fetch("/api/devices/this-phone", { cache: "no-store" }),
        ]);
        const data = (await response.json()) as Lookup;
        const sameBusiness = !!device && data.businessId === device.businessId;
        if (live) setLookup(response.ok && data.canUse && sameBusiness ? data : { canUse: false });
      } catch {
        if (live) setLookup({ canUse: false });
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!lookup?.businessId || !lookup.membershipId) return;
    setBusy(true);
    setError(null);
    const result = await saveTillPin(lookup.businessId, lookup.membershipId, pin);
    if (!result.ok) {
      setError(result.error);
      setBusy(false);
      return;
    }
    await onSaved(pin);
    setBusy(false);
  }

  if (lookup === null) return null;
  if (!lookup.canUse) return <>{fallback}</>;

  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
      <form onSubmit={save} className="w-full max-w-sm">
        <Eyebrow tone="mint">{businessLabel ?? "Ascend POS"}</Eyebrow>
        <h2 className="mt-3 text-xl font-extrabold tracking-[-0.02em]">Pick your till PIN.</h2>
        <p className="mt-2 text-sm text-on-dark">
          Four digits you type each time you start selling. Your name goes on every receipt you serve. Give your staff
          their own PINs later, under Devices.
        </p>
        <label htmlFor="own-pin" className="sr-only">
          Your 4 digit till PIN
        </label>
        <div className="relative mt-6">
        <input
          id="own-pin"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
          inputMode="numeric"
          type={shown ? "text" : "password"}
          autoComplete="new-password"
          placeholder="4 digits"
          className="num h-14 w-full rounded-control border border-white/25 bg-white/10 px-20 text-center text-[24px] tracking-[0.5em] text-white placeholder:text-[16px] placeholder:tracking-normal placeholder:text-white/60 focus:border-teal-mint focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setShown((v) => !v)}
          aria-pressed={shown}
          aria-controls="own-pin"
          className="tap absolute right-1 top-1/2 inline-flex min-h-[44px] min-w-[56px] -translate-y-1/2 items-center justify-center rounded-control px-3 text-sm font-semibold text-teal-mint-bright"
        >
          {shown ? "Hide" : "Show"}
        </button>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm font-semibold text-gold">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || pin.length !== 4}
          className="tap mt-5 w-full rounded-control bg-teal py-3.5 font-semibold disabled:opacity-50"
        >
          {busy ? "Opening your till..." : "Save my PIN and open the till"}
        </button>
        <p className="mt-4 text-xs text-white/60">It is not your account password, and it opens nothing on the dashboard.</p>
      </form>
    </div>
  );
}
