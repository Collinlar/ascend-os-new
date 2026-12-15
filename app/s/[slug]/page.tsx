import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { supabaseServer } from "@/lib/supabase";
import { openShop } from "@/lib/shop/openShop";
import Storefront, { StorefrontProduct } from "@/components/shop/Storefront";
import { SETTINGS_COLUMNS, deliveryPlaces, loadDeliveryPlace, settingsFromRow, type ShopSettings } from "@/lib/shop/settings";
import { loadLeftByPlace, stockFields } from "@/lib/shop/stock-by-place";
import { loadAppearance, loadCollections, type Look } from "@/lib/shop/appearance";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";

export const dynamic = "force-dynamic";

// Customer Web storefront: opened from a WhatsApp link, QR code or Discover.
// Mobile-first, no download, no account (CHN-004, SHP-013). Only public
// business identity and visible listings are exposed here (SEC-016).

// The root layout locks zoom, which is right for a till being held in a
// queue and wrong for a stranger reading a price on their own phone.
// Pinch to zoom is how a lot of people read anything (WCAG 1.4.4), and
// this page is the one surface where the reader is not our user.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#FFFFFF",
};

interface ShopData {
  businessId: string;
  businessName: string;
  city: string | null;
  slug: string;
  memberSince: string | null;
  places: { id: string; name: string; city: string | null }[];
  products: StorefrontProduct[];
  /** Ascend has verified who runs it (business.identity_verification). */
  verified: boolean;
  /** It takes bookings on its booking page too. */
  bookable: boolean;
  /** Pickup, delivery, returns, contact and the promotion (round 2, R3). */
  settings: ShopSettings;
  /** Where the promotion links: a product here, or the booking page. */
  promoLink: { kind: "product" | "service"; id: string } | null;
  /** A few services to book, for the "Book with us" row (R4). */
  services: Array<{ id: string; name: string; price: number; minutes: number | null; deposit: number | null }>;
  /** How many services can be booked, for the laptop tile (round 4, S1). */
  serviceCount: number;
  /** The published look only; a draft never reaches customers (0209). */
  look: Look;
  /** Collections with at least one product shown here (0209). */
  collections: Array<{ id: string; name: string; featured: boolean; itemIds: string[] }>;
  /** Paused by the owner: the Shop stays up, ordering stops (0209). */
  paused: { note: string | null } | null;
  /** The owner's own preview before opening (lib/shop/opening.ts). */
  previewing: boolean;
}

const UUID = /^[0-9a-f-]{36}$/i;

/** The products the owner is about to open their Shop with, when the
 *  person looking is one of the business's own people (lib/shop/opening.ts).
 *  Anyone else gets nothing, so a preview link shows a stranger nothing. */
async function previewIds(businessId: string, raw: string | undefined): Promise<string[]> {
  const ids = (raw ?? "").split(",").filter((x) => UUID.test(x)).slice(0, 30);
  if (ids.length === 0) return [];
  const personId = await currentPersonId().catch(() => null);
  if (!personId) return [];
  const membership = await activeMembership<{ business_id: string }>(personId, "business_id").catch(() => null);
  return membership?.business_id === businessId ? ids : [];
}

