"use client";

import { useEffect, useMemo, useState } from "react";
import { formatShelfGHS } from "@/lib/money";
import { Photo, type StorefrontProduct } from "./storefront-parts";
import ReportProblem from "@/components/risk/ReportProblem";
import { DEFAULT_SETTINGS, fulfilmentFacts, promoLive, type ShopSettings } from "@/lib/shop/settings";
import { ACCENTS, DEFAULT_LOOK, type Look } from "@/lib/shop/look";

export default function StoreBrowse({
  slug,
  businessName,
  city,
  memberSince,
  places,
  products,
  onOpen,
  onAdd,
  basket,
  verified = false,
  bookable = false,
  settings = DEFAULT_SETTINGS,
  promoLink = null,
  services = [],
  serviceCount = 0,
  look = DEFAULT_LOOK,
  collections = [],
}: {
  slug: string;
  businessName: string;
  city: string | null;
  memberSince: string | null;
  places: { name: string; city: string | null }[];
  products: StorefrontProduct[];
  onOpen: (product: StorefrontProduct) => void;
  onAdd: (product: StorefrontProduct) => void;
  basket: Record<string, number>;
  verified?: boolean;
  bookable?: boolean;
  settings?: ShopSettings;
  promoLink?: { kind: "product" | "service"; id: string } | null;
  services?: Array<{ id: string; name: string; price: number; minutes: number | null; deposit: number | null }>;
  serviceCount?: number;
  /** The published look and collections (0209). */
  look?: Look;
  collections?: Array<{ id: string; name: string; featured: boolean; itemIds: string[] }>;
}) {
  const accent = ACCENTS[look.accent] ?? ACCENTS.teal;
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const picked = collections.find((c) => c.id === collectionId) ?? null;
  const retail = products.length > 0;
  const facts = fulfilmentFacts(settings, places.length > 1 ? places.map((p) => p.name) : []);
  const promoProduct = promoLink?.kind === "product" ? products.find((p) => p.id === promoLink.id) ?? null : null;
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  // Search filters (round 2, R4): sort, a price ceiling, in stock.
  const [sort, setSort] = useState<"popular" | "low" | "high" | "new">("popular");
  const [maxPrice, setMaxPrice] = useState<number | null>(null);
  const [inStock, setInStock] = useState(false);
  const priceOf = (p: StorefrontProduct) => (p.sizes?.length ? Math.min(...p.sizes.map((z) => z.price)) : p.price);
  // Ceilings that actually split this shop's list, so no chip empties it
  // or does nothing.
  const ceilings = useMemo(() => {
    const prices = products.map(priceOf);
    return [20, 50, 100, 200, 500, 1000].filter((c) => prices.some((x) => x <= c) && prices.some((x) => x > c)).slice(0, 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products]);
  const counted = products.some((p) => p.left !== undefined);
  const filtering = maxPrice !== null || inStock || sort !== "popular";

  const categories = useMemo(() => {
    const seen = new Map<string, number>();
    for (const p of products) {
      if (!p.category) continue;
      seen.set(p.category, (seen.get(p.category) ?? 0) + 1);
    }
    // Biggest first: a customer scanning chips wants the aisle with the
    // most in it, not whichever happened to be entered first.
    return Array.from(seen.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);
  }, [products]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const inPicked = picked ? new Set(picked.itemIds) : null;
    const list = products.filter((p) => {
      if (inPicked && !inPicked.has(p.id)) return false;
      if (category && p.category !== category) return false;
      if (maxPrice !== null && priceOf(p) > maxPrice) return false;
      if (inStock && p.left === 0) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.description ?? "").toLowerCase().includes(q) ||
        (p.category ?? "").toLowerCase().includes(q) ||
        (p.sizes ?? []).some((z) => z.name.toLowerCase().includes(q))
      );
    });
    const sorted = [...list];
    if (sort === "low") sorted.sort((a, b) => priceOf(a) - priceOf(b));
    else if (sort === "high") sorted.sort((a, b) => priceOf(b) - priceOf(a));
    else if (sort === "new") sorted.sort((a, b) => (b.added ?? "").localeCompare(a.added ?? ""));
    // Products arrive in popularity order, without sales volumes.
    // Sold out last, whatever the order.
    return sorted.sort((a, b) => Number(a.left === 0) - Number(b.left === 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, query, category, sort, maxPrice, inStock, picked]);

  const [limit, setLimit] = useState(40);
  useEffect(() => setLimit(40), [query, category, sort, maxPrice, inStock, picked]);

  const since = memberSince
    ? new Date(memberSince).toLocaleDateString("en-GH", { month: "long", year: "numeric" })
    : null;

  function reset() {
    setQuery("");
    setCategory(null);
    setCollectionId(null);
    setMaxPrice(null);
    setInStock(false);
    setSort("popular");
  }

  const servicesFirst = bookable && (!retail || look.layout === "services");
  const bookingSection = services.length > 0 && (
    <section id="services" className="mt-9 scroll-mt-24">
      <h2 className="font-heading text-[20px] font-medium text-ink-heading">Book with us</h2>
      <p className="mt-1 text-[14px] text-neutral-600">Pick a time on the booking page.</p>
      <div className="mt-3 flex flex-col rounded-[20px] border border-neutral-100">
        {services.map((sv) => (
          <a key={sv.id} href={`/b/${slug}?service=${sv.id}`} className="tap flex items-center gap-3 border-b border-neutral-100 px-4 py-3 last:border-b-0 hover:bg-teal-50">
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-[14.5px] font-bold text-ink">{sv.name}</span>
              <span className="text-[12.5px] text-neutral-600">
                {[
                  sv.minutes ? (sv.minutes >= 60 ? `${Math.round((sv.minutes / 60) * 10) / 10} hour${sv.minutes === 60 ? "" : "s"}` : `${sv.minutes} minutes`) : null,
                  sv.deposit ? `deposit ${formatShelfGHS(sv.deposit)} secures your slot` : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "Book a time"}
              </span>
            </span>
            <span className="num flex-none text-[14px] font-extrabold text-ink">{formatShelfGHS(sv.price)}</span>
            <span className="flex-none rounded-full bg-teal-50 px-3 py-1.5 text-[13px] font-bold text-teal-800">Book</span>
          </a>
        ))}
      </div>
      {serviceCount > services.length && <a className="tap inline-flex items-center font-bold" href={`/b/${slug}`}>View all {serviceCount} services →</a>}
    </section>
  );

  const cover = look.coverUrl ?? products.find((p) => p.image)?.image;
  return (
    <main className="mx-auto max-w-[1280px] px-4 pb-10 pt-4 sm:px-8">
      <section className="flex overflow-hidden rounded-[22px]" style={{ background: accent.tint }}>
        <div className="min-w-0 flex-1 self-center p-4 sm:p-8">
          <h1 className="break-words font-heading text-2xl font-medium leading-tight tracking-tight sm:text-4xl" style={{ color: accent.hex }}>{businessName}</h1>
          {look.summary && <p className="mt-2 line-clamp-3 text-sm text-ink sm:text-base">{look.summary}</p>}
          <a href={servicesFirst ? "#services" : "#products"} style={{ background: accent.hex }}
            className="mt-3 inline-flex min-h-[44px] items-center rounded-full bg-teal px-5 text-sm font-bold text-white">
            {servicesFirst ? "Book a service" : "Shop now"} →
          </a>
        </div>
        {cover && (
          <div className="relative w-2/5 sm:w-1/2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={cover} alt="" className={`absolute inset-0 h-full w-full ${look.coverUrl ? "object-cover" : "object-contain p-3"}`} />
          </div>
        )}
      </section>
      <nav aria-label="Explore" className="flex gap-5 overflow-x-auto whitespace-nowrap text-sm font-semibold lg:hidden">
        {bookable && retail && <a className="py-3.5" href="#services">Services</a>}
        <a className="py-3.5" href="#about">About</a>
        {retail && <a className="py-3.5" href={`/s/${slug}/track`}>Track order</a>}
      </nav>
      {promoLive(settings) && (
        // @contrast-ignore white on the deep navy ground (#0F172A), 17:1
        <div className="mt-4 flex flex-col gap-1.5 rounded-[22px] bg-navy-deep px-5 py-5 text-white sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <span className="flex min-w-0 flex-col gap-1">
            <span className="text-lg font-extrabold">{settings.promo.headline}</span>
            {settings.promo.body && <span className="text-sm leading-snug">{settings.promo.body}</span>}
          </span>
          {promoLink?.kind === "service" && (
            <a href={`/b/${slug}?service=${promoLink.id}`} className="tap mt-2 inline-flex min-h-[44px] flex-none items-center self-start rounded-full bg-white px-5 text-[14px] font-bold text-ink sm:mt-0 sm:self-auto">
              Book now
            </a>
          )}
          {promoProduct && (
            <button type="button" onClick={() => onOpen(promoProduct)} className="tap mt-2 inline-flex min-h-[44px] flex-none items-center self-start rounded-full bg-white px-5 text-[14px] font-bold text-ink sm:mt-0 sm:self-auto">
              See it
            </button>
          )}
        </div>
      )}

      {servicesFirst && bookingSection}
      {retail && (
        <section id="products" className="scroll-mt-24 pt-3 lg:pt-6">
          <div className="flex flex-wrap items-center gap-2">
            <input type="search" aria-label="Search products" placeholder="Search products, categories or sizes"
              className="h-12 min-w-0 basis-full sm:basis-60 grow rounded-full border border-neutral-200 bg-surface px-4 text-base text-ink"
              value={query} onChange={(e) => setQuery(e.target.value)} />
            {collections.length > 0 && (
              <select aria-label="Collection" className="h-12 max-w-full sm:max-w-[45%] rounded-full border border-line bg-white px-3 text-sm font-semibold"
                value={collectionId ?? ""} onChange={(e) => { reset(); setCollectionId(e.target.value || null); }}>
                <option value="">All collections</option>
                {collections.map((c) => <option key={c.id} value={c.id}>{c.featured ? "★ " : ""}{c.name}</option>)}
              </select>
            )}
          </div>
          {categories.length > 8 || (products.length > 80 && categories.length > 1) ? (
            <select aria-label="Category" className="mt-3 h-11 max-w-full rounded-full border border-line bg-white px-3 text-sm"
              value={category ?? ""} onChange={(e) => setCategory(e.target.value || null)}>
              <option value="">All categories</option>
              {categories.map((c) => <option key={c}>{c}</option>)}
            </select>
          ) : categories.length > 1 && (
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
              <Chip label="All" active={!category} onClick={() => setCategory(null)} />
              {categories.map((c) => <Chip key={c} label={c} active={category === c} onClick={() => setCategory(category === c ? null : c)} />)}
            </div>
          )}
          <div className="relative my-3 flex items-center justify-between gap-2">
            <h2 aria-live="polite" className="font-sans text-lg font-semibold">{picked?.name ?? "Shop products"} <span className="text-sm text-neutral-600">({shown.length})</span></h2>
            <details className="flex-none">
              <summary className="cursor-pointer py-3 text-sm font-bold">Sort &amp; filter{filtering ? " •" : ""}</summary>
              <div className="absolute right-0 z-20 flex w-full max-w-xs flex-wrap gap-2 rounded-panel border border-line bg-white p-3 shadow-card">
                  <label className="flex h-11 flex-none items-center gap-1.5 rounded-full border-[1.5px] border-neutral-200 bg-white pl-4 pr-2 text-[14px] font-semibold text-ink">
                    <span className="text-neutral-600">Sort</span>
                    <select
                      value={sort}
                      onChange={(e) => setSort(e.target.value as typeof sort)}
                      aria-label="Sort by"
                      className="h-full bg-transparent pr-1 font-semibold text-ink focus:outline-none"
                    >
                      <option value="popular">Popular</option>
                      <option value="low">Price, low to high</option>
                      <option value="high">Price, high to low</option>
                      <option value="new">Newest</option>
                    </select>
                  </label>
                  {ceilings.map((c) => (
                    <Chip key={c} label={`Up to GHS ${c}`} active={maxPrice === c} onClick={() => setMaxPrice(maxPrice === c ? null : c)} />
                  ))}
                  {counted && <Chip label="In stock" active={inStock} onClick={() => setInStock(!inStock)} />}

                <button className="tap text-sm font-semibold" onClick={reset}>Clear all</button>
              </div>
            </details>
          </div>
          {shown.length ? (
            <div className={`grid grid-cols-2 gap-x-3 gap-y-6 md:gap-x-5 ${look.layout === "visual" ? "lg:grid-cols-3" : "sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"}`}>
              {shown.slice(0, limit).map((product) => (
                <Tile key={product.id} product={product} slug={slug} inBasket={basket[product.id] ?? 0}
                  onOpen={() => onOpen(product)} onAdd={() => onAdd(product)} />
              ))}
            </div>
          ) : (
            <div className="py-8 text-center">No matching products. <button className="tap font-bold underline" onClick={reset}>Clear search and filters</button></div>
          )}
          {shown.length > limit && (
            <button className="tap mx-auto mt-6 block rounded-full border border-line px-5 font-bold"
              onClick={() => setLimit(limit + 40)}>Show more products ({shown.length - limit} left)</button>
          )}
        </section>
      )}
      {!servicesFirst && bookingSection}
      <section id="about" className="mt-10 scroll-mt-24 rounded-panel p-5" style={{ background: accent.tint }}>
        <h2 className="font-sans text-lg font-semibold">About {businessName}</h2>
        <p className="mb-2 text-sm">{[city, since && `On Ascend since ${since}`, verified && "Verified by AscendSME"].filter(Boolean).join(" · ")}</p>
        {look.summary && <p className="mb-3 text-sm">{look.summary}</p>}
        {retail && <div className="mb-3 flex flex-wrap gap-4 text-sm">
          {[facts.pickup, facts.delivery].map((fact) => fact && <p key={fact.title}><strong>{fact.title}</strong><br />{fact.detail}</p>)}
        </div>}
        <ReportProblem source="shop" slug={slug} businessName={businessName} />
      </section>
    </main>
  );
}

function Chip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={active ? { background: "var(--brand)" } : undefined}
      aria-pressed={active}
      className={`tap flex flex-none items-center whitespace-nowrap rounded-full border-[1.5px] px-4 text-[14px] font-semibold ${
        active ? "border-transparent bg-teal text-white" : "border-neutral-200 bg-white text-ink"
      }`}
    >
      {label}
    </button>
  );
}

