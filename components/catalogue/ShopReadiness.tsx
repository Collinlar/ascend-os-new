"use client";

// Shop readiness: what each product is missing that a customer looks for,
// and Ascend's help with the words. The merchant chooses the products and
// the fields; Ascend drafts; the merchant edits, keeps or skips each one;
// only what is kept is saved. Photos and prices are never written by
// Ascend: those rows send the merchant to the product itself.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { EmptyState } from "@/components/shell/Page";
import { formatGHS } from "@/lib/money";
import { READY_PAGE, type Gap, type Readiness } from "@/lib/catalogue/readiness";

const n = (v: number) => v.toLocaleString("en-GB");
const products = (v: number) => `${n(v)} ${v === 1 ? "product" : "products"}`;
const btn = "tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const btn2 = "tap inline-flex min-h-[44px] items-center justify-center rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand disabled:opacity-60";
const chip = (on: boolean) =>
  `tap inline-flex min-h-[40px] flex-none items-center gap-1.5 whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
    on ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
  }`;
const field = "w-full rounded-control border-[1.5px] border-neutral-200 bg-white px-3 py-2 text-[16px] text-ink focus:border-teal-700 focus:outline-none sm:text-[14px]";

const GAP_LABEL: Record<Gap, string> = { photo: "No photo", description: "No description", category: "No category", price: "No price" };
type Field = "description" | "category";

interface Draft {
  description?: string;
  category?: string;
  confidence?: "high" | "medium" | "low";
  error?: string;
  keep: boolean;
}

