import type { Metadata } from "next";
import Link from "next/link";
import { supabaseServer } from "@/lib/supabase";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { ascendWhatsApp } from "@/lib/billing/load";
import SiteNav from "@/components/website/SiteNav";
import Solutions from "@/components/website/Solutions";
import HowItWorks from "@/components/website/HowItWorks";
import Faq from "@/components/website/Faq";
import Arrow from "@/components/website/Arrow";
import { pill } from "@/components/website/pill";

// The ascendsme.africa home, built from Landing Page v4 (December 2026)
// and the type and visual style taken from it: Outfit 400 headings tracked
// -0.02em, Inter body, an off-white page, deep-teal shades on photos, pill
// buttons, one message per section.
//
// Every claim is something Ascend does today. Where v4 said more than the
// product can back, this says less: no customer count (the live list is
// mostly test businesses), no "reply to confirm" on reminders, and links
// go to pages that exist rather than to the design's sample site.

export const metadata: Metadata = {
  title: "AscendSME · Run your business. Keep everything connected.",
  description:
    "Sell in person or online, receive bookings, get paid and keep your business organised, all from one connected platform. Built in Accra for Ghanaian businesses.",
};

export const dynamic = "force-dynamic";

const FAQ: Array<[string, string]> = [
  ["What is AscendSME?", "AscendSME is one connected platform to sell in person or online, receive bookings, get paid and keep your business organised."],
  ["Is AscendSME free?", "Yes, the essential business tools are free to start. Equipment, assisted setup and advanced features are optional, and only when you need them."],
  ["Do I need to buy a POS device?", "No. You can start on the phone you already have. Smart POS and Counter POS are there when your business needs them."],
  ["I only provide services. Is it for me?", "Yes. You can publish your services, take bookings and deposits, and keep track of your clients without using a till."],
  ["How do I get started?", "Tap Start free and tell us what your business does. AscendSME sets up the tools that fit, and you can make your first sale or booking in minutes."],
];

const FREE = ["Sell and issue receipts", "Your own online shop", "Bookings and reminders", "Customers and stock in one place"];
const MORE = ["Smart POS or Counter POS equipment", "Assisted setup and product upload", "Advanced insights and automation"];

async function signedInBusiness(): Promise<string | null> {
  try {
    const personId = await currentPersonId();
    if (!personId) return null;
    const membership = await activeMembership<{ business_id: string }>(personId);
    if (!membership) return null;
    const { data } = await supabaseServer().from("business").select("name").eq("id", membership.business_id).maybeSingle();
    return (data?.name as string | undefined) ?? "your business";
  } catch {
    return null;
  }
}

// @contrast-surface site-deep
// The tick sits on the deep-teal free plan card.
function Tick() {
  return (
    <span className="flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full bg-site-accent/20 text-site-accent">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 6 9 17l-5-5" />
      </svg>
    </span>
  );
}

// @contrast-surface site-bg

