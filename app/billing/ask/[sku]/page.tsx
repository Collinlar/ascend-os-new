import Link from "next/link";
import { notFound } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Card, Pill, day } from "@/components/billing/Parts";
import { BalanceCard, PurchaseStatus, type Step } from "@/components/commercial/Kit";
import { QuoteSheet } from "@/components/commercial/QuoteSheet";
import { SetupRequestForm, WithdrawRequest } from "@/components/billing/SetupRequest";
import { OperatorAccess } from "@/components/billing/OperatorAccess";
import { SetupChecklist } from "@/components/billing/SetupChecklist";
import { CheckWork } from "@/components/billing/SetupRequest";
import { setupChecklist } from "@/lib/billing/setup-check";
import { currentPersonId } from "@/lib/auth/session";
import { resolveAuthority } from "@/lib/authority/context";
import { onlinePaymentsReady } from "@/lib/billing/pay-online";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { ascendWhatsApp, ghs, loadBilling } from "@/lib/billing/load";
import {
  DELIVERY_WAYS,
  HELP_SCOPES,
  PRODUCT_COUNTS,
  RECORDS_NOW,
  WANTS,
  currentFor,
  labelOf,
  loadAssignments,
  loadSetupRequests,
  requestState,
  type SetupRequest,
} from "@/lib/billing/setup";

export const dynamic = "force-dynamic";

// Asking Ascend for something it prices for you (round 6, S1): setup,
// moving records in, another place, devices and bundles. The owner says
// what they need; Ascend writes a quote with what is and is not included
// and an estimate for this job; the owner pays it like any quote (K1).
// Paying never gives anyone access to the business.

// What each offer asks to be ready, ticked to start with.
const DEFAULT_WANTS: Record<string, string[]> = {
  setup_starter: [],
  setup_multi: ["another_place"],
  setup_migration: ["move_records"],
  setup_location: ["another_place"],
};

function steps(r: SetupRequest | null): { steps: Step[]; current: number } {
  const s: Step[] = [
    { title: "Asked", detail: r ? r.reference : "Tell Ascend what you need" },
    { title: "Quote", detail: r?.quote && r.status !== "new" ? `Held until ${day(r.quote.heldUntil)}` : "Ascend writes it for you" },
    { title: "Paid", detail: r?.order?.status === "paid" ? `Receipt ${r.order.reference}` : "From your Balance or directly" },
    { title: "Ascend prepares it", detail: "With your approval to work in your business" },
    { title: "Delivered", detail: "You check it is done" },
  ];
  if (!r) return { steps: s, current: 0 };
  if (r.status === "new") return { steps: s, current: 1 };
  if (r.status === "quoted") return { steps: s, current: 2 };
  if (r.status === "accepted") {
    if (r.order?.status !== "paid") return { steps: s, current: 2 };
    return { steps: s, current: r.deliveredAt || r.order.deliveryStatus === "delivered" ? 5 : r.readyAt ? 4 : 3 };
  }
  return { steps: s, current: 0 };
}

