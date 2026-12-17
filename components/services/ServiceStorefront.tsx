"use client";

import { useState } from "react";
import { ACCENTS, type Look } from "@/lib/shop/look";
import { formatGHS } from "@/lib/money";
import type { BookableService, BookingPlace } from "./BookingFlow";

export function paymentLabel(s: BookableService) {
  if (s.model === "quote_first") return "Price agreed by quotation";
  if (s.depositAmount && s.model !== "class_session")
    return `${formatGHS(s.depositAmount)} ${s.fullPayment ? "upfront" : "deposit"}`;
  return s.price === 0 ? "Free" : s.price === null ? "Ask about pricing" : "Pay on the day";
}

export function ShareService({ name }: { name: string }) {
  const [label, setLabel] = useState("Share service");
  return <button type="button" className="min-h-11 text-sm font-bold underline" onClick={async () => {
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set("service", new URLSearchParams(location.search).get("service") ?? "");
    try {
      if (navigator.share) await navigator.share({ title: name, url: url.href });
      else {
        await navigator.clipboard.writeText(url.href);
        setLabel("Link copied");
      }
    } catch (e) {
      if (!(e instanceof Error && e.name === "AbortError")) window.prompt("Copy service link", url.href);
    }
  }}>{label}</button>;
}

export default function ServiceStorefront({ contact, slug, businessName, verified, look, shop, services, places, duration }: {
  contact?: string; slug: string; businessName: string; verified: boolean; look: Look; shop: boolean;
  services: BookableService[]; places: BookingPlace[]; duration: (minutes: number) => string;
}) {
  const [category, setCategory] = useState("");
  const categories = Array.from(new Set(services.flatMap(s => s.category ? [s.category] : [])));
  const { hex, tint } = ACCENTS[look.accent];
  const cities = Array.from(new Set(places.flatMap(p => p.city ? [p.city] : [])));
  const photos = services.filter(s => s.photo);
  const visual = look.layout === "visual" || (photos.length >= 2 && photos.length >= services.length / 2);
  const [invalid, setInvalid] = useState(false);
  const quotes = services.some(s => s.model === "quote_first");
  const appointments = services.some(s => s.model !== "quote_first");
  return <div className="mx-auto max-w-5xl px-4 pb-8 text-ink [overflow-wrap:anywhere]">
    <header className="flex flex-wrap items-center justify-between gap-x-4 py-3">
      <div className="flex items-center gap-3">
        {look.logoUrl ? (
          // @contrast-ignore white on the accent the business chose; every ACCENTS colour carries white at 5.2:1 or better
          // eslint-disable-next-line @next/next/no-img-element
          <img className="h-12 w-12 rounded-xl object-contain" alt="" src={look.logoUrl} />
        ) : <span aria-hidden style={{ background: hex }} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-xl font-bold text-white">{businessName[0]}</span>}
        <div><strong className="font-heading text-lg">{businessName}</strong>
          <p className="text-xs text-neutral-600">{[cities.join(", "), verified && "Verified business"].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
      <nav className="flex flex-wrap items-center gap-x-5 text-sm font-bold" style={{ color: hex }}>
        <a className="py-3" href="#services">Services</a>
        {shop && <a className="py-3" href={`/s/${slug}`}>Shop</a>}
        {places.length > 0 && <a className="py-3" href="#locations">Locations</a>}
        <a className="py-3" href="#manage">My booking</a>
      </nav>
    </header>
    <section className={`grid overflow-hidden rounded-3xl ${look.coverUrl ? "md:grid-cols-2" : ""}`} style={{ background: tint }}>
      <div className="self-center p-6 md:p-10">
        <p style={{ color: hex }} className="mb-3 text-xs font-bold uppercase tracking-widest">{categories.length === 1 ? categories[0] : "Services"}</p>
        <h1 className="font-heading text-3xl font-extrabold tracking-tight md:text-5xl">{businessName}</h1>
        {look.summary && <p className="mt-3 max-w-xl leading-relaxed">{look.summary}</p>}
        {services.length > 0 && <div className="mt-5 flex flex-wrap items-center gap-3">
          {/* @contrast-ignore white on the accent the business chose; every ACCENTS colour carries white at 5.2:1 or better */}
          <a href="#services" style={{ background: hex }} className="rounded-full px-5 py-3 text-sm font-bold text-white">Explore services ↓</a>
          <span className="text-sm">No account needed</span>
        </div>}
      </div>
      {look.coverUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={look.coverUrl} alt="" className="h-40 w-full object-cover md:h-full md:max-h-80" />
      )}
    </section>
    <section id="services" className="py-8">
      <h2 className="font-heading text-2xl font-bold">Our services</h2>
      {categories.length > 1 && <div className="mt-3 flex gap-2 overflow-x-auto">
        {["", ...categories].map(c => <button key={c} aria-pressed={category === c} onClick={() => setCategory(c)}
          style={category === c ? { background: hex, color: "white" } : {}} className="min-h-11 shrink-0 rounded-full border px-4 text-sm font-bold">{c || "All"}</button>)}
      </div>}
      {!services.length && <p className="mt-3">No services are available yet.</p>}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {services.filter(s => !category || s.category === category).map(s => {
          const quote = s.model === "quote_first";
          const group = s.model === "class_session";
          return <a key={s.id} href={`/b/${slug}?service=${s.id}`} className="flex flex-col overflow-hidden rounded-2xl border border-neutral-200 transition-shadow hover:shadow-md">
            {s.photo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img loading="lazy" src={s.photo} alt="" className={`w-full object-cover ${visual ? "aspect-[16/10]" : "h-36"}`} />
            )}
            <div className="flex flex-1 flex-col gap-2 p-5">
              <p style={{ color: hex }} className="text-xs font-bold uppercase tracking-wide">{[s.category, quote ? "Quotation" : duration(s.durationMinutes), s.home && "Home visits"].filter(Boolean).join(" · ")}</p>
              <h3 className="font-heading text-xl font-bold">{s.name}</h3>
              {s.description && <p className="line-clamp-3 text-sm leading-relaxed text-neutral-600">{s.description}</p>}
              <div className="mt-auto flex flex-wrap items-end justify-between gap-3 pt-3">
                <div>{s.price !== null && s.price > 0 && <strong className="text-lg">{s.priceFrom || quote ? "From " : ""}{formatGHS(s.price)}{group && " / seat"}</strong>}
                  <p className="text-sm">{paymentLabel(s)}</p></div>
                {/* @contrast-ignore white on the accent the business chose; every ACCENTS colour carries white at 5.2:1 or better */}
                <span style={{ background: hex }} className="rounded-full px-5 py-3 text-sm font-bold text-white">{quote ? "Request a quote" : group ? "View classes" : "Book now"} →</span>
              </div>
            </div>
          </a>;
        })}
      </div>
    </section>
    {!!services.length && <section className="border-t py-6">
      <h2 className="mb-3 font-heading text-lg font-bold">How it works</h2>
      {appointments && <p>Choose a service, select a time and review your details before booking.{services.some(s => s.home) && " Home visits need approval."}</p>}
      {quotes && <p>Send your requirements for a quote. The business will review your request before you agree on a price.</p>}
    </section>}
    {!!places.length && <section id="locations" className="border-t py-6">
      <h2 className="mb-3 font-heading text-lg font-bold">Locations</h2>
      <div className="grid gap-4 sm:grid-cols-2">{places.map(p => <div key={p.id}><strong>{p.name}</strong><p className="text-sm">{[p.address,p.city].filter(Boolean).join(", ")}</p></div>)}</div>
    </section>}
    <section id="manage" style={{ background: tint }} className="rounded-2xl p-5">
      <h2 className="mb-2 font-heading text-lg font-bold">Already have a booking?</h2>
      <p className="text-sm">Open the private link from your confirmation to check your status or make changes. If you lost it, ask {businessName} for a new link.</p>
      <form className="mt-4 flex flex-wrap gap-2" onSubmit={event => {
        event.preventDefault();
        const value = new FormData(event.currentTarget).get("link");
        try {
          const url = new URL(String(value).trim(), location.origin);
          if (url.origin === location.origin && /^\/bk\/[A-Za-z0-9_-]{16,128}$/.test(url.pathname)) {
            window.location.assign(url.pathname);
            return;
          }
        } catch { /* Show the same guidance for malformed links. */ }
        setInvalid(true);
      }}>
        <input name="link" type="password" autoComplete="off" required aria-label="Private booking link" placeholder="Paste private booking link" className="min-h-12 min-w-0 flex-auto rounded-xl border px-3" />
        {/* @contrast-ignore white on the accent the business chose; every ACCENTS colour carries white at 5.2:1 or better */}
        <button style={{ background: hex }} className="min-h-12 rounded-xl px-4 font-bold text-white">Manage booking</button>
      </form>
      {invalid && <p role="alert" className="mt-2 text-sm">Paste the full private link from this site. A booking reference alone cannot open your booking.</p>}
      {contact && <p className="mt-3 text-sm"><strong>Contact {businessName}</strong> · {contact}</p>}
    </section>
  </div>;
}
