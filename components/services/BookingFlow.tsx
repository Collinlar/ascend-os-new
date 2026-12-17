"use client";

import { discoverRef, takeDiscoverRef } from "@/lib/discover/ref";
import { useEffect, useMemo, useState } from "react";
import { formatGHS } from "@/lib/money";
import { newClientRef } from "@/lib/ids";
import { TILE_TINTS } from "@/lib/brand/tints";

import { ACCENTS, type Look } from "@/lib/shop/look";
import ServiceStorefront, { paymentLabel, ShareService } from "./ServiceStorefront";

export interface BookableService {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  durationMinutes: number;
  depositAmount: number | null;
  category: string | null;
  photo: string | null;
  /** How it is booked (round 4, S3). */
  model?: "fixed_slot" | "class_session" | "quote_first";
  /** Also at the customer's home, for a flat travel fee (decision 2). */
  home?: { travelFee: number; areas: string } | null;
  /** Upcoming classes, for a class service (decision 3). */
  sessions?: ClassOption[];
  /** "From" for a starting price (Services spec v1.0, 5.3). Never GHS 0
   *  for a quotation, and Free says so. */
  priceFrom?: boolean;
  providerIds?: string[];
  terms?: string[];
  fullPayment?: boolean;
}

export interface ClassOption {
  id: string;
  startsAt: string;
  endsAt: string;
  seatsLeft: number;
  place: string | null;
  teacher: string | null;
}

export interface Provider {
  membershipId: string;
  name: string;
}

export interface BookingPlace {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
}

interface Slot {
  start: string;
  end: string;
  membershipIds: string[];
}

type Step = "services" | "service" | "time" | "details" | "done";

const ACCRA = "Africa/Accra";

function tintFor(seed: string) {
  let n = 0;
  for (let i = 0; i < seed.length; i += 1) n = (n + seed.charCodeAt(i)) % 997;
  return TILE_TINTS[n % TILE_TINTS.length];
}

function initials(name: string, max = 2) {
  const letters = name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, max)
    .map((w) => w[0].toUpperCase())
    .join("");
  return letters || name.slice(0, 1).toUpperCase();
}