export default async function Home() {
  const business = await signedInBusiness();
  const talk = ascendWhatsApp(null, "Hello AscendSME, I would like to talk about my business.");
  const start = business ? { href: "/dashboard", label: `Open ${business}` } : { href: "/onboarding", label: "Start free" };

  const wrap = "mx-auto w-full max-w-[1200px] px-5 md:px-10";
  const sec = `${wrap} pt-20 pb-10 md:pt-[120px]`;
  const h2 = "font-heading text-[34px] font-normal leading-[1.1] tracking-heading md:text-site-section";
  const sub = "m-0 text-site-lead text-site-muted";
  const label = "text-[13px] font-semibold uppercase tracking-site-label text-site-label";

  return (
    <div className="min-h-screen bg-site-bg font-sans text-site-ink">
      {/* @contrast-surface site-deep */}
      {/* 01 Hero. The photo is a real counter; the deep-teal shade keeps the
          words readable over it. */}
      <header className="relative mx-1.5 mt-1.5 flex min-h-[720px] flex-col overflow-hidden rounded-[18px] text-white md:mx-2.5 md:mt-2.5 md:min-h-[780px] md:rounded-photo">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/landing/shop-owner-1440.webp"
          srcSet="/landing/shop-owner-800.webp 800w, /landing/shop-owner-1440.webp 1440w"
          sizes="100vw"
          width={1440}
          height={1080}
          alt="A shop owner at her counter with an AscendSME checkout"
          fetchPriority="high"
          className="absolute inset-0 h-full w-full object-cover object-[66%_30%] md:object-[60%_12%]"
        />
        <span className="absolute inset-0 bg-[linear-gradient(0deg,rgba(6,24,22,0.88)_0%,rgba(6,24,22,0.6)_55%,rgba(6,24,22,0.25)_100%)] md:bg-[linear-gradient(90deg,rgba(6,24,22,0.82)_0%,rgba(6,24,22,0.55)_45%,rgba(6,24,22,0.08)_80%)]" />
        <div className={`${wrap} relative flex flex-1 flex-col`}>
          <SiteNav business={business} />
          <div className="mt-16 flex flex-col gap-6 md:mt-[110px]">
            <h1 className="m-0 max-w-[640px] font-heading text-[40px] font-normal leading-[1.08] tracking-heading md:text-site-hero">
              Run your business. Keep everything connected.
            </h1>
            <p className="m-0 max-w-[520px] text-site-lead text-white/85">
              Sell in person or online, receive bookings, get paid and keep your business organised, all from one connected platform.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href={start.href} className={pill("white")}>
                {business ? start.label : "Get started free"}
              </Link>
              <a href="#how" className={pill("glass")}>
                See how it works
              </a>
            </div>
            <span className="text-[14px] text-white/75">Free to start. Works on the phone you already have.</span>
          </div>
          <ul className="m-0 mt-auto flex list-none flex-col gap-3.5 p-0 pb-11 pt-16 md:flex-row md:gap-0 md:pt-24">
            {[
              ["Sell anywhere", "In-store or online."],
              ["Stay organised", "Keep your business records connected."],
              ["Grow confidently", "Add more as your business grows."],
            ].map(([h, p], i) => (
              <li key={h} className={`flex flex-col gap-0.5 md:px-[26px] ${i === 0 ? "md:pl-0" : "md:border-l md:border-white/25"}`}>
                <span className="text-[16px]">{h}</span>
                <span className="text-[14.5px] text-white/70">{p}</span>
              </li>
            ))}
          </ul>
        </div>
      </header>
      {/* @contrast-surface site-bg */}

      <main>
        {/* 02 The businesses on it. */}
        <section className={`${wrap} flex flex-col items-center gap-[26px] pb-6 pt-14`} aria-label="Businesses on AscendSME">
          <div className="flex items-center gap-3">
            <span className="flex" aria-hidden="true">
              {["avatar-charles", "avatar-shop-owner", "avatar-charles-event"].map((a, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={a} src={`/landing/${a}.webp`} alt="" width={38} height={38} loading="lazy" className={`h-[38px] w-[38px] rounded-full border-2 border-site-bg object-cover ${i ? "-ml-2.5" : ""}`} />
              ))}
            </span>
            <span className="text-[15.5px]">Ghanaian businesses already running on AscendSME</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-[22px] md:gap-11">
            {[
              ["clas-mart", "CLAS mart"],
              ["ggies-couture", "Ggie's Couturé"],
              ["pm24", "PM24"],
            ].map(([f, n]) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={f} src={`/landing/${f}.webp`} alt={n} width={44} height={44} loading="lazy" className="h-9 w-9 rounded-[10px] opacity-70 grayscale md:h-11 md:w-11" />
            ))}
            <span className="font-heading text-[22px] tracking-heading text-site-muted">Seasons Benefits</span>
          </div>
        </section>

        {/* 03 Ways in. */}
        <section id="solutions" className={`${sec} scroll-mt-4`}>
          <div className="mb-[52px] flex flex-col items-center gap-3.5 text-center">
            <h2 className={h2}>Built for the way you do business.</h2>
            <p className={sub}>Start with the work in front of you. Everything else stays connected.</p>
          </div>
          <Solutions />
          <p className="m-0 mt-7 text-center text-[15.5px] text-site-muted">
            Looking to manage your team, send invoices or run a growing business?{" "}
            <Link href={business ? "/explore" : "/onboarding"} className="inline-flex items-center gap-2 font-medium text-site-label">
              Explore more business tools
              <Arrow />
            </Link>
          </p>
        </section>

        {/* 04 One sale, followed through. */}
        <section id="how" className={`${sec} scroll-mt-4`}>
          <div className="flex flex-col items-center gap-3.5 text-center">
            <h2 className={h2}>One sale. Everything else falls into place.</h2>
            <p className={sub}>Do one thing. AscendSME updates the rest.</p>
          </div>
          <HowItWorks />
        </section>

        {/* 05 A real merchant, in his own words. */}
        <section id="stories" className={`${sec} scroll-mt-4`}>
          <div className="grid items-center gap-14 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)]">
            <div className="flex flex-col gap-5">
              <span className={label}>Ascend Business Spotlight</span>
              <h2 className={h2}>Every business has a story.</h2>
              <p className={sub}>Meet the entrepreneurs building better businesses with AscendSME.</p>
              <Link href="/discover" className={`${pill("dark")} mt-2 self-start`}>
                Find them on Discover
                <Arrow />
              </Link>
            </div>
            <figure className="m-0 overflow-hidden rounded-photo bg-site-deep text-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/landing/charles-event.webp" alt="Charles Affedu of Seasons Benefits at a business event" width={874} height={863} loading="lazy" className="h-[300px] w-full object-cover object-[62%_28%] md:h-[400px]" />
              {/* @contrast-surface site-deep */}
              <figcaption className="relative flex flex-col gap-[18px] px-[22px] pb-6 pt-[30px] md:px-9 md:pb-[30px] md:pt-[34px]">
                <span aria-hidden="true" className="absolute -top-[46px] left-7 font-heading text-[120px] leading-none text-site-teal">&ldquo;</span>
                <blockquote className="m-0 font-heading text-[21px] leading-[1.35] tracking-heading md:text-site-quote">
                  Now people order my products from the platform directly, without needing me to assist or call them.
                </blockquote>
                <span className="flex flex-col gap-0.5">
                  <span className="text-[15.5px]">Charles Affedu</span>
                  <span className="text-[14px] text-site-on-deep">Seasons Benefits · sells online with AscendSME</span>
                </span>
              </figcaption>
              {/* @contrast-surface site-bg */}
            </figure>
          </div>
        </section>

        {/* 06 Start small, add more. */}
        <section className={sec}>
          <div className="mb-[52px] flex flex-col items-center gap-3.5 text-center">
            <h2 className={h2}>Start with the business you have today.</h2>
            <p className={sub}>Add more when your business needs more.</p>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {[
              { name: "Mobile POS", line: "Start with your phone.", art: "phone" },
              { name: "Smart POS", line: "Get a dedicated sales device.", art: "smart" },
              { name: "Counter POS", line: "Equip a busy checkout.", art: "counter" },
            ].map((d) => {
              const href = d.art === "phone" || !talk ? "/onboarding?path=pos" : talk;
              return (
                <a key={d.name} href={href} className="group flex flex-col overflow-hidden rounded-site-card bg-site-soft">
                  <div className="relative flex h-[300px] justify-center overflow-hidden" aria-hidden="true">
                    {d.art === "counter" ? (
                      <div className="absolute bottom-0 left-1/2 flex -translate-x-1/2 flex-col items-center">
                        <div className="h-[180px] w-[280px] rounded-[14px] bg-[#0D1B1E] p-[9px]">
                          <div className="grid h-full grid-cols-[1.4fr_1fr] gap-2 rounded-lg bg-white p-[9px]">
                            <div className="grid grid-cols-3 gap-[5px]">
                              {Array.from({ length: 9 }, (_, i) => (
                                <span key={i} className={`rounded-md ${i % 2 ? "bg-[#E1F5F2]" : "bg-[#F3EDE1]"}`} />
                              ))}
                            </div>
                            <div className="flex flex-col gap-1.5 rounded-[7px] bg-site-deep p-2 text-[10px] text-white">
                              <span className="opacity-70">Till 3 · queue 4</span>
                              <span className="flex justify-between"><span>Rice 5kg</span><span>95.00</span></span>
                              <span className="flex-1" />
                              <span className="flex h-5 items-center justify-center rounded-[5px] bg-site-teal font-semibold">Charge</span>
                            </div>
                          </div>
                        </div>
                        <span className="h-[22px] w-[26px] bg-[#26383C]" />
                        <span className="h-[30px] w-[340px] rounded-t-[10px] bg-[#26383C]" />
                      </div>
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={d.art === "phone" ? "/landing/mobile-pos.webp" : "/landing/smart-pos.webp"}
                        alt=""
                        width={d.art === "phone" ? 220 : 210}
                        height={d.art === "phone" ? 464 : 462}
                        loading="lazy"
                        className="mt-9 h-auto self-start transition-transform duration-500 group-hover:-translate-y-1.5"
                        style={{ width: d.art === "phone" ? 220 : 210 }}
                      />
                    )}
                  </div>
                  <div className="flex flex-col gap-1 rounded-b-site-card border border-t-0 border-site-line bg-white px-6 pb-[26px] pt-[22px]">
                    <span className="font-heading text-[22px] tracking-heading">{d.name}</span>
                    <span className="text-[15px] text-site-muted">{d.line}</span>
                  </div>
                </a>
              );
            })}
          </div>

          <div className="mt-16 grid gap-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1fr)] md:grid-cols-2">
            <div className="flex flex-col gap-3.5 md:col-span-2 lg:col-span-1 lg:py-1.5 lg:pr-2.5">
              <h2 className="font-heading text-[34px] font-normal leading-[1.1] tracking-heading md:text-[40px]">Free to start. More when you need it.</h2>
              <p className="m-0 text-[16.5px] leading-[1.55] text-site-muted">
                Start with essential business tools. Add hardware, assisted setup, advanced insights and automation as your needs evolve.
              </p>
              <div className="mt-1.5 flex flex-wrap gap-2.5">
                <Link href={start.href} className={pill("teal")}>{start.label}</Link>
                {talk && <a href={talk} className={pill("outline")}>Talk to our team</a>}
              </div>
            </div>
            {/* @contrast-surface site-deep */}
            <div className="flex flex-col gap-3.5 rounded-site-card bg-site-deep p-[30px] text-white">
              <span className="flex justify-between font-heading text-[24px] tracking-heading">
                <span>AscendSME</span>
                <span>Free</span>
              </span>
              <ul className="m-0 mt-1.5 flex list-none flex-col gap-3 p-0">
                {FREE.map((f) => (
                  <li key={f} className="flex items-center gap-2.5 text-[15.5px]">
                    <Tick />
                    {f}
                  </li>
                ))}
              </ul>
            </div>
            {/* @contrast-surface site-soft */}
            <div className="flex flex-col gap-3.5 rounded-site-card bg-site-soft p-[30px]">
              <span className="font-heading text-[24px] tracking-heading">When you need more</span>
              <p className="m-0 text-[15.5px] leading-[1.55] text-site-muted">Everything in the free tools, plus what your business asks for next.</p>
              <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                {MORE.map((m) => (
                  <li key={m} className="flex items-center gap-2.5 text-[15.5px]">
                    <span className="h-1.5 w-1.5 flex-none rounded-full bg-site-teal" />
                    {m}
                  </li>
                ))}
              </ul>
              {business && (
                <Link href="/explore" className="mt-auto inline-flex items-center gap-2 text-[15.5px] font-medium text-site-label">
                  See what you can add
                  <Arrow />
                </Link>
              )}
            </div>
            {/* @contrast-surface site-bg */}
          </div>
        </section>

        {/* 07 Questions. */}
        <section id="faq" className={`${wrap} scroll-mt-4 pb-[110px] pt-20 md:pt-[120px]`}>
          <div className="grid gap-8 md:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] md:gap-14">
            <h2 className={h2}>FAQs</h2>
            <Faq items={FAQ} />
          </div>
        </section>

        {/* 08 Close. */}
        {/* @contrast-surface site-deep */}
        <section className="relative mx-1.5 flex min-h-[560px] items-end overflow-hidden rounded-[18px] text-white md:mx-2.5 md:min-h-[520px] md:rounded-photo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/landing/charles.webp" alt="A business owner holding one of his products" width={864} height={1080} loading="lazy" className="absolute inset-0 h-full w-full object-cover object-[50%_25%]" />
          <span className="absolute inset-0 bg-[linear-gradient(0deg,rgba(6,24,22,0.85),rgba(6,24,22,0.1)_65%)]" />
          <div className={`${wrap} relative flex flex-wrap items-end justify-between gap-7 pb-[52px]`}>
            <h2 className="max-w-[620px] font-heading text-[34px] font-normal leading-[1.1] tracking-heading md:text-site-close">
              Built for a business <span className="text-site-accent">like yours.</span>
            </h2>
            <div className="flex flex-wrap gap-3">
              <Link href={start.href} className={pill("white")}>{start.label}</Link>
              {!business && <Link href="/signin" className={pill("glass")}>Sign in</Link>}
            </div>
          </div>
        </section>
        {/* @contrast-surface site-bg */}
      </main>

      <footer className={wrap}>
        <div className="grid grid-cols-2 gap-8 pb-10 pt-16 md:grid-cols-[1.4fr_repeat(3,minmax(0,1fr))]">
          <div className="col-span-2 flex flex-col gap-3 md:col-span-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/ascendsme-logo.webp" alt="AscendSME" width={128} height={26} loading="lazy" className="h-[26px] w-auto self-start" />
            <span className="max-w-[300px] text-[15px] leading-[1.5] text-site-muted">Run your business. Keep everything connected.</span>
          </div>
          <nav className="flex flex-col text-[14.5px] [&>a]:flex [&>a]:min-h-11 [&>a]:items-center" aria-label="AscendSME">
            <span className="mb-1 text-[13px] text-site-muted">AscendSME</span>
            <a href="#solutions">Solutions</a>
            <a href="#how">How it works</a>
            <a href="#stories">Stories</a>
            <Link href="/discover">Discover</Link>
          </nav>
          <nav className="flex flex-col text-[14.5px] [&>a]:flex [&>a]:min-h-11 [&>a]:items-center" aria-label="Solutions">
            <span className="mb-1 text-[13px] text-site-muted">Solutions</span>
            <Link href="/onboarding?path=pos">Mobile POS</Link>
            <Link href="/onboarding?path=shop">Online Shop</Link>
            <Link href="/onboarding?path=services">Services</Link>
            <Link href="/onboarding?path=documents">Invoices and receipts</Link>
          </nav>
          <nav className="flex flex-col text-[14.5px] [&>a]:flex [&>a]:min-h-11 [&>a]:items-center" aria-label="Get started">
            <span className="mb-1 text-[13px] text-site-muted">Get started</span>
            <Link href={start.href}>{start.label}</Link>
            {talk && <a href={talk}>Talk to our team</a>}
            {!business && <Link href="/signin">Sign in</Link>}
            <a href="/pos">Setting up a till on this device?</a>
          </nav>
        </div>
        <div className="flex flex-wrap justify-between gap-4 border-t border-site-line pb-9 pt-[22px] text-[13.5px] text-site-muted">
          <span>© {new Date().getFullYear()} AscendSME. A Bold Vision MultiTech company, Accra.</span>
        </div>
      </footer>
    </div>
  );
}
