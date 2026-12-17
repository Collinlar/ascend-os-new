import Link from "next/link";
import type { ReactNode } from "react";
import type { InventoryTab } from "@/lib/nav/modules";
import { isBelowZero, isLow, isOut, type StockLine } from "@/lib/domains/inventory";

// Pieces of the Inventory workspace (Inventory Experience spec v1.0).
// Server-rendered: every filter, view and page is a link, so a phone on a
// slow connection gets 50 rows of HTML and nothing to run.

export type StockView = "levels" | "places" | "expiry" | "value";
export type ActivityView = "moves" | "counts" | "transfers";
export type Show = "all" | "low" | "out" | "held" | "untracked";
export type Sort = "name" | "available" | "recent";

export const PAGE_SIZE = 50;

export interface InvQuery {
  tab?: InventoryTab;
  view?: string;
  q?: string;
  show?: Show;
  cat?: string;
  sort?: Sort;
  page?: number;
  item?: string;
  attention?: "all";
}

/** The one way the workspace writes its own links, leaving defaults out so
 *  a plain /inventory is the Overview. */
export function invHref(p: InvQuery): string {
  const q = new URLSearchParams();
  if (p.tab && p.tab !== "overview") q.set("tab", p.tab);
  if (p.view) q.set("view", p.view);
  if (p.q) q.set("q", p.q);
  if (p.show && p.show !== "all") q.set("show", p.show);
  if (p.cat) q.set("cat", p.cat);
  if (p.sort && p.sort !== "name") q.set("sort", p.sort);
  if (p.page && p.page > 1) q.set("page", String(p.page));
  if (p.item) q.set("item", p.item);
  if (p.attention) q.set("attention", p.attention);
  const s = q.toString();
  return s ? `/inventory?${s}` : "/inventory";
}

export function qty(n: number) {
  return Number.isInteger(n) ? n.toLocaleString("en-GH") : n.toLocaleString("en-GH", { maximumFractionDigits: 3 });
}

export function when(iso: string) {
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
}