async function loadShop(slug: string, preview?: string): Promise<ShopData | null> {
  try {
    // Exists and its owner turned the shop on (shared with the layout).
    // A shop is public because its owner turned it on: every business once
    // had a storefront, including till-only ones that never asked for it.
    const business = await openShop(slug);
    if (!business) return null;
    const db = supabaseServer();
    const previewing = await previewIds(business.id, preview);

    const { data: locations } = await db
      .from("location")
      .select("id, name, city, address")
      .eq("business_id", business.id)
      .eq("active", true)
      .order("created_at", { ascending: true })
      .limit(10);
    const location = locations?.[0] ?? null;

    const shownQuery = db
      .from("catalogue_item")
      .select(
        "id, name, description, category, base_price, currency_code, track_stock, created_at, channel_listing!inner(price_override, media, visible, channel)"
      )
      .eq("business_id", business.id)
      .eq("active", true)
      .eq("channel_listing.channel", "shop");
    // A preview shows what is on the Shop and what the owner is about to put
    // on it; customers only ever see what is on it.
    const { data: items } = previewing.length
      ? await shownQuery.or(`visible.eq.true,item_id.in.(${previewing.join(",")})`, { referencedTable: "channel_listing" })
      : await shownQuery.eq("channel_listing.visible", true);

    // What can still be ordered at each place (lib/shop/stock-by-place.ts).
    const placeIds = (locations ?? []).map((l) => l.id as string);
    const leftAt = (items ?? []).some((i) => i.track_stock) ? await loadLeftByPlace(db, placeIds) : new Map();

    // The customer-facing trust facts and the best seller (Modules M6b).
    // Verified only when Ascend verified it; never a decoration.
    const since30 = new Date(Date.now() - 30 * 864e5).toISOString();
    const since90 = new Date(Date.now() - 90 * 864e5).toISOString();
    const itemIds = (items ?? []).map((i) => i.id as string);
    const [trust, services, recent, variants, together] = await Promise.all([
      db.from("business").select("identity_verification").eq("id", business.id).maybeSingle(),
      db.from("catalogue_item").select("id, name, base_price, service_attributes", { count: "exact" }).eq("business_id", business.id).eq("kind", "service").eq("active", true).not("base_price", "is", null).order("name").limit(4),
      db
        .from("shop_order")
        .select("status, shop_order_line(item_id, quantity)")
        .eq("business_id", business.id)
        .gte("placed_at", since30)
        .in("status", ["confirmed", "preparing", "ready", "out_for_delivery", "fulfilled"])
        .limit(500),
      // Sizes (round 2, R4)
      itemIds.length
        ? db.from("item_variant").select("id, item_id, name, price_delta").in("item_id", itemIds).eq("active", true).order("name")
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      // What is bought together, and how much sold, over 90 days (R4)
      db
        .from("shop_order")
        .select("shop_order_line(item_id, quantity)")
        .eq("business_id", business.id)
        .gte("placed_at", since90)
        .neq("status", "cancelled")
        .limit(800),
    ]);
    const sizesBy = new Map<string, Array<{ id: string; name: string; delta: number }>>();
    for (const v of (variants.data ?? []) as Array<Record<string, unknown>>) {
      const list = sizesBy.get(v.item_id as string) ?? [];
      list.push({ id: v.id as string, name: v.name as string, delta: Number(v.price_delta) });
      sizesBy.set(v.item_id as string, list);
    }
    const sold90 = new Map<string, number>();
    const pairs = new Map<string, Map<string, number>>();
    for (const o of (together.data ?? []) as Array<{ shop_order_line: Array<{ item_id: string; quantity: number }> }>) {
      const ids = Array.from(new Set((o.shop_order_line ?? []).map((l) => l.item_id)));
      for (const l of o.shop_order_line ?? []) sold90.set(l.item_id, (sold90.get(l.item_id) ?? 0) + Number(l.quantity));
      for (const a of ids) for (const b of ids) {
        if (a === b) continue;
        const m = pairs.get(a) ?? new Map<string, number>();
        m.set(b, (m.get(b) ?? 0) + 1);
        pairs.set(a, m);
      }
    }
    const soldBy = new Map<string, number>();
    for (const o of recent.data ?? []) {
      for (const l of (o.shop_order_line ?? []) as unknown as Array<{ item_id: string; quantity: number }>) {
        soldBy.set(l.item_id, (soldBy.get(l.item_id) ?? 0) + Number(l.quantity));
      }
    }
    const best = Array.from(soldBy.entries()).sort((a, b) => b[1] - a[1])[0];
    // A best seller has to have sold more than a handful, or it is noise.
    const bestId = best && best[1] >= 3 ? best[0] : null;

    // The product's own sections (round 4, S1). Before 0150 there are none.
    const detailsBy = new Map<string, { use?: string; inside?: string; goodFor?: string }>();
    if (itemIds.length) {
      const { data: rows, error: detailsError } = await db.from("catalogue_item").select("id, how_to_use, what_is_inside, good_for").in("id", itemIds);
      if (!detailsError) {
        for (const r of (rows ?? []) as Array<Record<string, string | null>>) {
          const d = { use: r.how_to_use ?? undefined, inside: r.what_is_inside ?? undefined, goodFor: r.good_for ?? undefined };
          if (d.use || d.inside || d.goodFor) detailsBy.set(r.id as string, d);
        }
      }
    }

    // Browsing shows the most any place the customer can order from has;
    // checkout holds the basket to the place chosen.
    const settingsRow = await db.from("shop_settings").select(SETTINGS_COLUMNS).eq("business_id", business.id).maybeSingle();
    const shopSettings: ShopSettings = {
      ...settingsFromRow((settingsRow.data ?? null) as Record<string, unknown> | null),
      deliveryPlaceId: await loadDeliveryPlace(db, business.id).catch(() => null),
    };
    const orderable = Array.from(new Set([
      ...(shopSettings.pickupEnabled ? placeIds : []),
      ...(shopSettings.deliveryEnabled ? deliveryPlaces(shopSettings, placeIds) : []),
    ]));

    const products: StorefrontProduct[] = (items ?? []).flatMap((item) => {
      const listing = (item.channel_listing as unknown as Array<{
        price_override: number | null;
        media: string[];
      }>)[0];
      const price = listing?.price_override ?? item.base_price;
      if (price === null || price === undefined) return [];
      return [
        {
          id: item.id,
          name: item.name,
          description: item.description,
          category: item.category,
          price: Number(price),
          image: listing?.media?.[0] ?? null,
          ...(item.track_stock && placeIds.length ? stockFields(leftAt, placeIds, item.id as string, orderable) : {}),
          ...(item.id === bestId ? { bestseller: true } : {}),
          ...(sizesBy.has(item.id)
            ? { sizes: sizesBy.get(item.id)!.map((z) => ({ id: z.id, name: z.name, price: Number(price) + z.delta })) }
            : {}),
          sold: sold90.get(item.id) ?? 0,
          added: (item.created_at as string) ?? undefined,
          goesWith: Array.from((pairs.get(item.id) ?? new Map<string, number>()).entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4)
            .map(([id]) => id),
          ...(detailsBy.has(item.id) ? { details: detailsBy.get(item.id) } : {}),
        },
      ];
    });

    const [appearance, collectionRows] = await Promise.all([loadAppearance(db, business.id), loadCollections(db, business.id)]);
    const shown = new Set(products.map((p) => p.id as string));
    const collections = collectionRows
      .map((c) => ({ id: c.id, name: c.name, featured: c.featured, itemIds: c.itemIds.filter((id) => shown.has(id)) }))
      .filter((c) => c.itemIds.length > 0);

    return {
      look: appearance.live,
      collections,
      paused: previewing.length
        ? { note: "This is your preview. Customers cannot order until you open your Shop." }
        : appearance.paused
          ? { note: appearance.pausedNote }
          : null,
      previewing: previewing.length > 0,
      businessId: business.id,
      businessName: business.name,
      city: location?.city ?? null,
      slug: business.shop_slug,
      memberSince: (business.created_at as string | null) ?? null,
      places: (locations ?? []).map((l) => ({ id: l.id as string, name: l.name as string, city: (l.city as string | null) ?? null, address: (l.address as string | null) ?? null })),
      products,
      ...(await (async () => {
        // Before 0143 the table is not there, and the shop keeps its old ways.
        const settings = shopSettings;
        let promoLink: ShopData["promoLink"] = null;
        if (settings.promo.itemId) {
          const { data: item } = await db.from("catalogue_item").select("id, kind").eq("id", settings.promo.itemId).eq("business_id", business.id).eq("active", true).maybeSingle();
          if (item) promoLink = { kind: item.kind === "service" ? "service" : "product", id: item.id as string };
        }
        return { settings, promoLink };
      })()),
      services: ((services.data ?? []) as Array<Record<string, unknown>>).slice(0, 3).map((s) => {
        const a = (s.service_attributes ?? {}) as { duration_minutes?: number; deposit_amount?: number };
        return {
          id: s.id as string,
          name: s.name as string,
          price: Number(s.base_price),
          minutes: a.duration_minutes ? Number(a.duration_minutes) : null,
          deposit: a.deposit_amount ? Number(a.deposit_amount) : null,
        };
      }),
      verified: trust.data?.identity_verification === "verified",
      bookable: (services.count ?? 0) > 0,
      serviceCount: services.count ?? 0,
    };
  } catch {
    return null;
  }
}

