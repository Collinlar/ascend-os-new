import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, secondaryAction } from "@/components/shell/Page";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { supabaseServer } from "@/lib/supabase";
import { ascendWhatsApp, loadBilling } from "@/lib/billing/load";
import { loadPackages } from "@/lib/billing/package";
import { DELIVERY_WAYS, HELP_SCOPES, PRODUCT_COUNTS, RECORDS_NOW, currentFor, labelOf, loadSetupRequests, requestState } from "@/lib/billing/setup";
import HelpRequest from "@/components/catalogue/HelpRequest";

export const dynamic = "force-dynamic";

// Get help with your products (spec v1.0, section 10): a short request for
// a quote, asked from Products where the work is, not from Billing. A
// Business Solution that already includes setting the business up goes to
// the team doing it instead of a new charge. A request already made shows
// where it stands, so nobody asks twice.

const SKU = "setup_migration";

const card = "flex flex-col gap-2 rounded-[16px] border border-line-brand bg-white px-5 py-4";

export default async function HelpPage({ searchParams }: { searchParams: { from?: string; more?: string } }) {
  await checkPageAccess("/products/add/help");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.products} title="Get help">
        <EmptyState title="Sign in to ask for help." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const db = supabaseServer();
  const [ctx, billing, requests, packages, places] = await Promise.all([
    resolveAuthority(workspace.personId, workspace.businessId).catch(() => null),
    loadBilling(workspace.businessId).catch(() => null),
    loadSetupRequests(workspace.businessId).catch(() => null),
    loadPackages(workspace.businessId).catch(() => []),
    db.from("location").select("id, name").eq("business_id", workspace.businessId).eq("active", true).order("created_at"),
  ]);
  const canAsk = !!ctx?.active && ctx.permissions.has("business.settings");
  const offered = !!billing?.offers.find((o) => o.sku === SKU && o.mode === "ask");
  const r = requests ? currentFor(requests, SKU) : null;
  const state = r ? requestState(r) : null;
  // Setup already paid for in a Business Solution and not finished.
  const covering = packages.find((p) => p.settingUp && !p.refunded) ?? null;
  const manager = billing?.manager ?? null;
  const wa = billing ? ascendWhatsApp(manager, `Hello, this is ${billing.businessName}. I need help with my products.`) : null;
  const from = searchParams.from && /^[TA][0-9]{2}$/.test(searchParams.from) ? searchParams.from : undefined;
  const placeList = (places.data ?? []) as Array<{ id: string; name: string }>;

  const ask = (
    <HelpRequest
      businessId={workspace.businessId}
      scopes={HELP_SCOPES}
      places={placeList}
      recordsNow={RECORDS_NOW}
      counts={PRODUCT_COUNTS}
      ways={DELIVERY_WAYS}
      from={from}
    />
  );

  return (
    <ModulePage identity={MODULES.products} title="Get help">
      <Link href="/products/add" className="tap mb-3 inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
        Back to Add products
      </Link>
      <div className="flex max-w-[760px] flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-heading text-[24px] font-medium leading-tight text-ink-heading">Let Ascend help with your products.</h2>
          <p className="text-[14px] text-neutral-700">
            Matching a list, counting stock, photos, training or moving from another system. Tell us what you need and Ascend writes you a quote. Adding products yourself stays free.
          </p>
        </div>

        {r && state && r.status !== "declined" ? (
          // Already asked: where it stands, never a second request.
          <section className={card}>
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-600">Your request {r.reference}</span>
            <strong className="text-[16px] text-ink">{state.label}</strong>
            {r.helpScope.length > 0 && (
              <span className="text-[13.5px] text-neutral-700">{r.helpScope.map((k) => labelOf(HELP_SCOPES, k) ?? k).join(", ")}</span>
            )}
            <span className="flex flex-wrap gap-2 pt-1">
              <Link href={`/billing/ask/${SKU}`} className={secondaryAction}>
                {r.status === "quoted" ? "See my quote" : "See my request"}
              </Link>
              {wa && (
                <a href={wa} target="_blank" rel="noopener noreferrer" className="tap inline-flex min-h-[44px] items-center px-2 text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                  {manager ? `WhatsApp ${manager.name}` : "WhatsApp Ascend"}
                </a>
              )}
            </span>
          </section>
        ) : covering && searchParams.more !== "1" ? (
          // Covered work goes to the team doing it, not to a new quote.
          <section className={card}>
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-600">Included in {covering.name}</span>
            <strong className="text-[16px] text-ink">Setting up your business is already part of your package.</strong>
            <span className="text-[13.5px] text-neutral-700">
              {manager ? `${manager.name} and Ascend's team are` : "Ascend's team is"} setting it up. Tell them what you need for your products; you do not pay again for what your package covers.
            </span>
            <span className="flex flex-wrap gap-2 pt-1">
              {wa && (
                <a href={wa} target="_blank" rel="noopener noreferrer" className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800">
                  {manager ? `WhatsApp ${manager.name}` : "WhatsApp Ascend's team"}
                </a>
              )}
              <Link href={`/billing/package/${covering.orderId}`} className={secondaryAction}>
                See what my package includes
              </Link>
            </span>
            {canAsk && offered && requests !== null && (
              <Link href="/products/add/help?more=1" className="tap inline-flex min-h-[44px] items-center self-start text-[13px] font-semibold text-teal-700 hover:text-teal-800">
                Need something your package does not include? Ask for a quote
              </Link>
            )}
          </section>
        ) : !offered || requests === null ? (
          <section className={card}>
            <strong className="text-[15px] text-ink">Asking for a quote here is not switched on for your business yet.</strong>
            <span className="text-[13.5px] text-neutral-700">Message Ascend and say what you need. Adding products yourself stays free.</span>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                {manager ? `WhatsApp ${manager.name}` : "WhatsApp Ascend"}
              </a>
            )}
          </section>
        ) : !canAsk ? (
          <section className={card}>
            <strong className="text-[15px] text-ink">The business owner asks for this.</strong>
            <span className="text-[13.5px] text-neutral-700">A quote is paid from the business, so the owner sends the request. Show them this page, or keep adding products yourself for free.</span>
          </section>
        ) : (
          <section className="rounded-[16px] border border-line-brand bg-white px-5 py-5">
            {r?.status === "declined" && r.declineReason && (
              <p className="mb-4 rounded-[12px] bg-neutral-50 px-3.5 py-2.5 text-[13.5px] text-ink">
                Ascend could not take on your last request: {r.declineReason}
              </p>
            )}
            {ask}
          </section>
        )}

        <Link href="/products/add" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
          Add products myself for free
        </Link>
      </div>
    </ModulePage>
  );
}
