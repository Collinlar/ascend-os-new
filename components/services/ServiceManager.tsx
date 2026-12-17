"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { formatGHS } from "@/lib/money";
import { EmptyState } from "@/components/shell/Page";
import { StatusPill } from "@/components/shell/Parts";
import type { ServiceRow } from "@/lib/services/catalogue";
import {
  CUSTOMER_ACTION_LABEL,
  customerActionOf,
  priceText,
  type CustomerAction,
  type PriceMode,
  type Publication,
} from "@/lib/services/states";

// What you offer (Services spec v1.0, 5). Creation starts from what the
// customer should do: book an appointment, request a service, or request a
// quotation. Each maps onto a stored booking model, and only the fields that
// choice needs are asked. A service can be saved as a draft, published,
// paused (existing bookings stay), archived (kept for the bookings and
// documents that point at it), copied, previewed and shared on its own link.

type Model = ServiceRow["bookingModel"];

const BLANK = {
  action: "appointment" as CustomerAction,
  model: "fixed_slot" as Model,
  name: "",
  description: "",
  priceMode: "fixed" as PriceMode,
  price: "",
  durationMinutes: "60",
  bufferMinutes: "0",
  depositAmount: "",
  travelFee: "",
  areas: "",
  depositPercent: "30",
  depositMode: "none" as ServiceRow["depositMode"],
  providerIds: [] as string[],
};
type Form = typeof BLANK;

const DEPOSIT_MODES: Array<[ServiceRow["depositMode"], string]> = [
  ["none", "No deposit"],
  ["fixed", "Fixed amount"],
  ["percent", "Share of the price"],
  ["full", "Full price up front"],
];

const CHOICES: Array<{ action: CustomerAction; detail: string }> = [
  { action: "appointment", detail: "They pick a free time with you, or a seat in a class." },
  { action: "request", detail: "They ask for a visit to their place. You check the address and confirm." },
  { action: "quotation", detail: "They describe what they need. You send a price before anything is booked." },
];

const PRICE_MODES: Record<CustomerAction, Array<[PriceMode, string]>> = {
  appointment: [
    ["fixed", "Fixed price"],
    ["from", "Starting from"],
    ["free", "Free"],
  ],
  request: [
    ["fixed", "Fixed price"],
    ["from", "Starting from"],
    ["free", "Free"],
  ],
  quotation: [
    ["quote", "Price on quotation"],
    ["from", "Starting from"],
  ],
};

const SHOW: Array<[Publication | "all", string]> = [
  ["all", "All"],
  ["live", "Live"],
  ["draft", "Drafts"],
  ["paused", "Paused"],
  ["archived", "Archived"],
];

const PUBLICATION: Record<Publication, { text: string; tone: "ok" | "warn" | "mute" }> = {
  live: { text: "Live", tone: "ok" },
  draft: { text: "Draft", tone: "warn" },
  paused: { text: "Paused", tone: "mute" },
  archived: { text: "Archived", tone: "mute" },
};

const minutes = (n: number) => (n >= 60 ? `${Math.floor(n / 60)} hr${n >= 120 ? "s" : ""}${n % 60 ? ` ${n % 60} min` : ""}` : `${n} min`);

