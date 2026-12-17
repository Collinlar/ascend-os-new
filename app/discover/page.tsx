import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { checkPageAccess } from "@/lib/authority/page";
import { marketplace } from "@/lib/discover/marketplace";
import type { Card, Params } from "@/lib/discover/search";
import { ResultCard, SearchMetric } from "@/components/discover/DiscoverResults";

export const dynamic = "force-dynamic";
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#FFFFFF" };
export function generateMetadata({ searchParams }: { searchParams: Params }): Metadata {
  return {
    title: "Discover · Products, services and businesses | AscendSME",
    description: "Find local businesses in Ghana. Shop, request quotes and book directly with the people behind them.",
    robots: { index: !Object.values(searchParams).some(Boolean), follow: true },
  };
}

const types = { all: "All", products: "Products", services: "Services", businesses: "Businesses" };
const modes: Record<string, string> = {
  pickup: "Pickup",
  delivery: "Delivers to area",
  quote: "Request a quote",
  book: "Book directly",
  products: "Sells products",
  services: "Offers services",
};
const field = "min-h-11 min-w-0 rounded-xl border border-neutral-200 bg-white px-3 text-base text-ink";
export default async function Discover({ searchParams }: { searchParams: Params }) {
  await checkPageAccess("/discover");
  const p: Params = {};
  for (const k of ["type", "city", "category", "q", "min", "max", "sort", "mode", "page"]) {
    const v = searchParams[k];
    if (typeof v === "string" && v.trim()) p[k] = v.trim().slice(0, 100);
  }
  const data = await marketplace(p).catch(() => null);
  const intent = data?.intent ?? "all";
  const priced = intent === "products" || intent === "services";
  const link = (extra: Params) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...p, page: undefined, ...extra })) if (v) params.set(k, v);
    return "/discover" + (params.size ? "?" + params : "");
  };
  const switchTo = (type: string) =>
    link({
      type: type === "all" ? undefined : type,
      mode: undefined,
      sort: undefined,
      min: undefined,
      max: undefined,
      category: undefined,
    });
  const grid = (rows: Card[]) => (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {rows.map((r) => (
        <ResultCard row={r} area={data?.area ?? ""} key={r.listing_id} />
      ))}
    </div>
  );
  const headline = "font-heading text-2xl font-extrabold tracking-tight text-ink-heading";
  return (
    <main className="min-h-screen bg-white text-ink">
      <header className="mx-auto flex max-w-[1280px] items-center justify-between gap-3 px-4 py-5 sm:px-8">
        <Link href="/discover" className="flex flex-wrap items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/ascendsme-logo.webp" alt="AscendSME" width={110} height={24} className="h-6 w-auto" />
          <span className="text-xs font-bold uppercase tracking-widest text-teal-700">Discover</span>
        </Link>
        <Link href="/" className="shrink-0 text-sm font-semibold text-teal-800">
          List your business →
        </Link>
      </header>
      <div className="mx-auto max-w-[1280px] px-4 pb-16 sm:px-8">
        {/* @contrast-surface teal-900 */}
        <section
          className="rounded-[26px] bg-teal-900 px-4 py-6 text-white sm:px-9 sm:py-9"
          style={{ backgroundImage: "radial-gradient(circle at 94% -40%,#238678 0%,transparent 46%)" }}
        >
          {data?.shelves ? (
            <>
              <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-teal-100">
                Discover something local
              </p>
              <h1 className="font-heading text-[clamp(32px,4.3vw,56px)] font-extrabold leading-[1.08] tracking-tight">
                Whatever you need. <span className="text-teal-200">Find it here.</span>
              </h1>
              <p className="mt-3 text-base text-teal-50">
                Explore businesses{p.city ? " in and around " + p.city : " across Ghana"}. Buy and book directly.
              </p>
            </>
          ) : (
            <h1 className="font-heading text-2xl font-bold">
              {p.q ? "Results for “" + p.q + "”" : "Discover " + (intent === "all" ? "local offerings" : intent)}
            </h1>
          )}
          <nav aria-label="Search by" className="mt-5 flex flex-wrap gap-x-4 sm:gap-x-7">
            {Object.entries(types).map(([k, v]) => (
              <Link
                key={k}
                prefetch={false}
                href={switchTo(k)}
                aria-current={intent === k ? "page" : undefined}
                className={
                  "border-b-[3px] py-3 text-sm font-semibold " +
                  (intent === k
                    ? "border-teal-200 text-white"
                    : "border-transparent text-teal-100 hover:border-teal-400")
                }
              >
                {v}
              </Link>
            ))}
          </nav>
          {/* @contrast-surface white */}
          <form action="/discover" role="search" key={link({})} className="mt-3">
            <input type="hidden" name="type" value={intent} />
            <div className="grid grid-cols-[1fr_auto] gap-2 rounded-2xl bg-white p-2 sm:grid-cols-[1fr_minmax(140px,24%)_auto]">
              <input
                type="search"
                name="q"
                aria-label="Search Discover"
                defaultValue={p.q}
                maxLength={100}
                placeholder={intent === "all" ? "Try rice, a photographer or a shop name" : "Search " + intent}
                className="col-span-2 min-h-12 min-w-0 rounded-xl px-3 text-base text-ink sm:col-span-1"
              />
              <select className={field} aria-label="City or delivery area" name="city" defaultValue={p.city ?? ""}>
                <option value="">All locations</option>
                {Array.from(new Set([...(p.city ? [p.city] : []), ...(data?.places ?? [])])).map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <button className="rounded-xl bg-teal px-6 py-3 font-bold text-white">Search</button>
            </div>
            {data && !data.shelves && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <select aria-label="Category" name="category" defaultValue={p.category ?? ""} className={field}>
                  <option value="">All categories</option>
                  {data.categories.map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                {!!data.modes.length && (
                  <select name="mode" aria-label="Offering options" className={field} defaultValue={p.mode ?? ""}>
                    <option value="">All options</option>
                    {data.modes.map(
                      (m) =>
                        m && (
                          <option key={m} value={m}>
                            {modes[m]}
                          </option>
                        ),
                    )}
                  </select>
                )}
                {priced && (
                  <>
                    {["min", "max"].map((k) => (
                      <input
                        key={k}
                        type="number"
                        min="0"
                        step="0.01"
                        name={k}
                        aria-label={k + " price in Ghana cedis"}
                        defaultValue={p[k]}
                        placeholder={k === "min" ? "Min GH₵" : "Max GH₵"}
                        className={field + " w-28"}
                      />
                    ))}
                    <select aria-label="Sort results" name="sort" className={field} defaultValue={p.sort ?? ""}>
                      <option value="">Relevance</option>
                      <option value="low">Lowest price</option>
                      <option value="high">Highest price</option>
                    </select>
                  </>
                )}
                <button className="px-3 py-3 text-sm font-bold">Apply filters</button>
                <Link href="/discover" className="p-2 text-sm underline">
                  Reset
                </Link>
              </div>
            )}
          </form>
        </section>
        {!data ? (
          <section role="alert" className="py-10">
            <h2 className={headline}>We couldn’t load Discover.</h2>
            <a className="text-teal-800 underline" href={link({ page: p.page })}>
              Try again
            </a>
          </section>
        ) : (
          <>
          {data.page === 1 && <SearchMetric ticket={data.metric} />}
            {data.shelves && !!data.categories.length && (
              <nav aria-label="Categories" className="flex gap-2 overflow-x-auto py-5">
                {data.categories.map(([k, v]) => (
                  <Link
                    key={k}
                    prefetch={false}
                    href={link({ category: k })}
                    className="shrink-0 rounded-full border border-teal-100 bg-teal-50 px-4 py-3 text-sm font-semibold text-teal-900 hover:border-teal-500"
                  >
                    {v}
                  </Link>
                ))}
              </nav>
            )}
            {data.area && (
              <p className="mt-3 text-sm text-neutral-600">
                Showing businesses based in {data.area} or listing it as a delivery area. Confirm coverage with the
                business.
              </p>
            )}
            {!data.total ? (
              <section className="py-10">
                <h2 className={headline}>No matches{data.area ? " in " + data.area : ""} yet</h2>
                <p className="my-3">Try fewer words or broaden your search.</p>
                {data.area && (
                  <Link
                    className="mr-6 text-teal-800 underline"
                    href={link({ city: undefined, q: p.q?.replace(/\s+in\s+.+$/i, ""), mode: undefined })}
                  >
                    Search all locations
                  </Link>
                )}
                <Link href="/discover" className="text-teal-800 underline">
                  Explore everything
                </Link>
              </section>
            ) : data.shelves ? (
              Object.entries(data.shelves).map(
                ([k, rows]) =>
                  rows.length > 0 && (
                    <section key={k} className="mb-9 mt-5">
                      <div className="mb-4 flex items-center justify-between gap-2">
                        <h2 className={headline}>
                          {k === "businesses"
                            ? "Meet the businesses"
                            : k === "products"
                              ? "Products to discover"
                              : "Services to explore"}
                        </h2>
                        <Link href={switchTo(k)} className="shrink-0 py-2 text-sm font-bold text-teal-800">
                          View all →
                        </Link>
                      </div>
                      {grid(rows)}
                    </section>
                  ),
              )
            ) : (
              <section className="my-8">
                <h2 className={headline + " mb-4"}>
                  {data.total} {data.total === 1 ? "match" : "matches"}
                </h2>
                {grid(data.results)}
                {data.pages > 1 && (
                  <nav aria-label="Pages" className="mt-6 flex justify-center gap-5 text-teal-800">
                    {data.page > 1 && <Link href={link({ page: String(data.page - 1) })}>← Previous</Link>}
                    {data.page} / {data.pages}
                    {data.page < data.pages && <Link href={link({ page: String(data.page + 1) })}>Next →</Link>}
                  </nav>
                )}
              </section>
            )}
          </>
        )}
        <footer className="border-t border-neutral-200 py-5 text-sm leading-6 text-neutral-600">
          You buy or book directly with each business. Check final prices, stock, times and delivery at the merchant’s
          page. Sponsored results are paid placements.
        </footer>
      </div>
    </main>
  );
}
