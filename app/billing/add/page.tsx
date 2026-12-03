import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, secondaryAction } from "@/components/shell/Page";
import { Card, Pill } from "@/components/billing/Parts";
import { EntitlementChip } from "@/components/commercial/Kit";
import { ReportCheckout } from "@/components/billing/BillingActions";
import { MODULES, billingTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { ghs, loadBilling, type Offer } from "@/lib/billing/load";
import { currentFor, loadSetupRequests, requestState } from "@/lib/billing/setup";

export const dynamic = "force-dynamic";

// Add to your business (round 5, K2), from the redrawn page: every Ascend
// service, grouped by the job it does (Get set up, Run the business, Grow,
// Know and protect, Equip), filtered by what it is (packs, passes, devices,
// quotes). Prices come from the price book. What can be bought here opens
// its quote; devices and visits are arranged with Ascend; what Ascend
// cannot deliver yet says Coming and cannot be bought.

const FILTERS: Array<[string, string]> = [
  ["all", "All"],
  ["packs", "Packs"],
  ["passes", "Passes"],
  ["devices", "Devices"],
  ["quotes", "Quotes"],
];

type Group = "setup" | "run" | "grow" | "know" | "equip";
const GROUPS: Array<[Group, string, string]> = [
  ["setup", "Get set up", "Setting up yourself is always free."],
  ["run", "Run the business", "Selling, records, roles and documents stay free."],
  ["grow", "Grow", "Your Shop link and Discover listing stay free."],
  ["know", "Know and protect", "Your reports and security alerts stay free."],
  ["equip", "Equip", "Mobile POS on any phone stays free."],
];

function groupOf(o: Offer): Group | null {
  if (o.section === "setup" || o.sku.startsWith("smart_setup")) return "setup";
  if (o.section === "run") return "run";
  if (o.section === "packs") return "grow";
  if (o.section === "grow") return "know";
  if (o.section === "devices") return "equip";
  return null;
}

/** A device arranged by quote is both a device and a quote. */
function matches(o: Offer, show: string): boolean {
  if (show === "all") return true;
  if (show === "devices") return o.kind === "hardware";
  if (show === "quotes") return o.mode === "ask";
  return typeOf(o).key === show;
}

function typeOf(o: Offer): { key: string; label: string } {
  if (o.mode === "ask") return { key: "quotes", label: o.kind === "hardware" ? "Device, by quote" : "Quote" };
  if (o.kind === "hardware") return { key: "devices", label: "Device" };
  if (o.kind === "capacity") return { key: "packs", label: "Usage pack" };
  if (o.kind === "duration_pass") return { key: "passes", label: "Pass" };
  return { key: "passes", label: "One-time" };
}

function term(o: Offer): string {
  if (o.kind === "hardware") return "one-time, device";
  if (o.days === 365) return "12 months";
  if (o.days === 182) return "6 months";
  if (o.days === 30) return "30 days";
  if (o.kind === "capacity") return "use it when you need it";
  return "one-time";
}

// The owner-initiated offer each quote belongs to (round 6, S1), so the
// Control Center's funnel counts requests made from the catalogue.
const RULE_FOR: Record<string, string> = {
  setup_starter: "T03",
  setup_multi: "T03",
  setup_migration: "T02",
  setup_location: "T08",
  printer_58mm: "T06",
};

export default async function AddPage({ searchParams }: { searchParams: { show?: string } }) {
  await checkPageAccess("/billing");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.billing}>
        <EmptyState title="Sign in to see this." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const d = await loadBilling(workspace.businessId);
  const show = FILTERS.some(([k]) => k === searchParams.show) ? (searchParams.show as string) : "all";
  const shown = d.offers.filter((o) => groupOf(o) !== null && matches(o, show));
  // Requests asked for (S1), so each quote offer says where it is. Before
  // 0159 there are none, and every quote offer opens the ask page anyway.
  const requests = (await loadSetupRequests(workspace.businessId)) ?? [];
  // A campaign on Discover is bought on its own page and paid from the Balance.
  const showCampaign = show === "all" || show === "passes";

  return (
    <ModulePage identity={MODULES.billing} tabs={billingTabs("/billing/add")}>
      <section className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="font-heading text-[20px] font-extrabold text-ink-heading">Browse every Ascend service</h2>
          <p className="text-[13.5px] text-neutral-600">Each one saves you work. Nothing renews by itself, and what you already have is never sold to you twice.</p>
        </div>
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Show">
          {FILTERS.map(([k, l]) => (
            <Link
              key={k}
              href={k === "all" ? "/billing/add" : `/billing/add?show=${k}`}
              aria-current={show === k ? "page" : undefined}
              className={`tap inline-flex min-h-[44px] flex-none items-center rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${show === k ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 text-neutral-700"}`}
            >
              {l}
            </Link>
          ))}
        </div>

        {!d.ready ? (
          <EmptyState title="Prices switch on after this week's update." detail="Everything you use now stays as it is." />
        ) : (
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
            {GROUPS.map(([g, title, freeLine]) => {
              const rows = shown.filter((o) => groupOf(o) === g);
              const withCampaign = g === "grow" && showCampaign;
              if (rows.length === 0 && !withCampaign) return null;
              return (
                <Card key={g} className="!px-0 !py-0">
                  <div className="px-[18px] pb-2 pt-4 sm:px-5">
                    <h3 className="font-heading text-[16px] font-bold text-ink-heading">{title}</h3>
                    <p className="text-[12.5px] text-neutral-500">{freeLine}</p>
                  </div>
                  {withCampaign && (
                    <div className="flex flex-col gap-2 border-t border-neutral-100 px-[18px] py-3 sm:flex-row sm:items-center sm:gap-3 sm:px-5">
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-[14px] font-bold text-ink">Discover campaign</span>
                          <Pill tone="mute">Campaign</Pill>
                        </span>
                        <span className="text-[12.5px] text-neutral-600">Promote a product, service or place on Discover. Always labelled Sponsored.</span>
                      </span>
                      <span className="flex flex-none items-center justify-between gap-3 sm:justify-end">
                        <span className="flex flex-col sm:items-end">
                          <span className="text-[13.5px] font-bold text-ink">Your daily budget</span>
                          <span className="text-[11.5px] text-neutral-500">from your Balance</span>
                        </span>
                        <Link href="/promote/new" className={`${secondaryAction} min-h-[44px]`}>Plan a campaign</Link>
                      </span>
                    </div>
                  )}
                  {rows.map((o) => {
                    const t = typeOf(o);
                    return (
                      <div key={o.sku} className="flex flex-col gap-2 border-t border-neutral-100 px-[18px] py-3 sm:flex-row sm:items-center sm:gap-3 sm:px-5">
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="text-[14px] font-bold text-ink">{o.name}</span>
                            <Pill tone="mute">{t.label}</Pill>
                          </span>
                          <span className="text-[12.5px] text-neutral-600">{o.blurb}</span>
                        </span>
                        <span className="flex flex-none items-center justify-between gap-3 sm:justify-end">
                          <span className="flex flex-col sm:items-end">
                            <span className="num text-[14px] font-bold text-ink">{o.mode === "ask" ? (o.amount > 0 ? `Around ${ghs(o.amount)}` : "Priced by quote") : ghs(o.amount)}</span>
                            <span className="text-[11.5px] text-neutral-500">{term(o)}</span>
                          </span>
                          {o.active ? (
                            <EntitlementChip state="active" />
                          ) : o.mode === "buy" ? (
                            <Link href={`/billing/get/${o.sku}`} className={`${secondaryAction} min-h-[44px]`}>See the quote</Link>
                          ) : o.mode === "ask" ? (
                            (() => {
                              const req = currentFor(requests, o.sku);
                              const st = req ? requestState(req) : null;
                              return (
                                <span className="flex flex-col items-end gap-1">
                                  {st && <Pill tone={st.tone}>{st.label}</Pill>}
                                  <Link href={`/billing/ask/${o.sku}${RULE_FOR[o.sku] && !req ? `?from=${RULE_FOR[o.sku]}` : ""}`} className={`${secondaryAction} min-h-[44px]`}>
                                    {!req ? "Ask for a quote" : req.status === "quoted" ? "See my quote" : "See my request"}
                                  </Link>
                                </span>
                              );
                            })()
                          ) : (
                            <Pill tone="mute">Coming</Pill>
                          )}
                        </span>
                      </div>
                    );
                  })}
                  {g === "equip" && (
                    <div className="flex flex-col gap-2 border-t border-neutral-100 px-[18px] py-3 sm:px-5">
                      <p className="text-[13px] text-neutral-700">
                        Queues, or several people sharing one phone at checkout? Tell us, and we compare a dedicated till with you. We never suggest one because your sales are high.
                      </p>
                      <ReportCheckout businessId={workspace.businessId} places={workspace.places} />
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
        {d.ready && (
          <p className="rounded-[16px] bg-neutral-50 px-4 py-3 text-[13px] leading-relaxed text-neutral-700">
            Need several things? <Link href="/billing/bundles" className="font-semibold text-teal-700 underline-offset-2 hover:underline">See the outcome packages</Link>, which count what you already have so you never pay twice.
          </p>
        )}
      </section>
    </ModulePage>
  );
}
