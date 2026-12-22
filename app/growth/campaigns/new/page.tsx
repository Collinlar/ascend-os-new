import Link from "next/link";
import { supabaseServer } from "@/lib/supabase";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import NewCampaign, { type CampaignListing } from "@/components/discover/NewCampaign";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { loadBalance } from "@/lib/promote/load";
import { growthNote, growthRoutes } from "@/lib/growth/routes";
import { cleanDraft, type SavedDraft } from "@/lib/growth/draft";

export const dynamic = "force-dynamic";

// Create campaign (Growth spec v1.0, section 6): a guided workflow, not a
// tab. Goal, then what to promote, then the budget, then review. Opened
// from a product, a recommendation or Visibility, it starts with the goal
// and the listing chosen, both still editable. Funding is the available
// Balance, the same figure Billing shows (section 8).

export default async function CreateCampaignPage({ searchParams }: { searchParams: { listing?: string; from?: string; why?: string } }) {
  await checkPageAccess("/growth/campaigns");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.growth} title="Create campaign">
        <EmptyState title="Sign in to create a campaign." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  if (process.env.DISCOVER_PAID_ENABLED !== "true") {
    return (
      <ModulePage identity={MODULES.growth} title="Campaigns">
        <EmptyState title="New paid placements are on hold" detail="We’re checking audience reach. Eligible listings can still appear on Discover for free."
          action={<Link href="/growth/visibility" className="font-semibold text-teal-800">Review visibility</Link>} />
      </ModulePage>
    );
  }
  const note = growthNote(searchParams.from, searchParams.why);
  const db = supabaseServer();
  const authority = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  const [listings, places, biz, balance, routes, draftRow] = await Promise.all([
    db
      .from("discover_listing")
      .select("id, status, category, city, item:item_id(id, name, kind, base_price, photo_url, category), cat:discover_category(label)")
      .eq("business_id", workspace.businessId)
      .eq("status", "eligible")
      .limit(5000),
    db.from("location").select("id, name, city").eq("business_id", workspace.businessId).eq("active", true).order("created_at"),
    db.from("business").select("name, identity_verification").eq("id", workspace.businessId).maybeSingle(),
    loadBalance(workspace.businessId),
    growthRoutes(workspace.businessId, workspace.capabilities, authority?.permissions ?? new Set<string>()).catch(() => []),
    // The draft kept on the server (0218), from any device. Before 0218
    // runs this read fails and the form falls back to the tab's own copy.
    db.from("campaign_draft").select("payload, version, updated_at").eq("business_id", workspace.businessId).maybeSingle(),
  ]);
  const draftData = draftRow.error ? null : (draftRow.data as { payload: unknown; version: number; updated_at: string } | null);
  const cleaned = draftData ? cleanDraft(draftData.payload) : null;
  const savedDraft: SavedDraft | null = draftData && cleaned ? { draft: cleaned, version: draftData.version, updatedAt: draftData.updated_at } : null;

  const options: CampaignListing[] = ((listings.data ?? []) as Array<Record<string, unknown>>).map((l) => {
    const item = l.item as { id: string; name: string; kind: string; base_price: number | null; photo_url: string | null; category: string | null } | null;
    return {
      id: l.id as string,
      name: item?.name ?? "Your whole Shop",
      kind: item ? (item.kind === "service" ? "service" : "product") : "shop",
      price: item?.base_price === null || item?.base_price === undefined ? null : Number(item.base_price),
      photo: item?.photo_url ?? null,
      category: (l.category as string) ?? null,
      categoryLabel: (l.cat as { label: string } | null)?.label ?? item?.category ?? null,
      city: (l.city as string) ?? null,
    };
  });
  const back = routes.find((r) => r.key === "existing" && r.eligible);

  return (
    <ModulePage identity={MODULES.growth} title="Create campaign">
      <div className="flex flex-col gap-4">
        <Link href="/growth" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-semibold text-teal-700 underline-offset-2 hover:underline">
          Back to Growth
        </Link>
        {note && <p className="rounded-[14px] bg-teal-50 px-4 py-3 text-[13.5px] text-teal-900">{note}</p>}
        <NewCampaign
          businessId={workspace.businessId}
          businessName={(biz.data?.name as string) ?? workspace.businessName}
          verified={biz.data?.identity_verification === "verified"}
          listings={options}
          places={((places.data ?? []) as Array<Record<string, unknown>>).map((p) => ({ id: p.id as string, name: p.name as string, city: (p.city as string) ?? null }))}
          available={balance.available}
          bringBack={back ? { label: back.action.label, href: back.action.href, line: back.line } : null}
          initialListing={options.some((o) => o.id === searchParams.listing) ? (searchParams.listing as string) : null}
          savedDraft={savedDraft}
          serverDrafts={!draftRow.error}
        />
      </div>
    </ModulePage>
  );
}
