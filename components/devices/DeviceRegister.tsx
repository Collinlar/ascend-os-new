"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Icon } from "@/components/shell/icons";
import {
  TONE_CHIP,
  contactLabel,
  equipmentLabel,
  experienceLabel,
  headline,
  isStopped,
  needsReview,
  sessionLabel,
  type DeviceFacts,
} from "@/lib/devices/states";

// The register (spec 5.3): device and till, place, shift, last heard from,
// and the one status that matters most. Each row opens the device's page,
// where everything else lives. Rename and Revoke are no longer repeated on
// every row.
//
// Search and filters work on what is already loaded. A business has tens of
// tills, not thousands; server paging waits until one does.

type Filter = "working" | "review" | "stopped";

export default function DeviceRegister({
  devices,
  now,
  showPlace,
  scopeName,
}: {
  devices: DeviceFacts[];
  /** The server's clock, so "3 min ago" reads the same on both sides. */
  now: number;
  showPlace: boolean;
  scopeName: string | null;
}) {
  const [q, setQ] = useState("");
  const working = devices.filter((d) => !isStopped(d));
  const stopped = devices.filter((d) => isStopped(d));
  const review = devices.filter((d) => needsReview(d, now));
  const [filter, setFilter] = useState<Filter>("working");
  const big = devices.length > 4;

  const shown = useMemo(() => {
    const base = filter === "review" ? review : filter === "stopped" ? stopped : working;
    const term = q.trim().toLowerCase();
    const hits = term
      ? base.filter((d) =>
          [d.label, d.place, d.serial, equipmentLabel(d.model), d.deviceNumber ? `till ${d.deviceNumber}` : null]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(term))
        )
      : base;
    // Exceptions first, then by name: a stable order that puts work on top.
    return [...hits].sort((a, b) => Number(needsReview(b, now)) - Number(needsReview(a, now)) || a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
  }, [filter, q, devices, now]); // eslint-disable-line react-hooks/exhaustive-deps

  const tabs: Array<{ key: Filter; label: string; count: number }> = [
    { key: "working", label: "Working", count: working.length },
    ...(review.length ? [{ key: "review" as const, label: "Needs review", count: review.length }] : []),
    ...(stopped.length ? [{ key: "stopped" as const, label: "Stopped", count: stopped.length }] : []),
  ];

  return (
    <section aria-labelledby="your-devices" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="your-devices" className="font-sans text-lg font-semibold text-ink-heading">Your devices</h2>
          {scopeName && <p className="text-[12.5px] text-neutral-500">Showing {scopeName}. Change the place in the top bar.</p>}
        </div>
        {big && (
          <label className="flex h-11 w-full items-center gap-2.5 rounded-control bg-white px-3.5 text-neutral-500 ring-1 ring-line-brand focus-within:ring-2 focus-within:ring-teal sm:w-72">
            <Icon name="search" size={17} />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Which device or till?"
              aria-label="Search devices or tills"
              className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-neutral-500 sm:text-[13.5px]"
            />
          </label>
        )}
      </div>

      {tabs.length > 1 && (
        <div role="tablist" aria-label="Which devices" className="flex flex-wrap gap-2">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={filter === t.key}
              onClick={() => setFilter(t.key)}
              className={`tap min-h-[44px] rounded-full px-4 text-[13px] font-bold ${
                filter === t.key ? "bg-teal-800 text-white" : "bg-white text-teal-800 ring-1 ring-line-brand hover:ring-teal-brand"
              }`}
            >
              {t.label} <span className="num ml-1 opacity-80">{t.count}</span>
            </button>
          ))}
        </div>
      )}

      {shown.length === 0 ? (
        <div className="rounded-[18px] border border-line-brand bg-white px-5 py-8 text-center">
          <p className="font-sans text-[15px] font-semibold text-ink-heading">
            {q ? "No devices match that." : filter === "working" ? "No working devices right now." : "Nothing here."}
          </p>
          <p className="mt-1 text-[13px] text-neutral-600">
            {q
              ? "Try the till's name or its place."
              : filter === "working" && stopped.length
                ? `Every device you set up has been stopped. Connect a new one, or look under Stopped.`
                : ""}
          </p>
          {q && (
            <button type="button" onClick={() => setQ("")} className="tap mt-2 min-h-[44px] text-[13.5px] font-bold text-teal-dark">
              Clear the search
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-[18px] border border-line-brand bg-white">
          <div aria-hidden className={`hidden bg-neutral-50 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-500 ${COLS}`}>
            <span>Device and till</span>
            <span>Shift</span>
            <span>Last heard from</span>
            <span>Status</span>
          </div>
          <ul>
            {shown.map((d, i) => {
              const chip = headline(d, now);
              const contact = contactLabel(d, now);
              const kind = experienceLabel(d);
              const sub = [showPlace ? d.place : null, kind, equipmentLabel(d.model)].filter(Boolean).join(" · ");
              const stoppedRow = isStopped(d);
              return (
                <li key={d.id} className={i > 0 ? "border-t border-neutral-100" : ""}>
                  <Link
                    href={`/devices/${d.id}`}
                    className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-3.5 hover:bg-teal-50/40 focus-visible:bg-teal-50/60 focus-visible:outline-none ${COLS}`}
                  >
                    <span className={`flex min-w-0 basis-full items-center gap-3 lg:basis-auto ${stoppedRow ? "opacity-70" : ""}`}>
                      <span aria-hidden className="flex h-10 w-10 flex-none items-center justify-center rounded-[10px] bg-teal-50 text-teal-800">
                        <Icon name={kind === "Mobile POS" ? "phone" : kind === "Counter POS" ? "monitor" : "device"} />
                      </span>
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-[14.5px] font-semibold text-ink">{d.label}</span>
                        <span className="truncate text-[12.5px] text-neutral-500">{sub || "Kind not recorded"}</span>
                      </span>
                    </span>
                    <span className="text-[13px] text-neutral-700 lg:text-[13.5px]">
                      <span className="sr-only">Shift: </span>
                      {sessionLabel(d)}
                      {d.session?.cashier ? <span className="text-neutral-500">, {d.session.cashier}</span> : null}
                    </span>
                    <span className={`text-[13px] lg:text-[13.5px] ${contact.inTouch ? "text-teal-800" : "text-neutral-700"}`}>
                      <span className="sr-only">Last heard from: </span>
                      {contact.text.replace(/^Last heard from /, "")}
                    </span>
                    <span className="ml-auto flex items-center gap-2 lg:ml-0">
                      <span className="sr-only">Status: </span>
                      <span className={`whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11.5px] font-bold ${TONE_CHIP[chip.tone]}`}>{chip.text}</span>
                      <span aria-hidden className="text-neutral-500"><Icon name="chev" size={16} /></span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

const COLS = "lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_200px] lg:items-center lg:gap-4";
