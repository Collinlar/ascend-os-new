import Link from "next/link";
import { notFound } from "next/navigation";
import { supabaseServer } from "@/lib/supabase";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, secondaryAction } from "@/components/shell/Page";
import { StatusPill } from "@/components/shell/Parts";
import CampaignToggle from "@/components/discover/CampaignToggle";
import { MODULES, growthTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { formatGHS } from "@/lib/money";
import { campaignState, day } from "@/lib/growth/campaigns";
import { discoverFreshness } from "@/lib/growth/delivery";
import { campaignType, loadPromotionFigures } from "@/lib/promote/load";

export const dynamic = "force-dynamic";

// One campaign (Growth spec v1.0, 10.1 to 10.3; round 3, P1): is it
// running, what it has cost, who saw it, who showed interest, what business
// followed, and whether it was worth it. Results come with the campaign; no
// other pass is needed to see them. Attributed sales count orders and
// bookings within 7 days of a click on Discover (0146).

const count = (n: number) => n.toLocaleString("en-GH");

export default async function CampaignDetail({ params }: { params: { id: string } }) {
  await checkPageAccess("/growth/campaigns");
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) notFound();
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.growth}>
        <EmptyState title="Sign in to see this." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const db = supabaseServer();
  const [figures, daysRes, fresh] = await Promise.all([
    loadPromotionFigures(workspace.businessId, 365),
    db.rpc("promotion_days", { p_business: workspace.businessId, p_campaign: params.id }),
    discoverFreshness(),
  ]);
  if (figures === null) {
    return (
      <ModulePage identity={MODULES.growth} title="Campaign" tabs={growthTabs("/growth/campaigns")}>
        <EmptyState title="This campaign did not load." detail="We could not reach your campaign records just now. Refresh the page in a moment." />
      </ModulePage>
    );
  }
  const c = figures.campaigns.find((x) => x.id === params.id);
  if (!c) notFound();

  const st = campaignState(c, { stale: fresh.stale });
  const started = !(st.health === "review" || st.health === "declined" || st.health === "draft");
  const days = ((daysRes.data ?? []) as Array<{ day: string; seen: number; clicks: number; orders: number; bookings: number; sales: number }>).slice(-30);
  const peak = Math.max(1, ...days.map((d) => d.clicks));
  const sold = c.orders + c.bookings;
  const perCedi = figures.traced && c.spent > 0 ? c.sales / c.spent : null;
  const finished = st.health === "completed";
  const warn = st.health === "no_delivery" || st.health === "listing" || st.health === "balance";

  return (
    <ModulePage identity={MODULES.growth} title={c.itemName ?? workspace.businessName} tabs={growthTabs("/growth/campaigns")}>
      <div className="flex flex-col gap-4">
        <Link href="/growth/campaigns" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-semibold text-teal-700 underline-offset-2 hover:underline">
          All campaigns
        </Link>

        <section className="flex flex-wrap items-start justify-between gap-3 rounded-[20px] border border-line-brand bg-white px-[18px] py-4 sm:px-6">
          <span className="flex min-w-0 flex-col gap-1">
            <span className="text-[13px] text-neutral-600">{campaignType(c)}</span>
            <span className="text-[14px] text-ink">
              {[
                c.city ? `Shown to people searching in ${c.city}` : "On Discover",
                c.dailyBudget !== null ? `up to ${formatGHS(c.dailyBudget)} a day` : null,
                c.reviewStatus === "approved" ? `${day(c.startsAt)}${c.endsAt ? ` to ${day(c.endsAt)}` : ""}` : c.days ? `${c.days} days once approved` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          <span className="flex items-center gap-2">
            <StatusPill tone={st.tone}>{st.text}</StatusPill>
            {(c.status === "paused" || (c.status === "running" && c.listingStatus === "eligible")) && <CampaignToggle campaignId={c.id} paused={c.status === "paused"} />}
          </span>
          {st.line && (
            <p className={`basis-full rounded-control px-3 py-2 text-[13.5px] leading-snug ${warn ? "bg-gold-100 font-semibold text-gold-700" : st.health === "declined" ? "bg-danger-tint text-danger-ink" : "bg-neutral-50 text-neutral-700"}`}>
              {st.line}
              {st.health === "no_delivery" && " You can pause it at any time."}
              {st.health === "listing" && (
                <>
                  {" "}
                  <Link href="/growth/visibility" className="underline">
                    Open Visibility
                  </Link>
                </>
              )}
            </p>
          )}
        </section>

        {started && (
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Figure label="Spent" value={formatGHS(c.spent)} sub={`Of a ${formatGHS(c.budget)} budget`} />
            <Figure label="Impressions" value={count(c.seen)} sub="Times it was shown, not people" />
            <Figure label="Clicks" value={count(c.clicks)} sub={c.seen > 0 ? `${((c.clicks / c.seen) * 100).toFixed(1)}% of impressions` : "No activity recorded"} />
            <Figure
              label={c.itemKind === "service" ? "Attributed bookings" : "Attributed orders"}
              value={figures.traced ? count(sold) : "Not measured"}
              sub={figures.traced ? (c.sales > 0 ? `${formatGHS(c.sales)} in attributed sales` : "Within 7 days of a click") : "Orders cannot be traced to clicks yet"}
            />
          </dl>
        )}

        {started && (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
            <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-4">
              <h2 className="font-heading text-base font-bold text-ink-heading">Clicks by day</h2>
              {days.length === 0 ? (
                <p className="mt-2 text-[13.5px] text-neutral-600">No activity recorded yet. Days show here once people see it.</p>
              ) : (
                <>
                  <div className="mt-4 flex h-[150px] items-end gap-1.5" role="img" aria-label={`Clicks by day over ${days.length} days`}>
                    {days.map((d) => (
                      <span key={d.day} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                        {d.orders + d.bookings > 0 && <span aria-hidden className="h-2 w-2 rounded-full bg-gold" />}
                        <span className="w-full rounded-t-[4px] bg-teal-brand" style={{ height: `${Math.max(2, (d.clicks / peak) * 100)}%` }} />
                      </span>
                    ))}
                  </div>
                  <div className="mt-1.5 flex justify-between text-[11.5px] text-neutral-600">
                    <span>{day(days[0].day)}</span>
                    <span>{day(days[days.length - 1].day)}</span>
                  </div>
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-neutral-600">
                    <span aria-hidden className="h-2 w-2 rounded-full bg-gold" /> A day with an attributed order or booking
                  </p>
                </>
              )}
            </section>

            <div className="flex flex-col gap-4">
              <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-4">
                <h2 className="font-heading text-base font-bold text-ink-heading">Attributed sales per GHS 1 spent</h2>
                <p className="num mt-1 font-heading text-[26px] font-extrabold text-ink-heading">{perCedi === null ? "Not available yet" : formatGHS(Math.round(perCedi * 100) / 100)}</p>
                <p className="mt-1 text-xs leading-relaxed text-neutral-600">
                  {perCedi === null
                    ? c.spent > 0
                      ? "Shows once an order can be traced to a click."
                      : "Shows once the campaign has spent something."
                    : `${formatGHS(c.sales)} in attributed sales from ${formatGHS(c.spent)} spent. This is attributed sales, not profit or proof the campaign caused them.`}
                </p>
              </section>
              <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-4">
                <h2 className="font-heading text-base font-bold text-ink-heading">What it costs</h2>
                <p className="num mt-1 font-heading text-[22px] font-extrabold text-ink-heading">
                  {formatGHS(c.spent)} <span className="text-[14px] font-semibold text-neutral-600">of {formatGHS(c.budget)}</span>
                </p>
                <span className="mt-2 block h-2 overflow-hidden rounded-full bg-neutral-100">
                  <span className="block h-full rounded-full bg-teal" style={{ width: `${Math.min(100, (c.spent / Math.max(c.budget, 0.01)) * 100)}%` }} />
                </span>
                <p className="mt-2 text-xs leading-relaxed text-neutral-600">
                  {formatGHS(c.costPerClick)} for each click on Discover, from your Ascend Balance{c.dailyBudget !== null ? `, never more than ${formatGHS(c.dailyBudget)} a day` : ""} or {formatGHS(c.budget)} in all. Being shown is free. What it does not spend is released when it ends.
                </p>
                <Link href="/billing/payments" className={`${secondaryAction} mt-3 min-h-[44px]`}>
                  See Balance and payments
                </Link>
              </section>
            </div>
          </div>
        )}

        {finished && c.listingStatus === "eligible" && (
          <Link href={`/growth/campaigns/new?listing=${c.listingId}`} className={`${secondaryAction} self-start`}>
            Run a similar campaign
          </Link>
        )}

        <p className="text-[12.5px] leading-relaxed text-neutral-600">
          Attributed orders and bookings are ones made on your Shop or booking page within 7 days of a click on this campaign. Sales at the till and walk-in customers cannot be traced to a click, so they are not measured here. Orders can still arrive for 7 days after a campaign ends.
        </p>
      </div>
    </ModulePage>
  );
}

function Figure({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-[18px] border border-line-brand bg-white px-4 py-3.5">
      <dt className="text-[12.5px] text-neutral-600">{label}</dt>
      <dd className="num font-heading text-[22px] font-extrabold text-ink-heading">{value}</dd>
      <dd className="text-xs text-neutral-600">{sub}</dd>
    </div>
  );
}
