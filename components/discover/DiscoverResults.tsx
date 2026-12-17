"use client";

import { useEffect, useRef, type MouseEvent } from "react";
import { formatGHS } from "@/lib/money";
import { TILE_TINTS } from "@/lib/brand/tints";
import { destination, type Card } from "@/lib/discover/search";
import ReportProblem from "@/components/risk/ReportProblem";

function record(ticket: string | undefined, action: string) {
  return fetch("/api/discover", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticket, action }),
    keepalive: true,
    signal: AbortSignal.timeout(1200),
  })
    .then((r) => r.json())
    .catch(() => null);
}

export function SearchMetric({ ticket }: { ticket: string }) {
  useEffect(() => {
    function visible() {
      if (document.visibilityState === "visible") {
        void record(ticket, "search");
        document.removeEventListener("visibilitychange", visible);
      }
    }
    document.addEventListener("visibilitychange", visible);
    visible();
    return () => document.removeEventListener("visibilitychange", visible);
  }, [ticket]);
  return null;
}

export function ResultCard({ row, area }: { row: Card; area: string }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!ref.current || !window.IntersectionObserver) return;
    let timer: ReturnType<typeof setTimeout>;
    let visible = false;
    function check() {
      clearTimeout(timer);
      if (visible && document.visibilityState === "visible")
        timer = setTimeout(() => {
          observer.disconnect();
          document.removeEventListener("visibilitychange", check);
          void record(row.ticket, "impression");
        }, 1000);
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.intersectionRatio >= 0.5;
        check();
      },
      { threshold: 0.5 },
    );
    observer.observe(ref.current);
    document.addEventListener("visibilitychange", check);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [row.ticket]);

  async function follow(e: MouseEvent<HTMLAnchorElement>) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0 || !AbortSignal.timeout) return;
    e.preventDefault();
    const url = new URL(e.currentTarget.href);
    const result = await record(row.ticket, "click");
    if (result?.ref) url.searchParams.set("dref", result.ref);
    window.location.assign(url.href);
  }
  const shop = row.business;
  const photo = shop ? row.logo_url : row.photo_url;
  const label = shop ? row.business_name : row.item_name;
  const tint = TILE_TINTS[(parseInt(row.listing_id.slice(0, 4), 16) || 0) % TILE_TINTS.length];
  const service = row.kind === "services";
  const price =
    row.quote && !row.price
      ? "Request a quote"
      : row.price === null
        ? "Ask for price"
        : (row.starting || row.quote ? "From " : "") + formatGHS(Number(row.price));
  const zone = row.areas.find((a) => a.toLowerCase() === area.toLowerCase());
  return (
    <article
      ref={ref}
      className="group flex min-w-0 flex-col overflow-hidden rounded-[20px] border border-neutral-200 bg-white transition hover:border-teal-500 hover:shadow-md"
    >
      {row.promoted && (
        <details className="bg-amber-50 px-4 py-2 text-xs leading-5 text-amber-950">
          <summary className="cursor-pointer font-bold">Sponsored · Why am I seeing this?</summary>
          {row.business_name} paid for this placement. It does not imply verification or endorsement by Ascend.
        </details>
      )}
      <a
        href={destination(row)}
        onClick={follow}
        className={
          "flex flex-1 gap-3 focus-visible:outline-offset-[-3px] " +
          (shop ? "flex-col p-5" : "flex-row p-3 sm:flex-col sm:p-0")
        }
      >
        <span
          style={{ backgroundColor: tint.bg, color: tint.ink }}
          className={
            "flex shrink-0 items-center justify-center overflow-hidden font-heading text-2xl font-medium " +
            (shop
              ? "h-14 w-14 rounded-2xl"
              : "h-24 w-24 rounded-xl sm:aspect-[5/3] sm:h-auto sm:w-full sm:rounded-none")
          }
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photo ? (
            <img
              alt=""
              src={photo}
              loading="lazy"
              className={"h-full w-full " + (shop ? "object-contain" : "object-cover")}
            />
          ) : (
            <span aria-hidden>
              {label
                .split(/\s+/)
                .slice(0, 2)
                .map((w) => w[0])
                .join("")
                .toUpperCase()}
            </span>
          )}
        </span>
        <span className={"flex min-w-0 flex-col gap-1.5 " + (shop ? "" : "sm:px-4 sm:pb-2")}>
          <span className="text-xs font-semibold text-teal-700">
            {[shop ? row.category_label : service ? "Service" : "Product", row.city].filter(Boolean).join(" · ")}
          </span>
          <span className="break-words font-sans text-[17px] font-semibold leading-tight text-ink-heading group-hover:underline">
            {label}
          </span>
          {shop ? (
            <span className="line-clamp-2 text-sm text-neutral-600">{row.public_summary}</span>
          ) : (
            <>
              <span className="text-sm text-neutral-600">{row.business_name}</span>
              <span className="num font-bold text-teal-900">{price}</span>
              <span className="text-xs text-neutral-600">
                {service
                  ? row.quote
                    ? "Enquire directly"
                    : "Check times"
                  : zone
                    ? "Delivers to " + zone
                    : [row.pickup ? "Pickup" : "", row.delivery ? "Check delivery area" : ""]
                        .filter(Boolean)
                        .join(" · ")}
              </span>
            </>
          )}
        </span>
      </a>
      {shop && (
        <div className="flex flex-wrap gap-3 px-5 pb-3">
          {row.channels?.map((k) => (
            <a
              key={k}
              href={destination(row, k)}
              onClick={follow}
              className="py-2 text-sm font-bold text-teal-800 hover:underline"
            >
              {k === "products" ? "Visit shop" : "View services"} →
            </a>
          ))}
        </div>
      )}
      <div className="border-t border-neutral-100 px-3">
        <ReportProblem
          compact
          source={service ? "booking" : "shop"}
          slug={row.shop_slug}
          businessName={row.business_name}
        />
      </div>
    </article>
  );
}
