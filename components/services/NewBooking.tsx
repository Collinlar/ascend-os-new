"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatGHS } from "@/lib/money";
import { priceText, type PriceMode } from "@/lib/services/states";

// New booking (Services spec v1.0, 6.2). Who it is for, what, when (or no
// time yet), the agreed price and deposit, and where it came from. The
// times offered come from the same availability the booking page uses, and
// the server checks the time again when it is saved.

export interface NewBookingService {
  id: string;
  name: string;
  price: number | null;
  priceMode: PriceMode;
  durationMinutes: number;
  quotation: boolean;
  home: boolean;
  paused: boolean;
}

const SOURCES: Array<[string, string]> = [
  ["whatsapp", "WhatsApp"],
  ["phone", "Phone call"],
  ["walk_in", "Walk-in"],
  ["referral", "Referral"],
  ["other", "Other"],
];

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" });
const longDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

export default function NewBooking({
  businessId,
  locationId,
  services,
  providers,
  initialDay,
  initialServiceId,
  seeMoney,
  canSearchCustomers,
  ownOnly = null,
}: {
  businessId: string;
  locationId: string | null;
  services: NewBookingService[];
  providers: Array<{ id: string; name: string }>;
  initialDay: string;
  initialServiceId: string | null;
  seeMoney: boolean;
  canSearchCustomers: boolean;
  /** Someone who handles only their own bookings: even a request is theirs. */
  ownOnly?: string | null;
}) {
  const router = useRouter();
  const clientRef = useRef(`mb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);

  // Who
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Array<{ id: string; name: string; hint: string }>>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  // What
  const [serviceId, setServiceId] = useState<string | null>(initialServiceId ?? (services.length === 1 ? services[0].id : null));
  const service = services.find((s) => s.id === serviceId) ?? null;
  // When
  const [withTime, setWithTime] = useState(true);
  const [providerId, setProviderId] = useState<string | null>(providers.length === 1 ? providers[0].id : null);
  const [day, setDay] = useState(initialDay);
  const [slots, setSlots] = useState<Array<{ start: string }> | null>(null);
  const [slotError, setSlotError] = useState<string | null>(null);
  const [start, setStart] = useState<string | null>(null);
  // Terms
  const [price, setPrice] = useState("");
  const [deposit, setDeposit] = useState("");
  const [source, setSource] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A quotation with no agreed price is a request until a price is agreed.
  useEffect(() => {
    if (!service) return;
    setPrice(service.price !== null && service.priceMode !== "quote" ? String(service.price) : "");
    if (service.quotation && service.price === null) setWithTime(false);
  }, [service]);

  useEffect(() => {
    setStart(null);
    if (!withTime || !service || !providerId || !day) {
      setSlots(null);
      return;
    }
    let live = true;
    setSlots(null);
    setSlotError(null);
    fetch(`/api/services/bookings?businessId=${businessId}&itemId=${service.id}&membershipId=${providerId}&date=${day}`)
      .then(async (r) => {
        const data = await r.json().catch(() => null);
        if (!live) return;
        if (!r.ok) setSlotError(data?.error ?? "We could not check that day just now. Pick it again in a moment.");
        else setSlots(data.slots);
      })
      .catch(() => live && setSlotError("We could not reach Ascend just now. Check your connection and pick the day again."));
    return () => {
      live = false;
    };
  }, [businessId, service, providerId, day, withTime]);

  // Search the customers already on record, by name or the last digits.
  useEffect(() => {
    if (!canSearchCustomers || query.trim().length < 2) {
      setFound([]);
      return;
    }
    const t = window.setTimeout(() => {
      fetch(`/api/customers/search?q=${encodeURIComponent(query.trim())}`)
        .then((r) => (r.ok ? r.json() : { customers: [] }))
        .then((d) => setFound(d.customers ?? []))
        .catch(() => setFound([]));
    }, 250);
    return () => window.clearTimeout(t);
  }, [query, canSearchCustomers]);

  const priceNum = price.trim() === "" ? null : Number(price);
  const depositNum = deposit.trim() === "" ? null : Number(deposit);
  const who = customer?.name ?? name.trim();
  const first = who.split(/\s+/)[0] || "them";

  const missing = useMemo(() => {
    const out: string[] = [];
    if (!customer && name.trim().length < 2 && phone.trim().length < 9) out.push("who it is for");
    if (!service) out.push("the service");
    if (withTime && !start) out.push("a time");
    if (!source) out.push("where it came from");
    return out;
  }, [customer, name, phone, service, withTime, start, source]);

  async function save() {
    if (missing.length) {
      setError(`Add ${missing.join(", ")} first.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/services/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          clientRef: clientRef.current,
          itemId: service!.id,
          customerId: customer?.id,
          customerName: customer ? undefined : name,
          customerPhone: customer ? undefined : phone,
          scheduledStart: withTime ? start : null,
          membershipId: withTime ? providerId : ownOnly,
          locationId,
          source,
          price: priceNum,
          deposit: depositNum,
          note,
          serviceAddress: address,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "That did not save. Tap again in a moment.");
        if (res.status === 409) setStart(null);
        return;
      }
      router.push(`/bookings/${data.bookingId}`);
      router.refresh();
    } catch {
      setError("We could not reach Ascend just now. Your details are still here. Tap again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  const chip = (on: boolean) =>
    `tap flex min-h-[44px] items-center whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[13.5px] font-semibold ${
      on ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
    }`;
  const input =
    "mt-1.5 min-h-[44px] w-full rounded-control border border-line-strong bg-surface px-4 text-base font-semibold text-ink outline-none placeholder:font-medium placeholder:text-slate-grey focus:border-teal sm:text-[14px]";

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-4">
        <Step n={1} title="Who is it for?">
          {customer ? (
            <span className="flex flex-wrap items-center gap-3">
              <strong className="text-[15px] text-ink">{customer.name}</strong>
              <button type="button" onClick={() => setCustomer(null)} className="tap inline-flex min-h-[44px] items-center text-[13px] font-bold text-teal-800 underline">
                Someone else
              </button>
            </span>
          ) : (
            <>
              {canSearchCustomers && (
                <label className="block">
                  <span className="text-xs font-bold text-ink-muted">Already a customer?</span>
                  <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Their name or the last digits of their number" className={input} />
                </label>
              )}
              {found.length > 0 && (
                <ul className="flex flex-col rounded-[14px] border border-neutral-200">
                  {found.map((c) => (
                    <li key={c.id} className="border-b border-neutral-100 last:border-b-0">
                      <button type="button" onClick={() => { setCustomer({ id: c.id, name: c.name }); setQuery(""); }} className="tap flex min-h-[48px] w-full items-center justify-between gap-3 px-3.5 text-left">
                        <strong className="truncate text-[14px] text-ink">{c.name}</strong>
                        <span className="text-[12.5px] text-neutral-600">{c.hint}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-xs font-bold text-ink-muted">{canSearchCustomers ? "Or a new customer's name" : "Their name"}</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Kwame Mensah" className={input} autoComplete="off" />
                </label>
                <label className="block">
                  <span className="text-xs font-bold text-ink-muted">Their WhatsApp number</span>
                  <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="024 123 4567" inputMode="tel" className={`${input} num`} autoComplete="off" />
                </label>
              </div>
              <p className="text-[12.5px] text-neutral-600">A number already on record joins this booking to that customer, so nobody is added twice.</p>
            </>
          )}
        </Step>

        <Step n={2} title="Which service?">
          <div className="flex flex-col gap-1.5">
            {services.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={serviceId === s.id}
                onClick={() => setServiceId(s.id)}
                className={`tap flex min-h-[52px] items-center justify-between gap-3 rounded-[14px] border-[1.5px] px-3.5 py-2 text-left ${serviceId === s.id ? "border-teal bg-teal-50" : "border-neutral-200 bg-white hover:border-teal-brand"}`}
              >
                <span className="flex min-w-0 flex-col">
                  <strong className="truncate text-[14px] text-ink">{s.name}</strong>
                  <span className="text-[12.5px] text-neutral-600">
                    {s.quotation ? "Quotation first" : `${s.durationMinutes} min`}
                    {s.paused ? ", paused on your page" : ""}
                  </span>
                </span>
                {seeMoney && <span className="num flex-none text-[13px] font-bold text-teal-800">{priceText(s.priceMode, s.price, formatGHS)}</span>}
              </button>
            ))}
          </div>
        </Step>

        <Step n={3} title="When?">
          <div className="flex flex-wrap gap-1.5">
            <button type="button" aria-pressed={withTime} onClick={() => setWithTime(true)} className={chip(withTime)}>
              Give it a time
            </button>
            <button type="button" aria-pressed={!withTime} onClick={() => setWithTime(false)} className={chip(!withTime)}>
              No time yet, save as a request
            </button>
          </div>
          {withTime ? (
            providers.length === 0 ? (
              <p className="text-[13.5px] text-neutral-700">Nobody has working hours yet, so there is no free time to give. Set hours in Availability, or save this as a request.</p>
            ) : (
              <>
                {providers.length > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    {providers.map((p) => (
                      <button key={p.id} type="button" aria-pressed={providerId === p.id} onClick={() => setProviderId(p.id)} className={chip(providerId === p.id)}>
                        {p.name}
                      </button>
                    ))}
                  </div>
                )}
                <label className="block max-w-[240px]">
                  <span className="text-xs font-bold text-ink-muted">Day</span>
                  <input type="date" value={day} min={initialDay} onChange={(e) => setDay(e.target.value)} className={input} />
                </label>
                {!service ? (
                  <p className="text-[13px] text-neutral-600">Pick the service to see free times.</p>
                ) : !providerId ? (
                  <p className="text-[13px] text-neutral-600">Pick who will do it to see their free times.</p>
                ) : slotError ? (
                  <p className="text-[13px] font-semibold text-danger-ink">{slotError}</p>
                ) : slots === null ? (
                  <p className="text-[13px] text-neutral-600">Checking free times on {longDay(day)}.</p>
                ) : slots.length === 0 ? (
                  <p className="text-[13px] text-neutral-700">No free time on {longDay(day)}. Try another day, or save this as a request.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Free times on ${longDay(day)}`}>
                    {slots.map((s) => (
                      <button key={s.start} type="button" aria-pressed={start === s.start} onClick={() => setStart(s.start)} className={`${chip(start === s.start)} num`}>
                        {clock(s.start)}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )
          ) : (
            <p className="text-[13px] text-neutral-600">It waits in Requests with no time held. Give it a time once you have agreed one.</p>
          )}
          {service?.home && (
            <label className="block">
              <span className="text-xs font-bold text-ink-muted">Their address, if it is at their place</span>
              <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="House number, area, or GhanaPost GPS" className={input} />
            </label>
          )}
        </Step>

        {seeMoney && (
          <Step n={4} title="Price and deposit">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-bold text-ink-muted">Agreed price, in GHS</span>
                <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder={service?.quotation ? "Not agreed yet" : "1,500"} inputMode="decimal" className={`${input} num`} />
              </label>
              <label className="block">
                <span className="text-xs font-bold text-ink-muted">Deposit asked for, in GHS</span>
                <input value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder="None" inputMode="decimal" className={`${input} num`} />
              </label>
            </div>
            <p className="text-[12.5px] text-neutral-600">Nothing is charged here. Record money when it comes in, on the booking.</p>
          </Step>
        )}

        <Step n={seeMoney ? 5 : 4} title="Where did it come from?">
          <div className="flex flex-wrap gap-1.5">
            {SOURCES.map(([k, label]) => (
              <button key={k} type="button" aria-pressed={source === k} onClick={() => setSource(k)} className={chip(source === k)}>
                {label}
              </button>
            ))}
          </div>
          <label className="block">
            <span className="text-xs font-bold text-ink-muted">Notes for whoever does it, if any</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={500} placeholder="What they told you" className={`${input} py-2.5`} />
          </label>
          <p className="text-[12.5px] text-neutral-600">Notes stay with your team. The customer never sees them.</p>
        </Step>
      </div>

      <aside className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-5 py-5 lg:sticky lg:top-4">
        <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-600">{withTime ? "Booking" : "Request"}</span>
        <strong className="font-sans text-[18px] text-ink-heading font-semibold">{who || "Customer not added"}</strong>
        <dl className="flex flex-col gap-1.5 text-[13.5px]">
          <Row k="Service" v={service?.name ?? "Not picked"} />
          <Row k="When" v={withTime ? (start ? `${longDay(day)}, ${clock(start)}` : "Not picked") : "No time yet"} />
          {withTime && providers.length > 1 && <Row k="With" v={providers.find((p) => p.id === providerId)?.name ?? "Not picked"} />}
          {seeMoney && <Row k="Agreed" v={priceNum !== null && !Number.isNaN(priceNum) ? formatGHS(priceNum) : "Not agreed"} />}
          {seeMoney && depositNum !== null && depositNum > 0 && <Row k="Deposit" v={formatGHS(depositNum)} />}
          <Row k="From" v={SOURCES.find(([k]) => k === source)?.[1] ?? "Not said"} />
        </dl>
        {error && <p className="rounded-[12px] bg-danger-tint px-3.5 py-2.5 text-[13px] font-semibold text-danger-ink" role="alert">{error}</p>}
        <button type="button" onClick={save} disabled={busy} className="tap inline-flex min-h-[48px] items-center justify-center rounded-control bg-teal px-4 text-[14px] font-bold text-white hover:bg-teal-hover disabled:opacity-60">
          {busy ? "Saving" : withTime ? `Book ${first} in` : "Save the request"}
        </button>
        <p className="text-[12.5px] leading-relaxed text-neutral-600">
          {withTime ? "The time is checked again as it saves, so it cannot clash with another booking." : "No time is held and nothing is owed until you agree one."} No message is sent to the customer.
        </p>
      </aside>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-5 py-4">
      <h2 className="flex items-baseline gap-2 font-sans text-[16px] font-semibold text-ink-heading">
        <span className="num text-[13px] text-teal-700">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <span className="flex justify-between gap-3">
      <dt className="text-neutral-600">{k}</dt>
      <dd className="truncate text-right font-semibold text-ink">{v}</dd>
    </span>
  );
}
