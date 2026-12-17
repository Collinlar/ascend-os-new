"use client";

// Categories: rename one, merge names that mean the same thing, or take a
// category off its products. A category is the text on each product, so
// every change here moves products, and says how many before it does.
// The products are changed through the bulk route, archived ones too, so
// a product brought back later does not return under an old name.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { EmptyState } from "@/components/shell/Page";
import { applyInBatches, matchIds } from "@/lib/catalogue/bulk-client";
import type { CategoryCount, CategorySummary } from "@/lib/catalogue/categories";

const n = (v: number) => v.toLocaleString("en-GB");
const listed = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
const products = (v: number) => `${n(v)} ${v === 1 ? "product" : "products"}`;
const btn = "tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const btn2 = "tap inline-flex min-h-[44px] items-center justify-center rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand disabled:opacity-60";
const quiet = "tap inline-flex min-h-[44px] items-center px-2 text-[13.5px] font-semibold text-neutral-700 hover:text-ink";
const field = "min-h-[44px] min-w-0 flex-1 rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-[16px] text-ink focus:border-teal-700 focus:outline-none sm:text-[14px]";

/** A change waiting for "yes": move every product in `from` to `to` (null takes the category off). */
interface Pending {
  from: string[];
  to: string | null;
  question: string;
  yes: string;
}

