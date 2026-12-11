"use client";

// Asking Ascend for help with products (Products, Catalogue & Setup spec
// v1.0, section 10). The owner says what work they want (mapping,
// stocktaking, photos, training, moving from another system, tills and
// devices), for which place, where the products are now, roughly how many
// and how Ascend should work with them. It is a request for a quote
// (request_setup, 0159 and 0202): nothing is included until the quote says
// so, and nothing is charged until it is paid.

import { useState } from "react";
import { useRouter } from "next/navigation";

type Choice = { key: string; label: string };

const btn = "tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal-700 px-5 text-[14px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const field = "min-h-[44px] w-full rounded-[12px] border border-neutral-300 bg-white px-3 text-[16px] text-ink focus:border-teal-700 focus:outline-none";
const tile = (on: boolean) => `tap flex min-h-[44px] cursor-pointer items-start gap-3 rounded-[12px] border px-3 py-2.5 ${on ? "border-teal-700 bg-teal-50" : "border-neutral-200 bg-white"}`;

function Radios({ name, legend, options, value, onChange }: { name: string; legend: string; options: Choice[]; value: string; onChange: (v: string) => void }) {
  return (
    <fieldset>
      <legend className="text-[14px] font-bold text-ink">{legend}</legend>
      <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {options.map((o) => (
          <label key={o.key} className={`${tile(value === o.key)} items-center`}>
            <input type="radio" name={name} value={o.key} checked={value === o.key} onChange={() => onChange(o.key)} className="h-4 w-4 flex-none accent-teal-700" />
            <span className="text-[14px] text-ink">{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function HelpRequest({
  businessId,
  scopes,
  places,
  recordsNow,
  counts,
  ways,
  from,
}: {
  businessId: string;
  scopes: Array<{ key: string; label: string; detail: string }>;
  places: Array<{ id: string; name: string }>;
  recordsNow: Choice[];
  counts: Choice[];
  ways: Choice[];
  from?: string;
}) {
  const router = useRouter();
  const [scope, setScope] = useState<string[]>([]);
  const [place, setPlace] = useState(places.length === 1 ? places[0].id : "");
  const [records, setRecords] = useState("");
  const [system, setSystem] = useState("");
  const [count, setCount] = useState("");
  const [way, setWay] = useState("");
  const [city, setCity] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asksSystem = records === "excel" || records === "another_system";

  async function send() {
    if (!scope.length) return setError("Pick at least one thing you want Ascend to do.");
    if (places.length > 1 && !place) return setError("Pick the place this help is for.");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "ask_quote",
          businessId,
          sku: "setup_migration",
          // What the owner wants ready, in 0159's words; the work itself is helpScope.
          wants: ["move_records", ...(scope.includes("deployment") ? ["sell_in_person"] : [])],
          helpScope: scope,
          locationId: place,
          recordsNow: records,
          currentSystem: asksSystem ? system : "",
          productCount: count,
          deliveryWay: way,
          places: places.length || undefined,
          city: way === "remote" ? "" : city,
          note,
          from,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error ?? "That did not go through. Tap again.");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error && e.name !== "TimeoutError" ? e.message : "We could not reach Ascend just now. Check your connection and tap again.");
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <fieldset>
        <legend className="text-[14px] font-bold text-ink">What would you like Ascend to do?</legend>
        <p className="text-[12.5px] text-neutral-600">Pick all that apply. Your quote says which are included.</p>
        <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {scopes.map((s) => {
            const on = scope.includes(s.key);
            return (
              <label key={s.key} className={tile(on)}>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => setScope(on ? scope.filter((x) => x !== s.key) : [...scope, s.key])}
                  className="mt-0.5 h-4 w-4 flex-none accent-teal-700"
                />
                <span className="flex flex-col">
                  <span className="text-[14px] font-semibold text-ink">{s.label}</span>
                  <span className="text-[12.5px] text-neutral-600">{s.detail}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {places.length > 1 && (
        <label className="flex flex-col gap-1.5">
          <span className="text-[14px] font-bold text-ink">Which place is this for?</span>
          <select value={place} onChange={(e) => setPlace(e.target.value)} className={`${field} sm:max-w-[360px]`}>
            <option value="">Choose a place</option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}

      <Radios name="records" legend="Where are your products now?" options={recordsNow} value={records} onChange={setRecords} />
      {asksSystem && (
        <label className="flex flex-col gap-1.5">
          <span className="text-[14px] font-bold text-ink">{records === "excel" ? "What is the file or sheet?" : "Which app or till do you use now?"}</span>
          <input
            value={system}
            maxLength={80}
            onChange={(e) => setSystem(e.target.value)}
            placeholder={records === "excel" ? "For example, my stock list in Google Sheets" : "For example, the till my supplier installed"}
            className={`${field} sm:max-w-[420px]`}
          />
        </label>
      )}
      <Radios name="count" legend="Roughly how many products?" options={counts} value={count} onChange={setCount} />
      <Radios name="way" legend="How should Ascend work with you?" options={ways} value={way} onChange={setWay} />
      {way && way !== "remote" && (
        <label className="flex flex-col gap-1.5">
          <span className="text-[14px] font-bold text-ink">Which town or city are you in?</span>
          <input value={city} maxLength={60} onChange={(e) => setCity(e.target.value)} placeholder="For example, Kumasi" className={`${field} sm:max-w-[300px]`} />
        </label>
      )}
      <label className="flex flex-col gap-1.5">
        <span className="text-[14px] font-bold text-ink">Anything else Ascend should know?</span>
        <textarea
          value={note}
          maxLength={600}
          rows={3}
          onChange={(e) => setNote(e.target.value)}
          placeholder="For example, we close at 6pm, or half our stock is in the store room"
          className={`${field} py-2`}
        />
      </label>

      {error && <p role="alert" className="rounded-[12px] bg-danger-tint px-3.5 py-2.5 text-[13.5px] text-danger-ink">{error}</p>}
      <div className="flex flex-col gap-2">
        <button type="submit" disabled={busy} className={`${btn} self-start`}>
          {busy ? "Sending your request..." : "Ask Ascend for a quote"}
        </button>
        <p className="text-[12.5px] text-neutral-600">
          Asking is free. Ascend writes a quote saying what is included, what is not and how long it takes. Nothing is charged until you pay it, and nobody works in your business until you approve them.
        </p>
      </div>
    </form>
  );
}
