"use client";

// Services at the till (0198), on Counter setup. Two choices, one tap each;
// until the owner picks, Ascend picks from the kind of business and says so.

import { useEffect, useState } from "react";
import { servicesShowByKind } from "@/lib/pos/till-services";
import { useRouter } from "next/navigation";

interface Props {
  businessId: string;
  /** The owner's choice; null while Ascend follows the kind of business. */
  choice: boolean | null;
  /** What the tills do now. */
  shows: boolean;
  /** "a shop", "a business that takes bookings", or null when not said. */
  kind: string | null;
  /** The raw kind (business.archetype), to show what handing back would do. */
  archetype?: string | null;
  services: number;
  canChange: boolean;
}

export default function TillServices({ businessId, choice: savedChoice, shows: savedShows, kind, archetype, services, canChange }: Props) {
  const router = useRouter();
  // What the screen shows follows the last save at once, not the next page load.
  const [choice, setChoice] = useState(savedChoice);
  const [shows, setShows] = useState(savedShows);
  useEffect(() => { setChoice(savedChoice); setShows(savedShows); }, [savedChoice, savedShows]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(show: boolean | null) {
    setBusy(show === null ? "auto" : show ? "on" : "off");
    setError(null);
    try {
      const r = await fetch("/api/devices/till-services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId, show }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setError(j.error ?? "That did not go through. Tap again.");
      else {
        setChoice(show);
        setShows(show === null ? servicesShowByKind(archetype) : show);
        router.refresh();
      }
    } catch {
      setError("We could not reach Ascend just now. Check your connection and tap again.");
    } finally {
      setBusy(null);
    }
  }

  const options: Array<{ value: boolean; title: string; detail: string }> = [
    { value: true, title: "Show services at the till", detail: "For haircuts, repairs, delivery fees and anything else you charge at the counter." },
    { value: false, title: "Keep services off the till", detail: "Your tills show products only. Services stay on your Shop, invoices and quotes." },
  ];

  return (
    <section aria-labelledby="till-services">
      <h2 id="till-services" className="text-2xl font-extrabold tracking-[-0.025em] text-ink">
        What your tills show
      </h2>
      <p className="mt-1 max-w-2xl text-sm font-medium text-slate-grey">
        {services === 0
          ? "You have no services with a price yet, so this changes nothing today."
          : services === 1
            ? `You have 1 service with a price. It is ${shows ? "on" : "off"} your tills now.`
            : `You have ${services} services with a price. They are ${shows ? "on" : "off"} your tills now.`}
      </p>

      <div role="radiogroup" aria-label="Services at the till" className="mt-4 grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-2">
        {options.map((o) => {
          const on = shows === o.value;
          return (
            <button
              key={String(o.value)}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={!canChange || busy !== null}
              onClick={() => (on && choice !== null ? undefined : save(o.value))}
              className={`tap flex min-h-[44px] flex-col items-start gap-1 rounded-[16px] border-[1.5px] px-4 py-3.5 text-left disabled:cursor-default ${
                on ? "border-teal-700 bg-teal-50" : "border-neutral-200 bg-white hover:border-teal-brand"
              }`}
            >
              <span className="flex items-center gap-2">
                <span aria-hidden className={`flex h-[18px] w-[18px] flex-none items-center justify-center rounded-full border-2 ${on ? "border-teal-700" : "border-neutral-300"}`}>
                  {on && <span className="h-2 w-2 rounded-full bg-teal-700" />}
                </span>
                <strong className="text-[14.5px] text-ink">{busy === (o.value ? "on" : "off") ? "Saving your choice" : o.title}</strong>
              </span>
              <span className="pl-[26px] text-[13px] leading-snug text-neutral-700">{o.detail}</span>
            </button>
          );
        })}
      </div>

      <p className="mt-3 max-w-3xl text-[13px] text-neutral-700">
        {choice === null
          ? `Ascend chose this because your business is set up as ${kind ?? "a business that has not said what it sells"}. Pick the other one any time.`
          : "You chose this. Each till shows the change the next time it syncs."}
      </p>
      {choice !== null && canChange && (
        <button type="button" onClick={() => save(null)} disabled={busy !== null} className="tap mt-1 inline-flex min-h-[44px] items-center text-[13px] font-bold text-teal-700 hover:text-teal-800">
          {busy === "auto" ? "Handing it back" : "Let Ascend choose from my kind of business"}
        </button>
      )}
      {!canChange && <p className="mt-2 text-[13px] text-neutral-600">The owner or a manager can change this.</p>}
      {error && <p role="alert" className="mt-3 max-w-3xl rounded-[12px] bg-danger-tint px-4 py-3 text-sm text-danger-ink">{error}</p>}
    </section>
  );
}
