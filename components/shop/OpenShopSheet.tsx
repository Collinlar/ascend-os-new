"use client";

// Opening the Shop (Onboarding spec v1.0, 5.2; ONB-28, ONB-29). The first
// products to go on a Shop nobody can see yet are held back until the owner
// has seen, here, what opening it means: the link customers will open, what
// goes on it, and how customers receive and pay. "Open my Shop" puts them
// on it, through the same route as Show on Shop. "Your Shop is open" is only
// said once that has worked.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { formatGHS } from "@/lib/money";
import { bulkPost } from "@/lib/catalogue/bulk-client";
import { Icon } from "@/components/shell/icons";

interface Opening {
  url: string | null;
  products: Array<{ id: string; name: string; price: number }>;
  unpriced: number;
  pickup: string[];
  deliveryAreas: string[];
  settingsSaved: boolean;
}

const SHOWN = 5;

export default function OpenShopSheet({
  businessId,
  itemIds,
  onOpened,
  onClose,
}: {
  businessId: string;
  /** The products waiting to go on the Shop. */
  itemIds: string[];
  /** Called once the Shop is open, with how many products went on it. */
  onOpened: (shown: number) => void;
  /** "Not yet": the products stay saved, off the Shop. */
  onClose: () => void;
}) {
  const [o, setO] = useState<Opening | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let gone = false;
    const q = new URLSearchParams({ businessId, ids: itemIds.slice(0, 30).join(",") });
    fetch(`/api/shop/opening?${q}`, { signal: AbortSignal.timeout(15000) })
      .then(async (r) => {
        const out = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(out.error ?? "We could not reach your Shop just now. Tap to try again.");
        if (!gone) setO(out as Opening);
      })
      .catch((e) => !gone && setLoadError(e instanceof Error && e.name !== "TimeoutError" ? e.message : "We could not reach your Shop just now. Close this and tap again."));
    return () => {
      gone = true;
    };
  }, [businessId, itemIds]);

  useEffect(() => heading.current?.focus(), [o, opened]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !busy && (opened === null ? onClose() : onOpened(opened));
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [busy, opened, onClose, onOpened]);

  async function open() {
    setBusy(true);
    setError(null);
    try {
      const out = await bulkPost(businessId, { action: "apply", ids: itemIds, change: { kind: "shop", visible: true }, openShop: true });
      setOpened(Number(out.done ?? itemIds.length));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Your Shop did not open. Tap again.");
    } finally {
      setBusy(false);
    }
  }

  const host = o?.url?.replace(/^https?:\/\//, "") ?? null;
  const preview = o?.url ? `${o.url}?preview=${itemIds.slice(0, 30).join(",")}` : null;
  const close = () => (opened === null ? onClose() : onOpened(opened));

  return (
    <div role="dialog" aria-modal="true" data-sheet aria-labelledby="open-shop-title" className="visible fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center">
      <div className="max-h-[92vh] w-full overflow-y-auto rounded-t-[20px] bg-white px-5 pb-6 pt-5 sm:max-w-md sm:rounded-[20px]">
        <div className="mb-3 flex items-start justify-between gap-3">
          <p className="pt-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-600">{opened === null ? "Open your Shop" : "Your Shop is open"}</p>
          <button type="button" onClick={close} disabled={busy} aria-label="Close" className="tap -mr-2 flex h-11 w-11 items-center justify-center rounded-control text-neutral-600 hover:bg-neutral-100">
            <Icon name="close" size={18} />
          </button>
        </div>

        {opened !== null ? (
          <div className="flex flex-col gap-4">
            <h2 id="open-shop-title" ref={heading} tabIndex={-1} className="font-heading text-[24px] font-extrabold leading-[1.15] tracking-[-0.02em] text-ink-heading outline-none">
              Customers can order from you now.
            </h2>
            <p className="text-[14.5px] leading-relaxed text-neutral-700">
              {opened} {opened === 1 ? "product is" : "products are"} on your Shop. Send the link to your WhatsApp customers and put it in your status.
            </p>
            {host && <p className="break-all rounded-control bg-teal-light px-3.5 py-3 font-mono text-[14px] text-teal-800">{host}</p>}
            <span className="flex flex-col gap-2 sm:flex-row">
              <Link href="/shop" className="tap inline-flex min-h-[48px] items-center justify-center rounded-control bg-teal px-5 text-[14.5px] font-bold text-white hover:bg-teal-hover">
                Share my Shop
              </Link>
              <button type="button" onClick={close} className="tap inline-flex min-h-[48px] items-center justify-center rounded-control border border-neutral-300 px-5 text-[14.5px] font-semibold text-ink hover:bg-neutral-100">
                Back to my products
              </button>
            </span>
          </div>
        ) : loadError ? (
          <p role="alert" className="text-[14px] text-danger-ink">{loadError}</p>
        ) : !o ? (
          <p className="py-6 text-[14px] text-neutral-600" aria-live="polite">Getting your Shop ready to show you...</p>
        ) : (
          <div className="flex flex-col gap-4">
            <h2 id="open-shop-title" ref={heading} tabIndex={-1} className="font-heading text-[24px] font-extrabold leading-[1.15] tracking-[-0.02em] text-ink-heading outline-none">
              Customers will see your Shop once you open it.
            </h2>
            <p className="text-[14px] leading-relaxed text-neutral-700">
              Your products are saved. Nobody can see your Shop until you open it, and you can hide any product or pause the Shop later.
            </p>

            <dl className="flex flex-col gap-3 rounded-card border border-neutral-200 px-4 py-3.5">
              <div>
                <dt className="text-[12px] font-semibold uppercase tracking-[0.12em] text-neutral-600">Your link</dt>
                <dd className="mt-0.5 break-all font-mono text-[14px] text-ink">{host ?? "Your Shop address is still being prepared"}</dd>
              </div>
              <div>
                <dt className="text-[12px] font-semibold uppercase tracking-[0.12em] text-neutral-600">Going on it</dt>
                <dd className="mt-1">
                  <ul className="flex flex-col gap-1">
                    {o.products.slice(0, SHOWN).map((p) => (
                      <li key={p.id} className="flex justify-between gap-3 text-[14px] text-ink">
                        <span className="min-w-0 truncate">{p.name}</span>
                        <span className="flex-none font-semibold">{formatGHS(p.price)}</span>
                      </li>
                    ))}
                  </ul>
                  {o.products.length > SHOWN && <p className="mt-1 text-[13px] text-neutral-600">and {o.products.length - SHOWN} more</p>}
                  {itemIds.length > 30 && <p className="mt-1 text-[13px] text-neutral-600">{itemIds.length} products in all</p>}
                  {o.unpriced > 0 && (
                    <p className="mt-1 text-[13px] text-neutral-600">
                      {o.unpriced} without a price {o.unpriced === 1 ? "stays" : "stay"} off until you add one.
                    </p>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] font-semibold uppercase tracking-[0.12em] text-neutral-600">How customers get their order</dt>
                <dd className="mt-0.5 text-[14px] leading-relaxed text-ink">
                  {o.pickup.length > 0 ? `Pickup at ${o.pickup.join(" or ")}.` : "No pickup."}{" "}
                  {o.deliveryAreas.length > 0 ? `Delivery to ${o.deliveryAreas.join(", ")}.` : "Delivery, with the area agreed on WhatsApp."}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] font-semibold uppercase tracking-[0.12em] text-neutral-600">How they pay</dt>
                <dd className="mt-0.5 text-[14px] leading-relaxed text-ink">They pay you when they collect or when it arrives. Nothing is taken online. You confirm every order first.</dd>
              </div>
            </dl>

            {!o.settingsSaved && (
              <Link href="/shop/settings" className="text-[14px] font-semibold text-teal underline underline-offset-2">
                Change pickup and delivery first
              </Link>
            )}

            {error && <p role="alert" className="text-[14px] text-danger-ink">{error}</p>}

            <span className="flex flex-col gap-2">
              <button
                type="button"
                onClick={open}
                disabled={busy || o.products.length === 0}
                className="tap inline-flex min-h-[48px] items-center justify-center rounded-control bg-teal px-5 text-[15px] font-bold text-white hover:bg-teal-hover disabled:opacity-60"
              >
                {busy ? "Opening your Shop..." : "Open my Shop"}
              </button>
              {preview && (
                <a href={preview} target="_blank" rel="noopener" className="tap inline-flex min-h-[48px] items-center justify-center rounded-control border border-neutral-300 px-5 text-[14.5px] font-semibold text-ink hover:bg-neutral-100">
                  See my Shop first
                </a>
              )}
              <button type="button" onClick={onClose} disabled={busy} className="tap inline-flex min-h-[44px] items-center justify-center px-5 text-[14px] font-semibold text-neutral-700 hover:text-ink">
                Not yet, keep it closed
              </button>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
