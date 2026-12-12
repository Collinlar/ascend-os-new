"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { primaryAction, secondaryAction } from "@/components/shell/Page";
import type { Collection } from "@/lib/shop/appearance";

// Collections (Shop spec v1.0, 6.1): named groups of products already on the
// Shop, like "Christmas gifts" or "New this week". One can be featured at
// the top of the Shop. A collection points at products; it never copies one.
// Saved collections show on the Shop straight away.

interface Product {
  id: string;
  name: string;
}

export default function CollectionsEditor({ businessId, collections, products }: { businessId: string; collections: Collection[]; products: Product[] }) {
  const [openId, setOpenId] = useState<string | null>(collections.length === 0 ? "new" : null);
  const live = collections.filter((c) => !c.archived);
  const archived = collections.filter((c) => c.archived);

  return (
    <div className="flex flex-col gap-2">
      {live.length === 0 && openId !== "new" && (
        <p className="text-[13.5px] text-neutral-700">No collections yet. Customers see your products by category until you add one.</p>
      )}
      <ul className="flex flex-col gap-2">
        {live.map((c) => (
          <li key={c.id} className="rounded-[14px] border border-neutral-200">
            {openId === c.id ? (
              <Form businessId={businessId} products={products} collection={c} onDone={() => setOpenId(null)} />
            ) : (
              <button type="button" onClick={() => setOpenId(c.id)} className="tap flex min-h-[52px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left">
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-bold text-ink">{c.name}</span>
                  <span className="block text-[12.5px] text-neutral-600">
                    {c.itemIds.length} product{c.itemIds.length === 1 ? "" : "s"}
                    {c.featured ? " · Featured at the top of your Shop" : ""}
                  </span>
                </span>
                <span className="flex-none text-[13px] font-bold text-teal-800">Edit</span>
              </button>
            )}
          </li>
        ))}
      </ul>
      {openId === "new" ? (
        <div className="rounded-[14px] border border-neutral-200">
          <Form businessId={businessId} products={products} collection={null} onDone={() => setOpenId(null)} />
        </div>
      ) : (
        <span>
          <button type="button" onClick={() => setOpenId("new")} className={secondaryAction}>
            Start a collection
          </button>
        </span>
      )}
      {archived.length > 0 && (
        <details className="pt-1">
          <summary className="tap flex min-h-[44px] cursor-pointer items-center text-[13px] font-semibold text-neutral-700">
            Taken off the Shop ({archived.length})
          </summary>
          <ul className="flex flex-col gap-1.5">
            {archived.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 text-[13.5px]">
                <span className="text-neutral-700">{c.name}</span>
                <Restore businessId={businessId} collection={c} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

async function save(businessId: string, body: Record<string, unknown>): Promise<string | null> {
  try {
    const res = await fetch("/api/shop/collections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ businessId, ...body }),
    });
    if (res.ok) return null;
    const data = await res.json().catch(() => null);
    return data?.error ?? "That did not go through. Tap again.";
  } catch {
    return "We could not reach Ascend just now. Check your connection and tap again.";
  }
}

function Restore({ businessId, collection }: { businessId: string; collection: Collection }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      {error && <span role="alert" className="text-[12.5px] text-error-dark">{error}</span>}
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const e = await save(businessId, { collectionId: collection.id, name: collection.name, archived: false });
          setBusy(false);
          if (e) setError(e);
          else router.refresh();
        }}
        className="tap min-h-[44px] px-2 text-[13px] font-bold text-teal-800"
      >
        {busy ? "Putting it back" : "Put it back on my Shop"}
      </button>
    </span>
  );
}

function Form({ businessId, products, collection, onDone }: { businessId: string; products: Product[]; collection: Collection | null; onDone: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(collection?.name ?? "");
  const [featured, setFeatured] = useState(collection?.featured ?? false);
  const [picked, setPicked] = useState<string[]>(collection?.itemIds ?? []);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const known = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => !q || p.name.toLowerCase().includes(q)).slice(0, 60);
  }, [products, query]);
  // A product taken off the Shop stays in the collection but is not shown to customers.
  const hiddenCount = picked.filter((id) => !known.has(id)).length;

  function toggle(id: string) {
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function submit(archived = false) {
    setBusy(archived ? "archive" : "save");
    setError(null);
    const e = await save(businessId, { collectionId: collection?.id, name, featured, archived, itemIds: picked });
    setBusy(null);
    if (e) {
      setError(e);
      return;
    }
    onDone();
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-3 px-3.5 py-3.5">
      <label className="flex flex-col gap-1.5">
        <span className="text-[13.5px] font-semibold text-ink">Collection name</span>
        <input
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          placeholder="What will customers see? Like: Christmas gifts"
          className="min-h-[44px] rounded-control border border-neutral-300 px-3 text-[16px] text-ink"
        />
      </label>
      <label className="flex min-h-[44px] items-center gap-2.5 text-[13.5px] text-ink">
        <input type="checkbox" checked={featured} onChange={(e) => setFeatured(e.target.checked)} className="h-5 w-5 accent-teal" />
        Feature it at the top of my Shop
      </label>
      <div className="flex flex-col gap-1.5">
        <span className="text-[13.5px] font-semibold text-ink">
          Products in it <span className="num font-normal text-neutral-600">({picked.length})</span>
        </span>
        {products.length === 0 ? (
          <p className="text-[13px] text-neutral-700">Put products on your Shop first, then group them here.</p>
        ) : (
          <>
            {products.length > 8 && (
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Which product are you looking for?"
                aria-label="Find a product"
                className="min-h-[44px] rounded-control border border-neutral-300 px-3 text-[16px] text-ink"
              />
            )}
            <ul className="flex max-h-[280px] flex-col overflow-y-auto rounded-control border border-neutral-100">
              {shown.map((p) => (
                <li key={p.id}>
                  <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 border-b border-neutral-100 px-3 text-[14px] text-ink last:border-0">
                    <input type="checkbox" checked={picked.includes(p.id)} onChange={() => toggle(p.id)} className="h-5 w-5 accent-teal" />
                    <span className="truncate">{p.name}</span>
                  </label>
                </li>
              ))}
            </ul>
            {hiddenCount > 0 && (
              <p className="text-[12.5px] text-neutral-600">
                {hiddenCount} product{hiddenCount === 1 ? " is" : "s are"} in this collection but not on your Shop, so customers do not see {hiddenCount === 1 ? "it" : "them"}.
              </p>
            )}
          </>
        )}
      </div>
      {error && <p role="alert" className="text-[13px] font-semibold text-error-dark">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy !== null} onClick={() => submit(false)} className={primaryAction}>
          {busy === "save" ? "Saving your collection" : collection ? "Save this collection" : "Add this collection"}
        </button>
        <button type="button" disabled={busy !== null} onClick={onDone} className="tap min-h-[44px] px-2 text-[13.5px] font-semibold text-neutral-700">
          Leave it as it was
        </button>
        {collection && (
          <button type="button" disabled={busy !== null} onClick={() => submit(true)} className="tap ml-auto min-h-[44px] px-2 text-[13px] font-semibold text-neutral-700 underline underline-offset-4">
            {busy === "archive" ? "Taking it off" : "Take it off my Shop"}
          </button>
        )}
      </div>
    </div>
  );
}