export default function ServiceManager({
  businessId,
  services,
  businessName = "",
  placeNames = [],
  bookingUrl = null,
  initialShow = "all",
  initialQuery = "",
  startNew = false,
  team = [],
  hoursSet = true,
}: {
  /** Somebody has working hours, so customers can pick a time. */
  hoursSet?: boolean;
  /** The team, to say who can do each service (0213). */
  team?: Array<{ membershipId: string; name: string }>;
  businessId: string;
  services: ServiceRow[];
  businessName?: string;
  placeNames?: string[];
  /** The booking page, for previews and each service's own link. */
  bookingUrl?: string | null;
  initialShow?: Publication | "all";
  initialQuery?: string;
  startNew?: boolean;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(services);
  const [editing, setEditing] = useState<string | "new" | null>(startNew ? "new" : null);
  const [form, setForm] = useState<Form>({ ...BLANK });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [show, setShow] = useState<Publication | "all">(initialShow);
  const [query, setQuery] = useState(initialQuery);
  const [copied, setCopied] = useState<string | null>(null);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: 0, live: 0, draft: 0, paused: 0, archived: 0 };
    for (const r of rows) {
      c[r.publication] += 1;
      if (r.publication !== "archived") c.all += 1;
    }
    return c;
  }, [rows]);

  const visible = rows.filter(
    (r) =>
      (show === "all" ? r.publication !== "archived" : r.publication === show) &&
      (!query.trim() || `${r.name} ${r.description ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()))
  );

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  function choose(action: CustomerAction) {
    setForm((f) => ({
      ...f,
      action,
      model: action === "quotation" ? "quote_first" : action === "request" ? "fixed_slot" : f.model === "class_session" ? "class_session" : "fixed_slot",
      priceMode: PRICE_MODES[action].some(([m]) => m === f.priceMode) ? f.priceMode : PRICE_MODES[action][0][0],
    }));
  }

  function openNew() {
    setForm({ ...BLANK });
    setEditing("new");
    setError(null);
    setNotice(null);
  }

  function openEdit(row: ServiceRow) {
    const action = customerActionOf(row.bookingModel, row.home.enabled);
    setForm({
      action,
      model: row.bookingModel,
      name: row.name,
      description: row.description ?? "",
      priceMode: row.priceMode,
      price: row.price === null || row.priceMode === "free" ? "" : String(row.price),
      durationMinutes: String(row.durationMinutes),
      bufferMinutes: String(row.bufferMinutes),
      depositAmount: row.depositAmount === null ? "" : String(row.depositAmount),
      travelFee: row.home.enabled ? String(row.home.travelFee) : "",
      areas: row.home.areas ?? "",
      depositPercent: row.depositPercent === null ? "30" : String(row.depositPercent),
      depositMode: row.depositMode,
      providerIds: row.providerIds,
    });
    setEditing(row.id);
    setError(null);
    setNotice(null);
  }

  async function send(method: "POST" | "PATCH", payload: Record<string, unknown>): Promise<{ service: ServiceRow; created?: boolean } | null> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/services/offerings", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId, ...payload }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "That did not save. Tap again in a moment.");
        return null;
      }
      return data;
    } catch {
      setError("We could not reach Ascend just now. Check your connection and tap again.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function save(draft: boolean) {
    const quotation = form.action === "quotation";
    const payload = {
      ...(editing !== "new" ? { itemId: editing } : {}),
      name: form.name,
      description: form.description.trim() || null,
      priceMode: form.priceMode,
      price: form.priceMode === "quote" || form.priceMode === "free" || form.price.trim() === "" ? null : Number(form.price),
      durationMinutes: quotation ? 60 : Number(form.durationMinutes),
      bufferMinutes: quotation ? 0 : Number(form.bufferMinutes || 0),
      depositAmount: quotation || form.depositMode !== "fixed" || form.depositAmount.trim() === "" ? null : Number(form.depositAmount),
      depositMode: quotation || form.priceMode === "free" ? "none" : form.depositMode,
      providerIds: form.providerIds,
      bookingModel: form.model,
      home: { enabled: form.action === "request", travelFee: Number(form.travelFee || 0), areas: form.areas },
      depositPercent: quotation || form.depositMode === "percent" ? Number(form.depositPercent || 0) : null,
      ...(editing === "new" ? { draft } : {}),
    };
    const data = await send(editing === "new" ? "POST" : "PATCH", payload);
    if (!data) return;
    const saved = data.service;
    setRows((prev) => (editing === "new" ? [...prev, saved].sort((a, b) => a.name.localeCompare(b.name)) : prev.map((r) => (r.id === saved.id ? saved : r))));
    setEditing(null);
    setNotice(
      editing !== "new"
        ? "Saved. New bookings use these details. Bookings already made keep the price they were made at."
        : draft
          ? "Saved as a draft. Customers cannot see it until you publish it."
          : hoursSet
            ? "Published. Customers can find it on your booking page now."
            : "Published. Customers can see it on your booking page. Set your working hours so they can pick a time."
    );
    router.refresh();
  }

  async function act(row: ServiceRow, action: "publish" | "pause" | "resume" | "archive" | "unarchive" | "duplicate") {
    const data = await send("PATCH", { itemId: row.id, action });
    if (!data) return;
    const saved = data.service;
    setRows((prev) => (data.created ? [...prev, saved].sort((a, b) => a.name.localeCompare(b.name)) : prev.map((r) => (r.id === saved.id ? saved : r))));
    setNotice(
      {
        publish: `${row.name} is live on your booking page.`,
        resume: `${row.name} takes new bookings again.`,
        pause: `${row.name} is paused. New bookings stop; existing ones stay as they are.`,
        archive: `${row.name} is archived. Its past bookings and documents are kept.`,
        unarchive: `${row.name} is back, paused. Resume it when you want new bookings.`,
        duplicate: `A copy of ${row.name} is saved as a draft. Edit it, then publish.`,
      }[action]
    );
    if (action === "duplicate") openEdit(saved);
    router.refresh();
  }

  function share(row: ServiceRow) {
    if (!bookingUrl) return;
    const link = `${bookingUrl}?service=${row.id}`;
    navigator.clipboard?.writeText(link).then(
      () => {
        setCopied(row.id);
        window.setTimeout(() => setCopied(null), 2500);
      },
      () => setCopied(null)
    );
  }

  const quotation = form.action === "quotation";
  const chip = (on: boolean) =>
    `tap flex min-h-[40px] items-center whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
      on ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
    }`;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <label className="flex h-11 w-full items-center gap-2.5 rounded-control bg-white px-3.5 ring-1 ring-line focus-within:ring-2 focus-within:ring-teal lg:max-w-[360px]">
          <span className="sr-only">Find a service</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Which service are you looking for?"
            className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-neutral-500 lg:text-[14px]"
          />
        </label>
        {editing === null && (
          <button type="button" onClick={openNew} className="tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal px-4 text-[13.5px] font-bold text-white hover:bg-teal-hover">
            Add a service
          </button>
        )}
      </div>

      <nav aria-label="Show services" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
        {SHOW.filter(([k]) => k === "all" || k === "live" || counts[k] > 0).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(k)} className={chip(show === k)}>
            {label}
            <span className="num ml-1.5 text-neutral-600">{counts[k]}</span>
          </button>
        ))}
      </nav>

      {error && <p className="rounded-[12px] bg-danger-tint px-4 py-3 text-sm font-semibold text-danger-ink" role="alert">{error}</p>}
      {notice && !error && (
        <p className="rounded-[12px] bg-teal-50 px-4 py-3 text-sm font-semibold text-teal-800" role="status">
          {notice}
          {!hoursSet && notice.startsWith("Published.") && (
            <>
              {" "}
              <Link href="/availability" className="underline underline-offset-4">
                Set my working hours
              </Link>
            </>
          )}
        </p>
      )}

      {editing !== null && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="flex flex-col gap-5 rounded-[20px] border border-line-brand bg-white p-5">
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 font-sans text-[17px] font-semibold text-ink-heading">How would you like customers to get this service?</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {CHOICES.map((c) => (
                  <button
                    key={c.action}
                    type="button"
                    aria-pressed={form.action === c.action}
                    onClick={() => choose(c.action)}
                    className={`tap flex flex-col items-start gap-1 rounded-[14px] border-[1.5px] px-3.5 py-3 text-left ${form.action === c.action ? "border-teal bg-teal-50" : "border-line bg-white hover:border-teal-brand"}`}
                  >
                    <span className="text-[14px] font-bold text-ink">{CUSTOMER_ACTION_LABEL[c.action]}</span>
                    <span className="text-[12.5px] leading-snug text-neutral-600">{c.detail}</span>
                  </button>
                ))}
              </div>
              {form.action === "appointment" && (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <button type="button" aria-pressed={form.model === "fixed_slot"} onClick={() => set("model", "fixed_slot")} className={chip(form.model === "fixed_slot")}>
                    One customer at a time
                  </button>
                  <button type="button" aria-pressed={form.model === "class_session"} onClick={() => set("model", "class_session")} className={chip(form.model === "class_session")}>
                    A class with seats
                  </button>
                </div>
              )}
            </fieldset>

            <Field id="svc-name" label="What is it called?" value={form.name} onChange={(v) => set("name", v)} placeholder="Import consultation" />
            <Field id="svc-desc" label="What does the customer get?" value={form.description} onChange={(v) => set("description", v)} placeholder="One hour on your shipment, duties and paperwork" />

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-xs font-bold text-ink-muted">How the price reads</legend>
              <div className="flex flex-wrap gap-1.5">
                {PRICE_MODES[form.action].map(([m, label]) => (
                  <button key={m} type="button" aria-pressed={form.priceMode === m} onClick={() => set("priceMode", m)} className={chip(form.priceMode === m)}>
                    {label}
                  </button>
                ))}
              </div>
              {(form.priceMode === "fixed" || form.priceMode === "from") && (
                <Field
                  id="svc-price"
                  label={form.priceMode === "from" ? "Lowest price, in GHS" : `Price in GHS${form.model === "class_session" ? ", for one seat" : ""}`}
                  value={form.price}
                  onChange={(v) => set("price", v)}
                  placeholder="1,500"
                  numeric
                />
              )}
              {form.priceMode === "quote" && <p className="text-[12.5px] text-neutral-600">Customers see Price on quotation. You agree the price with each one.</p>}
            </fieldset>

            {!quotation && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="svc-duration" label="How long it takes, in minutes" value={form.durationMinutes} onChange={(v) => set("durationMinutes", v)} placeholder="60" numeric />
                <Field id="svc-buffer" label="Gap after, in minutes" value={form.bufferMinutes} onChange={(v) => set("bufferMinutes", v)} placeholder="0" numeric />
              </div>
            )}

            {form.action === "request" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id="svc-travel" label="Travel fee in GHS" value={form.travelFee} onChange={(v) => set("travelFee", v)} placeholder="60" numeric />
                <Field id="svc-areas" label="Where you go" value={form.areas} onChange={(v) => set("areas", v)} placeholder="Within Accra" />
              </div>
            )}

            {quotation ? (
              <Field
                id="svc-deposit-pct"
                label="Deposit when they accept your quotation, in percent"
                value={form.depositPercent}
                onChange={(v) => set("depositPercent", v)}
                placeholder="30"
                numeric
              />
            ) : (
              form.priceMode !== "free" && (
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-1.5 text-[13px] font-semibold text-neutral-700">Deposit to hold the time</legend>
                  <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Deposit">
                    {DEPOSIT_MODES.filter(([m]) => form.priceMode === "fixed" || m === "none" || m === "fixed").map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={form.depositMode === m}
                        onClick={() => set("depositMode", m)}
                        className={`tap min-h-[44px] rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
                          form.depositMode === m ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {form.depositMode === "fixed" && (
                    <Field id="svc-deposit" label="Deposit, in GHS" value={form.depositAmount} onChange={(v) => set("depositAmount", v)} placeholder="200" numeric />
                  )}
                  {form.depositMode === "percent" && (
                    <>
                      <Field id="svc-deposit-share" label="Share of the price, in percent" value={form.depositPercent} onChange={(v) => set("depositPercent", v)} placeholder="30" numeric />
                      {Number(form.price) > 0 && Number(form.depositPercent) > 0 && (
                        <p className="text-[12.5px] text-neutral-600">
                          {formatGHS(Math.round(Number(form.price) * Number(form.depositPercent)) / 100)} deposit, {formatGHS(Number(form.price) - Math.round(Number(form.price) * Number(form.depositPercent)) / 100)} paid after.
                        </p>
                      )}
                    </>
                  )}
                  {form.depositMode === "full" && <p className="text-[12.5px] text-neutral-600">Customers pay the whole price to hold the time.</p>}
                  {form.priceMode === "from" && <p className="text-[12.5px] text-neutral-600">With a starting price, a deposit can only be a fixed amount, because the final price is agreed later.</p>}
                </fieldset>
              )
            )}

            {team.length > 1 && form.model !== "class_session" && (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1.5 text-[13px] font-semibold text-neutral-700">Who can do it</legend>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    aria-pressed={form.providerIds.length === 0}
                    onClick={() => set("providerIds", [])}
                    className={`tap min-h-[44px] rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
                      form.providerIds.length === 0 ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700"
                    }`}
                  >
                    Everyone
                  </button>
                  {team.map((m) => {
                    const on = form.providerIds.includes(m.membershipId);
                    return (
                      <button
                        key={m.membershipId}
                        type="button"
                        aria-pressed={on}
                        onClick={() => set("providerIds", on ? form.providerIds.filter((x) => x !== m.membershipId) : [...form.providerIds, m.membershipId])}
                        className={`tap min-h-[44px] rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
                          on ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700"
                        }`}
                      >
                        {m.name.split(/\s+/)[0]}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[12.5px] text-neutral-600">Customers only see free times for the people you pick. Bookings already made stay with whoever has them.</p>
              </fieldset>
            )}
            {form.model === "class_session" && <p className="text-[12.5px] text-neutral-600">Schedule each class below once it is published.</p>}

            <div className="flex flex-wrap gap-2.5">
              <button type="button" onClick={() => save(false)} disabled={busy} className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal px-5 text-[13.5px] font-bold text-white hover:bg-teal-hover disabled:opacity-60">
                {busy ? "Saving" : editing === "new" ? "Publish this service" : "Save changes"}
              </button>
              {editing === "new" && (
                <button type="button" onClick={() => save(true)} disabled={busy} className="tap inline-flex min-h-[44px] items-center rounded-control border-[1.5px] border-line-brand bg-white px-4 text-[13.5px] font-bold text-teal-800 disabled:opacity-60">
                  Save as draft
                </button>
              )}
              <button type="button" onClick={() => setEditing(null)} className="tap inline-flex min-h-[44px] items-center rounded-control px-4 text-[13.5px] font-bold text-neutral-700">
                Not now
              </button>
            </div>
          </div>
          <Preview form={form} businessName={businessName} placeNames={placeNames} />
        </div>
      )}

      {rows.length === 0 && editing === null ? (
        <EmptyState
          title="Let customers book or request what you do."
          detail="Add your first service. Your booking page stays empty until one is published."
          action={
            <button type="button" onClick={openNew} className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal px-4 text-[13.5px] font-bold text-white hover:bg-teal-hover">
              Add your first service
            </button>
          }
        />
      ) : visible.length === 0 && rows.length > 0 ? (
        <p className="rounded-[16px] bg-white px-5 py-6 text-[13.5px] text-neutral-600">No services match. Clear the search or pick another filter.</p>
      ) : (
        <ul className="flex flex-col overflow-hidden rounded-[20px] border border-line-brand bg-white">
          {visible.map((row) => {
            const pub = PUBLICATION[row.publication];
            const action = customerActionOf(row.bookingModel, row.home.enabled);
            return (
              <li key={row.id} className="flex flex-col gap-3 border-b border-neutral-100 px-5 py-4 last:border-b-0 lg:flex-row lg:items-center">
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <strong className="text-[15px] text-ink">{row.name}</strong>
                    <StatusPill tone={pub.tone}>{pub.text}</StatusPill>
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-neutral-600">
                    <strong className="num text-teal-800">{priceText(row.priceMode, row.price, formatGHS)}{row.bookingModel === "class_session" && row.priceMode !== "free" ? " a seat" : ""}</strong>
                    <span>{row.bookingModel === "class_session" ? "Class with seats" : CUSTOMER_ACTION_LABEL[action]}</span>
                    {row.bookingModel !== "quote_first" && <span>{minutes(row.durationMinutes)}{row.bufferMinutes > 0 ? `, ${row.bufferMinutes} min gap` : ""}</span>}
                    {row.depositAmount !== null && <span className="num">{formatGHS(row.depositAmount)} deposit</span>}
                    {row.home.enabled && row.home.areas && <span>{row.home.areas}</span>}
                  </span>
                </span>
                <span className="flex flex-wrap gap-1.5">
                  <RowButton onClick={() => openEdit(row)} disabled={busy}>Edit</RowButton>
                  {row.publication === "live" && bookingUrl && (
                    <>
                      <a href={`${bookingUrl}?service=${row.id}`} target="_blank" rel="noopener noreferrer" className={rowButton}>
                        Preview
                      </a>
                      <RowButton onClick={() => share(row)} disabled={busy}>{copied === row.id ? "Link copied" : "Copy link"}</RowButton>
                    </>
                  )}
                  {row.publication === "draft" && <RowButton onClick={() => act(row, "publish")} disabled={busy}>Publish</RowButton>}
                  {row.publication === "live" && <RowButton onClick={() => act(row, "pause")} disabled={busy}>Pause</RowButton>}
                  {row.publication === "paused" && <RowButton onClick={() => act(row, "resume")} disabled={busy}>Resume</RowButton>}
                  {row.publication !== "archived" && <RowButton onClick={() => act(row, "duplicate")} disabled={busy}>Duplicate</RowButton>}
                  {(row.publication === "paused" || row.publication === "draft") && <RowButton onClick={() => act(row, "archive")} disabled={busy}>Archive</RowButton>}
                  {row.publication === "archived" && <RowButton onClick={() => act(row, "unarchive")} disabled={busy}>Restore</RowButton>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const rowButton =
  "tap inline-flex min-h-[44px] items-center rounded-control border-[1.5px] border-line-brand bg-white px-3.5 text-[13px] font-bold text-teal-800 hover:border-teal-brand disabled:opacity-60";

function RowButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={rowButton}>
      {children}
    </button>
  );
}

function Field({ id, label, value, onChange, placeholder, numeric = false }: { id: string; label: string; value: string; onChange: (v: string) => void; placeholder: string; numeric?: boolean }) {
  return (
    <div>
      <label htmlFor={id} className="text-xs font-bold text-ink-muted">
        {label}
      </label>
      <input
        id={id}
        value={value}
        inputMode={numeric ? "decimal" : undefined}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`mt-1.5 min-h-[44px] w-full rounded-control border border-line-strong bg-surface px-4 text-base font-semibold text-ink outline-none placeholder:font-medium placeholder:text-slate-grey focus:border-teal sm:text-[14px] ${numeric ? "num" : ""}`}
      />
    </div>
  );
}

// What a customer sees on the booking page as the form is filled in. Times
// are not invented here: they come from availability.
function Preview({ form, businessName, placeNames }: { form: Form; businessName: string; placeNames: string[] }) {
  const mins = Number(form.durationMinutes) || 0;
  const price = form.price.trim() === "" ? null : Number(form.price);
  const priceN = price ?? 0;
  const deposit =
    form.depositMode === "fixed" && form.depositAmount.trim() !== ""
      ? Number(form.depositAmount)
      : form.depositMode === "percent" && priceN > 0
        ? Math.round(priceN * Number(form.depositPercent || 0)) / 100
        : form.depositMode === "full" && priceN > 0
          ? priceN
          : null;
  const quotation = form.action === "quotation";
  const button = quotation
    ? "Request a quote"
    : form.action === "request"
      ? "Request a visit"
      : form.model === "class_session"
        ? "Pick a class"
        : deposit && deposit > 0
          ? `Book and pay ${formatGHS(deposit)} now`
          : "Book a time";
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-semibold text-neutral-600">What customers see</span>
      <div className="flex flex-col gap-2.5 rounded-[18px] border border-line-brand bg-white p-4 shadow-card">
        {!quotation && mins > 0 && <span className="self-start rounded-full bg-neutral-100 px-2.5 py-1 text-[12px] font-semibold text-neutral-700">{minutes(mins)}</span>}
        <strong className="text-[15px] text-ink">{form.name.trim() || "Your service"}</strong>
        {form.description.trim() && <span className="text-[13px] text-neutral-700">{form.description}</span>}
        {(businessName || placeNames.length > 0) && <span className="text-xs text-neutral-600">{[businessName, placeNames.join(", ")].filter(Boolean).join(" · ")}</span>}
        <span className="flex flex-wrap items-center gap-2">
          <strong className="num text-[15px] text-ink">{priceText(form.priceMode, price !== null && !Number.isNaN(price) ? price : form.priceMode === "free" ? 0 : null, formatGHS)}</strong>
          {!quotation && deposit !== null && deposit > 0 && <span className="num rounded-full bg-teal-100 px-2 py-0.5 text-[12px] font-bold text-teal-800">{formatGHS(deposit)} deposit</span>}
        </span>
        <span className="flex min-h-[40px] items-center justify-center rounded-control bg-teal px-3 text-[13px] font-bold text-white">{button}</span>
      </div>
    </div>
  );
}