function duration(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} hour${hours === 1 ? "" : "s"}` : `${hours} hr ${rest} min`;
}

function clock(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", { timeZone: ACCRA, hour: "2-digit", minute: "2-digit" });
}

function longDay(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { timeZone: ACCRA, weekday: "long", day: "numeric", month: "long" });
}

function accraHour(iso: string) {
  return Number(new Date(iso).toLocaleTimeString("en-GB", { timeZone: ACCRA, hour: "2-digit", hour12: false }));
}

/** "today 15:30", "tomorrow 09:00", "Thu 4 Dec, 10:00". */
export function whenShort(iso: string) {
  const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: ACCRA });
  const t = new Date(iso);
  const today = day(new Date());
  const tomorrow = day(new Date(Date.now() + 864e5));
  if (day(t) === today) return `today ${clock(iso)}`;
  if (day(t) === tomorrow) return `tomorrow ${clock(iso)}`;
  return `${t.toLocaleDateString("en-GB", { timeZone: ACCRA, weekday: "short", day: "numeric", month: "short" })}, ${clock(iso)}`;
}

function calendarFile(title: string, start: string, end: string, where: string, details: string) {
  const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (s: string) => s.replace(/([,;\\])/g, "\\$1").replace(/\n/g, "\\n");
  const body = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//AscendSME//Bookings//EN",
    "BEGIN:VEVENT",
    `UID:${stamp(start)}-${Math.random().toString(36).slice(2)}@ascendsme`,
    `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(title)}`,
    `LOCATION:${esc(where)}`,
    `DESCRIPTION:${esc(details)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(body)}`;
}

export default function BookingFlow({
  slug,
  businessName,
  verified,
  about,
  contact,
  look,
  shop,
  places,
  services,
  providers: team,
  windowHours = null,
  initialServiceId = null,
}: {
  /** Free changes until this many hours before (round 4, S2). */
  windowHours?: number | null;
  /** "Book your next visit" opens on the service (round 4, S2). */
  initialServiceId?: string | null;
  slug: string;
  businessName: string;
  verified: boolean;
  about: string;
  contact?: string;
  look: Look;
  shop: boolean;
  places: BookingPlace[];
  services: BookableService[];
  providers: Provider[];
}) {
  const initial = initialServiceId ? services.find((s) => s.id === initialServiceId) ?? null : null;
  const [step, setStep] = useState<Step>(initial ? "service" : "services");
  const service = initial;
  const terms = service?.terms;
  useEffect(() => {
    const ref = takeDiscoverRef(slug);
    if (ref) void fetch("/api/discover/attribute", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref, slug }), keepalive: true,
    }).catch(() => {});
  }, [slug]);
  const providers = team.filter(p => !service?.providerIds?.length || service.providerIds.includes(p.membershipId));
  const [wishing, setWishing] = useState(false);
  // Round 4, S3: at the customer's home, a class and its seats.
  const [atHome, setAtHome] = useState(false);
  const [address, setAddress] = useState("");
  const [session, setSession] = useState<ClassOption | null>(null);
  const [seats, setSeats] = useState(1);
  const [place, setPlace] = useState<BookingPlace | null>(places[0] ?? null);
  // null means anybody: the first person free at that time.
  const [provider, setProvider] = useState<Provider | null>(null);
  const [date, setDate] = useState<string>("");
  const [slot, setSlot] = useState<Slot | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [offers, setOffers] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{ id: string; start: string; end: string; reference: string; manage: string | null; requested?: boolean; deposit: number; price?: number | null; holdUntil?: string } | null>(null);
  const [clientRef] = useState(() => newClientRef("book"));

  // Two weeks is as far as most people plan a visit.
  const days = useMemo(() => {
    const out: Array<{ iso: string; dow: string; day: string; month: string }> = [];
    for (let i = 0; i < 14; i += 1) {
      const d = new Date(Date.now() + i * 864e5);
      out.push({
        iso: d.toLocaleDateString("en-CA", { timeZone: ACCRA }),
        dow: d.toLocaleDateString("en-GB", { timeZone: ACCRA, weekday: "short" }),
        day: d.toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric" }),
        month: d.toLocaleDateString("en-GB", { timeZone: ACCRA, month: "long", year: "numeric" }),
      });
    }
    return out;
  }, []);
  const monthLabel = (days.find((d) => d.iso === date) ?? days[0]).month;

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [step]);

  const locationId = atHome ? "" : place?.id ?? "";
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (step !== "time" || !service || service.model === "class_session" || !date) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ itemId: service.id, membershipId: provider?.membershipId ?? "any", date, locationId });
    setLoadingSlots(true);
    setSlots([]);
    setSlot(null);
    setError(null);
    fetch(`/api/services/slots?${params}`, { signal: controller.signal, cache: "no-store" })
      .then(async res => {
        const data = await res.json();
        if (!res.ok || !Array.isArray(data.slots)) throw new Error();
        if (!controller.signal.aborted) setSlots(data.slots);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("We could not load the times just now.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingSlots(false);
      });
    return () => controller.abort();
  }, [step, service, date, provider, locationId, retry]);

  const morning = slots.filter((s) => accraHour(s.start) < 12);
  const afternoon = slots.filter((s) => accraHour(s.start) >= 12);
  const who = provider?.name ?? (slot ? providers.find((p) => slot.membershipIds[0] === p.membershipId)?.name : null) ?? "First one free";
  const isClass = service?.model === "class_session";
  const home = atHome && service?.home ? service.home : null;
  const whereL = home ? "At your home" : isClass ? session?.place ?? "" : place ? [place.name, place.city].filter(Boolean).join(", ") : "";
  const teacherOrWho = isClass ? session?.teacher ?? "The teacher" : who;

  async function book() {
    if (!service || !slot) return;
    setPlacing(true);
    setError(null);
    try {
      const res = await fetch("/api/services/book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          clientRef,
          itemId: service.id,
          // Anybody resolves to the first person the slot says is free.
          membershipId: isClass ? undefined : provider?.membershipId ?? slot.membershipIds[0],
          locationId: isClass || home ? undefined : place?.id ?? undefined,
          scheduledStart: slot.start,
          ...(isClass && session ? { kind: "class", classSessionId: session.id, seats } : {}),
          ...(home ? { kind: "home", serviceAddress: address.trim() } : {}),
          customerName: name,
          customerPhone: phone,
          note: note.trim() || undefined,
          marketingOptIn: offers,
          // A Discover click that brought them, for the promotion (round 3, P1).
          discoverRef: discoverRef(slug),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "We could not book that time. Pick another.");
        return;
      }
      setConfirmed({
        id: data.bookingId,
        start: data.scheduledStart ?? slot.start,
        end: data.scheduledEnd ?? slot.end,
        price: data.price,
        deposit: data.depositRequired,
        holdUntil: data.holdUntil,
        reference: data.reference ?? `BK-${String(data.bookingId).replace(/-/g, "").slice(0, 6).toUpperCase()}`,
        manage: typeof data.managePath === "string" ? data.managePath : null,
        requested: data.status === "requested",
      });
      setStep("done");
    } catch {
      setError("We could not reach the network just now. Tap again in a moment.");
    } finally {
      setPlacing(false);
    }
  }

  const deposit = confirmed ? confirmed.deposit : isClass ? null : service?.depositAmount ?? null;
  // A class is priced per seat; a home visit carries the travel fee.
  const total = confirmed?.price !== undefined ? confirmed.price : service && service.price !== null ? service.price * (isClass ? seats : 1) + (home ? home.travelFee : 0) : null;
  const later = total !== null ? Math.max(0, total - (deposit ?? 0)) : null;

  // ---------------------------------------------------------------- done --
  if (step === "done" && confirmed && service) {
    const address = home ? "" : isClass ? session?.place ?? "" : place ? [place.address, place.name, place.city].filter(Boolean).join(", ") : "";
    return (
      <div className="mx-auto flex max-w-md flex-col gap-3.5 px-5 pb-16 pt-6 lg:max-w-lg">
        <div className="flex flex-col items-center gap-2.5 text-center">
          <span className="flex h-[76px] w-[76px] items-center justify-center rounded-full bg-teal-700 text-white">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M3 4h18v18H3zM16 2v4M8 2v4M3 10h18" />
            </svg>
          </span>
          <h1 className="font-heading text-[23px] font-extrabold text-ink-heading">
            {confirmed.requested ? "Request sent" : confirmed.holdUntil && deposit ? "Time held for payment" : isClass ? `You have ${seats} seat${seats === 1 ? "" : "s"}` : "You are booked"}
          </h1>
          <p className="text-[14px] leading-relaxed text-neutral-600">
            {longDay(confirmed.start)}, {clock(confirmed.start)} – {clock(confirmed.end)} GMT
            <br />
            {teacherOrWho}
            {whereL ? ` · ${whereL}` : ""}
          </p>
          {confirmed.requested && (
            <p className="text-[13.5px] text-neutral-700">{businessName} checks your address and confirms the time on WhatsApp.</p>
          )}
        </div>

        <div className="rounded-[16px] border border-neutral-200 bg-white">
          <Line k="Booking" v={`${confirmed.reference} · ${service.name}`} />
          {confirmed.holdUntil && !!deposit && <Line k="Hold expires" v={whenShort(confirmed.holdUntil)} />}
          {home && <Line k="Travel to you" v={formatGHS(home.travelFee)} />}
          {total !== null && (
            <>
              {deposit ? <Line k={service.fullPayment ? "Upfront payment" : "Deposit required"} v={formatGHS(deposit)} /> : null}
              <Line k={service.priceFrom ? (deposit ? "Rest after your visit, from" : "To pay on the day, from") : deposit ? "Rest after your visit" : "To pay on the day"} v={formatGHS(later ?? total)} last />
            </>
          )}
        </div>

        <div className="flex flex-col gap-2 rounded-[16px] bg-neutral-50 px-4 py-3.5 text-[13px] text-ink">
          <strong>What happens next</strong>
          <span>{total === 0 ? "No payment required." : deposit ? `Arrange the ${formatGHS(deposit)} ${service.fullPayment ? "payment" : "deposit"} directly with ${businessName}. Nothing was taken here.` : "Pay on the day. Nothing was taken here."}</span>
          {contact && <span>Contact {businessName} · {contact}</span>}
          {confirmed.manage && windowHours !== null && (
            <span>
              Change or cancel for free until{" "}
              {new Date(new Date(confirmed.start).getTime() - windowHours * 3600e3).toLocaleString("en-GB", { timeZone: ACCRA, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
              .
            </span>
          )}
        </div>

        {!confirmed.requested && <div className="flex gap-2">
          <a
            href={calendarFile(`${service.name} at ${businessName}`, confirmed.start, confirmed.end, address, `Booking ${confirmed.reference} with ${who}.`)}
            download={`${confirmed.reference}.ics`}
            className="tap flex min-h-[46px] flex-1 items-center justify-center rounded-[14px] border-[1.5px] border-line-brand bg-white text-[14px] font-bold text-teal-800"
          >
            Add to calendar
          </a>
          {address && (
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="tap flex min-h-[46px] flex-1 items-center justify-center rounded-[14px] border-[1.5px] border-line-brand bg-white text-[14px] font-bold text-teal-800"
            >
              Directions
            </a>
          )}
        </div>}
        {confirmed.manage && (
          <a href={confirmed.manage} className="tap flex min-h-[48px] items-center justify-center rounded-[14px] bg-teal font-bold text-white">
            Manage booking
          </a>
        )}
        {!confirmed.manage && <p>Keep your reference and ask {businessName} for your private link.</p>}
        {confirmed.manage && <p className="text-center text-[12.5px] text-neutral-600">Save your private management link before leaving this page.</p>}
        <a href={`/b/${slug}`} className="py-3 text-center font-bold text-teal-800">Book something else</a>
      </div>
    );
  }

  if (!service || step === "services") {
    return <ServiceStorefront {...{ slug, businessName, verified, contact, look, shop, services, places, duration }} />;
  }

  // ------------------------------------------------------------- the rest --
  const stepIndex = { service: 1, time: 2, details: 3 }[step as "service" | "time" | "details"];
  const canGo =
    step === "service"
      ? !(isClass && !service?.sessions?.length)
      : step === "time"
        ? Boolean(slot)
        : name.trim().length >= 2 && phone.replace(/\D/g, "").length >= 9 && (!home || address.trim().length >= 6);
  const quoteFirst = service?.model === "quote_first";

  return (
    <div className="mx-auto max-w-md px-4 pb-32 lg:max-w-4xl">
      <div className="flex items-center gap-2.5 pb-2.5 pt-3">
        <button
          type="button"
          onClick={() => {
            setError(null);
            if (step === "service") window.location.assign(`/b/${slug}`);
            else if (step === "time") setStep("service");
            else setStep("time");
          }}
          aria-label="Go back"
          className="tap flex h-11 w-11 flex-none items-center justify-center rounded-full bg-neutral-100"
        >
          <svg width="9" height="15" viewBox="0 0 9 15" fill="none" aria-hidden>
            <polyline points="7.5,1 1,7.5 7.5,14" stroke="#374151" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <strong className="min-w-0 flex-1 truncate text-center text-[15.5px] text-ink">
          {step === "service" ? businessName : step === "time" ? "Choose a time" : "Your details"}
        </strong>
        <ShareService name={service.name} />
      </div>
      <p className="pb-3 text-center text-sm text-neutral-600">{quoteFirst ? "Request a quote" : `Step ${stepIndex} of 3 · ${["Choose", "Schedule · Ghana time (GMT)", "Confirm"][stepIndex-1]}`} · No account needed</p>
      {!quoteFirst && <div className="flex gap-1.5 pb-3" aria-label={`Step ${stepIndex} of 3`}>
        {[1, 2, 3].map((i) => (
          <span key={i} className={`h-1 flex-1 rounded-full ${i <= stepIndex ? "bg-teal-700" : "bg-neutral-200"}`} />
        ))}
      </div>}

      {error && <p role="alert" className="mb-3 rounded-[14px] bg-gold-light px-4 py-3 text-sm font-semibold text-gold-ink">{error}</p>}

      <div className={step === "service" ? "mx-auto max-w-xl" : "grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]"}>
        <div className="flex min-w-0 flex-col gap-3.5">
          {step === "service" && service && (
            <>
              {service.photo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={service.photo} alt="" className="max-h-80 w-full rounded-2xl object-cover" />
              )}
              <h1 className="font-heading text-[24px] font-extrabold text-ink-heading">{service.name}</h1>
              {about && <details className="text-sm"><summary className="cursor-pointer py-2 font-bold">About {businessName}</summary>{about}</details>}
              <p className="text-[13.5px] text-neutral-600">
                {quoteFirst ? "Request a quote" : duration(service.durationMinutes)}
                {service.price !== null && !(service.model === "quote_first" && service.price === 0) ? ` · ${service.price === 0 ? "Free" : `${service.priceFrom || service.model === "quote_first" ? "From " : ""}${formatGHS(service.price)}`}` : ""}
              </p>
              {service.description && <p className="text-[14px] leading-relaxed text-neutral-700">{service.description}</p>}

              {quoteFirst && <QuoteRequest slug={slug} businessName={businessName} service={service} />}

              {!quoteFirst && !isClass && (places.length > 0 || service.home) && (
                <>
                  <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-600">Where</span>
                  <div className="grid grid-cols-2 gap-2">
                    {places.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setPlace(p);
                          setAtHome(false);
                        }}
                        aria-pressed={!atHome && place?.id === p.id}
                        className={`tap flex min-h-[52px] flex-col justify-center rounded-[14px] border-[1.5px] px-3 py-2 text-left ${!atHome && place?.id === p.id ? "border-teal-700 bg-teal-50" : "border-neutral-200 bg-white"}`}
                      >
                        <span className="text-[13.5px] font-bold text-ink">{p.name}</span>
                        <span className="text-[12px] text-neutral-600">{[p.address, p.city].filter(Boolean).join(", ")}</span>
                      </button>
                    ))}
                    {service.home && (
                      <button
                        type="button"
                        onClick={() => setAtHome(true)}
                        aria-pressed={atHome}
                        className={`tap flex min-h-[52px] flex-col justify-center rounded-[14px] border-[1.5px] px-3 py-2 text-left ${atHome ? "border-teal-700 bg-teal-50" : "border-neutral-200 bg-white"}`}
                      >
                        <span className="text-[13.5px] font-bold text-ink">At my home</span>
                        <span className="text-[12px] text-neutral-600">+{formatGHS(service.home.travelFee)} · {service.home.areas}</span>
                      </button>
                    )}
                  </div>
                  {atHome && <p className="text-[12.5px] text-neutral-600">{businessName} checks your address and confirms the time before it is booked.</p>}
                </>
              )}

              {isClass && (
                <p className="rounded-[14px] bg-neutral-50 px-4 py-3 text-[13px] text-neutral-700">
                  {service.sessions?.length ? `A class. Pick a date and how many seats next.` : `No classes are scheduled right now. Message ${businessName} to ask when the next one is.`}
                </p>
              )}

              {service.price !== null && !quoteFirst && !isClass && (
                <div className="flex flex-col gap-1 rounded-[14px] border border-teal-200 bg-teal-50 px-4 py-3 text-[13px] text-teal-800">
                  <strong>{paymentLabel(service)}</strong>
                  {total !== 0 && <span>Pay {businessName} directly. No payment is taken here.</span>}
                  {deposit && later ? <span>Balance after deposit{service.priceFrom ? ", from" : ""} {formatGHS(later)}</span> : null}
                </div>
              )}
              {!quoteFirst && !!terms?.length && <details className="text-sm">
                <summary className="cursor-pointer py-3 font-bold">Booking and cancellation policy</summary>
                {terms.map(t => <p key={t} className="mb-2">{t}</p>)}
              </details>}

              {providers.length > 0 && !quoteFirst && !isClass && (
                <>
                  <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-600">Done by</span>
                  <div className="flex flex-wrap gap-3">
                    {providers.map((p) => (
                      <span key={p.membershipId} className="flex items-center gap-2">
                        <Avatar name={p.name} />
                        <span className="text-[13.5px] font-bold text-ink">{p.name}</span>
                      </span>
                    ))}
                  </div>
                </>
              )}
            </>
          )}

          {step === "time" && service && isClass && (
            <>
              <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-600">Pick a class</span>
              <div className="flex flex-col gap-2">
                {(service.sessions ?? []).map((c) => {
                  const on = session?.id === c.id;
                  const full = c.seatsLeft === 0;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={full}
                      onClick={() => {
                        setSession(c);
                        setSeats((n) => Math.min(Math.max(1, n), c.seatsLeft));
                        setSlot({ start: c.startsAt, end: c.endsAt, membershipIds: [] });
                      }}
                      aria-pressed={on}
                      className={`tap flex flex-col items-start gap-0.5 rounded-[14px] border-[1.5px] px-3.5 py-3 text-left disabled:opacity-50 ${on ? "border-teal-700 bg-teal-50" : "border-neutral-200 bg-white"}`}
                    >
                      <strong className="text-[14px] text-ink">{longDay(c.startsAt)}, {clock(c.startsAt)}</strong>
                      <span className="text-[12.5px] text-neutral-600">{[c.place, c.teacher ? `with ${c.teacher}` : null].filter(Boolean).join(" · ")}</span>
                      <span className={`text-[12.5px] font-bold ${full ? "text-danger-ink" : c.seatsLeft <= 3 ? "text-gold-ink" : "text-teal-800"}`}>
                        {full ? "Full" : `${c.seatsLeft} seat${c.seatsLeft === 1 ? "" : "s"} left`}
                      </span>
                    </button>
                  );
                })}
              </div>
              {session && (
                <div className="flex items-center justify-between gap-3 rounded-[14px] border border-neutral-200 px-3.5 py-2.5">
                  <span className="text-[13.5px] font-semibold text-ink">Seats</span>
                  <span className="flex items-center gap-2">
                    <button type="button" aria-label="One seat fewer" disabled={seats <= 1} onClick={() => setSeats(seats - 1)} className="tap flex h-11 w-11 items-center justify-center rounded-full border border-neutral-200 text-[18px] font-bold text-ink disabled:opacity-40">
                      -
                    </button>
                    <strong className="num w-6 text-center text-[16px] text-ink">{seats}</strong>
                    <button type="button" aria-label="One seat more" disabled={seats >= Math.min(20, session.seatsLeft)} onClick={() => setSeats(seats + 1)} className="tap flex h-11 w-11 items-center justify-center rounded-full border border-neutral-200 text-[18px] font-bold text-ink disabled:opacity-40">
                      +
                    </button>
                  </span>
                </div>
              )}
            </>
          )}

          {step === "time" && service && !isClass && (
            <>
              <div className="flex items-center gap-2.5 rounded-[14px] bg-neutral-50 px-3 py-2.5">
                <span aria-hidden style={{ backgroundColor: tintFor(service.id).bg }} className="h-10 w-10 flex-none rounded-[10px]" />
                <span className="flex min-w-0 flex-col">
                  <strong className="text-[13.5px] text-ink">{service.name}</strong>
                  <span className="text-[12.5px] text-neutral-600">
                    {duration(service.durationMinutes)}
                    {whereL ? ` · ${whereL}` : ""}
                  </span>
                </span>
              </div>

              {providers.length > 1 && (
                <>
                  <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-600">With</span>
                  <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
                    {[null, ...providers].map((p) => {
                      const on = (provider?.membershipId ?? null) === (p?.membershipId ?? null);
                      return (
                        <button
                          key={p?.membershipId ?? "any"}
                          type="button"
                          onClick={() => {
                            if (!on) { setProvider(p); setSlots([]); setSlot(null); }
                          }}
                          aria-pressed={on}
                          className={`tap flex min-w-[92px] flex-1 flex-col items-center gap-1 rounded-[14px] border-[1.5px] px-2 py-2.5 ${on ? "border-teal-700 bg-teal-50" : "border-neutral-200 bg-white"}`}
                        >
                          {p ? <Avatar name={p.name} /> : <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-neutral-100 text-[13px] font-extrabold text-neutral-700">Any</span>}
                          <span className="text-[12.5px] font-bold text-ink">{p ? p.name.split(" ")[0] : "Anyone"}</span>
                          <span className="text-[11px] text-neutral-600">{p ? "Pick their times" : "First one free"}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-600">{monthLabel}</span>
                <span className="text-[12px] text-neutral-600">Times in Accra</span>
              </div>
              <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {days.map((d) => {
                  const on = d.iso === date;
                  return (
                    <button
                      key={d.iso}
                      type="button"
                      onClick={() => { if (date !== d.iso) { setSlot(null); setSlots([]); setDate(d.iso); } }}
                      aria-pressed={on}
                      aria-label={`${d.dow} ${d.day}`}
                      className={`tap flex w-[52px] flex-none flex-col items-center gap-0.5 rounded-[14px] border-[1.5px] py-2 ${on ? "border-teal-700 bg-teal-700 text-white" : "border-neutral-200 bg-white text-ink"}`}
                    >
                      <span className="text-[11px] font-semibold">{d.dow}</span>
                      <strong className="num text-[16px]">{d.day}</strong>
                    </button>
                  );
                })}
              </div>

              {!date ? (
                <p className="text-[13.5px] text-neutral-600">Pick a day and we show what is free.</p>
              ) : loadingSlots ? (
                <p className="text-[13.5px] text-neutral-600">Checking the diary for that day.</p>
              ) : error ? (
                <button className="min-h-11 font-bold" onClick={() => setRetry(n => n + 1)}>Try again</button>
              ) : slots.length === 0 ? (
                <p className="rounded-[14px] border border-neutral-200 bg-neutral-50 px-4 py-4 text-[13.5px] text-neutral-700">Nothing free that day{provider ? ` with ${provider.name.split(" ")[0]}` : ""}. Try another day.</p>
              ) : (
                <>
                  {[
                    ["Morning", morning],
                    ["Afternoon", afternoon],
                  ].map(([label, list]) =>
                    (list as Slot[]).length === 0 ? null : (
                      <div key={label as string} className="flex flex-col gap-1.5">
                        <span className="text-[12.5px] text-neutral-600">{label as string}</span>
                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                          {(list as Slot[]).map((s) => {
                            const on = slot?.start === s.start;
                            return (
                              <button
                                key={s.start}
                                type="button"
                                onClick={() => setSlot(s)}
                                aria-pressed={on}
                                className={`tap num min-h-[44px] rounded-[12px] border-[1.5px] text-[14px] font-bold ${on ? "border-teal-700 bg-teal-700 text-white" : "border-neutral-200 bg-white text-ink"}`}
                              >
                                {clock(s.start)}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )
                  )}
                </>
              )}

              {/* "Nothing fits" (round 4, S2, decision 5). */}
              {!wishing ? (
                <button
                  type="button"
                  onClick={() => setWishing(true)}
                  className="tap flex min-h-[44px] items-center gap-2 rounded-[12px] border-[1.5px] border-dashed border-neutral-300 px-3 py-2.5 text-left text-[13px] font-semibold text-neutral-700"
                >
                  Nothing fits? Tell {businessName} when suits you
                </button>
              ) : (
                <WishForm slug={slug} businessName={businessName} serviceId={service.id} membershipId={provider?.membershipId ?? null} onClose={() => setWishing(false)} />
              )}
            </>
          )}

          {step === "details" && service && slot && (
            <>
              <Field id="bk-name" label="Name" value={name} onChange={setName} placeholder="Who should they ask for?" autoComplete="name" />
              <Field id="bk-phone" label="WhatsApp number for your booking" value={phone} onChange={setPhone} placeholder="024 000 0000" autoComplete="tel" inputMode="tel" />
              {home && (
                <label htmlFor="bk-address" className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-semibold text-neutral-700">Home address, GhanaPost GPS or landmark</span>
                  <textarea
                    id="bk-address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value.slice(0, 300))}
                    rows={2}
                    placeholder="Like GA-123-4567, or near the Shell at Dzorwulu"
                    className="rounded-[14px] border-[1.5px] border-neutral-200 bg-white px-4 py-3 text-[16px] text-ink outline-none placeholder:text-neutral-500 focus:border-teal"
                  />
                  <span className="text-[12.5px] text-neutral-600">{home.areas}. Travel {formatGHS(home.travelFee)} is added.</span>
                </label>
              )}
              <label htmlFor="bk-note" className="flex flex-col gap-1.5">
                <span className="text-[13px] font-semibold text-neutral-700">Anything we should know? (optional)</span>
                <textarea
                  id="bk-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value.slice(0, 300))}
                  rows={2}
                  placeholder="Any preferences or questions?"
                  className="rounded-[14px] border-[1.5px] border-neutral-200 bg-white px-4 py-3 text-[16px] text-ink outline-none placeholder:text-neutral-500 focus:border-teal"
                />
              </label>
              <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-[14px] border border-neutral-200 bg-white px-3.5 py-3">
                <input type="checkbox" checked={offers} onChange={(e) => setOffers(e.target.checked)} className="mt-0.5 h-5 w-5 flex-none accent-teal-700" />
                <span className="text-[13px] leading-snug text-neutral-700">Send me offers from {businessName} on WhatsApp. You can stop anytime.</span>
              </label>
            </>
          )}
        </div>

        {/* What is being booked, kept in view: under the questions on a
            phone, beside them on a laptop. */}
        {service && step !== "service" && (
          <aside className="flex flex-col gap-2 rounded-[16px] border border-neutral-200 bg-white px-4 py-3.5 lg:sticky lg:top-4">
            <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-600">Your booking</span>
            <Line k="Service" v={service.name} bare />
            <Line k="Payment" v={paymentLabel(service)} bare />
            <Line k="When" v={slot ? `${longDay(slot.start)}, ${clock(slot.start)}` : "Pick a time"} bare />
            <Line k={isClass ? "Teacher" : "With"} v={teacherOrWho} bare />
            {whereL && <Line k="Where" v={whereL} bare />}
            {isClass && session && <Line k="Seats" v={String(seats)} bare />}
            {home && <Line k="Travel to you" v={formatGHS(home.travelFee)} bare />}
            {total !== null && <Line k={service.priceFrom ? "Starting price" : isClass || home ? "Total" : "Price"} v={formatGHS(total)} bare />}
            {step === "details" && terms && terms.length > 0 && (
              <span className="mt-1 flex flex-col gap-1 border-t border-neutral-100 pt-2.5 text-[12.5px] leading-snug text-neutral-700">
                <span className="font-semibold text-ink">The terms you book under</span>
                {terms.map((t) => (
                  <span key={t}>{t}</span>
                ))}
              </span>
            )}
          </aside>
        )}
      </div>

      {!quoteFirst && <div className="fixed inset-x-0 bottom-0 z-20 border-t border-neutral-100 bg-white px-4 pb-6 pt-3">
        <div className="mx-auto max-w-md lg:max-w-4xl">
          <button
            type="button"
            style={{ background: ACCENTS[look.accent].hex }}
            disabled={placing || !canGo}
            onClick={() => {
              setError(null);
              if (step === "service") setStep("time");
              else if (step === "time") setStep("details");
              else book();
            }}
            className="tap flex h-[50px] w-full items-center justify-center rounded-[14px] bg-teal font-heading text-[15px] font-extrabold text-white disabled:opacity-40 lg:ml-auto lg:w-[320px]"
          >
            {step === "service"
              ? isClass
                ? "Choose a class"
                : "Choose a time"
              : step === "time"
                ? slot
                  ? `Continue · ${whenShort(slot.start)}`
                  : isClass
                    ? "Pick a class to continue"
                    : "Pick a time to continue"
                : placing
                  ? "Booking your time"
                  : home
                    ? "Send my request"
                    : isClass
                      ? `Book ${seats} seat${seats === 1 ? "" : "s"}`
                      : "Book this time"}
          </button>
        </div>
      </div>}
    </div>
  );
}

function Avatar({ name }: { name: string }) {
  const tint = tintFor(name);
  return (
    <span aria-hidden style={{ backgroundColor: tint.bg, color: tint.ink }} className="flex h-10 w-10 flex-none items-center justify-center rounded-full text-[13px] font-extrabold">
      {initials(name)}
    </span>
  );
}

function Line({ k, v, last, bare }: { k: string; v: string; last?: boolean; bare?: boolean }) {
  return (
    <span className={`flex items-baseline justify-between gap-3 text-[13px] ${bare ? "" : `px-3.5 py-2.5 ${last ? "" : "border-b border-neutral-100"}`}`}>
      <span className="text-neutral-600">{k}</span>
      <strong className="text-right text-ink">{v}</strong>
    </span>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  placeholder,
  autoComplete,
  inputMode,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  autoComplete?: string;
  inputMode?: "tel" | "text";
}) {
  return (
    <label htmlFor={id} className="flex flex-col gap-1.5">
      <span className="text-[13px] font-semibold text-neutral-700">{label}</span>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        inputMode={inputMode}
        className="h-12 rounded-[14px] border-[1.5px] border-neutral-200 bg-white px-4 text-[16px] font-semibold text-ink outline-none placeholder:font-medium placeholder:text-neutral-500 focus:border-teal"
      />
    </label>
  );
}

const WEEK: Array<[number, string]> = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
  [0, "Sun"],
];

function WishForm({ slug, businessName, serviceId, membershipId, onClose }: { slug: string; businessName: string; serviceId: string; membershipId: string | null; onClose: () => void }) {
  const [days, setDays] = useState<number[]>([]);
  const [part, setPart] = useState<"morning" | "afternoon" | "any">("any");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  if (sent) {
    return (
      <p role="status" className="rounded-[14px] bg-success-tint px-4 py-3 text-[13.5px] font-semibold text-success-ink">
        Sent. {businessName} messages you on WhatsApp when a time like that opens up.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2.5 rounded-[16px] border border-neutral-200 px-4 py-3.5">
      <strong className="text-[14px] text-ink">When would suit you?</strong>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days">
        {WEEK.map(([d, l]) => (
          <button
            key={d}
            type="button"
            aria-pressed={days.includes(d)}
            onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}
            className={`tap min-h-[40px] min-w-[48px] rounded-full border-[1.5px] px-3 text-[13px] font-semibold ${days.includes(d) ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 text-neutral-700"}`}
          >
            {l}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Part of the day">
        {(
          [
            ["morning", "Mornings"],
            ["afternoon", "Afternoons"],
            ["any", "Any time"],
          ] as Array<["morning" | "afternoon" | "any", string]>
        ).map(([k, l]) => (
          <button
            key={k}
            type="button"
            aria-pressed={part === k}
            onClick={() => setPart(k)}
            className={`tap min-h-[40px] rounded-full border-[1.5px] px-3 text-[13px] font-semibold ${part === k ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 text-neutral-700"}`}
          >
            {l}
          </button>
        ))}
      </div>
      <Field id="wish-name" label="Name" value={name} onChange={setName} placeholder="Who should they ask for?" autoComplete="name" />
      <Field id="wish-phone" label="WhatsApp number" value={phone} onChange={setPhone} placeholder="024 000 0000" autoComplete="tel" inputMode="tel" />
      {error && <p role="alert" className="text-[13px] text-danger-ink">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || days.length === 0 || name.trim().length < 2 || phone.replace(/\D/g, "").length < 9}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const res = await fetch("/api/services/wish", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ slug, itemId: serviceId, membershipId, days, part, name, phone }),
              });
              const data = await res.json().catch(() => ({}));
              if (!res.ok) return setError(data.error ?? "That did not go through. Tap again.");
              setSent(true);
            } catch {
              setError("We could not reach the business just now. Tap again.");
            } finally {
              setBusy(false);
            }
          }}
          className="tap flex min-h-[44px] items-center rounded-[12px] bg-teal px-4 text-[14px] font-bold text-white disabled:opacity-40"
        >
          {busy ? "Sending" : `Tell ${businessName}`}
        </button>
        <button type="button" onClick={onClose} className="tap min-h-[44px] px-2 text-[14px] font-semibold text-neutral-700">
          Not now
        </button>
      </div>
    </div>
  );
}

