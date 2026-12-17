"use client";

import { useEffect, useMemo, useState } from "react";
import { formatGHS } from "@/lib/money";
import { newClientRef } from "@/lib/ids";
import Basket, { type BasketLine } from "./Basket";
import Checkout, { type Fulfilment } from "./Checkout";
import OrderPlaced from "./OrderPlaced";
import ProductDetail from "./ProductDetail";
import StoreBrowse from "./StoreBrowse";
import { initials, type StorefrontProduct } from "./storefront-parts";
import { DEFAULT_SETTINGS, deliveryPlaceFor, fulfilmentFacts, type ShopSettings } from "@/lib/shop/settings";
import { basketShortages, cutToFit, sendingPlace } from "@/lib/shop/stock-by-place";
import { discoverRef, takeDiscoverRef } from "@/lib/discover/ref";
import { ACCENTS, DEFAULT_LOOK, type Look } from "@/lib/shop/look";
import { countVisit, visitSource } from "@/lib/shop/visit-client";

export type { StorefrontProduct } from "./storefront-parts";

// Customer Web storefront. One shop, one page, no account.
//
// The basket is a claim and nothing more: the server re-prices every line
// at placement, so a stale page or an edited request cannot change what an
// order costs. What is held here is only which items and how many.

interface Props {
  initialProductId?: string;
  previewing?: boolean;
  slug: string;
  businessName: string;
  city: string | null;
  memberSince: string | null;
  places: { id: string; name: string; city: string | null; address?: string | null }[];
  products: StorefrontProduct[];
  /** Ascend has verified who runs it (Modules M6b). */
  verified?: boolean;
  /** It takes bookings on its booking page too. */
  bookable?: boolean;
  /** Pickup, delivery, returns, contact and the promotion (round 2, R3). */
  settings?: ShopSettings;
  promoLink?: { kind: "product" | "service"; id: string } | null;
  services?: Array<{ id: string; name: string; price: number; minutes: number | null; deposit: number | null }>;
  serviceCount?: number;
  /** The published look (0209). */
  look?: Look;
  collections?: Array<{ id: string; name: string; featured: boolean; itemIds: string[] }>;
  /** Paused by the owner: browsing stays, ordering stops (0209). */
  paused?: { note: string | null } | null;
}

type View = "browse" | "product" | "basket" | "checkout" | "placed";

