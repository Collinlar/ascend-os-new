"use client";

// What a tap feels like while the next page is on its way (Collins, 21 Dec).
//
// The skeletons in loading.tsx only show once the server starts answering;
// on a slow line that can be seconds of nothing after a tap, and nothing
// reads as broken. So the moment a link is tapped:
//   1. the link itself dims and stops taking taps, so it is not fired twice;
//   2. a teal line at the very top starts moving and creeps on until the
//      page arrives, then completes;
//   3. if the page is not there in 0.7 seconds, a small label says what is
//      opening, in the link's own words ("Opening Inventory"); after 8
//      seconds it says the network is slow, so a long wait is explained.
// It knows the page arrived when the address changes. Downloads, new tabs,
// other sites and links that point at the page already open are left alone.
// A link can opt out with data-no-opening.

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";

type Phase = "idle" | "start" | "opening" | "done";

const SHOW_LABEL_MS = 700;
const SLOW_MS = 8000;
const GIVE_UP_MS = 25000;

// Words that begin an instruction, not a name: "Open the business" names no
// place, so the place comes from the address instead.
const VERB = /^(open|view|see|go|get|scan|print|change|make|add|back|start|check|choose|pay|take|set|show|read|find|plan|ask|send|try|explore|manage|edit|fix|book|buy|use)\b/i;

const AREA: Record<string, string> = {
  pos: "the till",
  work: "Office",
  dashboard: "Home",
  money: "Money",
  billing: "Billing",
  products: "Products",
  inventory: "Inventory",
  customers: "Customers",
  sales: "Sales",
  reports: "Reports",
  office: "Office",
  growth: "Growth",
  services: "Services",
  bookings: "Bookings",
  documents: "Documents",
  devices: "Devices",
  settings: "Business settings",
  team: "Team",
  admin: "Control Center",
  s: "the shop",
  b: "the booking page",
};

function areaOf(url: URL): string {
  const first = url.pathname.split("/").filter(Boolean)[0] ?? "";
  if (!first) return "Home";
  return AREA[first] ?? first.charAt(0).toUpperCase() + first.slice(1).replace(/-/g, " ");
}

/** What the label calls the page: the link's own short name, else its area. */
function nameFor(a: HTMLAnchorElement, url: URL): string {
  const said = (a.getAttribute("aria-label") || a.dataset.opening || a.innerText || "")
    .replace(/[×→←›‹»«]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const words = said.split(" ").filter(Boolean);
  if (said && words.length <= 4 && said.length <= 32 && !VERB.test(said) && !/\d{2,}/.test(said)) return said;
  return areaOf(url);
}

function Feedback() {
  const pathname = usePathname();
  const search = useSearchParams();
  const here = `${pathname}?${search?.toString() ?? ""}`;
  const [phase, setPhase] = useState<Phase>("idle");
  const [label, setLabel] = useState<{ name: string; slow: boolean } | null>(null);
  const timers = useRef<number[]>([]);
  const tapped = useRef<HTMLAnchorElement | null>(null);
  const opening = useRef(false);
  const lastHere = useRef(here);

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  const finish = useCallback(() => {
    if (!opening.current) return;
    opening.current = false;
    clearTimers();
    tapped.current?.removeAttribute("data-opening");
    tapped.current?.removeAttribute("aria-busy");
    tapped.current = null;
    setLabel(null);
    setPhase("done");
    timers.current.push(window.setTimeout(() => setPhase("idle"), 400));
  }, []);

  const begin = useCallback(
    (a: HTMLAnchorElement, url: URL) => {
      clearTimers();
      tapped.current?.removeAttribute("data-opening");
      tapped.current = a;
      a.setAttribute("data-opening", "");
      a.setAttribute("aria-busy", "true");
      opening.current = true;
      const name = nameFor(a, url);
      setLabel(null);
      setPhase("start");
      // One frame at zero width, then the slow creep, so the line visibly moves.
      requestAnimationFrame(() => requestAnimationFrame(() => opening.current && setPhase("opening")));
      timers.current.push(
        window.setTimeout(() => opening.current && setLabel({ name, slow: false }), SHOW_LABEL_MS),
        window.setTimeout(() => opening.current && setLabel({ name, slow: true }), SLOW_MS),
        window.setTimeout(finish, GIVE_UP_MS),
      );
    },
    [finish],
  );

  // The page arrived: the address changed.
  useEffect(() => {
    if (here !== lastHere.current) {
      lastHere.current = here;
      finish();
    }
  }, [here, finish]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.hasAttribute("download") || a.hasAttribute("data-no-opening")) return;
      if (a.target && a.target !== "_self") return;
      let url: URL;
      try {
        url = new URL(a.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      // Files and exports download in place; nothing navigates.
      if (url.pathname.startsWith("/api/") || /\.(csv|pdf|xlsx|png|jpe?g|webp|zip)$/i.test(url.pathname)) return;
      const now = window.location;
      if (url.pathname === now.pathname && url.search === now.search) return; // same page, or a #part of it
      begin(a, url);
    };
    // iOS only shows :active pressed styles when the page listens for touches.
    const onTouch = () => {};
    // Coming back to a page kept in the browser's memory: nothing is opening.
    const onShow = (e: PageTransitionEvent) => e.persisted && finish();
    document.addEventListener("click", onClick, true);
    document.addEventListener("touchstart", onTouch, { passive: true });
    window.addEventListener("pageshow", onShow);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("touchstart", onTouch);
      window.removeEventListener("pageshow", onShow);
      clearTimers();
    };
  }, [begin, finish]);

  const width = phase === "start" || phase === "idle" ? "0%" : phase === "opening" ? "86%" : "100%";
  return (
    <>
      <div
        aria-hidden="true"
        className="opening-line pointer-events-none fixed left-0 z-[100] h-[3px] bg-teal-brand print:hidden"
        data-phase={phase}
        style={{ top: "env(safe-area-inset-top, 0px)", width, opacity: phase === "idle" ? 0 : 1 }}
      />
      <div role="status" aria-live="polite" className="pointer-events-none fixed right-3 z-[100] print:hidden" style={{ top: "calc(env(safe-area-inset-top, 0px) + 10px)" }}>
        {label && (
          <span className="flex max-w-[calc(100vw-24px)] items-center gap-2 rounded-full bg-navy px-3 py-1.5 text-[14px] font-medium text-white shadow-[0_6px_20px_rgba(0,169,157,0.25)]">
            <span aria-hidden="true" className="opening-ring h-3.5 w-3.5 shrink-0 rounded-full border-2 border-white/30 border-t-teal-mint-bright" />
            <span className="truncate">{label.slow ? `Still opening ${label.name}. The network is slow.` : `Opening ${label.name}`}</span>
          </span>
        )}
      </div>
    </>
  );
}

export default function OpeningFeedback() {
  // useSearchParams needs a Suspense boundary so static pages still render.
  return (
    <Suspense fallback={null}>
      <Feedback />
    </Suspense>
  );
}