export default function CategoryManager({ businessId, summary }: { businessId: string; summary: CategorySummary }) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { categories, none, alike } = summary;
  const byName = new Map(categories.map((c) => [c.name, c]));
  const size = (c: CategoryCount | undefined) => (c ? c.active + c.archived : 0);
  const totalIn = categories.reduce((s, c) => s + c.active, 0);
  const busy = !!progress;

  // Every product carrying each name, archived too, until none is left.
  // A category bigger than one gathering (5,000) takes more than one round.
  async function move(p: Pending) {
    setPending(null);
    setError(null);
    setNote(null);
    let moved = 0;
    let failed = 0;
    try {
      for (const name of p.from) {
        for (let round = 0; round < 10; round++) {
          const { ids } = await matchIds(businessId, { cat: name, status: "all" });
          if (ids.length === 0) break;
          const out = await applyInBatches(businessId, ids, { kind: "category", value: p.to }, (sent) =>
            setProgress(`${p.to ? `Moving into ${p.to}` : "Taking the category off"}: ${n(moved + sent)} done...`)
          );
          moved += out.done;
          failed += out.failed;
          if (out.done === 0) break;
        }
      }
      setNote(
        `${products(moved)} ${p.to ? `now in ${p.to}` : "now have no category"}.${failed ? ` ${n(failed)} could not be changed; open them from All products.` : ""}`
      );
    } catch (e) {
      const done = moved + Number((e as { done?: number }).done ?? 0);
      setError(`${e instanceof Error ? e.message : "That did not go through."}${done ? ` ${products(done)} were moved before it stopped. Tap again to finish.` : ""}`);
    } finally {
      setProgress(null);
      setRenaming(null);
      startRefresh(() => router.refresh());
    }
  }

  function askRename(from: string) {
    const to = newName.trim();
    if (!to || to === from) {
      setRenaming(null);
      return;
    }
    const c = byName.get(from);
    const into = byName.get(to);
    setPending(
      into
        ? {
            from: [from],
            to,
            question: `${to} already exists. Move the ${products(size(c))} in ${from} into ${to}? ${from} disappears.`,
            yes: `Merge into ${to}`,
          }
        : { from: [from], to, question: `Rename ${from} to ${to} on ${products(size(c))}?`, yes: `Rename to ${to}` }
    );
  }

  if (categories.length === 0) {
    return (
      <EmptyState
        title="No categories yet."
        detail="Give products a category and they group together here, on the till and on your Shop."
        action={
          none.active + none.archived > 0 ? (
            <Link href="/products?cat=__none" className={btn}>
              Sort my products into categories
            </Link>
          ) : (
            <Link href="/products/add" className={btn}>
              Add products
            </Link>
          )
        }
      />
    );
  }

  return (
    <div className="flex max-w-[860px] flex-col gap-4">
      <p className="text-[14px] leading-relaxed text-neutral-700">
        <strong className="font-semibold text-ink">{n(categories.length)} {categories.length === 1 ? "category" : "categories"}</strong> across {products(totalIn)} selling.
        {none.active > 0 && (
          <>
            {" "}
            {products(none.active)} {none.active === 1 ? "has" : "have"} none.{" "}
            <Link href="/products?cat=__none" className="font-bold text-teal-700 hover:text-teal-800">
              Sort them
            </Link>
          </>
        )}
        {summary.partial && <span className="block text-[13px] text-gold-700">Counted from your first 20,000 products.</span>}
      </p>

      {/* The change waiting for a yes, or under way. */}
      {(pending || progress) && (
        <section aria-label="Category change" className="flex flex-col gap-2 rounded-[16px] border-[1.5px] border-teal-700 bg-teal-50 px-4 py-3">
          {progress ? (
            <p role="status" className="text-[14px] font-semibold text-ink">
              {progress} Keep this page open until it finishes.
            </p>
          ) : pending ? (
            <>
              <p className="text-[14px] font-semibold text-ink">{pending.question}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btn} onClick={() => move(pending)}>
                  {pending.yes}
                </button>
                <button type="button" className={btn2} onClick={() => setPending(null)}>
                  Leave it as it is
                </button>
              </div>
            </>
          ) : null}
        </section>
      )}
      {error && <p role="alert" className="rounded-[12px] bg-danger-tint px-3.5 py-2.5 text-[13.5px] text-danger-ink">{error}</p>}
      {note && <p role="status" className="rounded-[12px] bg-teal-50 px-3.5 py-2.5 text-[13.5px] font-semibold text-teal-800">{note}</p>}

      {/* Names that read as one category: "Drinks", "drinks" and "Drink". */}
      {alike.length > 0 && (
        <section aria-labelledby="alike-title" className="rounded-[16px] border border-gold-rule/40 bg-gold-light px-4 py-3.5">
          <h2 id="alike-title" className="font-sans text-[15px] font-semibold text-ink">
            {alike.length === 1 ? "These look like one category." : `${n(alike.length)} groups look like one category each.`}
          </h2>
          <p className="mt-0.5 text-[13px] text-neutral-700">Customers see them as separate groups on the till and your Shop.</p>
          <ul className="mt-2 flex flex-col gap-2">
            {alike.map((group) => {
              const [keep, ...others] = group;
              const moving = others.reduce((s, name) => s + size(byName.get(name)), 0);
              return (
                <li key={group.join("|")} className="flex flex-col gap-2 rounded-[12px] bg-white px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <span className="min-w-0 text-[14px] text-ink">
                    {group.map((name, i) => (
                      <span key={name}>
                        {i > 0 && ", "}
                        <strong className="font-semibold">{name}</strong> <span className="text-neutral-600">({n(size(byName.get(name)))})</span>
                      </span>
                    ))}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    className={`${btn2} flex-none`}
                    onClick={() =>
                      setPending({
                        from: others,
                        to: keep,
                        question: `Move ${products(moving)} from ${listed(others)} into ${keep}?`,
                        yes: `Merge into ${keep}`,
                      })
                    }
                  >
                    Merge into {keep}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <ul aria-busy={refreshing} className={`overflow-hidden rounded-[16px] border border-line-brand bg-white transition-opacity ${refreshing ? "opacity-60" : ""}`}>
        {categories.map((c, i) => (
          <li key={c.name} className={i > 0 ? "border-t border-neutral-100" : ""}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[14.5px] font-semibold text-ink">{c.name}</span>
                <span className="text-[12.5px] text-neutral-600">
                  {products(c.active)}
                  {c.archived > 0 && ` · ${n(c.archived)} archived`}
                </span>
              </div>
              <div className="-ml-2 flex w-full flex-wrap items-center gap-1 sm:ml-0 sm:w-auto sm:flex-none">
                <Link href={`/products?cat=${encodeURIComponent(c.name)}`} className={quiet}>
                  See products
                </Link>
                <button
                  type="button"
                  disabled={busy}
                  aria-expanded={renaming === c.name}
                  className={btn2}
                  onClick={() => {
                    setRenaming(renaming === c.name ? null : c.name);
                    setNewName(c.name);
                    setPending(null);
                  }}
                >
                  Rename
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className={quiet}
                  onClick={() =>
                    setPending({
                      from: [c.name],
                      to: null,
                      question: `Take ${c.name} off ${products(size(c))}? They stay on sale with no category.`,
                      yes: "Take the category off",
                    })
                  }
                >
                  Remove
                </button>
              </div>
            </div>
            {renaming === c.name && (
              <form
                className="flex flex-col gap-2 border-t border-neutral-100 bg-neutral-50 px-4 py-3 sm:flex-row sm:px-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  askRename(c.name);
                }}
              >
                <label className="sr-only" htmlFor={`rename-${i}`}>
                  New name for {c.name}
                </label>
                <input
                  id={`rename-${i}`}
                  autoFocus
                  value={newName}
                  maxLength={60}
                  list="category-names"
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="What should it be called?"
                  className={field}
                />
                <button type="submit" className={btn} disabled={!newName.trim() || newName.trim() === c.name}>
                  {byName.has(newName.trim()) && newName.trim() !== c.name ? `Merge into ${newName.trim()}` : "Save the new name"}
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
      <datalist id="category-names">
        {categories.map((c) => (
          <option key={c.name} value={c.name} />
        ))}
      </datalist>
    </div>
  );
}
