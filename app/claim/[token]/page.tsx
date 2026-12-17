import type { Metadata } from "next";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { ghs } from "@/lib/billing/load";
import { ClaimForm } from "@/components/commercial/ClaimForm";

// The link Ascend sends an owner on WhatsApp after agreeing a package with
// them before their business was on Ascend (0194). Opening it signs them up
// and puts the quote in their new business, ready to pay.

export const metadata: Metadata = { title: "Your business solution from Ascend", robots: { index: false, follow: false } };

interface Prospect {
  open: boolean;
  status: "open" | "claimed" | "withdrawn";
  expires_at: string;
  business_name: string;
  city: string | null;
  owner_name: string;
  phone_ends: string;
  package: string;
  amount: number;
  estimate: string | null;
  parts: string[];
  setup_sku: string;
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Accra" });

export default async function ClaimPage({ params }: { params: { token: string } }) {
  const token = /^[0-9a-f]{64}$/.test(params.token) ? params.token : null;
  const { data } = token ? await supabaseServer().rpc("prospect_by_token", { p_token: token }) : { data: null };
  const p = (data ?? null) as Prospect | null;
  const signedIn = !!(await currentPersonId());

  return (
    <main className="min-h-screen bg-canvas">
      <div className="mx-auto flex max-w-md flex-col gap-5 px-5 pb-24 pt-12">
        <p className="text-[11px] font-bold uppercase tracking-eyebrow text-teal-800">AscendSME</p>
        {!p ? (
          <section className="flex flex-col gap-2">
            <h1 className="font-heading text-[26px] font-extrabold leading-[1.15] text-ink-heading">We could not find this offer.</h1>
            <p className="text-[15px] leading-relaxed text-neutral-700">Open the link again from your WhatsApp, or ask your Ascend contact to send it again.</p>
          </section>
        ) : p.status === "claimed" ? (
          <section className="flex flex-col gap-3">
            <h1 className="font-heading text-[26px] font-extrabold leading-[1.15] text-ink-heading">{p.business_name} is on Ascend.</h1>
            <p className="text-[15px] leading-relaxed text-neutral-700">This offer was opened already. Sign in with your WhatsApp number to see your business and your quote.</p>
            <a href="/signin" className="tap inline-flex min-h-[48px] items-center justify-center rounded-[14px] bg-teal-700 px-5 text-[15px] font-bold text-white hover:bg-teal-800">
              Sign in to my business
            </a>
          </section>
        ) : !p.open ? (
          <section className="flex flex-col gap-2">
            <h1 className="font-heading text-[26px] font-extrabold leading-[1.15] text-ink-heading">
              {p.status === "withdrawn" ? "Ascend took this offer back." : `This offer ran out on ${day(p.expires_at)}.`}
            </h1>
            <p className="text-[15px] leading-relaxed text-neutral-700">Ask your Ascend contact on WhatsApp for a new one. Nothing was charged.</p>
          </section>
        ) : (
          <>
            <header className="flex flex-col gap-2">
              <h1 className="font-heading text-[28px] font-extrabold leading-[1.15] text-ink-heading">
                {p.owner_name.split(" ")[0]}, your business solution is ready for {p.business_name}.
              </h1>
              <p className="text-[15px] leading-relaxed text-neutral-700">
                Ascend prepared it with you. Sign up with your WhatsApp number and the quote is waiting in your new business, ready to pay with MoMo or your bank.
              </p>
            </header>
            <section className="flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-[18px] py-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-heading text-[18px] font-bold text-ink-heading">{p.package}</h2>
                <span className="num shrink-0 whitespace-nowrap font-heading text-[20px] font-extrabold text-ink-heading">{ghs(Number(p.amount))}</span>
              </div>
              <ul className="flex flex-col gap-1.5">
                {p.parts.map((x, i) => (
                  <li key={i} className="flex items-start gap-2 text-[14px] text-ink">
                    <span aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-teal-brand" />
                    {x}
                  </li>
                ))}
              </ul>
              {p.estimate && <p className="text-[13.5px] text-neutral-600">Setup: {p.estimate}.</p>}
              <p className="text-[13px] text-neutral-600">
                Open until {day(p.expires_at)}. Nothing is charged until you pay the quote, and selling and your records stay free.
              </p>
            </section>
            <ClaimForm token={token!} signedIn={signedIn} ownerName={p.owner_name} businessName={p.business_name} phoneEnds={p.phone_ends} />
          </>
        )}
      </div>
    </main>
  );
}