const OCCASIONS = ["Wedding", "Engagement", "Photo shoot", "Corporate", "Birthday", "Other"];

// Quote first (round 4, S3, decision 4): tell the business about the day,
// with up to three inspiration photos. Nothing is paid until the customer
// accepts the quotation on their booking link.
function QuoteRequest({ slug, businessName, service }: { slug: string; businessName: string; service: BookableService }) {
  const [occasion, setOccasion] = useState("");
  const [date, setDate] = useState("");
  const [people, setPeople] = useState("");
  const [where, setWhere] = useState("");
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ link: string | null; reference: string } | null>(null);
  const [clientRef] = useState(() => newClientRef("quote"));
  const today = new Date().toLocaleDateString("en-CA", { timeZone: ACCRA });

  async function addPhotos(files: FileList | null) {
    if (!files) return;
    const made: string[] = [];
    for (const file of Array.from(files).slice(0, 3 - photos.length)) {
      if (!/^image\//.test(file.type)) continue;
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        await new Promise<void>((res, rej) => {
          img.onload = () => res();
          img.onerror = () => rej();
          img.src = url;
        });
        const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        const ctx = c.getContext("2d")!;
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        made.push(c.toDataURL("image/jpeg", 0.8));
      } catch {
        setError("One photo could not be read. Try another.");
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    setPhotos((prev) => [...prev, ...made].slice(0, 3));
  }

  if (sent) {
    return (
      <div className="flex flex-col gap-3 rounded-[16px] bg-success-tint px-4 py-4">
        <strong className="font-heading text-[18px] text-success-ink">Request sent</strong>
        <p className="text-[13.5px] text-ink">{businessName} sends your quotation on WhatsApp. Nothing is paid until you accept it.</p>
        <span>{sent.reference}</span>
        {sent.link ? <a href={sent.link} className="tap flex min-h-[46px] items-center justify-center rounded-[14px] bg-teal font-bold text-white">
          See my request
        </a> : <p>Keep this reference and ask {businessName} for your private link.</p>}
      </div>
    );
  }
  const ok = (date ? date >= today : Boolean(note.trim())) && name.trim().length >= 2 && phone.replace(/\D/g, "").length >= 9;
  return (
    <div className="flex flex-col gap-3.5">
      <p className="text-[13.5px] leading-relaxed text-neutral-700">Describe the project or choose an event date. {businessName} replies with a quotation. No payment until you accept it.</p>
      <span className="text-[13px] font-semibold text-neutral-700">Occasion (optional)</span>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Occasion">
        {OCCASIONS.map((o) => (
          <button key={o} type="button" aria-pressed={occasion === o} onClick={() => setOccasion(occasion === o ? "" : o)} className={`tap min-h-[40px] rounded-full border-[1.5px] px-3 text-[13px] font-semibold ${occasion === o ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 text-neutral-700"}`}>
            {o}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-neutral-700">Preferred date (optional)</span>
          <input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className="h-12 rounded-[14px] border-[1.5px] border-neutral-200 bg-white px-3 text-[16px] text-ink focus:border-teal focus:outline-none" />
        </label>
        <Field id="q-people" label="How many people" value={people} onChange={setPeople} placeholder="Optional" />
      </div>
      <Field id="q-where" label="Where (optional)" value={where} onChange={setWhere} placeholder="Location or online" />
      <label htmlFor="q-note" className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold text-neutral-700">What do you need?</span>
        <textarea id="q-note" value={note} onChange={(e) => setNote(e.target.value.slice(0, 500))} rows={3} placeholder="Describe what you need, quantities and timing" className="rounded-[14px] border-[1.5px] border-neutral-200 bg-white px-4 py-3 text-[16px] text-ink outline-none placeholder:text-neutral-500 focus:border-teal" />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        {photos.map((p, i) => (
          <span key={i} className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p} alt={`Inspiration photo ${i + 1}`} width={64} height={64} className="h-16 w-16 rounded-[12px] object-cover" />
            <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos(photos.filter((_, j) => j !== i))} className="tap absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-white text-[14px] font-bold text-ink shadow-card">
              x
            </button>
          </span>
        ))}
        {photos.length < 3 && (
          <label className="tap inline-flex min-h-[44px] cursor-pointer items-center rounded-[12px] border-[1.5px] border-dashed border-neutral-300 px-3.5 text-[13px] font-semibold text-neutral-700">
            Add inspiration photos
            <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => addPhotos(e.target.files)} />
          </label>
        )}
      </div>
      <Field id="q-name" label="Name" value={name} onChange={setName} placeholder="Who should they ask for?" autoComplete="name" />
      <Field id="q-phone" label="WhatsApp number for the quotation" value={phone} onChange={setPhone} placeholder="024 000 0000" autoComplete="tel" inputMode="tel" />
      {error && <p role="alert" className="rounded-[14px] bg-gold-light px-4 py-3 text-[13.5px] font-semibold text-gold-ink">{error}</p>}
      <button
        type="button"
        disabled={busy || !ok}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const res = await fetch("/api/services/book", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                slug,
                clientRef,
                kind: "quote",
                itemId: service.id,
                customerName: name,
                customerPhone: phone,
                detail: { occasion, date, people, where, note },
                photos: photos.map((p) => p.split(",")[1]),
              }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) return setError(data.error ?? "That did not go through. Tap again.");
            setSent({ link: data.managePath ?? null, reference: data.reference });
          } catch {
            setError("We could not reach the business just now. Tap again in a moment.");
          } finally {
            setBusy(false);
          }
        }}
        className="tap flex h-[50px] items-center justify-center rounded-[14px] bg-teal font-heading text-[15px] font-extrabold text-white disabled:opacity-40"
      >
        {busy ? "Sending your request" : "Ask for a quotation"}
      </button>
    </div>
  );
}
