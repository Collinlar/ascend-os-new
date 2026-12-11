import { ModulePage } from "@/components/shell/Module";
import { MODULES, productsTabs } from "@/lib/nav/modules";
import { currentWorkspace, earns } from "@/lib/nav/workspace";
import Link from "next/link";
import { supabaseServer } from "@/lib/supabase";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import CatalogueTable from "@/components/catalogue/CatalogueTable";
import { EmptyState, primaryAction, secondaryAction } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { catalogueScope, filterQuery, loadCataloguePage, parseFilters, type CatalogueFilters, type CataloguePage } from "@/lib/catalogue/page";
import { checkPageAccess } from "@/lib/authority/page";
import { OfferSlot } from "@/components/commercial/OfferSlot";
import { loadRecentJobs, unfinishedJob } from "@/lib/setup/load";

export const dynamic = "force-dynamic";

// Everything the merchant sells. The same catalogue the till reads, so a price changed here reaches the counter on the next
// sync rather than being entered twice.

// A failed query and a missing session are different problems with
// different fixes, and telling a merchant to sign in when the database is
// unreachable sends them somewhere that cannot help.
type LoadResult =
  | {
      kind: "ok";
      businessId: string;
      page: CataloguePage;
      tillServices: boolean;
      sellsOnline: boolean;
    }
  | { kind: "no_session" }
  | { kind: "no_business" }
  | { kind: "failed" };

// One page of the catalogue, searched, filtered and sorted in the database
// (spec v1.0, 5.1). Stock is Inventory's and is not read here.
async function load(filters: CatalogueFilters): Promise<LoadResult> {
  try {
    const personId = await currentPersonId();
    if (!personId) return { kind: "no_session" };
    const membership = await activeMembership<{ business_id: string }>(personId);
    if (!membership) return { kind: "no_business" };
    const db = supabaseServer();
    const workspace = await currentWorkspace().catch(() => null);
    const scope = await catalogueScope(db, membership.business_id);
    const page = await loadCataloguePage(db, scope, filters);
    return {
      kind: "ok",
      businessId: membership.business_id,
      page,
      tillServices: scope.tillServices,
      // The editor and the Shop column show only to a business that has
      // Shop, the same way the navigation does.
      sellsOnline: workspace?.capabilities.has("shop.storefront") ?? false,
    };
  } catch {
    return { kind: "failed" };
  }
}

export default async function Products({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  // Phase 1 authority check: records what it decides here, and acts on it
  // only once this page's group is enforced (lib/authority/enforce.ts).
  await checkPageAccess("/products");

  const filters = parseFilters(searchParams);
  const data = await load(filters);
  // Products is its own destination now (spec v1.0, section 4): what you
  // sell, beside Inventory's what you have, never folded inside it.
  const workspace = await currentWorkspace().catch(() => null);
  const caps = workspace?.capabilities ?? new Set<string>();
  const countsStock = earns(caps, "/inventory");
  const [pending, history] =
    data.kind === "ok"
      ? await Promise.all([unfinishedJob(data.businessId).catch(() => null), loadRecentJobs(data.businessId, 1).catch(() => [])])
      : [null, []];
  const empty = data.kind === "ok" && data.page.counts.all === 0 && data.page.counts.archived === 0 && filters.status === "active";
  const resume = pending ? { href: `/products/setup/${pending.id}`, name: pending.name } : null;

  return (
    <ModulePage
      identity={MODULES.products}
      title="Products"
      tabs={productsTabs("all", history.length > 0, data.kind === "ok" && !empty)}
      action={data.kind === "ok" ? (
            <>
              {countsStock && (
                <Link href="/inventory?tab=stock" className={secondaryAction}>
                  <Icon name="box" size={16} />
                  See my stock
                </Link>
              )}
              <Link href="/products/add" className={primaryAction}>
                <Icon name="plus" size={16} />
                Add products
              </Link>
            </>
          ) : null}
    >

      {data.kind === "no_session" && (
        <EmptyState
          title="Sign in to manage your products."
          detail="We send a code to the WhatsApp number your business is set up with."
        />
      )}
      {data.kind === "no_business" && (
        <EmptyState
          title="Set up your business first."
          detail="Your products live here once it exists."
        />
      )}
      {data.kind === "failed" && (
        <EmptyState
          title="We could not load your products just now."
          detail="Refresh in a moment."
          action={
            <Link href="/products" className={secondaryAction}>
              Load my products again
            </Link>
          }
        />
      )}
      {/* A file already counted and waiting: pick it up rather than start a
          second job for the same products (spec 5.3). */}
      {data.kind === "ok" && resume && !empty && (
        <div className="mb-4 flex flex-col gap-2 rounded-[16px] border border-line-brand bg-teal-50 px-[18px] py-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="min-w-0 text-[14px] text-ink">
            <strong className="font-semibold">Continue your product setup.</strong>{" "}
            <span className="text-neutral-700">{resume.name} is waiting for your review.</span>
          </span>
          <Link href={resume.href} className={`${secondaryAction} flex-none`}>
            Pick up where I stopped
          </Link>
        </div>
      )}
      {data.kind === "ok" && empty && (
        // Spec 5.3: one way forward, no prices. A file already counted comes
        // first, so nobody starts a second job for the same products.
        <EmptyState
          title={resume ? "Continue your product setup." : "Add your first product."}
          detail={resume ? `${resume.name} is counted and waiting for your review.` : "Enter it yourself, upload a list or use a photo."}
          action={
            <Link href={resume ? resume.href : "/products/add"} className={primaryAction}>
              {resume ? "Pick up where I stopped" : "Add products"}
            </Link>
          }
        />
      )}
      {data.kind === "ok" && !empty && (
        <CatalogueTable
          // A new view is a new table: selection and open editors reset.
          key={filterQuery(filters)}
          businessId={data.businessId}
          data={data.page}
          filters={filters}
          sellsOnline={data.sellsOnline}
          countsStock={countsStock}
          tillServices={data.tillServices}
        />
      )}
      {/* An offer, if the rules allow one (K3). After the work, never before it. */}
      <OfferSlot surface="products" className="mt-4" />
    </ModulePage>
  );
}