export default async function AskPage({ params, searchParams }: { params: { sku: string }; searchParams: { from?: string } }) {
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
  const offer = d.offers.find((o) => o.sku === params.sku);
  if (!offer || offer.mode !== "ask") notFound();
  const requests = await loadSetupRequests(workspace.businessId);
  const r = requests ? currentFor(requests, offer.sku) : null;
  // Who Ascend proposed to do the work, once it is paid (S2). Only someone
  // who may authorise outside access (the owner) decides.
  const assignments = r && r.status === "accepted" ? ((await loadAssignments(workspace.businessId)) ?? []).filter((a) => a.requestId === r.id) : [];
  const assignment = assignments.find((a) => a.state === "proposed" || a.state === "active") ?? assignments[0] ?? null;
  // Ready for the owner to check (S3): what they asked for, read from the
  // business itself.
  const checking = !!r && r.status === "accepted" && !!r.readyAt && !r.deliveredAt;
  const checklist = checking && r ? await setupChecklist(workspace.businessId, r.wants, r.sku).catch(() => []) : [];
  const personId = assignment || checking ? await currentPersonId() : null;
  const ctx = personId ? await resolveAuthority(personId, workspace.businessId).catch(() => null) : null;
  const canDecide = !!ctx?.active && ctx.permissions.has("external_access.authorize");
  const name = offer.name;
  const setup = offer.section === "setup";
  const online = onlinePaymentsReady();
  const priceLine = offer.amount > 0 ? `Usually around ${ghs(offer.amount)}. Your quote sets the price.` : "Priced by quote, for your business.";
  const status = steps(r);
  const state = r ? requestState(r) : null;
  const liveQuote = r?.status === "quoted" && r.quote && r.quote.status === "open" && new Date(r.quote.heldUntil).getTime() > Date.now() ? r.quote : null;
  const wa = ascendWhatsApp(d.manager, r ? `Hello, this is ${d.businessName}. About my request ${r.reference}.` : `Hello, this is ${d.businessName}.`);

  return (
    <ModulePage identity={MODULES.billing} title={name}>
      <Link href="/billing" className="tap mb-3 inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
        Back to Billing
      </Link>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 className="font-sans text-[18px] font-semibold text-ink-heading">{name}</h2>
              {state && <Pill tone={state.tone}>{state.label}</Pill>}
            </div>
            <p className="mt-1 text-[13.5px] text-neutral-600">{offer.blurb}</p>
            <p className="mt-2 text-[13.5px] font-semibold text-ink">{priceLine}</p>
          </Card>

          <Card>
            <h2 className="mb-3 font-sans text-base font-semibold text-ink-heading">Where this is</h2>
            <PurchaseStatus steps={status.steps} current={status.current} label="Where this request is" />
            <p className="mt-3 text-[12.5px] text-neutral-500">
              Paying never gives anyone access to your business. Ascend asks you first, and you can say no.
            </p>
          </Card>

          {r && (
            <Card>
              <h2 className="font-sans text-base font-semibold text-ink-heading">What you asked for</h2>
              <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-2 text-[13.5px] sm:grid-cols-[180px_1fr]">
                {r.helpScope.length > 0 && (
                  <>
                    <dt className="text-neutral-600">Help with</dt>
                    <dd className="text-ink">{r.helpScope.map((w) => labelOf(HELP_SCOPES, w) ?? w).join(", ")}</dd>
                  </>
                )}
                {r.locationName && (
                  <>
                    <dt className="text-neutral-600">For</dt>
                    <dd className="text-ink">{r.locationName}</dd>
                  </>
                )}
                {r.wants.length > 0 && setup && (
                  <>
                    <dt className="text-neutral-600">Ready</dt>
                    <dd className="text-ink">{r.wants.map((w) => labelOf(WANTS, w) ?? w).join(", ")}</dd>
                  </>
                )}
                {r.productCount && (
                  <>
                    <dt className="text-neutral-600">Products or services</dt>
                    <dd className="text-ink">{labelOf(PRODUCT_COUNTS, r.productCount)}</dd>
                  </>
                )}
                {r.recordsNow && (
                  <>
                    <dt className="text-neutral-600">Records now</dt>
                    <dd className="text-ink">{labelOf(RECORDS_NOW, r.recordsNow)}</dd>
                  </>
                )}
                {r.currentSystem && (
                  <>
                    <dt className="text-neutral-600">Uses now</dt>
                    <dd className="text-ink">{r.currentSystem}</dd>
                  </>
                )}
                {r.places && (
                  <>
                    <dt className="text-neutral-600">Places</dt>
                    <dd className="num text-ink">{r.places}</dd>
                  </>
                )}
                {r.deliveryWay && (
                  <>
                    <dt className="text-neutral-600">How</dt>
                    <dd className="text-ink">{labelOf(DELIVERY_WAYS, r.deliveryWay)}</dd>
                  </>
                )}
                {r.city && (
                  <>
                    <dt className="text-neutral-600">Where</dt>
                    <dd className="text-ink">{r.city}</dd>
                  </>
                )}
                {r.note && (
                  <>
                    <dt className="text-neutral-600">Your note</dt>
                    <dd className="whitespace-pre-line text-ink">{r.note}</dd>
                  </>
                )}
                <dt className="text-neutral-600">Asked</dt>
                <dd className="text-ink">{day(r.createdAt)}</dd>
              </dl>
            </Card>
          )}
        </div>

        <div className="order-first flex min-w-0 flex-col gap-4 lg:order-none">
          {requests === null ? (
            <Card>
              <h2 className="font-sans text-base font-semibold text-ink-heading">Ask Ascend</h2>
              <p className="mt-1 text-[13.5px] text-neutral-700">Asking for a quote here switches on after this week&apos;s update.</p>
              {wa && (
                <a href={wa} target="_blank" rel="noopener noreferrer" className="tap mt-2 inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                  {d.manager ? `WhatsApp ${d.manager.name} instead` : "WhatsApp Ascend instead"}
                </a>
              )}
            </Card>
          ) : !r ? (
            <Card>
              <h2 className="font-sans text-base font-semibold text-ink-heading">Ask for a quote</h2>
              <p className="mb-4 mt-1 text-[13.5px] text-neutral-700">
                {setup ? "Tell Ascend what you need ready. You get a quote with what is included, what is not, and how long it takes." : "Tell Ascend where you are. You get a quote that confirms it works with what you have."}
              </p>
              <SetupRequestForm
                businessId={workspace.businessId}
                sku={offer.sku}
                setup={setup}
                wantsOptions={WANTS}
                defaultWants={DEFAULT_WANTS[offer.sku] ?? []}
                counts={PRODUCT_COUNTS}
                recordsNow={RECORDS_NOW}
                ways={DELIVERY_WAYS}
                from={searchParams.from}
              />
              {offer.sku.startsWith("setup_") && (
                <Link href={offer.sku === "setup_location" ? "/team" : "/products/add"} className="tap mt-2 flex min-h-[44px] items-center justify-center text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
                  {offer.sku === "setup_location" ? "Add the place yourself for free" : "Set up yourself for free"}
                </Link>
              )}
            </Card>
          ) : r.status === "new" ? (
            <Card>
              <h2 className="font-sans text-base font-semibold text-ink-heading">{r.askedAgainAt ? "Ascend is writing a fresh quote" : "Ascend is writing your quote"}</h2>
              <p className="mt-1 text-[13.5px] text-neutral-700">
                Your request {r.reference} is with Ascend. Your quote appears on this page, with what is included and how long it takes. Nothing is charged until you pay it.
              </p>
              {wa && (
                <a href={wa} target="_blank" rel="noopener noreferrer" className="tap mt-2 inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                  {d.manager ? `WhatsApp ${d.manager.name} about it` : "WhatsApp Ascend about it"}
                </a>
              )}
              <div className="mt-1">
                <WithdrawRequest businessId={workspace.businessId} requestId={r.id} />
              </div>
            </Card>
          ) : liveQuote ? (
            <>
              <QuoteSheet
                businessId={workspace.businessId}
                quote={{
                  id: liveQuote.id,
                  reference: liveQuote.reference,
                  title: liveQuote.description,
                  lines: liveQuote.lines,
                  amount: liveQuote.amount,
                  heldUntil: liveQuote.heldUntil,
                  terms: liveQuote.terms,
                  freeAlternative: liveQuote.freeAlternative,
                  freeAlternativeHref: liveQuote.freeAlternativeHref,
                  scope: liveQuote.scope,
                  paidBySponsor: liveQuote.paidBySponsor,
                }}
                ownAvailable={d.balance.ownAvailable}
                sponsored={d.balance.sponsored}
                online={online}
                returnPath={`/billing/get/${offer.sku}`}
              />
              {!liveQuote.paidBySponsor && (
                <BalanceCard
                  b={{ available: d.balance.available, own: d.balance.own, sponsored: d.balance.sponsored, reserved: d.balance.reserved, sponsorUntil: d.balance.sponsor?.until ?? null }}
                  compact
                />
              )}
              <Card>
                <WithdrawRequest businessId={workspace.businessId} requestId={r.id} />
              </Card>
            </>
          ) : r.status === "quoted" ? (
            <Card>
              <h2 className="font-sans text-base font-semibold text-ink-heading">This quote is no longer held</h2>
              <p className="mb-3 mt-1 text-[13.5px] text-neutral-700">Ask again and Ascend writes a fresh quote. Nothing was charged.</p>
              <SetupRequestForm
                businessId={workspace.businessId}
                sku={offer.sku}
                setup={false}
                wantsOptions={WANTS}
                defaultWants={r.wants}
                counts={PRODUCT_COUNTS}
                recordsNow={RECORDS_NOW}
                ways={DELIVERY_WAYS}
              />
            </Card>
          ) : r.status === "accepted" ? (
            <>
            {checking && (
              <Card className="border-gold/50">
                <h2 className="font-sans text-base font-semibold text-ink-heading">Ready for you to check</h2>
                {r.readyNote && <p className="mt-1 whitespace-pre-line rounded-[12px] bg-neutral-50 px-3 py-2 text-[13.5px] text-ink">{r.readyNote}</p>}
                <p className="mb-3 mt-2 text-[13px] text-neutral-700">Read from your business just now:</p>
                <SetupChecklist items={checklist} />
                <div className="mt-4">
                  {ctx?.active && ctx.permissions.has("business.settings") ? (
                    <CheckWork businessId={workspace.businessId} requestId={r.id} operatorName={assignment?.state === "active" ? assignment.operatorName : null} />
                  ) : (
                    <p className="text-[13px] text-neutral-600">The owner checks and accepts the work.</p>
                  )}
                </div>
              </Card>
            )}
            {r.correctionAt && !r.readyAt && !r.deliveredAt && (
              <Card>
                <h2 className="font-sans text-base font-semibold text-ink-heading">Ascend is fixing what you asked</h2>
                {r.correctionNote && <p className="mt-1 whitespace-pre-line rounded-[12px] bg-neutral-50 px-3 py-2 text-[13.5px] text-ink">{r.correctionNote}</p>}
                <p className="mt-2 text-[13px] text-neutral-700">You check it again when Ascend says it is ready.</p>
              </Card>
            )}
            {assignment && !r.deliveredAt && <OperatorAccess a={assignment} businessId={workspace.businessId} canDecide={canDecide} />}
            {!checking && (
            <Card>
              <h2 className="font-sans text-base font-semibold text-ink-heading">
                {r.order?.status === "waiting" ? "Your order is waiting for payment" : r.deliveredAt || r.order?.deliveryStatus === "delivered" ? "Delivered" : "Paid. Ascend is preparing it"}
              </h2>
              <p className="mt-1 text-[13.5px] text-neutral-700">
                {r.order?.status === "waiting"
                  ? `Order ${r.order.reference} is kept. Pay it by MoMo, card or transfer.`
                  : r.deliveredAt
                    ? "You accepted the work. Any Ascend access to your business has ended."
                    : r.order?.deliveryStatus === "delivered"
                    ? "Ascend marked this delivered. Tell us if anything is missing."
                    : assignment?.state === "active"
                      ? "Ascend is working on it with the access you approved."
                      : "Ascend contacts you to agree a time. Before anyone works in your business, you approve who and until when."}
              </p>
              <Link href={`/billing/get/${offer.sku}`} className="tap mt-2 inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                {r.order?.status === "waiting" ? "Pay my order" : "See my order"}
              </Link>
            </Card>
            )}
            </>
          ) : (
            <Card>
              <h2 className="font-sans text-base font-semibold text-ink-heading">Ascend could not take this on</h2>
              {r.declineReason && <p className="mt-1 whitespace-pre-line text-[13.5px] text-ink">{r.declineReason}</p>}
              <p className="mb-3 mt-2 text-[13px] text-neutral-600">Nothing was charged. You can ask again when it suits you.</p>
              <SetupRequestForm
                businessId={workspace.businessId}
                sku={offer.sku}
                setup={setup}
                wantsOptions={WANTS}
                defaultWants={r.wants}
                counts={PRODUCT_COUNTS}
                recordsNow={RECORDS_NOW}
                ways={DELIVERY_WAYS}
              />
            </Card>
          )}
        </div>
      </div>
    </ModulePage>
  );
}
