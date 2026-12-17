"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { callApi } from "@/lib/http";
import { primaryAction, secondaryAction } from "@/components/shell/Page";
import ThisPhoneTill from "@/components/pos/ThisPhoneTill";
import { rememberMadeCode } from "@/lib/pos/made-codes";
import type { DeploymentMode } from "@/lib/devices/states";

// Connect a selling device (Devices spec v1.0, 8). The merchant picks the
// selling experience, the place, and a name; Ascend makes a short-lived,
// single-use code that the device types in. Picking Counter or Smart orders
// nothing: the software is free on equipment the business already has
// (spec 8.1, DV13). Equipment and help are separate, and only offered when
// asked for.

const CHOICES: Array<{ key: DeploymentMode; title: string; line: string; detail: string }> = [
  {
    key: "mobile",
    title: "Mobile POS",
    line: "Sell using a phone you already have.",
    detail: "Free. Add a small receipt printer later if customers ask for paper.",
  },
  {
    key: "smart",
    title: "Smart POS",
    line: "A dedicated selling terminal.",
    detail: "Use a compatible Android terminal you own, or one Ascend supplies. Keeps selling off your personal phone.",
  },
  {
    key: "counter",
    title: "Counter POS",
    line: "A selling station for a busy counter.",
    detail: "Runs on a computer or tablet you already own. Scanner and printer are optional. Buying hardware is never required.",
  },
];

export default function ConnectDevice({
  businessId,
  places,
}: {
  businessId: string;
  places: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<DeploymentMode | null>(null);
  const [placeId, setPlaceId] = useState<string | null>(places.length === 1 ? places[0].id : null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ code: string; label: string | null; place: string; minutes: number } | null>(null);
  const [copied, setCopied] = useState(false);

  const manyPlaces = places.length > 1;
  const place = places.find((p) => p.id === placeId) ?? null;

  async function makeCode() {
    if (!mode) return setError("Pick how this device will sell.");
    if (!place) return setError("Pick which place this till sells from.");
    setBusy(true);
    setError(null);
    const result = await callApi<{ code: string; label?: string; expiresInMinutes?: number }>("/api/devices/pairing-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ businessId, locationId: place.id, label: name.trim() || undefined, deploymentMode: mode }),
    });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    rememberMadeCode(result.data.code);
    setMade({ code: result.data.code, label: result.data.label ?? null, place: place.name, minutes: result.data.expiresInMinutes ?? 30 });
  }

  const tillUrl = typeof window === "undefined" ? "/pos" : `${window.location.origin}/pos${made ? `?code=${encodeURIComponent(made.code)}` : ""}`;

  if (places.length === 0) {
    return (
      <Shell>
        <p className="text-[14px] text-ink">Add a place to your business first, then connect its till.</p>
        <Link href="/settings" className={`${primaryAction} mt-3 self-start`}>Add a place</Link>
      </Shell>
    );
  }

  if (made) {
    return (
      <Shell>
        <p className="text-[13.5px] text-teal-dark">
          <span className="font-semibold">{made.label ?? "The new till"}</span>
          {manyPlaces ? <> will sell at <span className="font-semibold">{made.place}</span>, from its stock.</> : " is ready to connect."}
        </p>
        <ol className="mt-4 flex flex-col gap-4 text-[14px] text-ink">
          <li>
            <p className="font-semibold">1. On the new device, open this address</p>
            <p className="num mt-1.5 break-all rounded-panel bg-white px-3 py-2 text-[13.5px]">{tillUrl}</p>
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(tillUrl).then(() => setCopied(true), () => setCopied(false))}
              className={`${secondaryAction} mt-2`}
            >
              {copied ? "Link copied" : "Copy the link"}
            </button>
          </li>
          <li>
            <p className="font-semibold">2. Type this code on it</p>
            <p className="num mt-1 font-heading text-4xl font-extrabold tracking-widest text-teal-dark">{made.code}</p>
            <p className="mt-1 text-[13px] text-neutral-700">
              It works once, for {made.minutes} minutes, and only for your business. We will not show it again.
            </p>
          </li>
          <li>
            <p className="font-semibold">3. Let it get ready</p>
            <p className="mt-1 text-[13px] text-neutral-700">
              The till pulls your products and prices, then asks for a cashier&apos;s PIN. Printers and scanners are set up on the till itself.
            </p>
          </li>
        </ol>
        <p className="mt-4 text-[12.5px] text-neutral-600">
          Opening that link on this device would make this one the new till instead.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              router.push("/devices");
              router.refresh();
            }}
            className={primaryAction}
          >
            The new till is connected
          </button>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <h2 className="font-heading text-lg font-bold text-ink-heading">Connect a selling device</h2>

      {/* The phone in the owner's hand can skip the code entirely. */}
      <div className="mt-3">
        <ThisPhoneTill />
      </div>

      <fieldset className="mt-4">
        <legend className="text-[13.5px] font-semibold text-ink">How will this device sell?</legend>
        <div role="radiogroup" className="mt-2 flex flex-col gap-2">
          {CHOICES.map((c) => {
            const on = mode === c.key;
            return (
              <button
                key={c.key}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setMode(c.key)}
                className={`tap flex min-h-[44px] items-start gap-3 rounded-[14px] border-[1.5px] px-4 py-3 text-left ${
                  on ? "border-teal-700 bg-white" : "border-transparent bg-white/70 hover:border-teal-brand"
                }`}
              >
                <span aria-hidden className={`mt-0.5 flex h-[18px] w-[18px] flex-none items-center justify-center rounded-full border-2 ${on ? "border-teal-700" : "border-neutral-300"}`}>
                  {on && <span className="h-2 w-2 rounded-full bg-teal-700" />}
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className="text-[14.5px] text-ink">
                    <strong>{c.title}</strong> <span className="text-neutral-700">{c.line}</span>
                  </span>
                  <span className="text-[12.5px] leading-snug text-neutral-600">{c.detail}</span>
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {manyPlaces && (
        <fieldset className="mt-4">
          <legend className="text-[13.5px] font-semibold text-ink">Which place will it sell from?</legend>
          <p className="text-[12.5px] text-neutral-600">It sells that place&apos;s stock, and its sales count there.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {places.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={placeId === p.id}
                onClick={() => setPlaceId(p.id)}
                className={`tap min-h-[44px] rounded-full px-4 text-[13.5px] font-bold ${
                  placeId === p.id ? "bg-teal-800 text-white" : "bg-white text-teal-800 ring-1 ring-line-brand"
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <label className="mt-4 flex max-w-sm flex-col gap-1 text-[13.5px] font-semibold text-ink">
        What will you call this till?
        <input
          value={name}
          onChange={(e) => setName(e.target.value.slice(0, 40))}
          placeholder="Front counter, or leave it and we number it"
          className="h-11 rounded-control border-[1.5px] border-line-brand bg-white px-3 text-[16px] font-normal text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none"
        />
      </label>

      {error && <p role="alert" className="mt-3 text-[13.5px] font-semibold text-danger-ink">{error}</p>}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={makeCode} disabled={busy} className={`${primaryAction} disabled:opacity-60`}>
          {busy ? "Making your pairing code..." : "Make my pairing code"}
        </button>
        <Link href="/devices" className={secondaryAction}>Not now</Link>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <section className="flex flex-col rounded-[18px] border border-teal-pale bg-teal-light px-5 py-5 sm:px-6">{children}</section>;
}