export function day(d: string) {
  return new Date(d.length === 10 ? d + "T12:00:00" : d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

/** A product's state in words, never colour alone. Untracked is its own
 *  state: Ascend does not know the quantity, which is not the same as none. */
export function StatusPill({ line, low }: { line: StockLine; low?: boolean }) {
  const pill = "whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-bold";
  if (!line.tracked) return <span className={`${pill} bg-neutral-100 text-neutral-700`}>Not counted</span>;
  if (isBelowZero(line)) return <span className={`${pill} bg-danger-tint text-danger-ink`}>Below zero</span>;
  if (isOut(line)) return <span className={`${pill} bg-danger-tint text-danger-ink`}>Out</span>;
  if (low ?? isLow(line)) return <span className={`${pill} bg-gold-100 text-gold-700`}>Low</span>;
  return <span className={`${pill} bg-teal-50 text-teal-800`}>In stock</span>;
}

/** Views inside a destination (Stock levels, By place, Expiry, Value). */
export function ViewSwitch({ label, views }: { label: string; views: Array<{ label: string; href: string; current: boolean }> }) {
  if (views.length < 2) return null;
  return (
    <nav aria-label={label} className="-mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
      {views.map((v) => (
        <Link
          key={v.href}
          href={v.href}
          aria-current={v.current ? "page" : undefined}
          className={`tap flex min-h-[40px] flex-none items-center whitespace-nowrap rounded-chip px-3.5 text-[13px] font-semibold ${
            v.current ? "bg-teal-700 text-white" : "border border-line-brand bg-white text-neutral-700 hover:border-teal-brand"
          }`}
        >
          {v.label}
        </Link>
      ))}
    </nav>
  );
}

export type Severity = "now" | "review" | "note";

export interface AttentionItem {
  key: string;
  severity: Severity;
  title: string;
  detail?: string;
  action: { label: string; href: string };
}

const SEVERITY: Record<Severity, { word: string; cls: string; rank: number }> = {
  now: { word: "Fix now", cls: "bg-danger-tint text-danger-ink", rank: 0 },
  review: { word: "Review", cls: "bg-gold-100 text-gold-700", rank: 1 },
  note: { word: "Good to know", cls: "bg-teal-50 text-teal-800", rank: 2 },
};

export function sortAttention(items: AttentionItem[]) {
  return [...items].sort((a, b) => SEVERITY[a.severity].rank - SEVERITY[b.severity].rank);
}

/** One list instead of a stack of banners (spec 5.3): the three most
 *  pressing by default, the rest one tap away. Each says how pressing it is
 *  in a word as well as a colour. */
export function AttentionList({ items, all, moreHref, lessHref }: { items: AttentionItem[]; all: boolean; moreHref: string; lessHref: string }) {
  const sorted = sortAttention(items);
  const shown = all ? sorted : sorted.slice(0, 3);
  return (
    <section aria-labelledby="attention-h" className="mb-6">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 id="attention-h" className="font-heading text-[17px] font-bold text-ink-heading">
          Needs your attention
          {sorted.length > 0 && <span className="num ml-2 text-[14px] font-semibold text-neutral-500">{sorted.length}</span>}
        </h2>
        {sorted.length > 3 &&
          (all ? (
            <Link href={lessHref} className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-800">
              Show the top three
            </Link>
          ) : (
            <Link href={moreHref} className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-800">
              Show all {sorted.length}
            </Link>
          ))}
      </div>
      {sorted.length === 0 ? (
        <p className="rounded-[18px] border border-line-brand bg-white px-5 py-4 text-[14px] text-neutral-700">No stock issues need your attention right now.</p>
      ) : (
        <ul className="overflow-hidden rounded-[18px] border border-line-brand bg-white">
          {shown.map((a, i) => (
            <li key={a.key} className={i ? "border-t border-neutral-100" : ""}>
              <Link href={a.action.href} className="tap flex items-center gap-3 px-5 py-3.5 hover:bg-neutral-50 sm:gap-4">
                <span className={`hidden w-[104px] flex-none rounded-full px-2.5 py-0.5 text-center text-[11.5px] font-bold sm:block ${SEVERITY[a.severity].cls}`}>
                  {SEVERITY[a.severity].word}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-semibold text-ink">
                    <span className={`mr-2 rounded-full px-2 py-0.5 text-[11px] font-bold sm:hidden ${SEVERITY[a.severity].cls}`}>{SEVERITY[a.severity].word}</span>
                    {a.title}
                  </span>
                  {a.detail && <span className="mt-0.5 block text-[12.5px] text-neutral-600">{a.detail}</span>}
                </span>
                <span className="hidden flex-none items-center gap-1 text-[13.5px] font-bold text-teal-800 sm:flex">
                  {a.action.label}
                  <span aria-hidden>›</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The one Intelligence entry on Inventory (spec 9.1). It invites; it never
 *  states a finding Ascend has not worked out, and it carries no price: the
 *  offer and its price live in Reports, read from the price registry. */
export function IntelligenceEntry({ held }: { held: boolean }) {
  return (
    <section
      aria-labelledby="intel-h"
      className="mt-6 flex flex-col gap-4 rounded-[18px] border border-line-brand bg-white px-5 py-5 sm:flex-row sm:items-end sm:justify-between sm:px-6"
    >
      <div className="max-w-xl">
        <p className="text-[11px] font-semibold uppercase tracking-eyebrow text-teal-800">Ascend Intelligence</p>
        <h2 id="intel-h" className="mt-1 font-heading text-[20px] font-extrabold leading-[1.2] text-ink-heading">
          Make every cedi invested in stock count.
        </h2>
        <p className="mt-1.5 text-[14px] leading-[1.6] text-neutral-700">
          {held
            ? "Included in your Ascend Intelligence: what is selling, what is tying up your money and what to purchase next."
            : "Understand what is selling, what is tying up your money and what to purchase next."}
        </p>
      </div>
      <Link
        href="/reports/inventory"
        className="tap inline-flex min-h-[44px] flex-none items-center justify-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800"
      >
        {held ? "Open my stock insights" : "Explore insights"}
      </Link>
    </section>
  );
}

/** Previous and next for a long list, saying exactly which rows show. */
export function Pager({ page, total, href }: { page: number; total: number; href: (page: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (total === 0) return null;
  const from = (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[13px] text-neutral-600">
      <span className="num">
        {pages > 1 ? `Showing ${qty(from)} to ${qty(to)} of ${qty(total)}` : `${qty(total)} ${total === 1 ? "product" : "products"}`}
      </span>
      {pages > 1 && (
        <span className="flex gap-2">
          {page > 1 && (
            <Link href={href(page - 1)} className="tap inline-flex min-h-[44px] items-center rounded-control border border-line-brand bg-white px-3.5 font-semibold text-teal-800">
              Previous {PAGE_SIZE}
            </Link>
          )}
          {page < pages && (
            <Link href={href(page + 1)} className="tap inline-flex min-h-[44px] items-center rounded-control border border-line-brand bg-white px-3.5 font-semibold text-teal-800">
              Next {Math.min(PAGE_SIZE, total - page * PAGE_SIZE)}
            </Link>
          )}
        </span>
      )}
    </div>
  );
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 className="font-heading text-[17px] font-bold text-ink-heading">{children}</h2>
      {aside}
    </div>
  );
}
