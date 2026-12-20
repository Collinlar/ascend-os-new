"use client";

// The Products list (Products, Catalogue & Setup spec v1.0, section 5.1):
// one page of 50 from the server, with search by name, category, exact SKU
// or barcode, filters and sorting kept in the address so Back returns to
// the same view. Each product says plainly whether it is on the till and
// whether it is on the Shop; the two are never folded into one. Selecting
// changes nothing: a bulk change is chosen, counted and confirmed first.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { formatGHS } from "@/lib/money";
import { EmptyState } from "@/components/shell/Page";
import { categoryTint, monogram, tileSurface } from "@/lib/pos/tint";
import { PAGE_SIZE, filterQuery, type CatalogueFilters, type CataloguePage, type CatalogueRow } from "@/lib/catalogue/page";
import ProductEditor from "./ProductEditor";
import { applyInBatches, matchIds, needsOpening, type BulkChange } from "@/lib/catalogue/bulk-client";
import OpenShopSheet from "@/components/shop/OpenShopSheet";
import { Icon } from "@/components/shell/icons";

const n = (v: number) => v.toLocaleString("en-GB");
const chip = (on: boolean) =>
  `tap inline-flex min-h-[40px] flex-none items-center gap-1.5 whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
    on ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
  }`;
const btn = "tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const btn2 = "tap inline-flex min-h-[44px] items-center justify-center rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand disabled:opacity-60";
const field = "min-h-[44px] rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-[16px] text-ink focus:border-teal-700 focus:outline-none sm:text-[14px]";
const COLS_SHOP = "xl:grid xl:grid-cols-[28px_minmax(0,1fr)_130px_130px_130px_150px] xl:items-center xl:gap-4";
const COLS = "xl:grid xl:grid-cols-[28px_minmax(0,1fr)_130px_130px_150px] xl:items-center xl:gap-4";

type Change = BulkChange;

/** The confirm button says what will happen and to how many. */
function confirmLabel(c: Change, count: number): string {
  const what = count === 1 ? "this product" : `${n(count)} products`;
  if (c.kind === "active") return c.active ? `Bring back ${what}` : `Archive ${what}`;
  if (c.kind === "shop") return c.visible ? `Show ${what} on Shop` : `Hide ${what} from Shop`;
  return c.value ? `Move ${what}` : `Clear the category of ${what}`;
}

function priceLabel(r: CatalogueRow): string | null {
  if (r.price === null) return null;
  if (r.sizes.length === 0) return formatGHS(r.price);
  const all = r.sizes.map((s) => r.price! + s.priceDelta);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  return lo === hi ? formatGHS(lo) : `${formatGHS(lo)} to ${formatGHS(hi)}`;
}

/** Whether the till sells it, as the till itself decides (app/api/pos/catalogue). */
function tillStatus(r: CatalogueRow, tillServices: boolean): [string, string] {
  if (!r.active) return ["Archived", "bg-neutral-100 text-neutral-700"];
  if (r.price === null) return ["Hidden, no price", "bg-gold-100 text-gold-700"];
  if (r.kind === "service" && !tillServices) return ["Off the till", "bg-neutral-100 text-neutral-700"];
  return ["On the till", "bg-success-tint text-success-ink"];
}

function shopStatus(r: CatalogueRow): [string, string] {
  if (!r.active) return ["Archived", "bg-neutral-100 text-neutral-700"];
  if (r.shopVisible) return ["Published", "bg-success-tint text-success-ink"];
  return ["Not listed", "bg-neutral-100 text-neutral-700"];
}

