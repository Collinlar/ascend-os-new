import { startsWords } from "@/lib/billing/held";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Card, Pill, day } from "@/components/billing/Parts";
import { ApproveOrder, AskForIt, CancelOrder, PayOnline, TopUpPicker } from "@/components/billing/BillingActions";
import { BalanceCard, PurchaseStatus, purchaseSteps } from "@/components/commercial/Kit";
import { QuoteSheet } from "@/components/commercial/QuoteSheet";
import { openQuote, type QuoteResult } from "@/lib/billing/quote";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { confirmOnlinePayment, onlinePaymentsReady } from "@/lib/billing/pay-online";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { ascendWhatsApp, bankDetails, ghs, loadBilling, type Offer } from "@/lib/billing/load";
import { loadBalanceSummary } from "@/lib/billing/account";
import { ghsExact } from "@/components/commercial/Kit";

export const dynamic = "force-dynamic";

// Getting something from Ascend (round 3, P4), the design's checkout:
// what it is, how long, and how to pay. From K1 (0154) the business sees a
// quote first, its price held for seven days, and pays it from the Balance
// or directly (MoMo or card through Paystack, P5, or a transfer Ascend
// records). Paid, approved and running are shown as separate steps.

const INCLUDES: Record<string, string[]> = {
  documents_plus: [
    "Your logo on every quote, invoice and receipt",
    "Your colour, and the Modern or Compact template",
    "Your own numbering, like ADW-0001, with or without the year",
    "Business details, TIN, footer and signature areas stay free",
  ],
  office: ["Give work out and follow it to done", "Approve requests from your team", "Attendance and leave in one place"],
  advanced_inventory: ["Send stock from one place and receive it at another", "Stock by branch", "Purchasing, expiry dates and stock value"],
  protect: [
    "Refunds this week against the week before, and who made them",
    "Sales reversed or cancelled, stock written off or counted down",
    "Cash short or over at the close of each shift, with the note left",
    "What stands out, in plain sentences, in your summaries under Reports",
  ],
};

function length(o: Offer): string {
  if (o.days === 365) return "12 months";
  if (o.days === 182) return "6 months";
  if (o.days === 30) return "One month";
  return "Once";
}

