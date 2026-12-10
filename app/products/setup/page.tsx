import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Icon, type IconName } from "@/components/shell/icons";
import { SetupDrop } from "@/components/setup/BulkSetup";
import { MODULES, setupTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { ghs } from "@/lib/billing/load";
import { loadRecentJobs, loadSetupAccess } from "@/lib/setup/load";

export const dynamic = "force-dynamic";

// Products and setup: Add products your way (round 8, R4), from the
// December design (Ascend Products and Setup, screen 21). Five routes, the
// free ones first; one drop zone; recent setup jobs; the Bulk Setup packs
// and what the business has. Bulk Setup's analysis is free; only accepted
// products use capacity when they are imported (R5).

const card = "flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-[18px]";
const btn2 = "tap inline-flex min-h-[44px] items-center justify-center rounded-control border-[1.5px] border-neutral-200 bg-white px-3.5 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand";
const btn = "tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal-700 px-3.5 text-[13.5px] font-bold text-white hover:bg-teal-800";

const STATUS: Record<string, [string, string]> = {
  analysed: ["Waiting for you", "bg-gold-100 text-gold-700"],
  reviewing: ["Ready to review", "bg-info-light text-info-ink"],
  importing: ["Importing", "bg-info-light text-info-ink"],
  done: ["Done", "bg-success-tint text-success-ink"],
  undone: ["Undone", "bg-neutral-100 text-neutral-700"],
};

export default async function SetupPage() {
  await checkPageAccess("/products/setup");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.setup}>
        <EmptyState title="Sign in to add your products." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const ctx = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  const canSetUp = !!ctx?.permissions.has("catalogue.manage");
  const canAsk = !!ctx?.permissions.has("business.settings");
  const [access, jobs] = await Promise.all([loadSetupAccess(workspace.businessId), loadRecentJobs(workspace.businessId).catch(() => [])]);
  const from = access.packs.find((p) => p.price !== null)?.price ?? null;
  // Bulk Setup already paid for (a pack or a package part): lead with it, not with prices.
  const holds = access.bulkLeft > 0;
  const left = access.bulkLeft.toLocaleString("en-GB");
  const until = access.bulkUntil ? new Date(access.bulkUntil).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" }) : null;
  const bulkPrice = holds ? `${left} products left${until ? `, until ${until}` : ""}` : from !== null ? `From ${ghs(from)}` : null;

  const routes: Array<{ title: string; detail: string; price: string; action: React.ReactNode; best?: boolean; badge?: string }> = [
    { title: "Add products myself", detail: "Create products one at a time on the phone, the web or the counter.", price: "Free", action: <Link href="/products/add?way=hand" className={btn2}>Add a product</Link> },
    {
      title: "Import my spreadsheet",
      detail: "Paste your products into the standard template and upload it. You match the columns yourself.",
      price: "Free",
      action: (
        <span className="flex flex-wrap gap-2">
          <a href="/ascend-product-template.csv" download className={btn2}>Get the template</a>
          <Link href="/products/import" className={btn2}>Import it</Link>
        </span>
      ),
    },
    {
      title: "Bulk Setup",
      detail: "Upload any POS export or spreadsheet. We map the columns, find duplicates and missing prices, and count the stock before anything goes live.",
      price: bulkPrice ?? "Opens after this week's update",
      action: <a href="#drop" className={btn}>Upload my file</a>,
      best: true,
      badge: holds ? "Paid for" : "Best for 200+ products",
    },
    {
      title: "AI Bulk Setup",
      detail: "Products from photos work today with Smart Setup. Supplier price lists and PDF catalogues come next.",
      price: access.smartLeft > 0 ? `${access.smartLeft} Smart Setup left` : "Per accepted product",
      action: <Link href="/products/add" className={btn2}>Add from photos</Link>,
    },
    {
      title: "Let Ascend do it for me",
      detail: "An Ascend specialist moves your records and trains your team. Remote first.",
      price: "Quote",
      action: canAsk ? <Link href="/billing/ask/setup_migration?from=T02" className={btn2}>Ask for a quote</Link> : <span className="text-[12.5px] text-neutral-600">The owner can ask for this</span>,
    },
  ];

  const phoneRoutes: Array<{ title: string; detail: string; price: string; href: string; icon: IconName; best?: boolean }> = [
    { title: "Add one at a time", detail: "On this phone, any time", price: "Free", href: "/products/add?way=hand", icon: "plus" },
    { title: "Standard template", detail: "Fill it in, upload it, match the columns yourself", price: "Free", href: "/products/import", icon: "download" },
    { title: "Bulk Setup", detail: holds ? `Paid for${until ? `, use it by ${until}` : ""}` : "Any POS export or spreadsheet, checked for you", price: holds ? `${left} left` : from !== null ? `From ${ghs(from)}` : "Soon", href: "#drop", icon: "file", best: true },
    { title: "From product photos", detail: "You review every product before it is saved", price: access.smartLeft > 0 ? `${access.smartLeft} left` : "Per product", href: "/products/add", icon: "camera" },
    ...(canAsk ? [{ title: "Let Ascend do it", detail: "A specialist moves your records", price: "Quote", href: "/billing/ask/setup_migration?from=T02", icon: "users" as IconName }] : []),
  ];

  return (
    <ModulePage identity={MODULES.setup} tabs={setupTabs(workspace.capabilities, "add")}>
      <Link href="/products" className="tap mb-3 inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
        Back to products
      </Link>
      <div className="flex flex-col gap-5">
        <section className="flex flex-col gap-2">
          <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500 md:hidden">Already have your products?</span>
          <h2 className="font-heading text-[18px] font-bold leading-snug text-ink-heading md:text-[22px] md:leading-tight">
            <span className="md:hidden">Bring a spreadsheet or photos. We count them free before any price.</span>
            <span className="hidden md:inline">Already have your products? Bring your spreadsheet. We count everything for free before any price.</span>
          </h2>
          <p className="hidden max-w-[720px] text-[14px] text-neutral-700 md:block">You never need our hardware or a visit to use Ascend. Adding products by hand and the standard template stay free, always.</p>
        </section>

        {holds && (
          <section aria-labelledby="yours" className="flex flex-col gap-3 rounded-[16px] border-[1.5px] border-teal-700 bg-teal-50 px-4 py-4 sm:flex-row sm:items-center sm:gap-5 sm:px-5">
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-eyebrow text-teal-800">Already paid for</span>
              <h3 id="yours" className="font-heading text-[17px] font-bold leading-snug text-ink-heading">
                {access.fromPackage ? `Your ${access.fromPackage} includes Bulk Setup.` : "You have Bulk Setup ready to use."}
              </h3>
              <p className="text-[14px] text-ink">
                <strong className="num">{left}</strong> products left to set up{until ? `, until ${until}` : ""}. Upload your spreadsheet or POS export to use it. Only products you accept use it.
              </p>
            </span>
            {access.ready && <a href="#drop" className={`${btn} flex-none self-start sm:self-center`}>Upload my file</a>}
          </section>
        )}

        {/* The phone (Products and Setup phone, screen 28): the same five
            routes as rows you tap, free first. */}
        <div className="flex flex-col gap-2 md:hidden">
          <ul className="flex flex-col gap-2">
            {phoneRoutes.map((r) => (
              <li key={r.title}>
                <Link href={r.href} className={`tap flex min-h-[64px] items-center gap-3 rounded-[14px] border-[1.5px] px-3.5 py-3 ${r.best ? "border-teal-700 bg-teal-50" : "border-neutral-200 bg-white"}`}>
                  <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[10px] bg-teal-50 text-teal-700">
                    <Icon name={r.icon} size={18} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <strong className="text-[14.5px] text-ink">{r.title}</strong>
                    <span className="text-[12.5px] leading-snug text-neutral-600">{r.detail}</span>
                  </span>
                  <span className="flex-none text-right text-[12.5px] font-bold text-ink">{r.price}</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="flex items-start gap-2 rounded-[12px] bg-neutral-50 px-3 py-2.5 text-[12.5px] text-neutral-700">
            <span className="mt-0.5 flex-none text-teal-700"><Icon name="monitor" size={16} /></span>
            Big file with duplicates or stock for several places? Start here and finish on a computer. It is the same job.
          </p>
        </div>

        <ul className="hidden grid-cols-1 gap-3 md:grid md:grid-cols-2 xl:grid-cols-5">
          {routes.map((r) => (
            <li key={r.title} className={`flex flex-col gap-2 rounded-[16px] border-[1.5px] p-4 ${r.best ? "border-teal-700 bg-teal-50" : "border-neutral-200 bg-white"}`}>
              {r.badge && <span className="self-start rounded-full bg-white px-2.5 py-0.5 text-[12px] font-bold text-teal-800">{r.badge}</span>}
              <h3 className="font-heading text-[15.5px] font-bold leading-snug text-ink-heading">{r.title}</h3>
              <p className="flex-1 text-[13px] leading-relaxed text-neutral-700">{r.detail}</p>
              <div className="flex flex-col gap-2 border-t border-neutral-100 pt-2.5">
                <strong className="text-[13.5px] text-ink">{r.price}</strong>
                {r.action}
              </div>
            </li>
          ))}
        </ul>

        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-w-0 flex-col gap-4">
            {access.ready ? (
              <SetupDrop businessId={workspace.businessId} places={workspace.places.map((p) => ({ id: p.id, name: p.name }))} canSetUp={canSetUp} />
            ) : (
              <section className={card}>
                <h3 className="font-heading text-[16px] font-bold text-ink-heading">Bulk Setup switches on after this week&apos;s update</h3>
                <p className="text-[13.5px] text-neutral-700">Until then, the free import takes a spreadsheet of up to 2,000 products.</p>
                <Link href="/products/import" className={`${btn2} self-start`}>Use the free import</Link>
              </section>
            )}

            <section className={card} aria-labelledby="jobs">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 id="jobs" className="font-heading text-[16px] font-bold text-ink-heading">Recent setup jobs</h3>
                <span className="text-[12.5px] text-neutral-600">The same jobs on the phone and the web</span>
              </div>
              {jobs.length === 0 ? (
                <p className="text-[13.5px] text-neutral-700">No files brought in yet. Drop one above and its free count shows here.</p>
              ) : (
                <ul className="flex flex-col divide-y divide-neutral-100">
                  {jobs.map((j) => {
                    const [label, tone] = STATUS[j.status] ?? [j.status, "bg-neutral-100 text-neutral-700"];
                    return (
                      <li key={`${j.kind}-${j.id}`} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-3">
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <strong className="truncate text-[14px] text-ink">{j.name}</strong>
                          <span className="text-[12.5px] text-neutral-600">{j.detail}</span>
                        </span>
                        <span className="flex items-center gap-2">
                          <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-bold ${tone}`}>{label}</span>
                          {j.href && (
                            <Link href={j.href} className={btn2}>
                              {j.kind === "bulk" ? "Open the job" : "See imports"}
                            </Link>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          <div className="flex flex-col gap-4">
            {holds && (
              <section className={card} aria-labelledby="have">
                <h3 id="have" className="font-heading text-[16px] font-bold text-ink-heading">What you have</h3>
                <p className="flex justify-between gap-3 text-[13.5px]">
                  <span>Smart Setup, products from photos</span>
                  <strong>{access.smartLeft.toLocaleString("en-GB")} left</strong>
                </p>
                <p className="flex justify-between gap-3 text-[13.5px]">
                  <span>Bulk Setup capacity</span>
                  <strong>{access.bulkLeft > 0 ? `${access.bulkLeft.toLocaleString("en-GB")} products` : "None yet"}</strong>
                </p>
                {access.bulkUntil && (
                  <p className="text-[12.5px] text-neutral-600">
                    Use it by {new Date(access.bulkUntil).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" })}.
                  </p>
                )}
                <p className="text-[12.5px] text-neutral-600">Pay from your Ascend Balance or directly by MoMo or card. Both give the same rights.</p>
              </section>
            )}
            <section className={card} aria-labelledby="packs">
              <h3 id="packs" className="font-heading text-[16px] font-bold text-ink-heading">{holds ? "More Bulk Setup, when you need it" : "Bulk Setup packs"}</h3>
              <ul className="flex flex-col divide-y divide-neutral-100 text-[13.5px]">
                {access.packs.map((p) => (
                  <li key={p.sku} className="flex items-center justify-between gap-3 py-2">
                    <span>{p.units.toLocaleString("en-GB")} products</span>
                    <span className="flex items-center gap-3">
                      {p.price !== null && <span className="hidden text-[12.5px] text-neutral-600 sm:inline">GHS {(p.price / p.units).toLocaleString("en-GB", { maximumFractionDigits: 3 })} each at full use</span>}
                      <strong className="num w-[72px] text-right">{p.price !== null ? ghs(p.price) : "Soon"}</strong>
                    </span>
                  </li>
                ))}
                <li className="flex items-center justify-between py-2">
                  <span>Larger catalogues</span>
                  <strong>Quote</strong>
                </li>
              </ul>
              <p className="text-[12.5px] leading-relaxed text-neutral-700">
                You buy processing capacity, not a product limit. Imported products stay forever, and you can always add more by hand for free. Duplicates, skipped and failed rows never use capacity. Capacity lasts 90 days.
              </p>
            </section>
            {!holds && (
              <section className={card} aria-labelledby="have">
                <h3 id="have" className="font-heading text-[16px] font-bold text-ink-heading">What you have</h3>
                <p className="flex justify-between gap-3 text-[13.5px]">
                  <span>Smart Setup, products from photos</span>
                  <strong>{access.smartLeft.toLocaleString("en-GB")} left</strong>
                </p>
                <p className="flex justify-between gap-3 text-[13.5px]">
                  <span>Bulk Setup capacity</span>
                  <strong>{access.bulkLeft > 0 ? `${access.bulkLeft.toLocaleString("en-GB")} products` : "None yet"}</strong>
                </p>
                {access.bulkUntil && (
                  <p className="text-[12.5px] text-neutral-600">
                    Use it by {new Date(access.bulkUntil).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" })}.
                  </p>
                )}
                <p className="text-[12.5px] text-neutral-600">Pay from your Ascend Balance or directly by MoMo or card. Both give the same rights.</p>
              </section>
            )}
          </div>
        </div>

        <p className="rounded-[12px] bg-gold-100 px-3.5 py-2.5 text-[12.5px] font-semibold text-gold-700">Pack prices are Ghana price tests, not approved prices. Live prices always come from the approved price list.</p>
      </div>
    </ModulePage>
  );
}
