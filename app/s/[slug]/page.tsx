import { loadShop } from "@/lib/shop/public-storefront";
import Storefront from "@/components/shop/Storefront";
import { shopUrlFor } from "@/lib/shop/public-url";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";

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

type PageProps = {
  params: { slug: string };
  searchParams?: { preview?: string; product?: string };
};

async function publicPage({ params, searchParams }: PageProps) {
  const shop = await loadShop(params.slug, searchParams?.preview);
  if (!shop) notFound();
  const id = searchParams?.product;
  const product = shop.products.find((p) => p.id === id);
  if (id !== undefined && (!product || shop.previewing)) notFound();
  const home = shopUrlFor(shop.slug);
  const url = product && home ? `${home}?product=${product.id}` : home;
  const indexable = !shop.previewing && searchParams?.preview === undefined && Boolean(shop.products.length || shop.bookable);
  return { shop, product, home, url, indexable };
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const { shop, product, url, indexable } = await publicPage(props);
  if (!indexable) return { title: shop.businessName, robots: { index: false, follow: false } };
  const title = product ? `${product.name} · ${shop.businessName}` : shop.businessName;
  const description = product?.description || (product ? `View ${product.name} at ${shop.businessName}.` :
    shop.look.summary || `${shop.products.length ? "Shop" : "Book services"} at ${shop.businessName}${shop.city ? ` in ${shop.city}` : ""}.`);
  const image = product?.image || shop.look.coverUrl || shop.look.logoUrl;
  return {
    title, description,
    alternates: { canonical: url },
    openGraph: { title, description, type: "website", url: url ?? undefined, images: image ? [image] : [] },
    twitter: { card: "summary_large_image", title, description, images: image ? [image] : [] },
    robots: { index: true, follow: true },
  };
}

export default async function ShopPage(props: PageProps) {
  const { shop, product, home, url, indexable } = await publicPage(props);
  if (!shop.products.length && !shop.bookable) return <NotOpenYet businessName={shop.businessName} city={shop.city} />;

  const business = { "@type": "Organization", name: shop.businessName, url: home, logo: shop.look.logoUrl ?? undefined };
  const prices = product?.sizes?.map((size) => size.price) ?? [];
  const schema = product ? {
    "@type": "Product", name: product.name, description: product.description ?? undefined,
    image: product.image ?? undefined, url,
    offers: shop.paused ? undefined : {
      ...(prices.length ? { "@type": "AggregateOffer", lowPrice: Math.min(...prices), highPrice: Math.max(...prices), offerCount: prices.length }
        : { "@type": "Offer", price: product.price }),
      priceCurrency: "GHS", seller: business, url,
      availability: product.left === 0 ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
    },
  } : business;
  return (
    <>
      {indexable && <script type="application/ld+json" dangerouslySetInnerHTML={{
        __html: JSON.stringify({ "@context": "https://schema.org", ...schema }).replace(/</g, "\\u003c"),
      }} />}
    <Storefront
      initialProductId={product?.id}
      previewing={shop.previewing}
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
    </>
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