export default function CatalogueTable({
  businessId,
  data,
  filters: f,
  sellsOnline,
  countsStock,
  tillServices,
}: {
  businessId: string;
  data: CataloguePage;
  filters: CatalogueFilters;
  sellsOnline: boolean;
  /** Inventory is there, so a tracked product links to its stock. */
  countsStock: boolean;
  tillServices: boolean;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(data.rows);
  // A refresh after a change brings the page again; show it.
  useEffect(() => setRows(data.rows), [data.rows]);
  // A row's menu closes when anything else is tapped.
  useEffect(() => {
    const close = (e: PointerEvent) => {
      document.querySelectorAll("details[data-row-menu][open]").forEach((d) => {
        if (!d.contains(e.target as Node)) d.removeAttribute("open");
      });
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState(f.q);
  // Selection: ticked rows on this page, or every product matching.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [allMatching, setAllMatching] = useState<{ ids: string[]; total: number } | null>(null);
  const [gathering, setGathering] = useState(false);
  const [pending, setPending] = useState<{ change: Change; label: string; said?: string } | null>(null);
  const [newCategory, setNewCategory] = useState("");
  const [askCategory, setAskCategory] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  // Products waiting on the owner to open their Shop (lib/shop/opening.ts).
  const [opening, setOpening] = useState<string[] | null>(null);
  // The list is fetched again after a change; until it arrives it is dimmed.
  const [refreshing, startRefresh] = useTransition();
  const refresh = () => startRefresh(() => router.refresh());

  const href = (change: Partial<CatalogueFilters>) => `/products${filterQuery(f, { page: 1, ...change })}`;
  const filtered = !!(f.q || f.cat || f.till || f.shop || f.fix || f.status !== "active");
  const selected = allMatching ? allMatching.ids : Array.from(picked);
  const count = allMatching ? allMatching.total : picked.size;
  const pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
  const first = data.total === 0 ? 0 : (f.page - 1) * PAGE_SIZE + 1;
  const last = Math.min(f.page * PAGE_SIZE, data.total);
  const pageAll = rows.length > 0 && rows.every((r) => picked.has(r.itemId));
  const cols = sellsOnline ? COLS_SHOP : COLS;

  function toggle(id: string) {
    setAllMatching(null);
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function selectAllMatching() {
    setGathering(true);
    setError(null);
    try {
      setAllMatching(await matchIds(businessId, Object.fromEntries(new URLSearchParams(filterQuery(f, { page: 1 }).slice(1)))));
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not gather those products just now.");
    } finally {
      setGathering(false);
    }
  }

  async function apply(change: Change, ids: string[], verb: string, done1?: string) {
    setPending(null);
    setError(null);
    setNote(null);
    try {
      const { done, failed } = await applyInBatches(businessId, ids, change, (sent, total) => setProgress(`${verb} ${n(sent)} of ${n(total)}...`));
      setNote(done1 && done === 1 && !failed ? done1 : `${n(done)} ${done === 1 ? "product" : "products"} changed.${failed ? ` ${n(failed)} could not be changed; open them one by one.` : ""}`);
      setPicked(new Set());
      setAllMatching(null);
      refresh();
    } catch (e) {
      const done = Number((e as { done?: number }).done ?? 0);
      if (needsOpening(e) && !done) {
        setOpening(ids);
        return;
      }
      setError(`${e instanceof Error ? e.message : "That did not go through."} ${done ? `${n(done)} were changed before it stopped.` : ""}`.trim());
      refresh();
    } finally {
      setProgress(null);
    }
  }

  // Changes on one row from its menu go through the same route as bulk.
  async function quick(row: CatalogueRow, change: Change, verb: string, said: string) {
    await apply(change, [row.itemId], verb, said);
  }

  if (data.counts.all === 0 && data.counts.archived === 0 && !filtered) return null;

  return (
    <div className="flex flex-col gap-3">
      {opening && (
        <OpenShopSheet
          businessId={businessId}
          itemIds={opening}
          onClose={() => {
            setOpening(null);
            setNote("Your Shop stays closed. Those products are still on the till.");
          }}
          onOpened={(shown) => {
            setOpening(null);
            setPicked(new Set());
            setAllMatching(null);
            setNote(`Your Shop is open with ${n(shown)} ${shown === 1 ? "product" : "products"}.`);
            refresh();
          }}
        />
      )}
      {/* Search: name or category, or an exact SKU or barcode (a scanner's Enter submits). */}
      <form
        role="search"
        className="flex flex-col gap-2 lg:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          router.push(href({ q: q.trim() }));
        }}
      >
        <label className="sr-only" htmlFor="product-search">Search by product, SKU or barcode</label>
        <input
          id="product-search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by product, SKU or barcode"
          className={`${field} min-w-0 flex-1`}
          enterKeyHint="search"
          autoComplete="off"
        />
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={btn}>Find products</button>
          <select
            aria-label="Category"
            value={f.cat}
            onChange={(e) => router.push(href({ cat: e.target.value }))}
            className={`${field} max-w-[180px]`}
          >
            <option value="">Every category</option>
            <option value="__none">No category</option>
            {data.categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            aria-label="Order"
            value={`${f.sort}:${f.dir}`}
            onChange={(e) => {
              const [sort, dir] = e.target.value.split(":") as [CatalogueFilters["sort"], CatalogueFilters["dir"]];
              router.push(href({ sort, dir }));
            }}
            className={`${field} max-w-[170px]`}
          >
            <option value="name:asc">Name, A to Z</option>
            <option value="name:desc">Name, Z to A</option>
            <option value="price:asc">Price, lowest first</option>
            <option value="price:desc">Price, highest first</option>
            <option value="new:desc">Newest first</option>
          </select>
        </div>
      </form>

      {/* Filters, each a link, so Back and a shared link keep the view. */}
      <nav aria-label="Filter products" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
        <Link scroll={false} href={href({ status: "active" })} className={chip(f.status === "active")} aria-current={f.status === "active" ? "true" : undefined}>Selling</Link>
        <Link scroll={false} href={href({ status: "archived" })} className={chip(f.status === "archived")} aria-current={f.status === "archived" ? "true" : undefined}>
          Archived {data.counts.archived > 0 && <span className="text-neutral-600">{n(data.counts.archived)}</span>}
        </Link>
        <span aria-hidden className="mx-1 w-px flex-none self-stretch bg-neutral-200" />
        <Link scroll={false} href={href({ till: f.till === "off" ? "" : "off" })} className={chip(f.till === "off")} aria-current={f.till === "off" ? "true" : undefined}>Not on the till</Link>
        {sellsOnline && (
          <>
            <Link scroll={false} href={href({ shop: f.shop === "on" ? "" : "on" })} className={chip(f.shop === "on")} aria-current={f.shop === "on" ? "true" : undefined}>On your Shop</Link>
            <Link scroll={false} href={href({ shop: f.shop === "off" ? "" : "off" })} className={chip(f.shop === "off")} aria-current={f.shop === "off" ? "true" : undefined}>Not on your Shop</Link>
          </>
        )}
        <span aria-hidden className="mx-1 w-px flex-none self-stretch bg-neutral-200" />
        {(
          [
            ["price", "No price", data.counts.price],
            ["barcode", "No barcode", data.counts.barcode],
            ["photo", "No photo", data.counts.photo],
          ] as Array<[CatalogueFilters["fix"], string, number]>
        ).map(([k, label, c]) => (
          <Link key={k} scroll={false} href={href({ fix: f.fix === k ? "" : k })} className={chip(f.fix === k)} aria-current={f.fix === k ? "true" : undefined}>
            {label} <span className="text-neutral-600">{n(c)}</span>
          </Link>
        ))}
      </nav>

      {/* Barcodes, fast (20 December 2026): scan down the shelf. */}
      {f.fix === "barcode" && data.counts.barcode > 0 && (
        <Link href="/products/barcodes" className="tap inline-flex min-h-[44px] items-center gap-1.5 self-start rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand">
          <Icon name="tag" size={16} />
          Scan barcodes for these {n(data.counts.barcode)} products
        </Link>
      )}
      {/* Picture Sync (20 December 2026): the photos for these, in one go. */}
      {f.fix === "photo" && data.counts.photo > 0 && (
        <Link href="/products/photos" className="tap inline-flex min-h-[44px] items-center gap-1.5 self-start rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand">
          <Icon name="camera" size={16} />
          Match photos to these {n(data.counts.photo)} products
        </Link>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-neutral-700">
        <span aria-live="polite">
          {data.total === 0 ? "No products" : `${n(first)} to ${n(last)} of ${n(data.total)} ${data.total === 1 ? "product" : "products"}`}
        </span>
        {filtered && (
          <Link href="/products" className="tap inline-flex min-h-[44px] items-center font-bold text-teal-700 hover:text-teal-800">
            Clear filters
          </Link>
        )}
      </div>

      {/* What is selected, and what can be done with it. Nothing changes until confirmed. */}
      {(count > 0 || progress) && (
        <section aria-label="Selected products" className="flex flex-col gap-2 rounded-[16px] border-[1.5px] border-teal-700 bg-teal-50 px-4 py-3">
          {progress ? (
            <p role="status" className="text-[14px] font-semibold text-ink">{progress}</p>
          ) : pending ? (
            <div className="flex flex-col gap-2">
              <p className="text-[14px] text-ink">
                <strong>{pending.label}</strong>
                {count > 300 && (
                  <span className="mt-1 block text-[13px] text-neutral-700">
                    Keep this page open until it finishes.
                  </span>
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btn} onClick={() => apply(pending.change, selected, pending.change.kind === "active" ? (pending.change.active ? "Bringing back" : "Archiving") : "Changing", pending.said)}>
                  {confirmLabel(pending.change, count)}
                </button>
                <button type="button" className={btn2} onClick={() => setPending(null)}>{count === 1 ? "Keep it as it is" : "Keep them as they are"}</button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-ink">
                <strong>{n(count)} selected</strong>
                {!allMatching && pageAll && data.total > rows.length && (
                  <button type="button" disabled={gathering} onClick={selectAllMatching} className="tap inline-flex min-h-[44px] items-center font-bold text-teal-700 hover:text-teal-800 disabled:opacity-60">
                    {gathering ? "Gathering every match..." : `Select all ${n(data.total)} matching`}
                  </button>
                )}
                {allMatching && allMatching.total > allMatching.ids.length && (
                  <span className="text-[12.5px] text-gold-700">Only the first {n(allMatching.ids.length)} can be changed at once.</span>
                )}
                <button type="button" onClick={() => { setPicked(new Set()); setAllMatching(null); setAskCategory(false); }} className="tap inline-flex min-h-[44px] items-center font-semibold text-neutral-700 hover:text-ink">
                  Clear selection
                </button>
              </div>
              {askCategory ? (
                <form
                  className="flex flex-col gap-2 sm:flex-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const v = newCategory.trim();
                    setAskCategory(false);
                    setPending({ change: { kind: "category", value: v || null }, label: v ? `Put ${n(selected.length)} ${selected.length === 1 ? "product" : "products"} in ${v}?` : `Take ${n(selected.length)} ${selected.length === 1 ? "product" : "products"} out of their category?` });
                  }}
                >
                  <label className="sr-only" htmlFor="bulk-category">New category</label>
                  <input id="bulk-category" list="bulk-categories" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} maxLength={60} placeholder="Which category, like Drinks?" className={`${field} min-w-0 flex-1`} />
                  <datalist id="bulk-categories">
                    {data.categories.map((c) => <option key={c} value={c} />)}
                  </datalist>
                  <button type="submit" className={btn}>Choose this category</button>
                  <button type="button" className={btn2} onClick={() => setAskCategory(false)}>Leave categories</button>
                </form>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={btn2} onClick={() => setAskCategory(true)}>Change category</button>
                  {f.status !== "archived" && selected.length <= 50 && (
                    <Link href={`/products/ready?ids=${selected.join(",")}`} className={btn2}>Improve product details</Link>
                  )}
                  {sellsOnline && (
                    <>
                      <button type="button" className={btn2} onClick={() => setPending({ change: { kind: "shop", visible: true }, label: `Show ${n(selected.length)} on your Shop? Customers can order them once they have a price.` })}>Show on Shop</button>
                      <button type="button" className={btn2} onClick={() => setPending({ change: { kind: "shop", visible: false }, label: `Hide ${n(selected.length)} from your Shop? They stay on the till.` })}>Hide from Shop</button>
                    </>
                  )}
                  {f.status === "archived" ? (
                    <button type="button" className={btn2} onClick={() => setPending({ change: { kind: "active", active: true }, label: `Bring back ${n(selected.length)}? They return to the till, and to your Shop if they were listed.` })}>Bring back</button>
                  ) : (
                    <button type="button" className={btn2} onClick={() => setPending({ change: { kind: "active", active: false }, label: `Archive ${n(selected.length)}? They leave the till and your Shop. Past sales and reports keep them.` })}>Archive</button>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {error && <p role="alert" className="rounded-[12px] bg-danger-tint px-3.5 py-2.5 text-[13.5px] text-danger-ink">{error}</p>}
      {note && <p role="status" className="rounded-[12px] bg-teal-50 px-3.5 py-2.5 text-[13.5px] font-semibold text-teal-800">{note}</p>}

      {rows.length === 0 ? (
        <EmptyState
          title={f.q ? "No products match your search." : "No products here."}
          detail={f.q ? f.status === "active" ? "Check the spelling, search by SKU or barcode, or look under Archived." : "Check the spelling, or search by SKU or barcode." : "Nothing in your catalogue fits these filters."}
          action={filtered ? <Link href="/products" className={btn2}>Clear filters</Link> : undefined}
        />
      ) : (
        <div aria-busy={refreshing} className={`overflow-hidden rounded-[16px] border border-line-brand bg-white transition-opacity ${refreshing ? "opacity-60" : ""}`}>
          <div className={`hidden bg-neutral-50 px-5 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-neutral-600 ${cols}`}>
            <span>
              <input
                type="checkbox"
                aria-label="Select every product on this page"
                checked={pageAll}
                onChange={() => {
                  setAllMatching(null);
                  setPicked(pageAll ? new Set() : new Set(rows.map((r) => r.itemId)));
                }}
                className="h-5 w-5 accent-teal-700"
              />
            </span>
            <Link scroll={false} href={href({ sort: "name", dir: f.sort === "name" && f.dir === "asc" ? "desc" : "asc", page: f.page })} className="hover:text-teal-800">
              Product {f.sort === "name" ? (f.dir === "asc" ? "↑" : "↓") : ""}
            </Link>
            <Link scroll={false} href={href({ sort: "price", dir: f.sort === "price" && f.dir === "asc" ? "desc" : "asc", page: f.page })} className="text-right hover:text-teal-800">
              Price {f.sort === "price" ? (f.dir === "asc" ? "↑" : "↓") : ""}
            </Link>
            <span>Till</span>
            {sellsOnline && <span>Shop</span>}
            <span className="sr-only">Actions</span>
          </div>
          {/* On a phone, one tick box selects the page. */}
          <label className="flex min-h-[44px] items-center gap-3 border-b border-neutral-100 px-4 text-[13px] font-semibold text-neutral-700 xl:hidden">
            <input
              type="checkbox"
              checked={pageAll}
              onChange={() => {
                setAllMatching(null);
                setPicked(pageAll ? new Set() : new Set(rows.map((r) => r.itemId)));
              }}
              className="h-5 w-5 accent-teal-700"
            />
            Select this page
          </label>
          <ul>
            {rows.map((row, i) => {
              const price = priceLabel(row);
              const [till, tillTone] = tillStatus(row, tillServices);
              const [shop, shopTone] = shopStatus(row);
              const sub = [row.sku, row.category].filter(Boolean).join(" · ");
              return (
                <li key={row.itemId} className={`${i > 0 ? "border-t border-neutral-100" : ""} ${row.active ? "" : "bg-neutral-50"}`}>
                  <div className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 sm:px-5 ${cols}`}>
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.name}`}
                      checked={allMatching ? allMatching.ids.includes(row.itemId) : picked.has(row.itemId)}
                      onChange={() => toggle(row.itemId)}
                      className="h-5 w-5 flex-none accent-teal-700"
                    />
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      {row.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={row.photoUrl} alt="" loading="lazy" width={40} height={40} className="h-10 w-10 flex-none rounded-[10px] object-cover" />
                      ) : (
                        <span aria-hidden className="flex h-10 w-10 flex-none items-center justify-center rounded-[10px] text-[11px] font-bold" style={{ ...tileSurface(row.category), color: categoryTint(row.category)[1] }}>
                          {monogram(row.name)}
                        </span>
                      )}
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-[14px] font-semibold text-ink">{row.name}</span>
                        {sub && <span className="truncate text-[12.5px] text-neutral-600">{sub}</span>}
                      </span>
                    </div>
                    <span className="hidden text-right xl:block">
                      {price ? <span className="num text-[13.5px] text-ink">{price}</span> : <span className="text-[12.5px] text-neutral-600">Not set</span>}
                    </span>
                    <span className="hidden xl:block">
                      <span className={`rounded-full px-2 py-0.5 text-[12px] font-bold ${tillTone}`}>{till}</span>
                    </span>
                    {sellsOnline && (
                      <span className="hidden xl:block">
                        <span className={`rounded-full px-2 py-0.5 text-[12px] font-bold ${shopTone}`}>{shop}</span>
                      </span>
                    )}
                    <div className="ml-auto flex flex-none gap-2 xl:ml-0 xl:w-full xl:justify-end">
                      <button type="button" onClick={() => { setEditing(editing === row.itemId ? null : row.itemId); setNote(null); }} className={btn2} aria-expanded={editing === row.itemId}>
                        Edit
                      </button>
                      <details data-row-menu className="relative">
                        <summary aria-label={`More for ${row.name}`} className="tap flex min-h-[44px] min-w-[44px] cursor-pointer list-none items-center justify-center rounded-control border-[1.5px] border-neutral-200 bg-white text-[18px] font-bold leading-none text-neutral-700 hover:border-teal-brand">
                          ⋯
                        </summary>
                        <div className="absolute right-0 z-20 mt-1 flex w-[230px] flex-col rounded-[14px] border border-neutral-200 bg-white py-1 shadow-lg">
                          {countsStock && row.trackStock && (
                            <Link href={`/inventory?tab=stock&item=${row.itemId}`} className="tap flex min-h-[44px] items-center px-4 text-[13.5px] font-semibold text-ink hover:bg-teal-50">
                              View stock
                            </Link>
                          )}
                          {sellsOnline && row.active && (
                            <button
                              type="button"
                              onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; void quick(row, { kind: "shop", visible: !row.shopVisible }, row.shopVisible ? "Hiding" : "Showing", row.shopVisible ? `${row.name} is off your Shop. It stays on the till.` : `${row.name} is on your Shop.`); }}
                              className="tap flex min-h-[44px] items-center px-4 text-left text-[13.5px] font-semibold text-ink hover:bg-teal-50"
                            >
                              {row.shopVisible ? "Hide from my Shop" : "Show on my Shop"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; setPicked(new Set([row.itemId])); setAllMatching(null); setPending({ change: { kind: "active", active: !row.active }, label: row.active ? `Archive ${row.name}? It leaves the till and your Shop. Past sales and reports keep it.` : `Bring back ${row.name}?`, said: row.active ? `${row.name} is archived. Find it under Archived.` : `${row.name} is selling again.` }); }}
                            className="tap flex min-h-[44px] items-center px-4 text-left text-[13.5px] font-semibold text-ink hover:bg-teal-50"
                          >
                            {row.active ? "Archive" : "Bring it back"}
                          </button>
                        </div>
                      </details>
                    </div>
                    {/* Below the table width: price and where it sells on a line of its own. */}
                    <div className="flex w-full flex-wrap items-center gap-1.5 pl-[84px] xl:hidden">
                      {price ? <span className="num mr-1 text-[13.5px] font-bold text-ink">{price}</span> : <span className="mr-1 text-[12.5px] text-neutral-600">No price</span>}
                      <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-bold ${tillTone}`}>{till}</span>
                      {sellsOnline && row.active && <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-bold ${shopTone}`}>Shop: {shop}</span>}
                    </div>
                  </div>
                  {editing === row.itemId && (
                    <div className="space-y-3 border-t border-neutral-100 bg-neutral-50 px-4 py-4 sm:px-[22px]">
                      <ProductEditor
                        businessId={businessId}
                        row={row}
                        sellsOnline={sellsOnline}
                        onClose={() => setEditing(null)}
                        onSaved={(updated, msg, held) => {
                          setRows((prev) => prev.map((r) => (r.itemId === updated.itemId ? updated : r)));
                          setEditing(null);
                          if (held) setOpening([updated.itemId]);
                          setNote(msg ?? `${updated.name} saved. The till picks it up on its next sync.`);
                          if (updated.active !== row.active) refresh();
                        }}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between gap-3">
          {f.page > 1 ? <Link href={href({ page: f.page - 1 })} className={btn2}>Previous page</Link> : <span />}
          <span className="text-[13px] text-neutral-700">Page {n(f.page)} of {n(pages)}</span>
          {f.page < pages ? <Link href={href({ page: f.page + 1 })} className={btn2}>Next page</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