export default function ShopReadiness({
  businessId,
  data,
  gap,
  page,
  ids,
  sellsOnline,
  aiReady,
  covered,
}: {
  businessId: string;
  data: Readiness;
  gap: Gap | "";
  page: number;
  ids: string[];
  sellsOnline: boolean;
  aiReady: boolean;
  /** Products Ascend can still help with; null when unknown. */
  covered: number | null;
}) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [fields, setFields] = useState<Set<Field>>(new Set<Field>(gap === "category" ? ["category"] : gap === "description" ? ["description"] : ["description", "category"]));
  const [drafts, setDrafts] = useState<Map<string, Draft>>(new Map());
  const [progress, setProgress] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outOfUnits, setOutOfUnits] = useState(covered !== null && covered <= 0);

  const rows = data.rows;
  const ready = data.total - data.needing;
  const pages = Math.max(1, Math.ceil(data.matching / READY_PAGE));
  const q = (change: Record<string, string | number | null>) => {
    const p = new URLSearchParams();
    const merged = { scope: data.scope === "all" && sellsOnline ? "all" : "", gap, page: page > 1 ? page : "", ...change };
    for (const [k, v] of Object.entries(merged)) if (v !== "" && v !== null && v !== undefined && !(k === "page" && v === 1)) p.set(k, String(v));
    const s = p.toString();
    return `/products/ready${s ? `?${s}` : ""}`;
  };
  // Ascend can help with a product only where a chosen field is missing,
  // or when the merchant brought the product here on purpose.
  const helpable = (r: (typeof rows)[number]) => ids.length > 0 || r.missing.some((m) => (m === "description" || m === "category") && fields.has(m));
  const pageHelpable = rows.filter(helpable);
  const pickedList = Array.from(picked).filter((id) => rows.some((r) => r.itemId === id));
  const drafted = Array.from(drafts.entries()).filter(([, d]) => !d.error);
  const keeping = drafted.filter(([, d]) => d.keep && ((d.description ?? "").trim() || (d.category ?? "").trim()));
  const failedDrafts = Array.from(drafts.entries()).filter(([, d]) => d.error).map(([id]) => id);
  const busy = !!progress;

  async function post(body: Record<string, unknown>) {
    const res = await fetch("/api/catalogue/enrich", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ businessId, ...body }),
      signal: AbortSignal.timeout(90000),
    });
    const out = await res.json().catch(() => ({}));
    if (res.status === 402) setOutOfUnits(true);
    if (!res.ok) throw new Error(out.error ?? "That did not go through. Tap again.");
    return out;
  }

  async function draft(only?: string[]) {
    const list = only ?? pickedList;
    if (!list.length || !fields.size) return;
    setError(null);
    setNote(null);
    const next = new Map(drafts);
    try {
      for (let i = 0; i < list.length; i += 5) {
        setProgress(`Writing in your business voice: ${n(Math.min(i + 5, list.length))} of ${n(list.length)}...`);
        const out = await post({ action: "suggest", itemIds: list.slice(i, i + 5), fields: Array.from(fields) });
        for (const s of out.suggestions as Array<Draft & { itemId: string }>) {
          const row = rows.find((r) => r.itemId === s.itemId);
          next.set(s.itemId, {
            description: s.description,
            // A category is offered only where the product has none, unless chosen on purpose.
            category: s.category,
            confidence: s.confidence,
            error: s.error,
            keep: !s.error && !!row,
          });
        }
        setDrafts(new Map(next));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not draft those just now.");
    } finally {
      setProgress(null);
    }
  }

  async function save() {
    const items = keeping.map(([itemId, d]) => ({
      itemId,
      ...(fields.has("description") && d.description?.trim() ? { description: d.description.trim() } : {}),
      ...(fields.has("category") && d.category?.trim() ? { category: d.category.trim() } : {}),
    }));
    if (!items.length) return;
    setError(null);
    setNote(null);
    const total = { saved: 0, unchanged: 0, notCovered: 0, failed: 0 };
    try {
      for (let i = 0; i < items.length; i += 50) {
        setProgress(`Saving ${n(Math.min(i + 50, items.length))} of ${n(items.length)}...`);
        const out = await post({ action: "save", items: items.slice(i, i + 50) });
        total.saved += out.saved.length;
        total.unchanged += out.unchanged.length;
        total.notCovered += out.notCovered.length;
        total.failed += out.failed.length;
        if (out.notCovered.length) {
          setOutOfUnits(true);
          break;
        }
      }
      const parts = [`${products(total.saved)} improved.`];
      if (total.unchanged) parts.push(`${products(total.unchanged)} left as ${total.unchanged === 1 ? "it was" : "they were"}, nothing changed.`);
      if (total.notCovered) parts.push(`${products(total.notCovered)} not saved: your covered products ran out.`);
      if (total.failed) parts.push(`${products(total.failed)} could not be saved; open ${total.failed === 1 ? "it" : "them"} in Products.`);
      setNote(parts.join(" "));
      setDrafts(new Map());
      setPicked(new Set());
      startRefresh(() => router.refresh());
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not save those just now.");
    } finally {
      setProgress(null);
    }
  }

  const setDraft = (id: string, change: Partial<Draft>) =>
    setDrafts((prev) => {
      const next = new Map(prev);
      next.set(id, { ...(next.get(id) as Draft), ...change });
      return next;
    });

  return (
    <div className="flex max-w-[960px] flex-col gap-4">
      {/* Where things stand, in one line a person can act on. */}
      <section className="flex flex-col gap-1 rounded-[16px] border border-line-brand bg-white px-5 py-4">
        <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-600">{data.scope === "shop" ? "On your Shop" : "Everything you sell"}</span>
        <strong className="font-heading text-[22px] leading-tight text-ink">
          {data.total === 0
            ? data.scope === "shop"
              ? "Nothing on your Shop yet."
              : "No products yet."
            : data.needing === 0
              ? `All ${products(data.total)} have what customers look for.`
              : `${n(ready)} of ${products(data.total)} ready. ${n(data.needing)} need${data.needing === 1 ? "s" : ""} something.`}
        </strong>
        <span className="text-[13.5px] text-neutral-700">
          Customers look for a photo, a few words about it, a category to browse and a price. Ascend can draft the words and the category for you to check. Photos and prices are yours to add.
        </span>
        {sellsOnline && (
          <span className="mt-1 flex flex-wrap gap-2 text-[13px]">
            <Link href={q({ scope: data.scope === "shop" ? "all" : null, gap: "", page: null, ids: null })} className="font-bold text-teal-700 hover:text-teal-800">
              {data.scope === "shop" ? "Check everything you sell instead" : "Check only what is on your Shop"}
            </Link>
          </span>
        )}
      </section>

      {ids.length === 0 && data.total > 0 && (
        <nav aria-label="What is missing" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
          <Link href={q({ gap: "", page: null })} className={chip(gap === "")} aria-current={gap === "" ? "true" : undefined}>
            Needs something <span className="text-neutral-600">{n(data.needing)}</span>
          </Link>
          {(Object.keys(GAP_LABEL) as Gap[]).map((g) => (
            <Link key={g} href={q({ gap: g, page: null })} className={chip(gap === g)} aria-current={gap === g ? "true" : undefined}>
              {GAP_LABEL[g]} <span className="text-neutral-600">{n(data.counts[g])}</span>
            </Link>
          ))}
        </nav>
      )}
      {ids.length > 0 && (
        <p className="text-[13.5px] text-neutral-700">
          {products(rows.length)} you chose in Products.{" "}
          <Link href={q({ ids: null })} className="font-bold text-teal-700 hover:text-teal-800">
            See every product that needs something
          </Link>
        </p>
      )}

      {/* Ascend's help: which fields, for which products, and what it uses. */}
      {aiReady && rows.length > 0 && (
        <section aria-label="Ascend's help" className="flex flex-col gap-3 rounded-[16px] border-[1.5px] border-teal-700 bg-teal-50 px-4 py-3.5">
          <div className="flex flex-col gap-1">
            <strong className="text-[14.5px] text-ink">Let Ascend write the missing details.</strong>
            <span className="text-[13px] text-neutral-700">
              Tick the products, choose what to write, then check every word before it is saved. A product uses one of your covered products only when you save a change to it.
              {covered !== null && ` You have ${products(Math.max(0, covered))} covered.`}
            </span>
          </div>
          <fieldset className="flex flex-wrap gap-4">
            <legend className="sr-only">What to write</legend>
            {(["description", "category"] as Field[]).map((f) => (
              <label key={f} className="flex min-h-[44px] items-center gap-2 text-[14px] font-semibold text-ink">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-teal-700"
                  checked={fields.has(f)}
                  disabled={busy || drafted.length > 0}
                  onChange={() =>
                    setFields((prev) => {
                      const next = new Set(prev);
                      if (next.has(f)) next.delete(f);
                      else next.add(f);
                      return next;
                    })
                  }
                />
                {f === "description" ? "A description" : "A category"}
              </label>
            ))}
          </fieldset>
          {outOfUnits ? (
            <p className="text-[13.5px] text-ink">
              Your covered products are used up.{" "}
              <Link href="/billing/get/smart_setup_10" className="font-bold text-teal-700 hover:text-teal-800">
                Get 10 more products covered
              </Link>
              , or open a product and write its details yourself for free.
            </p>
          ) : drafted.length === 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={btn} disabled={busy || !pickedList.length || !fields.size} onClick={() => draft()}>
                {pickedList.length ? `Draft details for ${products(pickedList.length)}` : "Tick the products to improve"}
              </button>
              {pageHelpable.length > 0 && (
                <button
                  type="button"
                  className={btn2}
                  disabled={busy}
                  onClick={() => setPicked(pickedList.length === pageHelpable.length ? new Set() : new Set(pageHelpable.map((r) => r.itemId)))}
                >
                  {pickedList.length === pageHelpable.length ? "Untick them all" : `Tick all ${n(pageHelpable.length)} on this page`}
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={btn} disabled={busy || !keeping.length} onClick={save}>
                {keeping.length ? `Save ${products(keeping.length)}` : "Keep at least one to save"}
              </button>
              {failedDrafts.length > 0 && (
                <button type="button" className={btn2} disabled={busy} onClick={() => draft(failedDrafts)}>
                  Try the {failedDrafts.length === 1 ? "one" : n(failedDrafts.length)} that failed again
                </button>
              )}
              <button type="button" className={btn2} disabled={busy} onClick={() => setDrafts(new Map())}>
                Throw these drafts away
              </button>
            </div>
          )}
        </section>
      )}

      {progress && <p role="status" className="text-[14px] font-semibold text-ink">{progress}</p>}
      {error && <p role="alert" className="rounded-[12px] bg-danger-tint px-3.5 py-2.5 text-[13.5px] text-danger-ink">{error}</p>}
      {note && <p role="status" className="rounded-[12px] bg-teal-50 px-3.5 py-2.5 text-[13.5px] font-semibold text-teal-800">{note}</p>}

      {rows.length === 0 ? (
        data.total > 0 && (
          <EmptyState
            title={gap ? `Nothing here is missing ${gap === "photo" ? "a photo" : gap === "price" ? "a price" : `a ${gap}`}.` : "Every product has what customers look for."}
            detail={data.scope === "shop" ? "Keep adding photos as your stock changes." : "Put them on your Shop when you are ready."}
            action={<Link href="/products" className={btn2}>See all products</Link>}
          />
        )
      ) : (
        <ul aria-busy={refreshing} className={`overflow-hidden rounded-[16px] border border-line-brand bg-white transition-opacity ${refreshing ? "opacity-60" : ""}`}>
          {rows.map((r, i) => {
            const d = drafts.get(r.itemId);
            const canHelp = aiReady && helpable(r);
            const find = r.sku ?? r.name;
            return (
              <li key={r.itemId} className={i > 0 ? "border-t border-neutral-100" : ""}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
                  {aiReady && (
                    <input
                      type="checkbox"
                      aria-label={`Improve ${r.name}`}
                      className="h-5 w-5 flex-none accent-teal-700 disabled:opacity-30"
                      disabled={!canHelp || busy || drafted.length > 0}
                      checked={picked.has(r.itemId)}
                      onChange={() =>
                        setPicked((prev) => {
                          const next = new Set(prev);
                          if (next.has(r.itemId)) next.delete(r.itemId);
                          else next.add(r.itemId);
                          return next;
                        })
                      }
                    />
                  )}
                  {r.photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={r.photoUrl} alt="" loading="lazy" width={44} height={44} className="h-11 w-11 flex-none rounded-[10px] object-cover" />
                  ) : (
                    <span aria-hidden className="h-11 w-11 flex-none rounded-[10px] border border-dashed border-neutral-300 bg-neutral-50" />
                  )}
                  <div className="flex min-w-0 flex-1 basis-[190px] flex-col gap-1">
                    <span className="break-words text-[14px] font-semibold text-ink">{r.name}</span>
                    <span className="text-[12.5px] text-neutral-600">
                      {[r.price !== null ? formatGHS(r.price) : null, r.category, data.scope === "all" && sellsOnline ? (r.shopVisible ? "On your Shop" : "Not on your Shop") : null].filter(Boolean).join(" · ")}
                    </span>
                    {r.missing.length > 0 && (
                      <span className="flex flex-wrap gap-1.5">
                        {r.missing.map((m) => (
                          <span key={m} className="whitespace-nowrap rounded-full bg-gold-100 px-2 py-0.5 text-[11.5px] font-bold text-gold-700">
                            {GAP_LABEL[m]}
                          </span>
                        ))}
                      </span>
                    )}
                  </div>
                  <Link href={`/products?q=${encodeURIComponent(find)}`} className="tap ml-auto inline-flex min-h-[44px] flex-none items-center px-2 text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                    {r.missing.includes("photo") || r.missing.includes("price") ? "Add it myself" : "Edit it myself"}
                  </Link>
                </div>

                {/* The draft, beside what is there now. Nothing is saved until kept and saved. */}
                {d && (
                  <div className="flex flex-col gap-2.5 border-t border-neutral-100 bg-neutral-50 px-4 py-3.5 sm:px-5">
                    {d.error ? (
                      <p className="text-[13.5px] text-danger-ink">{d.error}</p>
                    ) : (
                      <>
                        <span className="flex flex-wrap items-center gap-2 text-[12.5px] text-neutral-700">
                          <span className="font-semibold">Written by Ascend from the name{r.photoUrl ? " and photo" : ""}. Check it before saving.</span>
                          {d.confidence !== "high" && <span className="rounded-full bg-gold-100 px-2 py-0.5 text-[11.5px] font-bold text-gold-700">Check this one closely</span>}
                        </span>
                        {fields.has("description") && d.description !== undefined && (
                          <label className="flex flex-col gap-1 text-[12.5px] font-semibold text-neutral-700">
                            Description{r.description ? ` (now: ${r.description.slice(0, 80)}${r.description.length > 80 ? "..." : ""})` : ""}
                            <textarea aria-label={`Description for ${r.name}`} rows={2} maxLength={600} value={d.description} onChange={(e) => setDraft(r.itemId, { description: e.target.value })} className={field} />
                          </label>
                        )}
                        {fields.has("category") && d.category !== undefined && (
                          <label className="flex flex-col gap-1 text-[12.5px] font-semibold text-neutral-700">
                            Category{r.category ? ` (now: ${r.category})` : ""}
                            <input aria-label={`Category for ${r.name}`} list="ready-categories" maxLength={60} value={d.category} onChange={(e) => setDraft(r.itemId, { category: e.target.value })} className={`${field} min-h-[44px]`} />
                          </label>
                        )}
                        <label className="flex min-h-[44px] items-center gap-2 text-[13.5px] font-semibold text-ink">
                          <input type="checkbox" aria-label={`Keep the details for ${r.name}`} className="h-5 w-5 accent-teal-700" checked={d.keep} onChange={() => setDraft(r.itemId, { keep: !d.keep })} />
                          Keep this
                        </label>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <datalist id="ready-categories">
        {data.categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      {ids.length === 0 && pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between gap-3">
          {page > 1 ? <Link href={q({ page: page - 1 })} className={btn2}>Previous page</Link> : <span />}
          <span className="text-[13px] text-neutral-700">Page {n(page)} of {n(pages)}</span>
          {page < pages ? <Link href={q({ page: page + 1 })} className={btn2}>Next page</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
