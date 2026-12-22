import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ModulePage } from "@/components/shell/Module";
import { secondaryAction } from "@/components/shell/Page";
import { StatusPill } from "@/components/shell/Parts";
import { Icon } from "@/components/shell/icons";
import { ShareButtons } from "@/components/shop/ShareShop";
import { MODULES, shopTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { formatGHS } from "@/lib/money";
import { loadShopOverview, type ShopOverview } from "@/lib/shop/overview";
import { FUNNEL_MIN_VISITS, loadFunnel, type Funnel } from "@/lib/shop/visits";
import { loadAppearance } from "@/lib/shop/appearance";
import { loadOrderCounts, type OrderCounts } from "@/lib/shop/queue";
import { shopUrlFor } from "@/lib/shop/public-url";
import { shopNeedingCount } from "@/lib/catalogue/readiness";
import { supabaseServer } from "@/lib/supabase";
import { checkPageAccess } from "@/lib/authority/page";
import { OfferSlot } from "@/components/commercial/OfferSlot";

export const dynamic = "force-dynamic";

// Shop, Overview (Shop spec v1.0, 5). The Shop first: its name, its address
// and sharing it, because a Shop nobody is sent to gets no orders. Then the
// last 30 days in figures that say what they are, then what needs the
// merchant now. Before the Shop has anything on it, the page is the way to
// open it.

// Enough customers for "came back" to say something about the Shop rather
// than about one person (spec 5.1).
const REPEAT_SAMPLE = 10;

export default async function ShopHome() {
  // Phase 1 authority check: records what it decides here, and acts on it
  // only once this page's group is enforced (lib/authority/enforce.ts).
  await checkPageAccess("/shop");

  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/onboarding");
  // Not a paywall. A business without the shop is sent to the room where
  // taking it on is explained, rather than shown a door that does nothing.
  if (!workspace.capabilities.has("shop.storefront")) redirect("/grow");

  const db = supabaseServer();
  const [o, counts, needing, settings]: [ShopOverview | null, OrderCounts | null, number, { saved: boolean }] = await Promise.all([
    loadShopOverview(workspace.businessId).catch(() => null),
    loadOrderCounts(workspace.businessId, db).catch(() => null),
    shopNeedingCount(db, workspace.businessId).catch(() => 0),
    db
      .from("shop_settings")
      .select("business_id")
      .eq("business_id", workspace.businessId)
      .maybeSingle()
      .then((r) => ({ saved: Boolean(r.data) }), () => ({ saved: false })),
  ]);
  const [funnel, appearance] = await Promise.all([loadFunnel(db, workspace.businessId, 30), loadAppearance(db, workspace.businessId)]);
  const url = shopUrlFor(o?.slug);
  const tabs = shopTabs(workspace.capabilities, "/shop", counts?.new ?? 0);

  if (!o) {
    return (
      <ModulePage identity={MODULES.shop} tabs={tabs}>
        <p className="py-16 text-center text-neutral-600">We could not load your Shop just now. Refresh in a moment.</p>
      </ModulePage>
    );
  }

  const live = o.listed > 0 && Boolean(url);
  const addProducts = (
    <Link href="/products/add" className={secondaryAction}>
      <Icon name="plus" size={16} />
      Add products
    </Link>
  );

  if (!live) {
    return (
      <ModulePage identity={MODULES.shop} tabs={tabs} action={addProducts}>
        <Activation o={o} url={url} settingsSaved={settings.saved} businessName={workspace.businessName} />
      </ModulePage>
    );
  }

  const f = o.figures;
  const c = counts;
  const attention: Array<{ key: string; title: string; detail: string; href: string; cta: string; tone: "bad" | "warn" | "info" }> = [];
  if (o.problems > 0)
    attention.push({ key: "problems", title: `${o.problems} customer problem${o.problems === 1 ? "" : "s"} to answer`, detail: "Answer within 48 hours, before Ascend steps in.", href: "/orders?view=all", cta: "Answer customers", tone: "bad" });
  if (c && c.new > 0)
    attention.push({
      key: "confirm",
      title: `${c.new} order${c.new === 1 ? "" : "s"} awaiting confirmation`,
      detail:
        c.stale > 0
          ? `${formatGHS(c.newValue)} requested. ${c.stale} ${c.stale === 1 ? "has" : "have"} waited three days or more and need${c.stale === 1 ? "s" : ""} a fresh availability and price check.`
          : `${formatGHS(c.newValue)} requested. Not money yet: confirm what you can fulfil.`,
      href: "/orders?view=new",
      cta: "Review orders",
      tone: c.stale > 0 ? "bad" : "warn",
    });
  if (c && c.ready > 0)
    attention.push({ key: "ready", title: `${c.ready} order${c.ready === 1 ? "" : "s"} ready to hand over`, detail: "Waiting for pickup or out for delivery.", href: "/orders?view=ready", cta: "See ready orders", tone: "info" });
  if (c && c.paymentDue > 0)
    attention.push({
      key: "due",
      title: `${formatGHS(c.paymentDueAmount)} still to collect`,
      detail: `${c.paymentDue} order${c.paymentDue === 1 ? " was" : "s were"} handed over with no payment recorded.`,
      href: "/orders?view=due",
      cta: "Review payments",
      tone: "warn",
    });
  if (o.stock.out > 0)
    attention.push({
      key: "stock",
      title: `${o.stock.out} published product${o.stock.out === 1 ? " is" : "s are"} out of stock`,
      detail: "Customers cannot order them until you restock or hide them.",
      href: "/inventory?show=out",
      cta: "Check availability",
      tone: "warn",
    });
  if (needing > 0)
    attention.push({
      key: "ready-products",
      title: `${needing} product${needing === 1 ? "" : "s"} need${needing === 1 ? "s" : ""} images or descriptions`,
      detail: "Customers buy more readily when they can see what they are getting.",
      href: "/shop/storefront#readiness",
      cta: "Review products",
      tone: "info",
    });

  const noOrdersYet = f.orders30 === 0 && (c?.new ?? 0) === 0 && f.paid30 === 0;

  return (
    <ModulePage identity={MODULES.shop} tabs={tabs} action={addProducts}>
      <div className="flex flex-col gap-4">
        {/* The Shop itself: name, state, address and sharing (spec 5.1). */}
        <section className="flex flex-col gap-4 rounded-[20px] border border-line-brand bg-white px-5 py-5 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="flex flex-wrap items-center gap-2">
                <h2 className="font-heading text-[24px] font-extrabold leading-tight tracking-[-0.02em] text-ink-heading">{workspace.businessName}</h2>
                <StatusPill tone="ok">Live</StatusPill>
                {o.verified ? (
                  <StatusPill tone="teal">
                    <Icon name="shield" size={13} />
                    Verified business
                  </StatusPill>
                ) : (
                  <Link href="/settings/verification" className="tap inline-flex min-h-[44px] items-center text-[13px] font-semibold text-teal-dark underline underline-offset-2">
                    Get the verified mark, free
                  </Link>
                )}
              </span>
              <span className="text-[13.5px] text-neutral-700">
                {o.listed} published product{o.listed === 1 ? "" : "s"}
                {o.places > 1 ? ` · ${o.places} places` : ""} · Customers pay on pickup or delivery
              </span>
            </div>
          </div>
          <p className="num break-all text-[14px] font-semibold text-teal-800">{url!.replace(/^https?:\/\//, "")}</p>
          <ShareButtons url={url!} businessName={workspace.businessName} />
        </section>

        <section aria-labelledby="perf" className="flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="perf" className="font-heading text-base font-bold text-ink-heading">
              Last 30 days
            </h2>
            <span className="text-[12px] text-neutral-600">All places</span>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-[1fr_1fr_1fr_auto]">
            <Figure label="Accepted order value" value={formatGHS(f.sales30)} sub="Orders you accepted, at full value. Not money received." />
            <Figure label="Payments received" value={formatGHS(f.paid30)} sub="Recorded or confirmed against Shop orders, less refunds" />
            <Figure label="Accepted orders" value={String(f.orders30)} sub={f.salesPrev30 > 0 || f.orders30 > 0 ? "Including ones later handed over" : "None accepted yet"} />
            {/* Not a 30-day figure: what is waiting now, however old. */}
            <div className="col-span-2 flex flex-col gap-1 rounded-[18px] border-[1.5px] border-dashed border-gold-rule bg-gold-light px-4 py-3.5 lg:col-span-1 lg:min-w-[200px]">
              <span className="text-[12.5px] font-semibold text-gold-700">Awaiting confirmation now</span>
              <span className="num font-heading text-[22px] font-extrabold text-ink-heading">{c ? c.new : "–"}</span>
              <span className="text-xs text-neutral-700">{c && c.new > 0 ? `${formatGHS(c.newValue)} requested, any age` : "Nothing waiting for your answer"}</span>
            </div>
          </div>
          {f.shopCustomers >= REPEAT_SAMPLE ? (
            <p className="text-[12.5px] text-neutral-600">
              {f.repeatBuyers} of {f.shopCustomers} Shop customers in the last 60 days ordered more than once.
            </p>
          ) : null}
        </section>

        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Card title="Needs your attention" aside={c ? <span className="text-[12px] text-neutral-600">As of {new Date(c.at).toLocaleTimeString("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" })}</span> : null}>
            {!c ? (
              <p className="text-sm text-neutral-700">We could not count your orders just now. Open Orders to see them.</p>
            ) : attention.length === 0 ? (
              <p className="text-sm text-neutral-700">{noOrdersYet ? "Share your Shop to start receiving orders." : "Nothing needs you right now. Every order is answered, handed over and paid."}</p>
            ) : (
              <ul className="flex flex-col">
                {attention.map((a, i) => (
                  <li key={a.key} className={`flex flex-col gap-2 py-3 sm:flex-row sm:items-center ${i > 0 ? "border-t border-neutral-100" : ""}`}>
                    <span aria-hidden className={`hidden h-2.5 w-2.5 flex-none rounded-full sm:block ${a.tone === "bad" ? "bg-danger" : a.tone === "warn" ? "bg-gold" : "bg-info"}`} />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <strong className="text-[14px] text-ink">{a.title}</strong>
                      <span className="text-[13px] text-neutral-700">{a.detail}</span>
                    </span>
                    <Link href={a.href} className={`${secondaryAction} min-h-[40px] flex-none`}>
                      {a.cta}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <div className="flex flex-col gap-4">
            {appearance.paused && (
              <section className="flex flex-col gap-1.5 rounded-[20px] border border-gold bg-gold-light px-[18px] py-4">
                <h2 className="font-heading text-base font-bold text-gold-dark">Your Shop is paused</h2>
                <p className="text-[13.5px] text-gold-dark">Customers can look but cannot order.{appearance.pausedNote ? ` They see: ${appearance.pausedNote}` : ""}</p>
                <Link href="/shop/settings" className="tap flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-gold-dark underline underline-offset-4">
                  Start taking orders again
                </Link>
              </section>
            )}
            {funnel.available && <Journey f={funnel} />}
            <Card title="Selling now" aside={<Link href="/shop/storefront" className="text-[13px] font-semibold text-teal-dark">Storefront</Link>}>
              {o.selling.length === 0 ? (
                <p className="text-sm text-neutral-700">Nothing sold on the Shop in the last 30 days yet.</p>
              ) : (
                o.selling.map((s, i) => (
                  <div key={s.itemId} className={`flex items-center gap-3 py-2 ${i > 0 ? "border-t border-neutral-100" : ""}`}>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <strong className="truncate text-[13.5px] text-ink">{s.name}</strong>
                      <span className="text-xs text-neutral-600">
                        {s.price !== null ? `${formatGHS(s.price)} · ` : ""}
                        {s.sold} sold
                      </span>
                    </span>
                    {s.stock === "out" && <StatusPill tone="bad">Out of stock</StatusPill>}
                    {s.stock === "low" && <StatusPill tone="warn">{s.left} left</StatusPill>}
                  </div>
                ))
              )}
            </Card>
            <GrowthPrompt o={o} discover={workspace.capabilities.has("discover.listing")} noOrdersYet={noOrdersYet} />
          </div>
        </div>
      </div>
      {/* An offer, if the rules allow one (K3). After the work, never before it. */}
      <OfferSlot surface="shop" className="mt-4" />
    </ModulePage>
  );
}

// One suggestion, and only one that fits (spec 13.1): free sharing until
// Discover is bringing people, never paid reach with nobody to reach.
function GrowthPrompt({ o, discover, noOrdersYet }: { o: ShopOverview; discover: boolean; noOrdersYet: boolean }) {
  const came = o.discover.visits30 + o.discover.clicks30;
  if (discover && o.discover.listed && came > 0) {
    return (
      <Card title="Reach more customers">
        <p className="text-[13px] leading-relaxed text-neutral-700">
          {came} {came === 1 ? "person" : "people"} found you on Discover in 30 days. A campaign shows your Shop to more people nearby, marked Sponsored. No sales are promised.
        </p>
        <Link href="/growth" className="tap flex min-h-[40px] items-center gap-1 self-start text-[13px] font-bold text-teal-dark">
          Explore Growth
          <Icon name="chev" size={15} />
        </Link>
      </Card>
    );
  }
  return (
    <Card title={noOrdersYet ? "Your Shop is live. Share it with customers." : "Share your Shop directly with customers"}>
      <p className="text-[13px] leading-relaxed text-neutral-700">
        {discover && o.discover.listed
          ? "Nobody has come from Discover in 30 days yet, so the people who already know you are your fastest route to orders."
          : "The people who already buy from you are your fastest route to online orders."}{" "}
        Put your link in your WhatsApp status and print your QR code for the counter.
      </p>
      <Link href="/shop/storefront#share" className="tap flex min-h-[40px] items-center gap-1 self-start text-[13px] font-bold text-teal-dark">
        Get my QR code
        <Icon name="chev" size={15} />
      </Link>
    </Card>
  );
}

// Before the Shop has anything on it (spec 5.2): four steps, each with
// where it stands, and one action. Nothing here costs money.
function Activation({ o, url, settingsSaved, businessName }: { o: ShopOverview; url: string | null; settingsSaved: boolean; businessName: string }) {
  const hasProducts = o.sellable > 0;
  const steps = [
    { title: "Choose what to sell online", detail: o.listed > 0 ? `${o.listed} chosen` : hasProducts ? `${o.sellable} product${o.sellable === 1 ? "" : "s"} with a price, ready to choose from` : "Add products first", done: o.listed > 0 },
    { title: "Make your Shop yours", detail: url ? `${businessName}, at ${url.replace(/^https?:\/\//, "")}` : "Your Shop address is being prepared", done: Boolean(url) },
    { title: "Choose how customers receive orders", detail: settingsSaved ? "Pickup and delivery are set" : "Pickup is on. Check delivery before you share.", done: settingsSaved },
    // Opening asks first: the owner sees the link, the products and the
    // terms on one sheet before customers can (lib/shop/opening.ts).
    { title: "Open your Shop", detail: "You see your link, your products and how customers pay before anyone can order", done: o.listed > 0 && Boolean(url) },
  ];
  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
      <section className="flex flex-col gap-4 rounded-[20px] border border-line-brand bg-white px-5 py-6 sm:px-7">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-600">Your online Shop</p>
        <h2 className="font-heading text-[26px] font-extrabold leading-[1.15] tracking-[-0.02em] text-ink-heading">
          {hasProducts ? "Your products are ready. Start selling online." : "Start with what you sell."}
        </h2>
        <p className="max-w-[56ch] text-[14.5px] leading-relaxed text-neutral-700">
          {hasProducts
            ? "You already have products on Ascend. Turn them into your own online Shop without creating another catalogue. Stock, orders and payments stay connected to your till."
            : "Add your products once, with a price. They are ready for your till and for your online Shop at the same time."}
        </p>
        <span className="flex flex-wrap gap-2">
          {hasProducts ? (
            <Link href="/products?shop=off" className="tap inline-flex min-h-[48px] items-center rounded-control bg-teal px-5 text-[14.5px] font-bold text-white hover:bg-teal-hover">
              Create my free Shop
            </Link>
          ) : (
            <Link href="/products/add" className="tap inline-flex min-h-[48px] items-center rounded-control bg-teal px-5 text-[14.5px] font-bold text-white hover:bg-teal-hover">
              Add products
            </Link>
          )}
          <Link href="/shop/settings" className={secondaryAction}>
            Set pickup and delivery
          </Link>
        </span>
        {hasProducts && (
          <p className="text-[12.5px] text-neutral-600">Tick the products you want online and choose Show on Shop. Your Shop opens only when you say so, and you can hide any product later without touching your till.</p>
        )}
      </section>
      <ol className="flex flex-col rounded-[20px] border border-line-brand bg-white px-5 py-3">
        {steps.map((s, i) => (
          <li key={s.title} className={`flex gap-3 py-3 ${i > 0 ? "border-t border-neutral-100" : ""}`}>
            <span
              aria-hidden
              className={`mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full text-[12px] font-bold ${s.done ? "bg-teal-700 text-white" : "border-[1.5px] border-neutral-300 text-neutral-600"}`}
            >
              {s.done ? <Icon name="check" size={14} /> : i + 1}
            </span>
            <span className="flex flex-col">
              <strong className="text-[14px] text-ink">
                {s.title}
                <span className="sr-only">{s.done ? ", done" : ", not done yet"}</span>
              </strong>
              <span className="text-[12.5px] text-neutral-600">{s.detail}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

// Shop visits and the customer journey (spec 14), as nested session counts.
// Below FUNNEL_MIN_VISITS a percentage says more about chance than the Shop.
function Journey({ f }: { f: Funnel }) {
  const SOURCE: Record<string, string> = { whatsapp: "WhatsApp shares", qr: "QR code", discover: "Discover", direct: "Other links", other: "Other links" };
  const steps = [
    ["Opened your Shop", f.visited],
    ["Looked at a product", f.lookedAtProduct],
    ["Started checkout", f.startedCheckout],
    ["Placed an order", f.placedOrder],
  ] as const;
  const enough = f.visited >= FUNNEL_MIN_VISITS;
  return (
    <Card title="Shop visits, last 30 days">
      {f.visited === 0 ? (
        <p className="text-sm text-neutral-700">No visits counted yet. Visits are counted from now on, without names or numbers.</p>
      ) : (
        <>
          <ul className="flex flex-col">
            {steps.map(([label, n], i) => (
              <li key={label} className={`flex items-center justify-between gap-3 py-1.5 text-[13.5px] ${i > 0 ? "border-t border-neutral-100" : ""}`}>
                <span className="text-ink">{label}</span>
                <span className="num font-bold text-ink">
                  {n.toLocaleString("en-GB")}
                  {enough && i > 0 && steps[i - 1][1] > 0 && <span className="ml-1.5 font-normal text-neutral-600">{Math.round((n / steps[i - 1][1]) * 100)}%</span>}
                </span>
              </li>
            ))}
          </ul>
          {!enough ? (
            <p className="text-[12.5px] text-neutral-600">Not enough information yet. Percentages show once {FUNNEL_MIN_VISITS} visits are counted.</p>
          ) : (
            f.bySource.length > 0 && (
              <p className="text-[12.5px] text-neutral-600">
                Most visits came from {SOURCE[f.bySource[0].source] ?? "other links"} ({f.bySource[0].visits}).
              </p>
            )
          )}
        </>
      )}
    </Card>
  );
}

function Figure({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-[18px] border border-line-brand bg-white px-4 py-3.5">
      <span className="text-[12.5px] font-semibold text-neutral-700">{label}</span>
      <span className="num font-heading text-[22px] font-extrabold text-ink-heading">{value}</span>
      <span className="text-xs text-neutral-600">{sub}</span>
    </div>
  );
}

function Card({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-[20px] border border-line-brand bg-white px-[18px] py-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-heading text-base font-bold text-ink-heading">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
