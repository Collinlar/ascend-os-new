import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, primaryAction, secondaryAction } from "@/components/shell/Page";
import { Card, Pill } from "@/components/billing/Parts";
import { ApproveOrder } from "@/components/billing/BillingActions";
import { ghsExact } from "@/components/commercial/Kit";
import { MODULES, billingTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { loadBilling } from "@/lib/billing/load";
import { loadSetupRequests } from "@/lib/billing/setup";
import { loadPacks } from "@/lib/billing/packs";
import { loadMyServices, type ServiceRow } from "@/lib/billing/my-services";
import { loadPackages } from "@/lib/billing/package";

export const dynamic = "force-dynamic";

// My Services (Commercial Simplification PRD, section 5.1): what this
// business has bought from Ascend and where each thing stands, as a
// compact list. Billing manages purchases; each row opens the product that
// runs it. Nothing here sells: "Explore services" is the one way out to
// what else Ascend can do, and Balance & Payments holds the money side.

function Row({ r, businessId }: { r: ServiceRow; businessId: string }) {
  return (
    <div className="flex flex-col gap-2 border-t border-neutral-100 px-[18px] py-3.5 sm:flex-row sm:items-center sm:gap-4 sm:px-5">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-[14.5px] font-bold text-ink">{r.name}</span>
          <Pill tone={r.tone}>{r.chip}</Pill>
        </span>
        <span className="text-[13px] leading-snug text-neutral-600">{r.line}</span>
      </span>
      {r.action ? (
        <Link
          href={r.action.href}
          className="tap inline-flex min-h-[44px] flex-none items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800 sm:self-center"
        >
          {r.action.label}
        </Link>
      ) : r.orderId ? (
        <div className="sm:w-[240px]">
          <ApproveOrder businessId={businessId} orderId={r.orderId} />
        </div>
      ) : null}
    </div>
  );
}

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
  const [d, packs, requests, pkgs] = await Promise.all([
    loadBilling(workspace.businessId),
    loadPacks(workspace.businessId).catch(() => []),
    loadSetupRequests(workspace.businessId).catch(() => null),
    loadPackages(workspace.businessId).catch(() => []),
  ]);
  const mine = await loadMyServices(workspace.businessId, d, packs, requests ?? [], pkgs);
  // A business solution first, then the owner's own steps (approvals,
  // then payments), then the rest.
  const pkg = mine.active.filter((r) => r.state === "package");
  const first = mine.active.filter((r) => r.state === "awaiting_approval" || r.state === "expiring");
  const rest = mine.active.filter((r) => r.state !== "package" && r.state !== "awaiting_approval" && r.state !== "expiring");
  const ordered = [...pkg, ...first, ...rest];
  const own = d.balance.ownAvailable;

  return (
    <ModulePage identity={MODULES.billing} tabs={billingTabs("/billing")}>
      <div className="flex max-w-[780px] flex-col gap-4">
        <Card className="!px-0 !py-0 overflow-hidden">
          <h2 className="px-[18px] pb-3 pt-4 font-sans text-[17px] font-semibold text-ink-heading sm:px-5">Your active services</h2>
          {ordered.length === 0 ? (
            <div className="flex flex-col gap-3 border-t border-neutral-100 px-[18px] py-5 sm:px-5">
              <p className="text-[14px] font-semibold text-ink">No additional services yet.</p>
              <p className="-mt-2 text-[13.5px] text-neutral-600">Your everyday business tools are free.</p>
              <Link href="/explore" className={`${primaryAction} self-start`}>
                Explore services
              </Link>
            </div>
          ) : (
            ordered.map((r) => <Row key={r.key} r={r} businessId={workspace.businessId} />)
          )}
        </Card>

        {mine.previous.length > 0 && (
          <details className="group rounded-[20px] border border-line-brand bg-white">
            <summary className="tap flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-[18px] text-[14px] font-bold text-ink sm:px-5">
              <span>Previous purchases</span>
              <span className="flex items-center gap-2 text-[12.5px] font-semibold text-neutral-500">
                {mine.previous.length}
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="transition-transform group-open:rotate-90 motion-reduce:transition-none">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </span>
            </summary>
            {mine.previous.map((r) => (
              <Row key={r.key} r={r} businessId={workspace.businessId} />
            ))}
          </details>
        )}

        {(own > 0 || d.balance.reserved > 0) && (
          <Link
            href="/billing/payments"
            className="tap flex min-h-[52px] items-center justify-between gap-3 rounded-[20px] border border-line-brand bg-white px-[18px] text-[13.5px] hover:border-teal-brand sm:px-5"
          >
            <span className="text-neutral-600">Ascend Balance</span>
            <span className="flex items-center gap-3">
              <span className="num font-bold text-ink">{ghsExact(own)} available</span>
              <span className="font-bold text-teal-700">Balance & Payments</span>
            </span>
          </Link>
        )}

        {ordered.length > 0 && (
          <section className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-[18px] py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <span className="flex flex-col gap-0.5">
              <span className="font-sans text-[15px] font-semibold text-ink-heading">Need more from Ascend?</span>
              <span className="text-[13px] text-neutral-600">Explore ways to grow and improve your business.</span>
            </span>
            <Link href="/explore" className={`${secondaryAction} self-start sm:self-auto`}>
              Explore services
            </Link>
          </section>
        )}

        {!d.ready && <p className="text-[12.5px] text-neutral-500">Prices and buying switch on after this week&apos;s update.</p>}
      </div>
    </ModulePage>
  );
}
