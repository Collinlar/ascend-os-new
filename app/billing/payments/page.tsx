import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Pill } from "@/components/billing/Parts";
import { PeriodPicker } from "@/components/billing/PeriodPicker";
import { ghsExact } from "@/components/commercial/Kit";
import { MODULES, billingTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { supabaseServer } from "@/lib/supabase";
import { ascendWhatsApp } from "@/lib/billing/load";
import { loadAccountActivity, loadBalanceSummary, loadReservations, matches, resolvePeriod, type Activity, type Filter } from "@/lib/billing/account";

export const dynamic = "force-dynamic";

// Balance & Payments (Balance, Billing & Payment Experience spec v1.0,
// BPE-02 and BPE-03). It answers, in this order: how much can I spend on
// Ascend services, how do I add money, what have I paid and what happened
// to my Balance, and where are my receipts. The Balance comes first; one
// period drives both summary figures; one list holds every payment, with
// payment and delivery shown apart and a Balance purchase shown once.
// Merchant sales and settlements stay in Money.

const FILTERS: Array<[Filter, string]> = [
  ["all", "All activity"],
  ["purchases", "Purchases"],
  ["top_ups", "Top-ups"],
  ["usage", "Balance usage"],
  ["refunds", "Refunds"],
];
const PAGE = 25;
const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short" });
const fullDay = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });

function amountText(a: Activity): string {
  return `${a.sign === "+" ? "+" : a.sign === "-" ? "-" : ""}${ghsExact(a.amount)}`;
}

function qs(base: Record<string, string | undefined>, change: Record<string, string | undefined>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...base, ...change })) if (v) u.set(k, v);
  const s = u.toString();
  return s ? `/billing/payments?${s}` : "/billing/payments";
}