export default async function GetPage({ params, searchParams }: { params: { sku: string }; searchParams: { paid?: string; from?: string } }) {
  await checkPageAccess("/billing");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.billing}>
        <EmptyState title="Sign in to see this." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const online = onlinePaymentsReady();
  // Back from Paystack, or an online payment nobody has heard back about:
  // ask Paystack before showing anything (P5). Time alone fails nothing.
  let came: Awaited<ReturnType<typeof confirmOnlinePayment>> | null = null;
  if (online && searchParams.paid) came = await confirmOnlinePayment(searchParams.paid);
  let d = await loadBilling(workspace.businessId);
  const stuck = online && !searchParams.paid ? d.orders.find((o) => o.status === "waiting" && o.onlineStatus === "started" && o.providerReference) : null;
  if (stuck?.providerReference) {
    await confirmOnlinePayment(stuck.providerReference);
    d = await loadBilling(workspace.businessId);
  }
  const topUp = params.sku === "top-up";
  const offer = topUp ? null : d.offers.find((o) => o.sku === params.sku);
  if (!topUp && !offer) notFound();

  const name = topUp ? "Top up Ascend Balance" : (offer as Offer).name.replace(/, .*$/, "");
  const waiting = d.orders.find((o) => o.status === "waiting" && (topUp ? o.kind === "top_up" : o.sku === params.sku));
  // Paid in parts (0226): Ascend holds part of it; only what is left is asked for.
  const inParts = !!waiting && waiting.paidSoFar > 0;
  const toPayNow = waiting ? Math.round((waiting.amount - waiting.paidSoFar) * 100) / 100 : 0;
  const justPaid = d.orders.find((o) => o.status === "paid" && (topUp ? o.kind === "top_up" : o.sku === params.sku) && o.recordedAt && Date.now() - new Date(o.recordedAt).getTime() < 7 * 864e5);
  // Something Ascend prices for you is asked for, not bought here (S1);
  // this page still shows its order once a quote is accepted.
  if (offer && offer.mode === "ask" && !waiting && !justPaid) redirect(`/billing/ask/${offer.sku}`);
  // Paid for in a package and starting with the setup: nothing to buy.
  if (offer?.inPackage && !waiting && !justPaid) {
    const pk = offer.inPackage;
    return (
      <ModulePage identity={MODULES.billing} title={`${name} is in your package`}>
        <Link href="/billing" className="tap mb-3 inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
          Back to Billing
        </Link>
        <Card className="max-w-[640px]">
          <h2 className="font-heading text-[18px] font-bold text-ink-heading">You already have {name}.</h2>
          <p className="mt-1 text-[14px] text-ink">
            {pk.part} is part of your {pk.name} package, already paid for. {startsWords(pk)}
          </p>
          <p className="mt-1 text-[13.5px] text-neutral-600">There is nothing to pay here.</p>
          <Link href={`/billing/package/${pk.orderId}`} className="tap mt-3 inline-flex min-h-[44px] items-center rounded-control bg-teal-700 px-4 text-[14px] font-bold text-white hover:bg-teal-800">
            See your {pk.name} package
          </Link>
        </Card>
      </ModulePage>
    );
  }
  const bands = offer?.productSet ? d.offers.filter((o) => o.productSet === offer.productSet && o.mode === "buy") : [];
  const bank = bankDetails();
  // The Balance after a top-up comes from the server, never a local sum.
  const summary = topUp ? await loadBalanceSummary(workspace.businessId) : null;
  const availableNow = summary && summary.ok ? summary.ownAvailable : null;

  // The quote, for something that can be bought here and is not already
  // waiting for a payment. Before 0154 there is no quote: the P4 way stays.
  let quoted: QuoteResult | null = null;
  if (!topUp && offer && offer.mode === "buy" && d.ready && !waiting) {
    const personId = await currentPersonId();
    const m = personId ? await activeMembership<{ id: string; business_id: string }>(personId, "id, business_id") : null;
    quoted = m && m.business_id === workspace.businessId ? await openQuote(workspace.businessId, m.id, offer.sku, searchParams.from) : { ok: false, why: "denied" };
  }
  const quote = quoted && quoted.ok ? quoted.quote : null;
  const deliveryOf = (s: string | null) => (s === "awaiting_approval" ? "needs_approval" : s === "preparing" || s === "delivered" ? "prepared" : "switches_on");
  const status = topUp
    ? null
    : justPaid
      ? purchaseSteps({
          delivery: deliveryOf(justPaid.deliveryStatus),
          paid: true,
          paidDetail: `Receipt ${justPaid.reference}`,
          deliveryStatus: justPaid.deliveryStatus,
          approvedAt: justPaid.approvedAt,
          quoteDetail: "Accepted",
        })
      : waiting
        ? purchaseSteps({ delivery: "switches_on", paid: false, quoteDetail: "Accepted" })
        : quote
          ? purchaseSteps({ delivery: quote.delivery, paid: false })
          : null;
  const balanceFigures = {
    available: d.balance.available,
    own: d.balance.own,
    sponsored: d.balance.sponsored,
    reserved: d.balance.reserved,
    sponsorUntil: d.balance.sponsor?.until ?? null,
  };
  const wa = ascendWhatsApp(d.manager, waiting ? `Hello, this is ${d.businessName}. About my order ${waiting.reference}.` : `Hello, this is ${d.businessName}.`);

  return (
    <ModulePage identity={MODULES.billing} title={topUp ? "Top up" : `Get ${name}`}>
      <Link href={topUp ? "/billing/payments" : "/billing"} className="tap mb-3 inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
        Back to {topUp ? "Balance & Payments" : "Billing"}
      </Link>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          {!justPaid && came && came !== "paid" && (
            <Card className={came === "failed" ? "bg-gold-light" : "bg-neutral-50"}>
              <strong className="text-[14.5px] text-ink">
                {came === "failed"
                  ? topUp
                    ? "Your top-up was not completed"
                    : "That payment did not go through"
                  : came === "needs_a_person"
                    ? "Paystack took a payment we could not match to this order"
                    : topUp
                      ? "We're waiting for confirmation"
                      : "Waiting for your payment to be confirmed"}
              </strong>
              <p className="mt-1 text-[13.5px] text-ink">
                {came === "failed"
                  ? topUp
                    ? "Nothing was added or charged. Try again below, or pay another way."
                    : "Nothing was charged. Try again, or pay by transfer."
                  : came === "needs_a_person"
                    ? "Ascend checks it and switches it on, or returns it. You do not need to pay again."
                    : topUp
                      ? "You can check the payment status here. Refresh this page in a minute. Do not pay again."
                      : "If you approved it on your phone, it switches on as soon as Paystack confirms. Refresh this page in a minute."}
              </p>
            </Card>
          )}
          {justPaid && (
            <Card className="border-success-ink/30 bg-success-tint">
              <strong className="font-heading text-[17px] text-success-ink">
                {topUp
                  ? `${ghsExact(justPaid.amount)} added to your Ascend Balance`
                  : justPaid.deliveryStatus === "awaiting_approval"
                    ? `${name} is paid, and waits for your approval`
                    : justPaid.deliveryStatus === "preparing"
                      ? `${name} is paid. Ascend is preparing it`
                      : `${name} is on`}
              </strong>
              <p className="mt-1 text-[13.5px] text-ink">
                {justPaid.paidWith === "balance"
                  ? "Paid from your Balance"
                  : justPaid.paidWith === "momo_online" || justPaid.paidWith === "card_online"
                    ? "Paid"
                    : "Ascend recorded your payment"}{" "}
                on {day(justPaid.recordedAt as string)}. Receipt {justPaid.reference}.{" "}
                <Link href={`/billing/receipt/${justPaid.id}`} className="font-semibold text-teal-700 underline-offset-2 hover:underline">{topUp ? "View receipt" : "Open the receipt"}</Link>
              </p>
              {topUp && availableNow !== null && (
                <p className="mt-2 text-[13.5px] text-ink">
                  Available to spend now: <strong className="num">{ghsExact(availableNow)}</strong>
                </p>
              )}
              {topUp && (
                <Link href="/billing/payments" className="tap mt-2 inline-flex min-h-[44px] items-center font-bold text-teal-700 hover:text-teal-800">
                  Done
                </Link>
              )}
              {!topUp && justPaid.deliveryStatus === "awaiting_approval" && (
                <div className="mt-3 max-w-[320px]">
                  <p className="mb-2 text-[13px] text-ink">Nothing runs until you approve it.</p>
                  {params.sku === "customer_return_90d" ? (
                    <Link href="/billing/customer-return" className="tap inline-flex min-h-[48px] w-full items-center justify-center rounded-control bg-teal-700 px-5 text-[14.5px] font-bold text-white hover:bg-teal-800">
                      Review the draft and approve
                    </Link>
                  ) : (
                    <ApproveOrder businessId={workspace.businessId} orderId={justPaid.id} />
                  )}
                </div>
              )}
            </Card>
          )}

          <Card>
            <h2 className="font-heading text-[18px] font-bold text-ink-heading">{name}</h2>
            <p className="mt-1 text-[13.5px] text-neutral-600">
              {topUp ? "Add money to use for Ascend services. Your sales and settlements are never touched." : offer?.blurb}
            </p>
            {offer?.active && (
              <p className="mt-2 text-[13.5px] font-semibold text-success-ink">
                Active {offer.activeUntil ? `until ${day(offer.activeUntil)}` : "now"}. Buying again adds the time on from that date, so no days are lost.
              </p>
            )}
            {offer?.productSet && INCLUDES[offer.productSet] && (
              <ul className="mt-3 flex flex-col gap-2">
                {INCLUDES[offer.productSet].map((line) => (
                  <li key={line} className="flex gap-2 text-[13.5px] text-ink">
                    <span aria-hidden className="mt-[7px] h-1.5 w-1.5 flex-none rounded-full bg-teal" />
                    {line}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {status && (
            <Card>
              <h2 className="mb-3 font-heading text-base font-bold text-ink-heading">Where this purchase is</h2>
              <PurchaseStatus steps={status.steps} current={status.current} />
              <p className="mt-3 text-[12.5px] text-neutral-500">Payment and delivery are separate. A receipt shows payment, never that something was delivered.</p>
            </Card>
          )}

          {topUp ? (
            !waiting && (
              <Card>
                <h2 className="font-heading text-base font-bold text-ink-heading">How much would you like to add?</h2>
                <div className="mt-3">
                  <TopUpPicker businessId={workspace.businessId} available={availableNow} />
                </div>
              </Card>
            )
          ) : (
            bands.length > 1 && (
              <Card>
                <h2 className="font-heading text-base font-bold text-ink-heading">Choose your size</h2>
                <div className="mt-3 flex flex-col gap-2">
                  {bands.map((b) => (
                    <Link
                      key={b.sku}
                      href={`/billing/get/${b.sku}`}
                      aria-current={b.sku === offer?.sku ? "true" : undefined}
                      className={`tap flex min-h-[52px] items-center justify-between gap-3 rounded-[14px] border-[1.5px] px-4 ${b.sku === offer?.sku ? "border-teal-700 bg-teal-50" : "border-neutral-200"}`}
                    >
                      <span className="text-[14px] font-semibold text-ink">{b.name.replace(/^[^,]*, /, "")}</span>
                      <span className="num text-[14px] font-bold text-ink">{ghs(b.amount)}</span>
                    </Link>
                  ))}
                </div>
              </Card>
            )
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {quote ? (
            <>
              <QuoteSheet
                businessId={workspace.businessId}
                quote={{
                  id: quote.id,
                  reference: quote.reference,
                  title: `${name} quote`,
                  lines: quote.lines,
                  amount: quote.amount,
                  heldUntil: quote.heldUntil,
                  terms: quote.terms,
                  freeAlternative: quote.freeAlternative,
                  freeAlternativeHref: quote.freeAlternativeHref,
                }}
                ownAvailable={d.balance.ownAvailable}
                sponsored={d.balance.sponsored}
                online={online}
                returnPath={`/billing/get/${params.sku}`}
              />
              <BalanceCard b={balanceFigures} compact />
            </>
          ) : quoted && !quoted.ok && quoted.why === "denied" ? (
            <Card>
              <h2 className="font-heading text-base font-bold text-ink-heading">Ask an owner to review it</h2>
              <p className="mt-1 text-[13.5px] text-neutral-700">Only someone who manages this business&apos;s settings can buy for it. They see the same price here.</p>
            </Card>
          ) : (
          <>
          {(!topUp || waiting) && (
          <Card>
            <h2 className="font-heading text-base font-bold text-ink-heading">Summary</h2>
            {topUp ? (
              <div className="mt-2 flex flex-col gap-1.5 text-[13.5px]">
                <span className="flex justify-between gap-3"><span className="text-neutral-600">You pay</span><span className="num font-semibold text-ink">{ghsExact(waiting ? waiting.amount : 0)}</span></span>
                <span className="flex justify-between gap-3"><span className="text-neutral-600">Added to your Balance</span><span className="num font-semibold text-ink">{ghsExact(waiting ? waiting.amount : 0)}</span></span>
                {availableNow !== null && waiting && (
                  <span className="mt-1 flex justify-between gap-3 border-t border-neutral-100 pt-2"><span className="text-ink">Available after it is confirmed (estimate)</span><span className="num font-bold text-ink">{ghsExact(Math.round((availableNow + waiting.amount) * 100) / 100)}</span></span>
                )}
                <span className="text-[12.5px] text-neutral-500">Nothing is added until Ascend confirms the money.</span>
              </div>
            ) : (
              <div className="mt-2 flex flex-col gap-1.5 text-[13.5px]">
                <span className="flex justify-between gap-3"><span className="text-neutral-600">{name}</span><span className="num font-semibold text-ink">{ghs((offer as Offer).amount)}</span></span>
                <span className="flex justify-between gap-3"><span className="text-neutral-600">How long</span><span className="text-ink">{length(offer as Offer)}</span></span>
                <span className="mt-1 flex justify-between gap-3 border-t border-neutral-100 pt-2 font-bold"><span className="text-ink">Total</span><span className="num text-ink">{ghs((offer as Offer).amount)}</span></span>
                <span className="text-[12.5px] text-neutral-500">{offer?.days ? "Nothing renews by itself. If it ends, you keep all your data and documents." : "Paid once."}</span>
              </div>
            )}
          </Card>
          )}

          {(!topUp || waiting) && (
          <Card>
            <h2 className="font-heading text-base font-bold text-ink-heading">Pay with</h2>
            <div className="mt-2 flex flex-col gap-2">
              {/* Only methods that work today (spec 7.1): no "coming" placeholders. */}
              {online && (
                <div className="flex flex-col rounded-[14px] border-[1.5px] border-teal-700 bg-teal-50 px-4 py-3">
                  <span className="text-[13.5px] font-bold text-ink">MoMo or card</span>
                  <span className="text-[12.5px] text-neutral-600">MTN MoMo, Telecel Cash, AT Money or a card, through Paystack. {topUp ? "Added as soon as it is confirmed" : "Switches on as soon as it is paid"}</span>
                </div>
              )}
              <div className={`flex flex-col rounded-[14px] px-4 py-3 ${online ? "border border-neutral-200" : "border-[1.5px] border-teal-700 bg-teal-50"}`}>
                <span className="text-[13.5px] font-bold text-ink">Bank transfer or MoMo to Ascend</span>
                <span className="text-[12.5px] text-neutral-600">{topUp ? "Added when Ascend records the money" : "Switches on when Ascend records the money"}</span>
              </div>
            </div>
          </Card>
          )}

          <Card>
            {waiting ? (
              <div className="flex flex-col gap-3">
                {inParts && (
                  <div className="flex flex-col gap-1 rounded-[12px] bg-teal-light px-3 py-2 text-[13.5px]">
                    <span className="flex justify-between gap-3"><span className="text-ink">Paid to Ascend so far</span><span className="num font-bold text-ink">{ghsExact(waiting.paidSoFar)}</span></span>
                    <span className="flex justify-between gap-3"><span className="text-ink">Left to pay</span><span className="num font-bold text-ink">{ghsExact(toPayNow)}</span></span>
                    <span className="text-[12.5px] text-neutral-700">It switches on when the full {ghsExact(waiting.amount)} is paid. Ascend records each payment.</span>
                  </div>
                )}
                {waiting.onlineStatus === "needs_a_person" && (
                  <p className="rounded-[12px] bg-gold-light px-3 py-2 text-[13px] text-ink">Paystack took a payment for this order that Ascend is checking. You do not need to pay again.</p>
                )}
                {online && !inParts && (
                  <>
                    {waiting.onlineStatus === "needs_a_person" ? null : (
                      <>
                        {(waiting.onlineStatus === "failed" || waiting.onlineStatus === "abandoned") && (
                          <p className="text-[13px] text-neutral-700">Your last payment did not go through. Nothing was charged.</p>
                        )}
                        <PayOnline businessId={workspace.businessId} orderId={waiting.id} returnPath={`/billing/get/${params.sku}`} label={`Pay ${ghsExact(waiting.amount)} by MoMo or card`} />
                      </>
                    )}
                    <span className="text-[12px] font-bold uppercase tracking-eyebrow text-neutral-500">Or by transfer</span>
                  </>
                )}
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Your reference</span>
                  <p className="num font-mono text-[22px] font-bold text-ink-heading">{waiting.reference}</p>
                </div>
                <p className="text-[13.5px] leading-relaxed text-ink">
                  Pay <strong>{ghsExact(toPayNow)}</strong> to Ascend and put <strong>{waiting.reference}</strong> as the reference.{" "}
                  {bank ? "" : "Ascend sends you the account details on WhatsApp the same working day."}
                </p>
                {bank && <p className="whitespace-pre-line rounded-[12px] bg-neutral-50 px-3 py-2 text-[13px] text-ink">{bank}</p>}
                <p className="text-[12.5px] text-neutral-600">
                  {topUp ? "It reaches your Balance" : `${name} switches on`} as soon as Ascend records the money. Paid to Ascend, never from your sales.
                </p>
                {wa && (
                  <a href={wa} target="_blank" rel="noopener noreferrer" className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                    {d.manager ? `WhatsApp ${d.manager.name} about it` : "WhatsApp Ascend about it"}
                  </a>
                )}
                {!inParts && <CancelOrder businessId={workspace.businessId} orderId={waiting.id} />}
              </div>
            ) : topUp ? (
              <p className="text-[13.5px] text-neutral-700">Pick an amount, then Continue to payment. You choose how to pay on the next step.</p>
            ) : !d.ready || offer?.mode !== "buy" ? (
              <p className="text-[13.5px] text-neutral-700">This is not something you can ask for here yet.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {online ? (
                  <>
                    <AskForIt businessId={workspace.businessId} sku={offer.sku} online returnPath={`/billing/get/${offer.sku}`} label={`Pay ${ghs(offer.amount)} by MoMo or card`} />
                    <p className="text-[12.5px] text-neutral-600">You approve it on your phone or with your card on Paystack. {name} switches on as soon as it is paid.</p>
                    <AskForIt businessId={workspace.businessId} sku={offer.sku} label="Pay by bank transfer instead" />
                  </>
                ) : (
                  <>
                    <AskForIt businessId={workspace.businessId} sku={offer.sku} label={`Get ${name} for ${ghs(offer.amount)}`} />
                    <p className="text-[12.5px] text-neutral-600">You get a reference to pay with. Nothing is charged until you pay it.</p>
                  </>
                )}
              </div>
            )}
          </Card>
          </>
          )}
        </div>
      </div>
    </ModulePage>
  );
}
