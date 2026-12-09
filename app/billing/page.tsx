import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, secondaryAction } from "@/components/shell/Page";
import { Card, Pill, day } from "@/components/billing/Parts";
import { ApproveOrder } from "@/components/billing/BillingActions";
import { BalanceCard, EntitlementChip, type EntitlementState } from "@/components/commercial/Kit";
import { MODULES, billingTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { ascendWhatsApp, ghs, loadBilling } from "@/lib/billing/load";
import { loadSetupRequests, requestState } from "@/lib/billing/setup";
import { loadPacks, packState, packUnit } from "@/lib/billing/packs";

export const dynamic = "force-dynamic";

// What you have, and why (round 5, K2), from the redrawn Services and
// billing page: running the business on Ascend is free; what is paid or
// sponsored with its state and end date; anything paid that waits for the
// owner; the Balance; what is coming up; the Account Manager. Suggestions
// moved to Add to your business in R7a.

const PEOPLE = (n: number, word: string, plural: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? word : plural}`;

export default async function BillingPage() {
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
  const waiting = d.orders.filter((o) => o.status === "waiting");
  const awaitingApproval = d.orders.filter((o) => o.status === "paid" && o.deliveryStatus === "awaiting_approval");
  const preparing = d.orders.filter((o) => o.status === "paid" && o.deliveryStatus === "preparing");
  // Usage packs (K4): the free first 10 shows only while it has units.
  const packs = (await loadPacks(workspace.businessId).catch(() => [])).filter((p) => p.source !== "trial" || p.left > 0);

  // The free basics as drawn (R7a), each with its live use.
  const free = [
    {
      key: "selling",
      name: "Selling and records",
      detail: `${d.counts.phones > 0 ? `Mobile POS on ${PEOPLE(d.counts.phones, "phone", "phones")}. ` : ""}Selling, receipts, quotes, invoices and sales history never need payment.`,
    },
    {
      key: "shop",
      name: "Shop and bookings",
      detail: `${PEOPLE(d.counts.products, "product", "products")}, ${PEOPLE(d.counts.services, "service", "services")} live. Your storefront, orders, bookings and Discover listing are free.`,
    },
    {
      key: "team",
      name: "Team controls",
      detail: `${PEOPLE(d.counts.people, "person", "people")}, ${PEOPLE(d.counts.places, "location", "locations")}. Roles and permissions for everyone, at every place.`,
    },
    {
      key: "customers",
      name: "Customers",
      detail: `${PEOPLE(d.counts.customers, "customer", "customers")}. Records, history and what they bought.`,
    },
    { key: "alerts", name: "Reminders and alerts", detail: "Needs attention on Home, approvals, low stock and payment reminders." },
    { key: "today", name: "Business Pulse daily", detail: "Today on Home and your sales reports. Export your records any time." },
  ];

  const coming: Array<{ title: string; detail: string; href?: string; action?: string }> = [];
  for (const o of waiting) {
    coming.push({
      title: `Waiting for your payment: ${o.kind === "top_up" ? `${ghs(o.amount)} top-up` : o.description}`,
      detail: `Pay ${ghs(o.amount)} quoting ${o.reference}. It switches on when the money arrives.`,
      href: o.kind === "top_up" ? "/billing/get/top-up" : `/billing/get/${o.sku}`,
      action: "See how to pay",
    });
  }
  for (const p of d.paid.filter((x) => x.endingSoon && x.until)) {
    const sku = d.offers.find((o) => o.productSet === p.key && o.mode === "buy")?.sku;
    coming.push({ title: `${p.name} ends ${day(p.until as string)}`, detail: "Nothing renews by itself. Your records stay if it ends.", href: sku ? `/billing/get/${sku}` : undefined, action: sku ? "Keep it another year" : undefined });
  }
  if (d.balance.sponsored > 0 && d.balance.sponsor?.until && new Date(d.balance.sponsor.until).getTime() - Date.now() < 30 * 864e5) {
    coming.push({ title: `Discover credit ends ${day(d.balance.sponsor.until)}`, detail: `${ghs(d.balance.sponsored)} sponsored credit left. It is used before your own money.`, href: "/promote/new", action: "Start a campaign" });
  }

  const chip = (kind: string, endingSoon: boolean): { state: EntitlementState; label?: string } =>
    kind === "Sponsored" ? { state: "sponsored" } : kind === "From Ascend" ? { state: "active", label: "From Ascend" } : { state: "active", label: endingSoon ? "Ending soon" : undefined };
  // Requests to Ascend still moving (round 6, S1): open, or paid and not
  // yet delivered. Before 0159 there are none.
  const asked = ((await loadSetupRequests(workspace.businessId)) ?? []).filter(
    (r) => r.status === "new" || r.status === "quoted" || (r.status === "accepted" && r.order?.status !== "cancelled" && r.order?.deliveryStatus !== "delivered"),
  );
  const nameOf = (sku: string) => d.offers.find((o) => o.sku === sku)?.name ?? "Your request";
  const talk = ascendWhatsApp(d.manager, `Hello, this is ${d.businessName}. I would like help with what to add on Ascend.`);
  const paidCount = d.paid.length + (d.balance.sponsored > 0 ? 1 : 0);

  return (
    <ModulePage identity={MODULES.billing} tabs={billingTabs("/billing")}>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-[560px]">
              <h2 className="font-heading text-[20px] font-extrabold text-ink-heading">What you have, and why</h2>
              <p className="mt-1 text-[14px] leading-relaxed text-neutral-700">
                Running your business on Ascend is free. You pay only for services that save you work, and you keep every record if you stop.
              </p>
            </div>
            <div className="flex flex-col sm:items-end">
              <span className="text-[12px] text-neutral-500">Paid to Ascend this year</span>
              <span className="num font-heading text-[22px] font-extrabold text-ink-heading">{ghs(d.paidThisYear)}</span>
            </div>
          </div>

          {awaitingApproval.length > 0 && (
            <Card className="border-gold/50 bg-gold-light">
              <h2 className="font-heading text-base font-bold text-ink-heading">Paid, and waiting for you</h2>
              {awaitingApproval.map((o) => (
                <div key={o.id} className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <span className="flex flex-col">
                    <span className="text-[14px] font-bold text-ink">{o.description}</span>
                    <span className="text-[13px] text-neutral-700">Your package is active. Nothing runs until you approve it.</span>
                  </span>
                  <div className="sm:w-[240px]">
                    {o.sku === "customer_return_90d" ? (
                      <Link href="/billing/customer-return" className="tap inline-flex min-h-[44px] w-full items-center justify-center rounded-[11px] bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800">
                        Review the draft and approve
                      </Link>
                    ) : (
                      <ApproveOrder businessId={workspace.businessId} orderId={o.id} />
                    )}
                  </div>
                </div>
              ))}
            </Card>
          )}

          {asked.length > 0 && (
            <Card className="!px-0 !py-0">
              <h2 className="px-[18px] pb-2 pt-4 font-heading text-base font-bold text-ink-heading sm:px-5">Asked from Ascend</h2>
              {asked.map((r) => {
                const st = requestState(r);
                return (
                  <Link key={r.id} href={`/billing/ask/${r.sku}`} className="tap flex min-h-[52px] items-center gap-3 border-t border-neutral-100 px-[18px] py-3 hover:bg-neutral-50 sm:px-5">
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-[14px] font-bold text-ink">{nameOf(r.sku)}</span>
                      <span className="num font-mono text-[12px] text-neutral-500">{r.reference}</span>
                    </span>
                    <Pill tone={st.tone}>{st.label}</Pill>
                  </Link>
                );
              })}
            </Card>
          )}

          <Card className="!px-0 !py-0">
            <h2 className="px-[18px] pb-2 pt-4 font-heading text-base font-bold text-ink-heading sm:px-5">Free, always</h2>
            {free.map((f) => (
              <div key={f.key} className="flex items-start gap-3 border-t border-neutral-100 px-[18px] py-3 sm:px-5">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-[14px] font-bold text-ink">{f.name}</span>
                  <span className="text-[13px] leading-snug text-neutral-600">{f.detail}</span>
                </span>
                <EntitlementChip state="free" />
              </div>
            ))}
          </Card>

          <Card className="!px-0 !py-0">
            <div className="flex items-baseline justify-between gap-2 px-[18px] pb-2 pt-4 sm:px-5">
              <h2 className="font-heading text-base font-bold text-ink-heading">Paid and sponsored</h2>
              <span className="text-[12.5px] text-neutral-500">{paidCount === 0 ? "None yet" : `${paidCount} running`}</span>
            </div>
            {d.paid.length === 0 && d.balance.sponsored <= 0 && preparing.length === 0 && packs.length === 0 ? (
              <p className="border-t border-neutral-100 px-[18px] py-4 text-[13.5px] text-neutral-600 sm:px-5">
                Nothing paid or sponsored yet. Everything above stays free.{" "}
                <Link href="/billing/add" className="font-semibold text-teal-700 underline-offset-2 hover:underline">See what you could add</Link>
              </p>
            ) : (
              <>
                {d.paid.map((p) => {
                  const c = chip(p.kind, p.endingSoon);
                  return (
                    <div key={p.key} className="flex items-start gap-3 border-t border-neutral-100 px-[18px] py-3 sm:px-5">
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="text-[14px] font-bold text-ink">{p.name}</span>
                        <span className={`text-[12.5px] font-semibold ${p.endingSoon ? "text-gold-ink" : "text-success-ink"}`}>{p.until ? `Active until ${day(p.until)}` : "Active, no end date"}</span>
                        <span className="text-[13px] leading-snug text-neutral-600">{p.detail}</span>
                      </span>
                      <EntitlementChip state={c.state} label={c.label} />
                    </div>
                  );
                })}
                {packs.map((p, i) => {
                  const st = packState(p);
                  const [one, many] = packUnit(p.capability);
                  return (
                    <div key={`${p.name}-${i}`} className="flex items-start gap-3 border-t border-neutral-100 px-[18px] py-3 sm:px-5">
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="text-[14px] font-bold text-ink">{p.name}</span>
                        <span className={`text-[12.5px] font-semibold ${st === "active" ? "text-success-ink" : st === "running_low" ? "text-gold-ink" : "text-neutral-600"}`}>
                          {p.left} of {p.units} {p.units === 1 ? one : many} left
                        </span>
                        <span className="text-[13px] leading-snug text-neutral-600">
                          {p.capability === "smart_setup"
                            ? "Only products you save use one. "
                            : p.capability === "bulk_setup"
                              ? "Only products brought in or changed use one. "
                              : p.capability === "report_run" || p.capability === "review_run"
                                ? "One is used each time you open a new one. "
                                : p.capability === "win_back_sends"
                                  ? "Only for Customer Return. Only messages that are sent use one. "
                                  : "Only messages that are sent use one. "}
                          At zero it pauses and never charges.{p.expiresAt ? ` Ends ${day(p.expiresAt)}.` : " Does not expire."}
                        </span>
                      </span>
                      <EntitlementChip state={p.source === "trial" ? "free" : st} label={p.source === "trial" ? "Free to try" : undefined} />
                    </div>
                  );
                })}
                {preparing.map((o) => (
                  <div key={o.id} className="flex items-start gap-3 border-t border-neutral-100 px-[18px] py-3 sm:px-5">
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-[14px] font-bold text-ink">{o.description}</span>
                      <span className="text-[13px] leading-snug text-neutral-600">Paid. Ascend is preparing it. If we cannot deliver, the money goes back to where it came from.</span>
                    </span>
                    <EntitlementChip state="active" label="Being prepared" />
                  </div>
                ))}
                {d.balance.sponsored > 0 && (
                  <div className="flex items-start gap-3 border-t border-neutral-100 px-[18px] py-3 sm:px-5">
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-[14px] font-bold text-ink">Discover credit</span>
                      <span className="text-[12.5px] font-semibold text-success-ink">{ghs(d.balance.sponsored)} left</span>
                      <span className="text-[13px] leading-snug text-neutral-600">
                        {d.balance.sponsor ? `From ${d.balance.sponsor.name}. ` : ""}For Discover promotion only{d.balance.sponsor?.until ? `, until ${day(d.balance.sponsor.until)}` : ""}.
                      </span>
                    </span>
                    <EntitlementChip state="sponsored" />
                  </div>
                )}
              </>
            )}
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <BalanceCard
            b={{ available: d.balance.available, own: d.balance.own, sponsored: d.balance.sponsored, reserved: d.balance.reserved, sponsorUntil: d.balance.sponsor?.until ?? null }}
            historyHref="/billing/usage"
          />

          {d.paid.some((p) => p.key === "stock_watch" || p.key === "business_pulse" || p.key === "intelligence") && (
            <Card>
              <h2 className="font-heading text-base font-bold text-ink-heading">Your reports</h2>
              <p className="mt-1 text-[13px] text-neutral-700">Your Stock Watch and Business Pulse summaries arrive here once a week.</p>
              <Link href="/reports/summaries" className="tap mt-1 inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">Open your reports</Link>
            </Card>
          )}

          <Card>
            <h2 className="font-heading text-base font-bold text-ink-heading">Coming up</h2>
            {coming.length === 0 ? (
              <p className="mt-2 text-[13.5px] text-neutral-600">Nothing ends or waits for payment in the next 30 days.</p>
            ) : (
              <div className="mt-2 flex flex-col">
                {coming.map((c) => (
                  <div key={c.title} className="flex flex-col gap-1 border-t border-neutral-100 py-3 first:border-t-0 first:pt-1">
                    <strong className="text-[13.5px] text-ink">{c.title}</strong>
                    <span className="text-[13px] leading-snug text-neutral-600">{c.detail}</span>
                    {c.href && c.action && (
                      <Link href={c.href} className={`${secondaryAction} mt-1 min-h-[44px] self-start`}>
                        {c.action}
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            {d.manager ? (
              <>
                <strong className="text-[14px] text-ink">{d.manager.name}</strong>
                <p className="text-[12.5px] text-neutral-500">Your Account Manager</p>
                <p className="mt-2 text-[13px] leading-relaxed text-neutral-700">Not sure what would help? {d.manager.name} can look at your numbers with you. Advice is free.</p>
              </>
            ) : (
              <>
                <strong className="text-[14px] text-ink">Talk to Ascend</strong>
                <p className="mt-1 text-[13px] leading-relaxed text-neutral-700">Not sure what would help? Ascend can look at your numbers with you. Advice is free.</p>
              </>
            )}
            {talk ? (
              <a href={talk} target="_blank" rel="noopener noreferrer" className={`${secondaryAction} mt-3 min-h-[44px]`}>
                {d.manager ? `WhatsApp ${d.manager.name}` : "WhatsApp Ascend"}
              </a>
            ) : (
              <p className="mt-2 text-[12.5px] text-neutral-500">Ascend reaches you on the WhatsApp number your business is set up with.</p>
            )}
          </Card>

          {!d.ready && <p className="text-[12.5px] text-neutral-500">Prices and buying switch on after this week&apos;s update.</p>}
        </div>
      </div>
    </ModulePage>
  );
}