function Tile({
  product,
  slug,
  inBasket,
  onOpen,
  onAdd,
}: {
  product: StorefrontProduct;
  slug: string;
  inBasket: number;
  onOpen: () => void;
  onAdd: () => void;
}) {
  const soldOut = product.left === 0;
  const full = product.left !== undefined && inBasket >= product.left;
  return (
    <div className="relative flex min-w-0 flex-col">
      <div className="relative aspect-square w-full overflow-hidden rounded-[18px]">
        <Photo product={product} sizeHint="(min-width: 1024px) 240px, (min-width: 768px) 30vw, 45vw" />
        {!soldOut && product.bestseller && (
          <span className="absolute left-2 top-2 z-10 rounded-full bg-teal-100 px-2.5 py-1 text-[12px] font-bold text-teal-800">Best seller</span>
        )}
        {soldOut && (
          <span className="absolute left-2 top-2 z-10 rounded-full bg-white/95 px-2.5 py-1 text-[12px] font-bold text-danger-ink">Sold out</span>
        )}
      </div>
      <h3 className="mt-3 break-words text-sm font-semibold leading-5 sm:text-base font-sans">
        <a className="after:absolute after:inset-0" href={`/s/${slug}?product=${product.id}`}
          onClick={(e) => {
            if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            onOpen();
          }}><span className="line-clamp-2">{product.name}</span></a>
      </h3>
      <p className="mt-auto pt-2 text-base font-extrabold">
        {product.sizes?.length ? `From ${formatShelfGHS(Math.min(...product.sizes.map((s) => s.price)))}` : formatShelfGHS(product.price)}
      </p>
      <button type="button" onClick={onAdd} disabled={full || soldOut}
        aria-label={`${product.sizes?.length ? "Choose options for" : "Add to basket"} ${product.name}`}
        className="relative mt-2 min-h-[44px] rounded-full bg-[color:var(--brand)] px-2 text-sm font-bold text-white disabled:bg-neutral-600">
        {soldOut ? "Sold out" : full ? "All in basket" : product.sizes?.length ? "Choose options" : inBasket ? `Add another · ${inBasket} in basket` : "+ Add to basket"}
      </button>
    </div>
  );
}
