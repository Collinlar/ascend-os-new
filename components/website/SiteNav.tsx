"use client";

// @contrast-surface site-deep
// The header sits on the hero photo, under its deep-teal shade.

import { useState } from "react";
import Link from "next/link";
import { pill } from "./pill";

const LINKS = [
  { href: "#solutions", label: "Solutions" },
  { href: "#how", label: "How it works" },
  { href: "#stories", label: "Stories" },
  { href: "/discover", label: "Discover" },
];

export default function SiteNav({ business }: { business: string | null }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <nav className="relative flex h-[72px] items-center gap-7 md:h-[84px]" aria-label="Main">
        <Link href="/" aria-label="AscendSME home" className="flex items-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/ascendsme-logo.webp" alt="AscendSME" width={128} height={26} className="h-[26px] w-auto brightness-0 invert" />
        </Link>
        <div className="hidden flex-1 gap-[26px] text-[14.5px] text-white lg:flex">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} className="transition-opacity duration-300 hover:opacity-75">
              {l.label}
            </a>
          ))}
        </div>
        <span className="flex-1 lg:hidden" />
        <div className="flex items-center gap-5 text-[14.5px]">
          {business ? (
            <Link href="/dashboard" className={pill("white", "compact")}>
              Open {business}
            </Link>
          ) : (
            <>
              <Link href="/signin" className="hidden text-white/85 hover:text-white sm:inline">
                Sign in
              </Link>
              <Link href="/onboarding" className={pill("white", "compact")}>
                Start free
              </Link>
            </>
          )}
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-controls="site-menu"
            aria-label={open ? "Close the menu" : "Open the menu"}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white lg:hidden"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </div>
      </nav>
      {open && (
        <div id="site-menu" className="relative z-10 flex animate-fadein flex-col rounded-[18px] bg-site-deep/95 px-[18px] pb-[18px] pt-2.5 lg:hidden">
          {[...LINKS, ...(business ? [] : [{ href: "/signin", label: "Sign in" }])].map((l, i, all) => (
            <a
              key={l.href}
              href={l.href}
              onClick={() => setOpen(false)}
              className={`py-[13px] text-[16px] text-white ${i < all.length - 1 ? "border-b border-white/10" : ""}`}
            >
              {l.label}
            </a>
          ))}
        </div>
      )}
    </>
  );
}