// Almost every visit to this page starts as a link pasted into WhatsApp,
// where the preview card is the shop's first impression. Without these the
// card shows the platform's own title, so every merchant's link looks the
// same and none of them look like a shop.
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: { slug: string };
  searchParams?: { preview?: string };
}): Promise<Metadata> {
  const shop = await loadShop(params.slug, searchParams?.preview);
  if (!shop) return { title: "Shop not found" };
  // Nothing on it yet: not a page for a WhatsApp card or a search engine.
  if (shop.products.length === 0 || shop.previewing) {
    return { title: `${shop.businessName} · Opening soon`, robots: { index: false, follow: false } };
  }

  const where = shop.city ? ` in ${shop.city}` : "";
  const description =
    shop.products.length > 0
      ? `Order ${shop.products.length} ${
          shop.products.length === 1 ? "item" : "items"
        } from ${shop.businessName}${where}. Collection or delivery, confirmed on WhatsApp.`
      : `${shop.businessName}${where} takes orders online.`;

  return {
    title: `${shop.businessName} · Order online`,
    description,
    openGraph: {
      title: shop.businessName,
      description: shop.look.summary ?? description,
      type: "website",
      ...(shop.look.coverUrl || shop.look.logoUrl ? { images: [{ url: (shop.look.coverUrl ?? shop.look.logoUrl) as string }] } : {}),
    },
    // A shop page belongs to the merchant, not to search engines indexing
    // the platform. Left indexable so Discover and Google can find it.
    robots: { index: true, follow: true },
  };
}

