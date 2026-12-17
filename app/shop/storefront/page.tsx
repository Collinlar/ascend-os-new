import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ModulePage } from "@/components/shell/Module";
import { secondaryAction } from "@/components/shell/Page";
import { StatusPill } from "@/components/shell/Parts";
import ShareShop from "@/components/shop/ShareShop";
import FeaturedOfferForm from "@/components/shop/FeaturedOfferForm";
import AppearanceEditor from "@/components/shop/AppearanceEditor";
import CollectionsEditor from "@/components/shop/CollectionsEditor";
import { loadAppearance, loadCollections } from "@/lib/shop/appearance";
import { MODULES, shopTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { supabaseServer } from "@/lib/supabase";
import { loadReadiness, type Readiness } from "@/lib/catalogue/readiness";
import { waitingCount } from "@/lib/shop/queue";
import { shopUrlFor } from "@/lib/shop/public-url";
import { shopQrSvg } from "@/lib/shop/qr";
import { SETTINGS_COLUMNS, settingsFromRow, promoLive } from "@/lib/shop/settings";

export const dynamic = "force-dynamic";

// Storefront (Shop spec v1.0, 6): what customers see and can buy online.
// Products answers "what do I sell", Inventory "what do I have", this page
// "what do customers see". It replaces the Shop's Products tab. Publishing
// and editing a product happen on the shared Products record, so a product
// is never copied into a second, Shop-only catalogue.
//
// The look (logo, cover, colour, a line about the Shop) is a draft until
// published (SHX-08). Products, the featured offer and collections show as
// soon as they are saved, and the page says which is which.

export default async function StorefrontPage() {
  await checkPageAccess("/shop");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/onboarding");
  if (!workspace.capabilities.has("shop.storefront")) redirect("/grow");

  const db = supabaseServer();
  const biz = workspace.businessId;
  const onShop = (select: string) =>
    db
      .from("catalogue_item")
      .select(`${select}, sl:channel_listing!inner(id)`, { count: "exact", head: true })
      .eq("business_id", biz)
      .eq("active", true)
      .eq("sl.channel", "shop")
      .eq("sl.visible", true);

  const [slug, published, all, noPrice, readiness, settingsRow, items, waiting, appearance, collections, shopItems] = await Promise.all([
    db.from("business").select("shop_slug").eq("id", biz).maybeSingle(),
    onShop("id"),
    db.from("catalogue_item").select("id", { count: "exact", head: true }).eq("business_id", biz).eq("active", true),
    onShop("id").is("base_price", null),
    loadReadiness(db, biz, { scope: "shop", gap: "", page: 1 }).catch((): Readiness | null => null),
    db.from("shop_settings").select(SETTINGS_COLUMNS).eq("business_id", biz).maybeSingle(),
    db.from("catalogue_item").select("id, name, kind").eq("business_id", biz).eq("active", true).order("name").limit(300),
    waitingCount(biz).catch(() => 0),
    loadAppearance(db, biz),
    loadCollections(db, biz, { archived: true }),
    db
      .from("catalogue_item")
      .select("id, name, sl:channel_listing!inner(id)")
      .eq("business_id", biz)
      .eq("active", true)
      .eq("sl.channel", "shop")
      .eq("sl.visible", true)
      .order("name")
      .limit(500),
  ]);

  const url = shopUrlFor(slug.data?.shop_slug as string | null);
  // ?via=qr lets the visit count say how people arrived (0209). The page
  // ignores it otherwise.
  const qr = url ? await shopQrSvg(`${url}?via=qr`).catch(() => null) : null;
  const settings = settingsFromRow((settingsRow.data ?? null) as Record<string, unknown> | null);
  const listed = published.count ?? 0;
  const offShop = Math.max(0, (all.count ?? 0) - listed);
  const live = listed > 0 && Boolean(url);
  const gaps = readiness?.counts;

  return (
    <ModulePage identity={MODULES.shop} tabs={shopTabs(workspace.capabilities, "/shop/storefront", waiting)}>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex min-w-0 flex-col gap-4">
          <section className="flex flex-col gap-2 rounded-[20px] border border-line-brand bg-white px-5 py-5">
            <span className="flex flex-wrap items-center gap-2">
              <h2 className="font-heading text-[20px] font-extrabold text-ink-heading">Your storefront</h2>
              <StatusPill tone={live ? "ok" : "warn"}>{live ? "Live" : "Not live yet"}</StatusPill>
            </span>
            <p className="text-[13.5px] leading-relaxed text-neutral-700">
              What customers see when they open your Shop. Products, the featured offer and collections show as soon as you save them. A new look waits as a draft until you publish it.
            </p>
            {url && (
              <span className="flex flex-wrap gap-2 pt-1">
                <a href={url} target="_blank" rel="noopener noreferrer" className={secondaryAction}>
                  View my Shop
                </a>
              </span>
            )}
          </section>

          <Section id="products" title="Published products" lead="Choose what customers can buy online.">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <Count href="/products?shop=on" n={listed} label="On your Shop" />
              <Count href="/products?shop=off" n={offShop} label="Not on your Shop" />
              <Count href="/products?shop=on" n={noPrice.count ?? 0} label="On it without a price" warn={(noPrice.count ?? 0) > 0} />
            </div>
            <p className="text-[12.5px] leading-relaxed text-neutral-600">
              Publishing happens on your products list: tick the ones you want and choose Show on Shop. Hiding a product from your Shop keeps it on your till and in your stock. A product without a price cannot be ordered.
            </p>
            <span className="flex flex-wrap gap-2">
              <Link href="/products?shop=off" className={secondaryAction}>
                Add products to my Shop
              </Link>
              <Link href="/products?shop=on" className="tap inline-flex min-h-[44px] items-center px-2 text-[13.5px] font-bold text-teal-800 underline underline-offset-4">
                Manage published products
              </Link>
            </span>
          </Section>

          <Section id="readiness" title="Shop readiness" lead="What published products are missing that customers look for.">
            {!readiness || !gaps ? (
              <p className="text-[13px] text-neutral-700">We could not check your products just now. Refresh in a moment.</p>
            ) : readiness.needing === 0 ? (
              <p className="text-[13.5px] text-neutral-700">{listed ? "Every published product has a photo, a description, a category and a price." : "Publish products and we will check them here."}</p>
            ) : (
              <>
                <ul className="flex flex-col text-[13.5px]">
                  {(
                    [
                      ["photo", "need images"],
                      ["description", "need descriptions"],
                      ["category", "need a category"],
                      ["price", "need a price"],
                    ] as const
                  )
                    .filter(([g]) => gaps[g] > 0)
                    .map(([g, label]) => (
                      <li key={g} className="flex items-center justify-between gap-3 border-t border-neutral-100 py-2 first:border-0">
                        <span className="text-ink">
                          <span className="num font-bold">{gaps[g]}</span> product{gaps[g] === 1 ? "" : "s"} {gaps[g] === 1 ? label.replace(/^need /, "needs ") : label}
                        </span>
                        <Link href={`/products/ready?gap=${g}`} className="tap flex min-h-[40px] items-center text-[13px] font-bold text-teal-800">
                          Review
                        </Link>
                      </li>
                    ))}
                </ul>
                <span className="flex flex-wrap gap-2">
                  <Link href="/products/ready" className={secondaryAction}>
                    Review products
                  </Link>
                </span>
                <p className="text-[12.5px] leading-relaxed text-neutral-600">
                  You can fix each one yourself for free. Ascend can also draft descriptions and categories for you to check before anything is saved. Ascend never invents prices or photos.
                </p>
              </>
            )}
          </Section>

          <Section id="offer" title="Featured offer" lead="One message at the top of your Shop. Free, and seen by everyone who opens your Shop.">
            {promoLive(settings) && <StatusPill tone="ok">Showing now</StatusPill>}
            <FeaturedOfferForm
              businessId={biz}
              initial={settings.promo}
              items={(items.data ?? []).map((i) => ({ id: i.id as string, name: i.name as string, kind: (i.kind as string) ?? "product" }))}
            />
            <p className="text-[12.5px] text-neutral-600">
              Want people who do not know you yet to see it? That is a paid campaign, in{" "}
              <Link href="/growth" className="font-semibold text-teal-800 underline">
                Growth
              </Link>
              .
            </p>
          </Section>

          <Section id="look" title="Appearance" lead="Your logo, a cover picture, your colour and one line about the Shop. Free with your Shop.">
            {appearance.draft && <StatusPill tone="warn">Draft not published</StatusPill>}
            {appearance.available ? (
              <AppearanceEditor
                businessId={biz}
                businessName={workspace.businessName}
                live={appearance.live}
                draft={appearance.draft}
                publishedAt={appearance.publishedAt}
                shopUrl={url}
              />
            ) : (
              <p className="text-[13.5px] leading-relaxed text-neutral-700">
                Your own logo, cover picture and colour open once Ascend finishes an update. Until then your Shop uses your business name and product photos.
              </p>
            )}
          </Section>

          <Section id="collections" title="Collections" lead="Group products for customers, like Christmas gifts or New this week. Shows on your Shop as soon as you save.">
            {appearance.available ? (
              <CollectionsEditor
                businessId={biz}
                collections={collections}
                products={((shopItems.data ?? []) as Array<Record<string, unknown>>).map((i) => ({ id: i.id as string, name: i.name as string }))}
              />
            ) : (
              <p className="text-[13.5px] leading-relaxed text-neutral-700">Collections open once Ascend finishes an update. Until then customers browse your products by category.</p>
            )}
          </Section>
        </div>

        <div id="share" className="flex flex-col gap-4 lg:sticky lg:top-[88px]">
          <section className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-5 py-5">
            <h2 className="font-heading text-[18px] font-bold text-ink-heading">Share your business</h2>
            <p className="text-[13px] text-neutral-700">Give customers an easy way to find and order from you. Sharing is always free.</p>
            {url && qr ? (
              <ShareShop url={url} businessName={workspace.businessName} qrSvg={qr} />
            ) : (
              <p className="text-[13px] font-semibold text-gold-700">Your Shop address is being prepared. We will not hand you a link until it works.</p>
            )}
          </section>
        </div>
      </div>
    </ModulePage>
  );
}

function Section({ id, title, lead, children }: { id: string; title: string; lead: string; children: ReactNode }) {
  return (
    <section id={id} className="flex scroll-mt-24 flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-5 py-5">
      <div className="flex flex-col gap-0.5">
        <h2 className="font-heading text-[17px] font-bold text-ink-heading">{title}</h2>
        <p className="text-[13px] text-neutral-600">{lead}</p>
      </div>
      {children}
    </section>
  );
}

function Count({ href, n, label, warn }: { href: string; n: number; label: string; warn?: boolean }) {
  return (
    <Link href={href} className="tap flex flex-col gap-0.5 rounded-[14px] border border-neutral-200 px-3.5 py-3 hover:border-teal-brand">
      <span className={`num font-heading text-[22px] font-extrabold ${warn ? "text-gold-700" : "text-ink-heading"}`}>{n.toLocaleString("en-GB")}</span>
      <span className="text-[12.5px] text-neutral-700">{label}</span>
    </Link>
  );
}
