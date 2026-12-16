import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, primaryAction } from "@/components/shell/Page";
import { StatusPill } from "@/components/shell/Parts";
import CampaignToggle from "@/components/discover/CampaignToggle";
import { MODULES, growthTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { formatGHS } from "@/lib/money";
import { campaignState, sortCampaigns, type Health } from "@/lib/growth/campaigns";
import { discoverFreshness } from "@/lib/growth/delivery";
import { campaignType, loadPromotionFigures } from "@/lib/promote/load";

export const dynamic = "force-dynamic";

// Campaigns (Growth spec v1.0, 10.1): every campaign, attention first, then
// running, then newest. Failed and stopped ones are never hidden. Each row
// opens the campaign, where its results are.

const FILTERS: Array<{ key: string; label: string; has: Health[] }> = [
  { key: "all", label: "All", has: [] },
  { key: "attention", label: "Needs attention", has: ["no_delivery", "listing", "balance"] },
  { key: "running", label: "Running", has: ["live", "no_delivery", "stale"] },
  { key: "review", label: "In review", has: ["review"] },
  { key: "ended", label: "Finished", has: ["completed", "declined", "paused", "draft"] },
];
const PAGE = 25;
const count = (n: number) => n.toLocaleString("en-GH");

export default async function CampaignsPage({ searchParams }: { searchParams: { show?: string; page?: string } }) {
  await checkPageAccess("/growth/campaigns");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.growth}>
        <EmptyState title="Sign in to see this." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const [figures, { stale }] = await Promise.all([loadPromotionFigures(workspace.businessId, 365), discoverFreshness()]);
  const state = (c: Parameters<typeof campaignState>[0]) => campaignState(c, { stale });
  const all = sortCampaigns(figures?.campaigns ?? [], { stale });
  const filter = FILTERS.find((f) => f.key === searchParams.show) ?? FILTERS[0];
  const list = filter.has.length ? all.filter((c) => filter.has.includes(state(c).health)) : all;
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(searchParams.page) || 1));
  const rows = list.slice((page - 1) * PAGE, page * PAGE);
  const href = (show: string, p = 1) => `/growth/campaigns${show === "all" && p === 1 ? "" : `?${new URLSearchParams({ ...(show !== "all" ? { show } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`}`;

  return (
    <ModulePage
      identity={MODULES.growth}
      title="Campaigns"
      tabs={growthTabs("/growth/campaigns")}
      action={process.env.DISCOVER_PAID_ENABLED === "true" &&
        <Link href="/growth/campaigns/new" className={primaryAction}>
          Create campaign
        </Link>
      }
    >
      {figures === null ? (
        <EmptyState title="Your campaigns did not load." detail="We could not reach your campaign records just now. Refresh the page in a moment." />
      ) : all.length === 0 ? (
        <EmptyState
          title="No campaigns yet."
          detail="A campaign shows something you sell to people looking for it on Ascend Discover. You set the budget, see the total before you submit, and Ascend reviews it before it runs."
          action={process.env.DISCOVER_PAID_ENABLED === "true" &&
            <Link href="/growth/campaigns/new" className={primaryAction}>
              Create campaign
            </Link>
          }
        />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
            {FILTERS.map((f) => {
              const n = f.has.length ? all.filter((c) => f.has.includes(state(c).health)).length : all.length;
              if (f.key !== "all" && n === 0) return null;
              return (
                <Link
                  key={f.key}
                  href={href(f.key)}
                  aria-current={filter.key === f.key ? "page" : undefined}
                  className={`tap inline-flex min-h-[40px] items-center rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
                    filter.key === f.key ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700"
                  }`}
                >
                  {f.label} ({n})
                </Link>
              );
            })}
          </div>

          <section className="overflow-hidden rounded-[20px] border border-line-brand bg-white">
            <div aria-hidden className={`hidden bg-neutral-50 px-[18px] py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-neutral-600 ${COLS}`}>
              <span>Campaign</span>
              <span className="text-right">Spent of budget</span>
              <span>Results, last 12 months</span>
              <span>Status</span>
            </div>
            {rows.length === 0 && <p className="px-[18px] py-4 text-[13.5px] text-neutral-600">No campaigns here.</p>}
            {rows.map((c) => {
              const st = state(c);
              return (
                <div key={c.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-neutral-100 px-[18px] py-3 text-[13.5px] first:border-t-0 ${COLS}`}>
                  <Link href={`/growth/campaigns/${c.id}`} className="tap flex min-w-0 basis-full flex-col lg:basis-auto">
                    <span className="font-semibold text-ink underline-offset-2 hover:underline">{c.itemName ?? workspace.businessName}</span>
                    <span className="text-xs text-neutral-600">
                      {campaignType(c)}
                      {c.city ? ` · ${c.city}` : ""}
                    </span>
                  </Link>
                  <span className="num text-neutral-700 lg:text-right">
                    {formatGHS(c.spent)} <span className="text-neutral-600">of {formatGHS(c.budget)}</span>
                  </span>
                  <span className="text-neutral-700">
                    {st.health === "review" || st.health === "declined" || st.health === "draft"
                      ? "Not started"
                      : `${count(c.seen)} impressions · ${count(c.clicks)} click${c.clicks === 1 ? "" : "s"} · ${count(c.orders + c.bookings)} ${c.itemKind === "service" ? "booking" : "order"}${c.orders + c.bookings === 1 ? "" : "s"}`}
                  </span>
                  <span className="flex items-center gap-2">
                    <StatusPill tone={st.tone}>{st.text}</StatusPill>
                    {(c.status === "paused" || (c.status === "running" && c.listingStatus === "eligible")) && <CampaignToggle campaignId={c.id} paused={c.status === "paused"} />}
                  </span>
                </div>
              );
            })}
          </section>

          {pages > 1 && (
            <nav aria-label="Pages" className="flex items-center gap-2 text-[13.5px]">
              {page > 1 && (
                <Link href={href(filter.key, page - 1)} className="tap inline-flex min-h-[44px] items-center px-2 font-semibold text-teal-700">
                  Newer
                </Link>
              )}
              <span className="text-neutral-600">
                Page {page} of {pages}
              </span>
              {page < pages && (
                <Link href={href(filter.key, page + 1)} className="tap inline-flex min-h-[44px] items-center px-2 font-semibold text-teal-700">
                  Older
                </Link>
              )}
            </nav>
          )}
        </div>
      )}
    </ModulePage>
  );
}

const COLS = "lg:grid lg:grid-cols-[minmax(0,1.5fr)_150px_minmax(0,1.3fr)_220px] lg:items-center lg:gap-3";