export default async function ShopPage({
  params,
  searchParams,
}: {
  params: { slug: string };
  searchParams?: { preview?: string };
}) {
  const shop = await loadShop(params.slug, searchParams?.preview);
  if (!shop) notFound();
  // A Shop with nothing on it is not open (ONB-28): the address says so
  // instead of showing customers an empty Shop.
  if (shop.products.length === 0) return <NotOpenYet businessName={shop.businessName} city={shop.city} />;

  return (
    <Storefront
      slug={shop.slug}
      businessName={shop.businessName}
      city={shop.city}
      memberSince={shop.memberSince}
      places={shop.places}
      products={shop.products}
      verified={shop.verified}
      bookable={shop.bookable}
      settings={shop.settings}
      promoLink={shop.promoLink}
      services={shop.services}
      serviceCount={shop.serviceCount}
      look={shop.look}
      collections={shop.collections}
      paused={shop.paused}
    />
  );
}

function NotOpenYet({ businessName, city }: { businessName: string; city: string | null }) {
  return (
    <main className="flex min-h-screen flex-col items-start justify-center bg-canvas px-6 py-16 sm:px-12">
      <div className="max-w-[34rem]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-600">Opening soon</p>
        <h1 className="mt-3 font-heading text-[30px] font-extrabold leading-[1.15] tracking-[-0.02em] text-ink-heading sm:text-[38px]">
          {businessName} is not taking orders online yet.
        </h1>
        <p className="mt-4 text-[16px] leading-relaxed text-neutral-700">
          {city ? `They are in ${city}. ` : ""}Check back soon, or ask them on WhatsApp for what you need today.
        </p>
      </div>
    </main>
  );
}
