import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, primaryAction, secondaryAction } from "@/components/shell/Page";
import { StatusPill } from "@/components/shell/Parts";
import CampaignToggle from "@/components/discover/CampaignToggle";
import { MODULES, growthTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { formatGHS } from "@/lib/money";
import { growthRoutes, WHY } from "@/lib/growth/routes";
import { campaignState, sortCampaigns } from "@/lib/growth/campaigns";
import { discoverFreshness } from "@/lib/growth/delivery";
import { campaignType, loadPromotionFigures } from "@/lib/promote/load";
import { loadSuggestions } from "@/lib/promote/suggest";

export const dynamic = "force-dynamic";

// Growth overview (Growth, Promotions & Discover Experience spec v1.0,
// section 5). What appears first follows where the business stands: its
// campaigns when it has some, the two ways to grow, then at most two things
// worth doing next with the evidence behind them. No zero-filled metrics or
// empty funnel for a business that has not run a campaign, no Balance
// panel (that is Billing), and no recommendation when there is nothing
// useful to say.

const count = (n: number) => n.toLocaleString("en-GH");

export default async function GrowthOverview() {
  await checkPageAccess("/growth");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.growth}>
        <EmptyState title="Sign in to see this." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const authority = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  const permissions = authority?.permissions ?? new Set<string>();
  const onDiscover = workspace.capabilities.has("discover.listing");
  const canCampaign = onDiscover && permissions.has("campaigns.send");

  const [routes, figures, suggestions, fresh0] = await Promise.all([
    growthRoutes(workspace.businessId, workspace.capabilities, permissions),
    canCampaign ? loadPromotionFigures(workspace.businessId) : Promise.resolve(null),
    canCampaign ? loadSuggestions(workspace.businessId).catch(() => []) : Promise.resolve([]),
    canCampaign ? discoverFreshness() : Promise.resolve({ lastEventAt: null, stale: false }),
  ]);
  const stale = fresh0.stale;
  const fresh = routes.find((r) => r.key === "new");
  const campaigns = sortCampaigns(figures?.campaigns ?? [], { stale });
  const shown = campaigns.slice(0, 3);
  const states = shown.map((c) => campaignState(c, { stale }));
  const t = figures?.totals;
  const measured = Boolean(t && (t.seen > 0 || t.spent > 0));
  const hasShop = workspace.capabilities.has("shop.storefront");

  // What the campaigns section says first (spec 5.2).
  const lead = states.some((s) => s.health === "no_delivery")
    ? "No impressions recorded yet."
    : states.some((s) => s.health === "stale")
      ? "Reporting delayed."
    : states.some((s) => s.health === "listing" || s.health === "balance")
      ? "A campaign needs your attention."
      : states.some((s) => s.health === "live")
        ? "Your campaigns are running."
        : states.some((s) => s.health === "review")
          ? "Your campaign is with Ascend for review."
          : "See what your campaign delivered.";

  const campaignsSection = shown.length > 0 && (
    <section className="flex flex-col overflow-hidden rounded-[20px] border border-line-brand bg-white">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-[18px] pb-1 pt-4 sm:px-6">
        <h2 className="font-sans text-[19px] font-semibold text-ink-heading">{lead}</h2>
        <Link href="/growth/campaigns" className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-700 underline-offset-2 hover:underline">
          {campaigns.length > shown.length ? `All ${campaigns.length} campaigns` : "All campaigns"}
        </Link>
      </div>
      <ul>
        {shown.map((c, i) => {
          const st = states[i];
          return (
            <li key={c.id} className="flex flex-col gap-2 border-t border-neutral-100 px-[18px] py-4 first:border-t-0 sm:px-6 md:flex-row md:items-center md:gap-6">
              <Link href={`/growth/campaigns/${c.id}`} className="tap flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[12.5px] text-neutral-600">{campaignType(c)}</span>
                <span className="font-semibold text-ink underline-offset-2 hover:underline">{c.itemName ?? workspace.businessName}</span>
                <span className="num text-[13px] text-neutral-700">
                  {formatGHS(c.spent)} of {formatGHS(c.budget)} spent
                  {st.health === "live" || st.health === "completed" ? ` · ${count(c.seen)} impressions · ${count(c.clicks)} click${c.clicks === 1 ? "" : "s"}` : ""}
                </span>
                {st.line && st.health !== "completed" && <span className="text-[12.5px] leading-snug text-neutral-600">{st.line}</span>}
              </Link>
              <span className="flex flex-none items-center gap-2">
                <StatusPill tone={st.tone}>{st.text}</StatusPill>
                {(c.status === "paused" || (c.status === "running" && c.listingStatus === "eligible")) && <CampaignToggle campaignId={c.id} paused={c.status === "paused"} />}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );

  return (
    <ModulePage
      identity={MODULES.growth}
      tabs={canCampaign ? growthTabs("/growth") : permissions.has("campaigns.send") &&
        (workspace.capabilities.has("services.bookings") || workspace.capabilities.has("shop.storefront"))
          ? growthTabs("/growth").filter(tab => tab.href !== "/growth/campaigns") : []}
      action={
        fresh?.eligible ? (
          <Link href="/growth/campaigns/new" className={primaryAction}>
            Create campaign
          </Link>
        ) : undefined
      }
    >
      <div className="flex max-w-[920px] flex-col gap-6">
        {campaignsSection}

        <section className="flex flex-col gap-3">
          <h2 className="font-heading text-[24px] font-medium leading-[1.15] text-ink-heading sm:text-[28px]">
            {fresh && !fresh.eligible && fresh.why !== "cannot_send"
              ? "Get your business ready to be found."
              : campaigns.length === 0
                ? "Ready to reach more customers?"
                : "How would you like to grow?"}
          </h2>
          <ul className="flex flex-col overflow-hidden rounded-[20px] border border-line-brand bg-white">
            {routes.map((r) => (
              <li key={r.key} className="flex flex-col gap-4 border-t border-neutral-100 px-[18px] py-5 first:border-t-0 sm:px-6 md:flex-row md:items-center md:gap-8">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <h3 className="font-heading text-[20px] font-medium leading-tight text-ink-heading">{r.title}</h3>
                  <p className="text-[14px] leading-relaxed text-neutral-600">{r.eligible ? r.line : r.why ? WHY[r.why] : r.line}</p>
                </div>
                <div className="flex flex-none md:w-[230px] md:justify-end">
                  {r.eligible ? (
                    <Link href={r.action.href} className={`${campaigns.length === 0 ? primaryAction : secondaryAction} self-start`}>
                      {r.action.label}
                    </Link>
                  ) : (
                    r.prerequisite && (
                      <Link href={r.prerequisite.href} className={`${secondaryAction} self-start`}>
                        {r.prerequisite.label}
                      </Link>
                    )
                  )}
                </div>
              </li>
            ))}
          </ul>
          {hasShop && (
            <p className="text-[13.5px] text-neutral-600">
              Free any time:{" "}
              <Link href="/shop" className="tap font-semibold text-teal-700 underline-offset-2 hover:underline">
                share your Shop link
              </Link>{" "}
              on WhatsApp and with your customers.
            </p>
          )}
        </section>

        {suggestions.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="font-sans text-[19px] font-semibold text-ink-heading">Worth doing next</h2>
            <div className="flex flex-col gap-3 md:flex-row">
              {suggestions.slice(0, 2).map((s) => (
                <div key={s.key} className="flex flex-1 flex-col gap-2 rounded-[16px] border border-line-brand bg-teal-50 px-[18px] py-4">
                  <strong className="font-sans text-[16px] text-ink-heading font-semibold">{s.title}</strong>
                  <span className="text-[13.5px] leading-snug text-neutral-700">{s.why}</span>
                  <Link href={s.href} className={`${secondaryAction} mt-1 self-start`}>
                    {s.action}
                  </Link>
                </div>
              ))}
            </div>
          </section>
        )}

        {measured && t && (
          <section className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-[18px] py-4 sm:px-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-sans text-[17px] font-semibold text-ink-heading">Performance</h2>
              <span className="text-xs text-neutral-600">{stale ? "All campaigns · last 30 days · reporting delayed" : "All campaigns · last 30 days"}</span>
            </div>
            <dl className="grid grid-cols-3 gap-3">
              <Stat label="Spent" value={formatGHS(t.spent)} />
              <Stat label="Impressions" value={count(t.seen)} />
              <Stat label="Attributed orders and bookings" value={count(t.orders + t.bookings)} />
            </dl>
            <p className="text-xs leading-relaxed text-neutral-600">
              Impressions count times a sponsored listing was shown, not people. Orders and bookings count when they follow a click on Discover within 7 days; sales at the till and walk-ins are not measured.
            </p>
          </section>
        )}
      </div>
    </ModulePage>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[12.5px] leading-tight text-neutral-600">{label}</dt>
      <dd className="num font-heading text-[22px] font-medium text-ink-heading">{value}</dd>
    </div>
  );
}
