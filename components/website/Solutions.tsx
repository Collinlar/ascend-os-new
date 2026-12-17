"use client";

// @contrast-surface site-deep
// Every panel is a photo or a deep-teal ground under a deep-teal shade.
//
// Three ways in, side by side. The one you pick opens wide; the others
// stay as narrow strips with their name on the edge. On a phone they stack
// and the open one is tall.

import { useState } from "react";
import Link from "next/link";
import Arrow from "./Arrow";
import { pill } from "./pill";

type Key = "pos" | "shop" | "svc";

const PANELS: Array<{ key: Key; who: string; line: string; href: string; cta: string }> = [
  { key: "pos", who: "I sell in person", line: "Record sales, manage stock and serve customers from your phone or counter.", href: "/onboarding?path=pos", cta: "Start with Mobile POS" },
  { key: "shop", who: "I sell online", line: "Create your own online shop, receive orders and reach more customers.", href: "/onboarding?path=shop", cta: "Open my Shop" },
  { key: "svc", who: "I provide services", line: "Receive bookings, manage appointments and keep track of your clients.", href: "/onboarding?path=services", cta: "Take my first booking" },
];

function Ground({ k }: { k: Key }) {
  if (k === "pos") {
    return (
      <div className="absolute inset-0 bg-[linear-gradient(160deg,#00A99D,#0A2E2A)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/landing/mobile-pos.webp"
          alt="AscendSME Mobile POS showing today's takings"
          width={270}
          height={569}
          loading="lazy"
          className="absolute left-1/2 top-[46px] w-[230px] -translate-x-1/2 opacity-50 md:left-auto md:right-16 md:w-[270px] md:translate-x-0 md:opacity-100"
        />
      </div>
    );
  }
  if (k === "shop") {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/landing/seasons-products.webp" alt="Body care products from an online shop" width={864} height={1080} loading="lazy" className="absolute inset-0 h-full w-full object-cover object-[50%_55%]" />
    );
  }
  return (
    <div className="absolute inset-0 bg-[linear-gradient(160deg,#2F5E58,#0A2E2A)]">
      {/* @contrast-surface white */}
      <div aria-hidden="true" className="absolute left-1/2 top-16 w-[290px] -translate-x-1/2 overflow-hidden rounded-[18px] bg-white text-site-ink opacity-60 md:left-auto md:right-12 md:translate-x-0 md:opacity-100">
        {/* @contrast-surface site-action */}
        <div className="flex justify-between bg-site-action px-3.5 py-3 text-[12.5px] font-semibold text-white">
          <span>New booking · B-088</span>
          <span>Deposit paid</span>
        </div>
        {/* @contrast-surface white */}
        <div className="flex flex-col gap-2 p-3.5 text-[13px]">
          <strong className="text-[15px] font-semibold">Portrait session, 2 hours</strong>
          <span className="flex justify-between text-site-muted"><span>Sat 13 Dec, 10:00</span><span>Kojo&apos;s Studio</span></span>
          <span className="flex justify-between"><span>Price</span><strong className="font-semibold">GHS 400</strong></span>
          <span className="flex justify-between"><span>Deposit</span><strong className="font-semibold text-site-label">GHS 100 paid</strong></span>
        </div>
      </div>
      {/* @contrast-surface site-deep */}
    </div>
  );
}

export default function Solutions() {
  const [open, setOpen] = useState<Key>("pos");

  return (
    <div className="flex flex-col gap-2.5 md:h-[520px] md:flex-row">
      {PANELS.map((p) => {
        const on = open === p.key;
        return (
          <div
            key={p.key}
            className={`relative overflow-hidden rounded-[18px] bg-site-deep transition-[flex,height] duration-500 ease-out ${
              on ? "h-[420px] md:h-auto md:flex-[5.2]" : "h-[84px] md:h-auto md:flex-1"
            }`}
          >
            <Ground k={p.key} />
            <span className="absolute inset-0 bg-[linear-gradient(0deg,rgba(6,24,22,0.78),rgba(6,24,22,0.05)_60%)]" />
            {on ? (
              <div className="absolute bottom-6 left-[22px] right-[22px] flex max-w-[440px] animate-fadein flex-col gap-3.5 text-white md:bottom-8 md:left-8 md:right-8">
                <span className="text-[14px] text-white/80">{p.who}</span>
                <p className="m-0 font-heading text-[24px] leading-[1.2] tracking-heading md:text-[28px]">{p.line}</p>
                <Link href={p.href} className={`${pill("white", "compact")} self-start`}>
                  {p.cta}
                  <Arrow />
                </Link>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setOpen(p.key)}
                aria-expanded={false}
                className="absolute inset-0 flex items-end p-0 text-left"
              >
                <span className="mb-[30px] ml-[22px] whitespace-nowrap text-[17px] text-white md:mb-[26px] md:ml-[18px] md:rotate-180 md:[writing-mode:vertical-rl]">
                  {p.who}
                </span>
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