export default function Storefront({ initialProductId, previewing, slug, businessName, city, memberSince, places, products, verified = false, bookable = false, settings = DEFAULT_SETTINGS, promoLink = null, services = [], serviceCount = 0, look = DEFAULT_LOOK, collections = [], paused = null }: Props) {
  const accent = ACCENTS[look.accent] ?? ACCENTS.teal;
  const retail = products.length > 0;
  const [view, setView] = useState<View>(initialProductId ? "product" : "browse");
  const strip = fulfilmentFacts(settings, places.length > 1 ? places.map((p) => p.name) : []);
  const [hasBrowsed, setHasBrowsed] = useState(!initialProductId);
  const [openId, setOpenId] = useState<string | null>(initialProductId ?? null);

  // Keyed by line: the product id, or "product:size" for a product with
  // sizes, so 250ml and 500ml of one product are two lines (round 2, R4).
  const [basket, setBasket] = useState<Record<string, number>>({});

  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [fulfilment, setFulfilment] = useState<Fulfilment>(settings.pickupEnabled ? "pickup" : "merchant_delivery");
  const [address, setAddress] = useState("");
  // The delivery area the customer picks; its fee is the shop's (R3).
  const [area, setArea] = useState(settings.deliveryAreas.length === 1 ? settings.deliveryAreas[0].name : "");
  // Where to collect, when the shop has more than one place (R4).
  const [placeId, setPlaceId] = useState<string>(places[0]?.id ?? "");
  // GhanaPost GPS or a landmark, for delivery (R4).
  const [gps, setGps] = useState("");
  // Offers on WhatsApp: unticked until the customer ticks it (R4).
  const [offers, setOffers] = useState(false);

  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placed, setPlaced] = useState<{ orderId: string | null; total: number | null; deliveryFee?: number | null; trackPath?: string | null } | null>(
    null
  );
  useEffect(() => {
    if (previewing) return;
    const url = new URL(window.location.href);
    const id = view === "product" ? openId : null;
    if (url.searchParams.get("product") === id) return;
    url.hash = "";
    if (id) {
      url.searchParams.set("product", id);
      window.history.pushState(null, "", url);
    } else {
      url.searchParams.delete("product");
      window.history.replaceState(null, "", url);
    }
  }, [view, openId, previewing]);

  useEffect(() => {
    function restore() {
      const id = new URL(window.location.href).searchParams.get("product");
      if (previewing || view === "placed" || placing) return;
      setOpenId(id);
      setView(id && products.some((p) => p.id === id) ? "product" : "browse");
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [products, previewing, view, placing]);
  // Retries share one reference until the customer starts a new order.
  const [clientRef, setClientRef] = useState(() => newClientRef("order"));

  const byId = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const lines: BasketLine[] = useMemo(
    () =>
      Object.entries(basket)
        .map(([key, quantity]) => {
          const [id, sizeId] = key.split(":");
          const product = byId.get(id);
          if (!product) return null;
          const size = sizeId ? product.sizes?.find((z) => z.id === sizeId) ?? null : null;
          if (sizeId && !size) return null;
          return { key, product, size, quantity, price: size?.price ?? product.price };
        })
        .filter((l): l is BasketLine => l !== null),
    [basket, byId]
  );
  // How many of each product, whatever the size: sizes share its stock.
  const perItem = useMemo(() => {
    const m: Record<string, number> = {};
    for (const l of lines) m[l.product.id] = (m[l.product.id] ?? 0) + l.quantity;
    return m;
  }, [lines]);

  // Where the goods will leave from, and what it is short of: checkout
  // holds the basket to that place (lib/shop/stock-by-place.ts).
  const placeIds = places.map((p) => p.id);
  const sending = sendingPlace(fulfilment, placeIds, placeId, deliveryPlaceFor(settings, area || null, placeIds));
  const sendingName = places.find((p) => p.id === sending)?.name ?? businessName;
  // A delivery to an area not picked yet has no sending place to judge.
  const areaPending = fulfilment === "merchant_delivery" && settings.deliveryAreas.length > 0 && !area;
  const shortages = useMemo(
    () => (areaPending ? [] : basketShortages(perItem, byId, sending)),
    [areaPending, perItem, byId, sending]
  );
  function takeWhatIsThere() {
    setBasket((prev) => cutToFit(prev, shortages));
  }

  const itemCount = lines.reduce((n, l) => n + l.quantity, 0);
  // Cutting the basket to what a place has can empty it: back to the basket.
  useEffect(() => {
    if (view === "checkout" && itemCount === 0) setView("basket");
  }, [view, itemCount]);
  const subtotal = lines.reduce((n, l) => n + l.price * l.quantity, 0);
  // Shown here; charged by the server from the same settings.
  const deliveryFee =
    fulfilment === "merchant_delivery" ? settings.deliveryAreas.find((a) => a.name === area)?.fee ?? null : 0;

  // Every screen change is a new page as far as the customer is concerned,
  // so it starts at the top. Without this, opening a product from halfway
  // down the grid lands you halfway down the product.
  useEffect(() => {
    if (view === "browse") setHasBrowsed(true);
    window.scrollTo({ top: 0 });
  }, [view, openId]);

  // A Discover click brought them here: count the visit for the promotion
  // (round 3, P1). Silent, and never in the way.
  useEffect(() => {
    const ref = takeDiscoverRef(slug);
    // The visit itself, once per session (0209).
    countVisit(slug, "shop_view", { source: visitSource(Boolean(ref)) });
    if (!ref) return;
    fetch("/api/discover/attribute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref, slug }),
      keepalive: true,
    }).catch(() => null);
  }, [slug]);

  // The steps after it, each counted once per session.
  useEffect(() => {
    if (view === "product" && openId) countVisit(slug, "product_view", { ref: openId });
    if (view === "checkout") countVisit(slug, "checkout_start");
  }, [slug, view, openId]);

  function setQuantity(key: string, wanted: number) {
    // Never more in the basket than the shop has left of a counted product,
    // across all its sizes.
    const productId = key.split(":")[0];
    const left = byId.get(productId)?.left;
    const others = (perItem[productId] ?? 0) - (basket[key] ?? 0);
    const quantity = left === undefined ? wanted : Math.min(wanted, Math.max(0, left - others));
    setBasket((prev) => {
      const next = { ...prev };
      if (quantity <= 0) delete next[key];
      else next[key] = quantity;
      return next;
    });
  }

  function add(product: StorefrontProduct, quantity = 1, sizeId?: string) {
    const key = sizeId ? `${product.id}:${sizeId}` : product.id;
    setQuantity(key, (basket[key] ?? 0) + quantity);
  }

  async function placeOrder() {
    if (placing) return;
    setError(null);
    setPlacing(true);
    try {
      const res = await fetch("/api/shop/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          clientRef,
          customerName,
          customerPhone: phone,
          fulfilment,
          deliveryAddress: address,
          deliveryArea: fulfilment === "merchant_delivery" ? area : undefined,
          deliveryGps: fulfilment === "merchant_delivery" ? gps : undefined,
          locationId: fulfilment === "pickup" && places.length > 1 ? placeId : undefined,
          marketingOptIn: offers,
          discoverRef: discoverRef(slug),
          lines: lines.map((l) => ({ itemId: l.product.id, variantId: l.size?.id, quantity: l.quantity })),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "We could not place your order just now. Tap again.");
        return;
      }
      if (data.orderId) countVisit(slug, "order_placed", { ref: data.orderId });
      setPlaced({
        orderId: data.orderId ?? null,
        total: data.total ?? null,
        // Only a fee the shop's settings set; otherwise it is still agreed on WhatsApp.
        deliveryFee: settings.deliveryAreas.length > 0 ? Number(data.deliveryFee ?? 0) : null,
        trackPath: typeof data.trackPath === "string" ? data.trackPath : null,
      });
      setView("placed");
    } catch {
      setError("We could not reach the network just now. Tap again in a moment.");
    } finally {
      setPlacing(false);
    }
  }

  function startAgain() {
    setClientRef(newClientRef("order"));
    setBasket({});
    setPlaced(null);
    setView("browse");
  }

  const open = openId ? byId.get(openId) ?? null : null;

  return (
    <div style={{ "--brand": accent.hex } as React.CSSProperties} className={`min-h-screen bg-white ${view === "browse" && itemCount ? "pb-28" : ""}`}>
      {/* The Shop's own colour, chosen from an approved few (0209). */}
      <div aria-hidden className="h-1" style={{ background: accent.hex }} />
      {/* Identity strip. Stays on every screen so a customer four taps deep
          still knows whose shop they are in, which is the whole job of a
          page somebody reached from a forwarded link. */}
      <header className="sticky top-0 z-30 border-b border-neutral-100 bg-white">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <button
            type="button"
            onClick={() => (view === "placed" ? startAgain() : setView("browse"))}
            aria-label={`${businessName}, back to the shop front`}
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            {look.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={look.logoUrl} alt="" width={40} height={40} className="h-10 w-10 flex-none rounded-control border border-neutral-100 bg-white object-contain" />
            ) : look.accent !== "teal" ? (
              // @contrast-ignore white on the chosen accent (lib/shop/appearance.ts ACCENTS), each 5.2:1 or better
              <span className="flex h-10 w-10 flex-none items-center justify-center rounded-control text-sm font-extrabold text-white" style={{ background: accent.hex }}>
                {initials(businessName)}
              </span>
            ) : (
              <span className="flex h-10 w-10 flex-none items-center justify-center rounded-control bg-teal-light text-sm font-extrabold text-teal-dark">
                {initials(businessName)}
              </span>
            )}
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-extrabold tracking-[-0.01em] text-ink">
                {businessName}
              </span>
              <span className="block truncate text-[11.5px] font-medium text-slate-grey">
                {city || (retail ? "Shop online" : "Book a service")}
              </span>
            </span>
          </button>

          {view === "browse" && (
            <nav aria-label="Explore" className="hidden items-center gap-7 text-sm font-bold lg:flex">
              {retail && <a href="#products">Shop</a>}
              {bookable && <a href="#services">Services</a>}
              <a href="#about">About</a>
              {settings.contactLine && <a href="#contact">Contact</a>}
            </nav>
          )}
          {retail && <a href={`/s/${slug}/track`} className="hidden text-sm font-bold lg:block">Track order</a>}

          {retail && view !== "placed" && (
            <button
              type="button"
              onClick={() => setView("basket")}
              aria-label={
                itemCount > 0
                  ? `Your basket, ${itemCount} ${itemCount === 1 ? "item" : "items"}`
                  : "Your basket, empty"
              }
              className="tap relative flex h-11 w-11 flex-none items-center justify-center rounded-control border border-line bg-surface"
            >
              <svg width="19" height="19" viewBox="0 0 22 22" fill="none" aria-hidden>
                <path
                  d="M3 3h2l1.5 11.5a1.5 1.5 0 0 0 1.5 1.3h8.3a1.5 1.5 0 0 0 1.5-1.2L19 7H6"
                  stroke="#374151"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="9" cy="19" r="1.4" fill="#374151" />
                <circle cx="16.5" cy="19" r="1.4" fill="#374151" />
              </svg>
              {itemCount > 0 && (
                <span className="num absolute -right-1.5 -top-1.5 flex h-5 min-w-[20px] items-center justify-center rounded-full border-2 border-white bg-teal px-1 text-[10px] font-extrabold text-white">
                  {itemCount}
                </span>
              )}
            </button>
          )}
        </div>
      </header>

      {paused && (retail || previewing) && (
        <div role="status" className="border-b border-gold/40 bg-gold-light">
          <p className="mx-auto max-w-[1280px] px-4 py-3 text-[14px] leading-relaxed text-gold-dark sm:px-8">
            <strong className="font-bold">{businessName} is not taking orders right now.</strong> {paused.note ?? "You can still look around. Check back soon."}
          </p>
        </div>
      )}

      {(hasBrowsed || view === "browse") && (
        <div hidden={view !== "browse"}>
        <StoreBrowse
          slug={slug}
          businessName={businessName}
          city={city}
          memberSince={memberSince}
          places={places}
          products={products}
          verified={verified}
          bookable={bookable}
          settings={settings}
          promoLink={promoLink}
          services={services}
          serviceCount={serviceCount}
          look={look}
          collections={collections}
          basket={perItem}
          onOpen={(p) => {
            setOpenId(p.id);
            setView("product");
          }}
          // A product with sizes opens, so the customer picks one first.
          onAdd={(p) => {
            if (p.sizes?.length) {
              setOpenId(p.id);
              setView("product");
            } else add(p);
          }}
        />
        </div>
      )}

      {view === "product" && open && (
        <ProductDetail
          key={open.id}
          previewing={previewing}
          product={open}
          inBasket={perItem[open.id] ?? 0}
          businessName={businessName}
          slug={slug}
          settings={settings}
          places={places.map((p) => p.name)}
          suggestions={(open.goesWith ?? []).map((id) => byId.get(id)).filter((p): p is StorefrontProduct => Boolean(p) && p!.left !== 0).slice(0, 4)}
          onOpenOther={(p) => setOpenId(p.id)}
          onAdd={(quantity, sizeId) => {
            add(open, quantity, sizeId);
            setView("basket");
          }}
          onBuyNow={(quantity, sizeId) => {
            add(open, quantity, sizeId);
            setView("checkout");
          }}
          onBack={() => setView("browse")}
        />
      )}

      {view === "basket" && (
        <Basket
          lines={lines}
          subtotal={subtotal}
          onBack={() => setView("browse")}
          onSetQuantity={setQuantity}
          settings={settings}
          suggestions={(() => {
            // Goes well with: what is bought with what is in the basket,
            // not already in it, and not sold out.
            const inBasket = new Set(lines.map((l) => l.product.id));
            const score = new Map<string, number>();
            for (const l of lines) (l.product.goesWith ?? []).forEach((id, i) => score.set(id, (score.get(id) ?? 0) + 4 - i));
            return Array.from(score.entries())
              .sort((a, b) => b[1] - a[1])
              .map(([id]) => byId.get(id))
              .filter((p): p is StorefrontProduct => Boolean(p) && !inBasket.has(p!.id) && p!.left !== 0)
              .slice(0, 3);
          })()}
          onOpen={(p) => {
            setOpenId(p.id);
            setView("product");
          }}
          onAdd={(p) => (p.sizes?.length ? (setOpenId(p.id), setView("product")) : add(p))}
          onCheckout={() => setView("checkout")}
        />
      )}

      {view === "checkout" && paused && (
        <div className="mx-auto flex max-w-xl flex-col gap-3 px-5 pb-16 pt-8">
          <h1 className="font-heading text-[22px] font-extrabold text-ink-heading">{businessName} is not taking orders right now</h1>
          <p className="text-[15px] leading-relaxed text-neutral-700">{paused.note ?? "Your basket is kept on this page. Check back soon and place your order then."}</p>
          <button type="button" onClick={() => setView("basket")} className="tap self-start rounded-control border border-line px-4 font-semibold text-ink">
            Back to my basket
          </button>
        </div>
      )}

      {view === "checkout" && !paused && (
        <Checkout
          businessName={businessName}
          itemCount={itemCount}
          subtotal={subtotal}
          customerName={customerName}
          phone={phone}
          fulfilment={fulfilment}
          address={address}
          settings={settings}
          places={places.map((p) => p.name)}
          placeOptions={places}
          placeId={placeId}
          shortages={shortages}
          sendingName={sendingName}
          onTakeWhatIsThere={takeWhatIsThere}
          gps={gps}
          offers={offers}
          area={area}
          deliveryFee={deliveryFee}
          placing={placing}
          error={error}
          onBack={() => setView("basket")}
          onChange={(patch) => {
            if (patch.customerName !== undefined) setCustomerName(patch.customerName);
            if (patch.phone !== undefined) setPhone(patch.phone);
            if (patch.fulfilment !== undefined) setFulfilment(patch.fulfilment);
            if (patch.address !== undefined) setAddress(patch.address);
            if (patch.area !== undefined) setArea(patch.area);
            if (patch.placeId !== undefined) setPlaceId(patch.placeId);
            if (patch.gps !== undefined) setGps(patch.gps);
            if (patch.offers !== undefined) setOffers(patch.offers);
          }}
          onPlace={placeOrder}
        />
      )}

      {view === "placed" && (
        <OrderPlaced
          businessName={businessName}
          orderId={placed?.orderId ?? null}
          total={placed?.total ?? null}
          phone={phone}
          delivering={fulfilment === "merchant_delivery"}
          deliveryFee={placed?.deliveryFee ?? null}
          trackPath={placed?.trackPath ?? null}
          onBack={startAgain}
        />
      )}

      {/* Basket bar, only while browsing and only once there is something
          in it. A customer three items deep should be able to act without
          finding the icon at the top. */}
      {view === "browse" && itemCount > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => setView("basket")}
            className="tap mx-auto flex w-full max-w-2xl items-center justify-between rounded-panel bg-teal px-6 font-bold text-white shadow-action"
            style={look.accent !== "teal" ? { background: accent.hex } : undefined}
          >
            <span>
              See my basket · {itemCount} {itemCount === 1 ? "item" : "items"}
            </span>
            <span className="num">{formatGHS(subtotal)}</span>
          </button>
        </div>
      )}

      <footer id="contact" className="border-t border-neutral-100 bg-white px-4 py-8 sm:px-8">
        {/* Who they are, where to find them, and how buying works: only
            what Ascend holds (round 4, S1). Opening hours wait until
            Ascend keeps them. */}
        <div className="mx-auto grid max-w-[1280px] gap-6 text-[13.5px] sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-1.5">
            <p className="font-heading text-[16px] font-bold text-ink-heading">{businessName}</p>
            {verified && <p className="font-semibold text-teal-800">Business verified by AscendSME</p>}
          </div>
          {places.some((p) => p.address || p.city) && (
            <div className="flex flex-col gap-1.5">
              <p className="font-bold text-ink">Visit us</p>
              {places.map((p) => (
                <p key={p.id} className="text-slate-grey">
                  {[p.address, p.name, p.city].filter(Boolean).join(", ")}
                </p>
              ))}
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <p className="font-bold text-ink">Help</p>
            {retail && strip.returns && <p className="text-slate-grey">{strip.returns}</p>}
            {retail && <a href={`/s/${slug}/track`} className="tap self-start font-semibold text-teal-dark">Track an order</a>}
            {bookable && <a href={`/b/${slug}`}>Book a service</a>}
            {settings.contactLine && <p className="text-slate-grey">{settings.contactLine}</p>}
          </div>
          {retail && <div>
            <p className="font-bold text-ink">Payment</p>
            <p className="text-slate-grey">Pay {businessName} on {[strip.pickup && "collection", strip.delivery && "delivery"].filter(Boolean).join(" or ")}. No online payment.</p>
          </div>}
        </div>
        <p className="mx-auto mt-6 max-w-[1280px] border-t border-neutral-100 pt-4 text-[12.5px] font-semibold text-slate-grey">
          Powered by AscendSME
        </p>
      </footer>
    </div>
  );
}