export default async function BalanceAndPaymentsPage({ searchParams }: { searchParams: { period?: string; from?: string; to?: string; show?: string; n?: string } }) {
  await checkPageAccess("/billing");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.billing}>
        <EmptyState title="Sign in to see this." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const businessId = workspace.businessId;
  const period = resolvePeriod(searchParams);
  const show: Filter = (FILTERS.find(([k]) => k === searchParams.show)?.[0] ?? "all") as Filter;
  const limit = Math.min(1000, Math.max(PAGE, Number(searchParams.n) || PAGE));
  const db = supabaseServer();
  const [balance, reservations, activity, look, manager] = await Promise.all([
    loadBalanceSummary(businessId),
    loadReservations(businessId),
    loadAccountActivity(businessId, period),
    db.from("document_branding").select("trading_name, email").eq("business_id", businessId).maybeSingle(),
    db.from("account_manager").select("name, whatsapp").eq("business_id", businessId).maybeSingle(),
  ]);
  const rows = activity.items.filter((a) => matches(a, show));
  const shown = rows.slice(0, limit);
  const keep = {
    period: period.key === "this_month" ? undefined : period.key,
    from: period.key === "custom" ? period.from : undefined,
    to: period.key === "custom" ? searchParams.to : undefined,
    show: show === "all" ? undefined : show,
  };
  const s = activity.summary;
  const detailLines: Array<[string, number]> = [
    ["Balance usage", s.balanceUsage],
    ...(s.refundsExternal > 0 ? ([["Refunds sent back to you", s.refundsExternal]] as Array<[string, number]>) : []),
    ...(s.refundsToBalance > 0 ? ([["Refunds restored to your Balance", s.refundsToBalance]] as Array<[string, number]>) : []),
    ...(s.sponsoredUsage > 0 ? ([["Paid with sponsored credit", s.sponsoredUsage]] as Array<[string, number]>) : []),
  ];
  const billingName = (look.data?.trading_name as string | null) || workspace.businessName;
  const receiptEmail = (look.data?.email as string | null) || null;
  const mgr = (manager.data as { name: string; whatsapp: string } | null) ?? null;
  const helpLink = (a: Activity) =>
    ascendWhatsApp(mgr, `Hello, this is ${workspace.businessName}. I need help with a payment: ${a.title}${a.reference ? `, reference ${a.reference}` : ""}, ${ghsExact(a.amount)}, ${a.payment.label}.`);

  return (
    <ModulePage identity={MODULES.billing} tabs={billingTabs("/billing/payments")}>
      <div className="flex max-w-[860px] flex-col gap-5">
        {/* ------------------------------------------------ Ascend Balance */}
        <section aria-labelledby="balance-h" className="rounded-[20px] border border-teal-200 bg-teal-50 px-[18px] py-5 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <h2 id="balance-h" className="text-[11px] font-semibold uppercase tracking-[0.18em] text-teal-800 font-sans">
              Ascend Balance
            </h2>
            {balance.ok && (
              <Link href="/billing/get/top-up" className="tap inline-flex min-h-[44px] items-center rounded-control bg-teal-700 px-5 text-[14px] font-bold text-white hover:bg-teal-800">
                Top up
              </Link>
            )}
          </div>
          {balance.ok ? (
            <>
              <div className="-mt-1 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                <div>
                  <p className="text-[13.5px] font-semibold text-teal-800">{balance.sponsored > 0 ? "Your available funds" : "Available to spend"}</p>
                  <p className="num font-heading text-[40px] font-medium leading-[1.1] text-ink-heading sm:text-[46px]">{ghsExact(balance.ownAvailable)}</p>
                </div>
                <dl className="flex flex-wrap gap-x-8 gap-y-2 text-[13.5px]">
                  <div>
                    <dt className="text-neutral-600">Total balance</dt>
                    <dd className="num font-bold text-ink">{ghsExact(balance.own)}</dd>
                  </div>
                  {balance.ownReserved > 0 && (
                    <div>
                      <dt className="text-neutral-600">Reserved</dt>
                      <dd className="num font-bold text-ink">{ghsExact(balance.ownReserved)}</dd>
                    </div>
                  )}
                </dl>
              </div>
              {balance.ownAvailable === 0 && balance.ownReserved > 0 && (
                <p className="mt-3 text-[13.5px] text-ink">
                  Your available balance is GHS 0.00. {ghsExact(balance.ownReserved)} is reserved.
                </p>
              )}
              {activity.pendingTopUp && (
                <p className="mt-3 flex flex-wrap items-center gap-x-2 text-[13.5px] text-ink">
                  Your top-up of {ghsExact(activity.pendingTopUp.amount)} is awaiting confirmation. It is not in your balance yet.
                  <Link href="/billing/get/top-up" className="tap inline-flex min-h-[44px] items-center font-bold text-teal-800 underline-offset-2 hover:underline">
                    Check status
                  </Link>
                </p>
              )}
              <p className="mt-3 text-[13px] text-neutral-600">For Ascend services only.</p>

              {balance.sponsored > 0 && (
                <div className="mt-4 rounded-[14px] border border-gold/40 bg-white px-4 py-3">
                  <p className="text-[13.5px] font-bold text-ink">
                    {balance.sponsorName ? `Sponsored credit from ${balance.sponsorName}` : "Sponsored credit"}: <span className="num">{ghsExact(balance.sponsoredAvailable)}</span>
                  </p>
                  <p className="mt-0.5 text-[13px] text-neutral-600">
                    Available for eligible Discover campaigns{balance.sponsorUntil ? ` until ${fullDay(balance.sponsorUntil)}` : ""}. It is not your own money and is used before it for promotion.
                    {balance.sponsoredReserved > 0 ? ` ${ghsExact(balance.sponsoredReserved)} of it is reserved.` : ""}
                  </p>
                </div>
              )}

              {balance.reserved > 0 && (
                <details className="group mt-4 rounded-[14px] border border-teal-200 bg-white">
                  <summary className="tap flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-3 px-4 text-[13.5px]">
                    <span className="text-ink">
                      <span className="num font-bold">{ghsExact(balance.reserved)}</span> reserved for active services.
                    </span>
                    <span className="flex flex-none items-center gap-1 font-bold text-teal-800">
                      View details
                      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="transition-transform group-open:rotate-90 motion-reduce:transition-none">
                        <path d="m9 18 6-6-6-6" />
                      </svg>
                    </span>
                  </summary>
                  <div className="border-t border-neutral-100 px-4 pb-3 pt-2">
                    {reservations === null ? (
                      <p className="py-2 text-[13.5px] text-neutral-700">We could not load your reservations just now. Refresh the page to try again.</p>
                    ) : (
                      <ul className="flex flex-col">
                        {reservations.map((r) => (
                          <li key={r.id} className="flex flex-col gap-1 border-b border-neutral-100 py-2.5 last:border-0 sm:flex-row sm:items-center sm:gap-4">
                            <span className="flex min-w-0 flex-1 flex-col">
                              <span className="text-[13.5px] font-semibold text-ink">{r.name}</span>
                              <span className="text-[12.5px] text-neutral-600">
                                {r.status}
                                {r.endsAt ? ` · ends ${fullDay(r.endsAt)}` : ""}
                              </span>
                            </span>
                            <span className="flex flex-wrap items-center gap-x-4 text-[13px]">
                              <span>
                                <span className="text-neutral-600">Reserved </span>
                                <span className="num font-bold text-ink">{ghsExact(r.reserved)}</span>
                              </span>
                              <span>
                                <span className="text-neutral-600">Used </span>
                                <span className="num font-semibold text-ink">{ghsExact(r.used)}</span>
                              </span>
                              <Link href={r.href} className="tap inline-flex min-h-[44px] items-center font-bold text-teal-700 hover:text-teal-800">
                                View campaign
                              </Link>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="mt-2 text-[12.5px] text-neutral-600">
                      Reserved money is not spent. A campaign spends it click by click; what it does not use goes back to where it came from when the campaign ends.
                    </p>
                  </div>
                </details>
              )}
            </>
          ) : (
            <div className="mt-2 flex flex-col items-start gap-1">
              <p className="font-sans text-[18px] font-semibold text-ink-heading">We couldn&apos;t load your latest balance.</p>
              <p className="text-[13.5px] text-neutral-700">Your money is safe. Nothing can be paid from the Balance until it loads.</p>
              <Link href={qs(keep, {})} className="tap inline-flex min-h-[44px] items-center font-bold text-teal-800 underline-offset-2 hover:underline">
                Try loading it again
              </Link>
            </div>
          )}
        </section>

        {/* ------------------------------------------------ Period summary */}
        <section aria-labelledby="period-h" className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <h2 id="period-h" className="sr-only">
              {period.label}
            </h2>
            {activity.ok ? (
              <dl className="grid grid-cols-2 gap-x-6 gap-y-1 sm:gap-x-12">
                <div>
                  <dt className="text-[13px] text-neutral-600">Payments to Ascend</dt>
                  <dd className="num font-heading text-[24px] font-medium text-ink-heading sm:text-[28px]">{ghsExact(s.payments)}</dd>
                </div>
                <div>
                  <dt className="text-[13px] text-neutral-600">Service purchases</dt>
                  <dd className="num font-heading text-[24px] font-medium text-ink-heading sm:text-[28px]">{ghsExact(s.purchases)}</dd>
                </div>
              </dl>
            ) : (
              <p className="text-[13.5px] text-neutral-700">We could not add up this period just now. Refresh the page to try again.</p>
            )}
            <PeriodPicker current={period.key} from={period.from} to={period.key === "custom" ? (searchParams.to ?? "") : ""} show={show} />
          </div>
          {activity.ok && (
            <details className="group text-[13px]">
              <summary className="tap inline-flex min-h-[44px] cursor-pointer list-none items-center gap-1 font-semibold text-teal-700 hover:text-teal-800">
                What these mean, and more for {period.key === "custom" ? "these dates" : period.label.toLowerCase()}
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="transition-transform group-open:rotate-90 motion-reduce:transition-none">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </summary>
              <div className="mt-1 flex max-w-[620px] flex-col gap-3 rounded-[14px] border border-neutral-200 bg-white px-4 py-3">
                <p className="text-neutral-700">
                  <strong className="text-ink">Payments to Ascend</strong> is money you paid Ascend for purchases and top-ups, by MoMo, card, transfer or cash. <strong className="text-ink">Service purchases</strong> is what you bought from Ascend, whether you paid directly or from your Balance, each charge counted once. A top-up is not a purchase.
                </p>
                <dl className="flex flex-col gap-1.5">
                  {detailLines.map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-3">
                      <dt className="text-neutral-600">{label}</dt>
                      <dd className="num font-semibold text-ink">{ghsExact(value)}</dd>
                    </div>
                  ))}
                </dl>
                <p className="text-[12.5px] text-neutral-600">
                  {period.key === "custom" ? period.label : `${fullDay(period.startIso)} to ${fullDay(new Date(Date.parse(period.endIso) - 864e5).toISOString())}`}, Accra time.
                </p>
              </div>
            </details>
          )}
        </section>

        {/* ----------------------------------------------- Payment activity */}
        <section aria-labelledby="activity-h" className="overflow-hidden rounded-[20px] border border-line-brand bg-white">
          <div className="px-[18px] pt-4 sm:px-5">
            <h2 id="activity-h" className="font-sans text-[17px] font-semibold text-ink-heading">
              Payment activity
            </h2>
          </div>
          <nav aria-label="Show" className="-mb-px mt-2 flex gap-2 overflow-x-auto px-[18px] pb-3 sm:px-5">
            {FILTERS.map(([key, label]) => (
              <Link
                key={key}
                href={qs(keep, { show: key === "all" ? undefined : key, n: undefined })}
                scroll={false}
                aria-current={show === key ? "page" : undefined}
                className={`tap inline-flex min-h-[44px] flex-none items-center whitespace-nowrap rounded-full border-[1.5px] px-4 text-[13.5px] font-bold ${
                  show === key ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 text-neutral-700 hover:border-teal-300"
                }`}
              >
                {label}
              </Link>
            ))}
          </nav>
          {!activity.ok ? (
            <p className="border-t border-neutral-100 px-[18px] py-5 text-[13.5px] text-neutral-700 sm:px-5">We could not load your payment activity just now. Refresh the page to try again.</p>
          ) : activity.items.length === 0 ? (
            <p className="border-t border-neutral-100 px-[18px] py-5 text-[13.5px] text-neutral-700 sm:px-5">No payment activity yet. Your transactions will appear here.</p>
          ) : rows.length === 0 ? (
            <p className="border-t border-neutral-100 px-[18px] py-5 text-[13.5px] text-neutral-700 sm:px-5">
              No transactions match this filter.{" "}
              <Link href={qs(keep, { show: undefined })} scroll={false} className="font-bold text-teal-700 hover:text-teal-800">
                Show all activity
              </Link>
            </p>
          ) : (
            <ul>
              {shown.map((a) => {
                const help = helpLink(a);
                return (
                  <li key={a.id} className="border-t border-neutral-100">
                    <details className="group">
                      <summary className="tap grid cursor-pointer list-none grid-cols-[1fr_auto] gap-x-3 gap-y-1 px-[18px] py-3 hover:bg-neutral-50 sm:grid-cols-[64px_1fr_auto] sm:px-5">
                        <span className="hidden text-[13px] text-neutral-600 sm:block">{shortDay(a.at)}</span>
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="text-[14px] font-semibold text-ink">{a.title}</span>
                          <span className="text-[12.5px] text-neutral-600">
                            <span className="sm:hidden">{shortDay(a.at)} · </span>
                            {a.method}
                          </span>
                        </span>
                        <span className="flex flex-col items-end gap-1">
                          <span className={`num text-[14px] font-bold ${a.sign === "+" ? "text-success-ink" : "text-ink"}`}>{amountText(a)}</span>
                          <span className="flex flex-wrap justify-end gap-1">
                            <Pill tone={a.payment.tone}>{a.payment.label}</Pill>
                            {a.delivery && <Pill tone={a.delivery.tone}>{a.delivery.label}</Pill>}
                          </span>
                        </span>
                      </summary>
                      <div className="flex flex-col gap-3 bg-neutral-50 px-[18px] pb-4 pt-3 sm:pl-[100px] sm:pr-5">
                        <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-2">
                          {a.details.map(([k, v]) => (
                            <div key={k} className="flex justify-between gap-3 sm:block">
                              <dt className="text-neutral-600">{k}</dt>
                              <dd className={`text-ink ${k === "Reference" ? "font-mono" : ""}`}>{v}</dd>
                            </div>
                          ))}
                          <div className="flex justify-between gap-3 sm:block">
                            <dt className="text-neutral-600">Payment</dt>
                            <dd className="text-ink">{a.payment.label}</dd>
                          </div>
                          {a.delivery && (
                            <div className="flex justify-between gap-3 sm:block">
                              <dt className="text-neutral-600">Service</dt>
                              <dd className="text-ink">{a.delivery.label}</dd>
                            </div>
                          )}
                          {a.balanceAfter !== null && (
                            <div className="flex justify-between gap-3 sm:block">
                              <dt className="text-neutral-600">Your Balance after this</dt>
                              <dd className="num text-ink">{ghsExact(a.balanceAfter)}</dd>
                            </div>
                          )}
                        </dl>
                        <div className="flex flex-wrap gap-x-5">
                          {a.payHref && (
                            <Link href={a.payHref} className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                              Continue payment
                            </Link>
                          )}
                          {a.receiptHref && (
                            <Link href={a.receiptHref} className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                              View receipt
                            </Link>
                          )}
                          {a.serviceHref && (
                            <Link href={a.serviceHref} className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                              {a.type === "purchase" ? "View service progress" : "See where it was used"}
                            </Link>
                          )}
                          {help && (a.type === "purchase" || a.type === "top_up" || a.type === "refund") && (
                            <a href={help} target="_blank" rel="noopener noreferrer" className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                              Get help with this payment
                            </a>
                          )}
                        </div>
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
          {rows.length > shown.length && (
            <div className="border-t border-neutral-100 px-[18px] py-2 sm:px-5">
              <Link href={qs(keep, { n: String(limit + PAGE) })} scroll={false} className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                Show {Math.min(PAGE, rows.length - shown.length)} more
              </Link>
            </div>
          )}
        </section>

        {/* ----------------------------------------- Billing details, Money */}
        <div className="flex flex-col gap-2">
          <Link
            href="/documents/settings/appearance"
            className="tap flex min-h-[56px] items-center justify-between gap-3 rounded-[16px] border border-line-brand bg-white px-[18px] hover:border-teal-brand sm:px-5"
          >
            <span className="flex min-w-0 flex-col">
              <span className="text-[14px] font-bold text-ink">Billing details</span>
              <span className="truncate text-[12.5px] text-neutral-600">
                {billingName}
                {receiptEmail ? ` · ${receiptEmail}` : " · No receipt email yet"}
              </span>
            </span>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-none text-neutral-500">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </Link>
          <p className="flex flex-wrap items-center gap-x-2 px-1 text-[13px] text-neutral-600">
            Your sales proceeds and settlements are in Money.
            <Link href="/money" className="tap inline-flex min-h-[44px] items-center font-bold text-teal-700 hover:text-teal-800">
              Go to Money
            </Link>
          </p>
        </div>
      </div>
    </ModulePage>
  );
}
