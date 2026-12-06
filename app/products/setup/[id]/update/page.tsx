import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { QuoteSheet } from "@/components/commercial/QuoteSheet";
import { CancelOrder, PayOnline } from "@/components/billing/BillingActions";
import { CostChanges } from "@/components/setup/SupplierUpdate";
import { MODULES, inventoryTabs } from "@/lib/nav/modules";
import { currentWorkspace, earns } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { activeMembership } from "@/lib/auth/active-business";
import { bankDetails, ghs, loadBilling } from "@/lib/billing/load";
import { openQuote } from "@/lib/billing/quote";
import { confirmOnlinePayment, onlinePaymentsReady } from "@/lib/billing/pay-online";
import { PACKS, recommendPack } from "@/lib/setup/bulk";
import { loadJob, loadJobCells, loadSetupAccess, loadUpdate, supplierItems } from "@/lib/setup/load";
import { buildSupplierUpdate } from "@/lib/setup/supplier";

export const dynamic = "force-dynamic";

// Supplier update (round 8, R6), from the December design (Ascend Products
// and Setup, screen 26). A repeat file matched to the catalogue by SKU and
// barcode: new products, cost changes with the selling price rule the owner
// picks, unchanged rows (never charged) and conflicts (wait for the owner).
// Nothing is deleted because a file leaves a product out.

const card = "flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-[18px]";
const n = (v: number) => v.toLocaleString("en-GB");
const MAX_ROWS = 300;

function Tiles({ items }: { items: Array<[string, string, string, boolean]> }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map(([k, v, sub, warn]) => (
        <div key={k} className="flex flex-col gap-1 rounded-[16px] border border-line-brand bg-white px-4 py-3">
          <span className="text-[12.5px] text-neutral-600">{k}</span>
          <span className="num font-heading text-[24px] font-bold leading-tight text-ink-heading">{v}</span>
          <span className={`text-[12px] ${warn ? "text-gold-700" : "text-neutral-600"}`}>{sub}</span>
        </div>
      ))}
    </div>
  );
}

export default async function SupplierUpdatePage({ params, searchParams }: { params: { id: string }; searchParams: { paid?: string } }) {
  await checkPageAccess("/products/setup");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/signin");
  const ctx = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  if (!ctx || !ctx.permissions.has("catalogue.manage")) {
    return (
      <ModulePage identity={MODULES.products} title="Supplier update">
        <EmptyState title="Supplier updates are for whoever manages your products." detail="Ask the owner if you need to see it." />
      </ModulePage>
    );
  }
  const job = await loadJob(workspace.businessId, params.id);
  if (!job || job.status === "cancelled") notFound();
  const inInventory = earns(workspace.capabilities, "/inventory");
  const shell = { identity: inInventory ? MODULES.inventory : MODULES.products, tabs: inInventory ? inventoryTabs(workspace.capabilities, "products") : [] };
  const back = (
    <Link href={`/products/setup/${job.id}`} className="tap mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
      <Icon name="back" size={16} />
      Your file
    </Link>
  );
  const head = (pill: string, tone: string) => (
    <section className="flex flex-col gap-2 rounded-[16px] border border-neutral-200 bg-white px-5 py-4 sm:flex-row sm:items-center sm:gap-4">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <strong className="truncate text-[15px] text-ink">{job.fileName ?? "Your file"}</strong>
        <span className="text-[12.5px] text-neutral-600">{job.reference} · matched by SKU and barcode using your saved columns</span>
      </span>
      <span className={`self-start rounded-full px-2.5 py-0.5 text-[12px] font-bold sm:self-auto ${tone}`}>{pill}</span>
    </section>
  );

  // Already applied: what changed, what is left by hand.
  const done = await loadUpdate(workspace.businessId, job.id);
  if (done) {
    const r = done.report;
    const hand = done.changes.filter((c) => c.status === "by_hand");
    const when = new Date(done.appliedAt as string).toLocaleString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    return (
      <ModulePage identity={shell.identity} title="Supplier update" tabs={shell.tabs}>
        {back}
        <div className="flex flex-col gap-4">
          {head("Applied", "bg-success-tint text-success-ink")}
          <section className="flex flex-col gap-3 rounded-[16px] border border-line-brand bg-teal-50 px-5 py-4 sm:flex-row sm:items-center sm:gap-4">
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <strong className="font-heading text-[18px] text-ink-heading">{n(r.applied ?? 0)} cost change{r.applied === 1 ? "" : "s"} applied</strong>
              <span className="text-[13px] text-neutral-700">
                {when}. {r.rule === "margin" ? `Margins kept: ${n(r.prices_changed ?? 0)} selling price${r.prices_changed === 1 ? "" : "s"} moved, each in your price history.` : "Your selling prices stayed as they were."}
              </span>
            </span>
            <a href={`/api/setup/report?id=${job.id}&kind=update`} className="tap inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand">
              <Icon name="download" size={16} />
              Export the changes, free
            </a>
          </section>
          <Tiles
            items={[
              ["Applied", n(r.applied ?? 0), "Live now", false],
              ["Prices moved", n(r.prices_changed ?? 0), r.rule === "margin" ? "Margin kept" : "You kept your prices", false],
              ["To change by hand", n(r.by_hand ?? 0), "Never charged", (r.by_hand ?? 0) > 0],
              ["Conflicts", n((r.conflicts ?? []).length), "Wait for you, never charged", (r.conflicts ?? []).length > 0],
            ]}
          />
          {(hand.length > 0 || (r.conflicts ?? []).length > 0) && (
            <section className={card} aria-labelledby="left">
              <h3 id="left" className="font-heading text-[16px] font-bold text-ink-heading">Still needs you</h3>
              <ul className="flex flex-col divide-y divide-neutral-100">
                {hand.slice(0, 30).map((c) => (
                  <li key={c.itemId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-2 text-[13.5px]">
                    <span className="min-w-0"><strong className="text-ink">{c.name}</strong><span className="text-neutral-600"> · supplier cost now {ghs(c.newCost)}</span></span>
                    <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[12px] font-bold text-neutral-700">Change by hand</span>
                  </li>
                ))}
                {(r.conflicts ?? []).slice(0, 30).map((c) => (
                  <li key={`c${c.line}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-2 text-[13.5px]">
                    <span className="min-w-0"><strong className="text-ink">{c.name}</strong><span className="text-neutral-600"> · line {c.line} · {c.why}</span></span>
                    <span className="rounded-full bg-gold-100 px-2 py-0.5 text-[12px] font-bold text-gold-700">Conflict</span>
                  </li>
                ))}
              </ul>
              <Link href="/products" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800">Change them on Products</Link>
            </section>
          )}
          {(r.new ?? 0) > 0 && job.status === "analysed" && (
            <section className={card}>
              <h3 className="font-heading text-[16px] font-bold text-ink-heading">{n(r.new ?? 0)} new product{r.new === 1 ? "" : "s"} in this file</h3>
              <p className="text-[13.5px] text-neutral-700">Bring them in through the review. Products you already have are left out of it.</p>
              <Link href={`/products/setup/${job.id}/review`} className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800">Review the new products</Link>
            </section>
          )}
        </div>
      </ModulePage>
    );
  }

  if (job.status !== "analysed" && job.status !== "done") redirect(`/products/setup/${job.id}`);
  if (job.mapping.cost === undefined) {
    return (
      <ModulePage identity={shell.identity} title="Supplier update" tabs={shell.tabs}>
        {back}
        <EmptyState title="Choose the column with the supplier's cost first." detail="Go back to your file and change a column." />
      </ModulePage>
    );
  }
  const [cells, sup, access] = await Promise.all([loadJobCells(workspace.businessId, job.id), supplierItems(workspace.businessId), loadSetupAccess(workspace.businessId)]);
  if (!cells || cells.length === 0) {
    return (
      <ModulePage identity={shell.identity} title="Supplier update" tabs={shell.tabs}>
        {back}
        <EmptyState title="This job has no rows left." detail="Bring the file in again." />
      </ModulePage>
    );
  }
  const up = buildSupplierUpdate(cells, job.mapping, sup.items);
  const total = up.changes.length;

  // Capacity short: the smallest pack that covers it, with a held quote.
  const online = onlinePaymentsReady();
  if (online && searchParams.paid) await confirmOnlinePayment(searchParams.paid);
  const short = total > access.bulkLeft;
  const canBuy = ctx.permissions.has("business.settings");
  const returnPath = `/products/setup/${job.id}/update`;
  let buy: React.ReactNode = null;
  if (short && sup.ready && access.ready) {
    const billing = await loadBilling(workspace.businessId);
    const waiting = billing.orders.find((o) => o.status === "waiting" && o.sku !== null && PACKS.some((p) => p.sku === o.sku));
    const rec = recommendPack(total, access.bulkLeft);
    if (waiting) {
      buy = (
        <div className="flex flex-col gap-2 rounded-[12px] bg-neutral-50 px-3 py-2.5 text-[13px] text-ink">
          <span>Waiting for your payment of <strong>{ghs(waiting.amount)}</strong>, reference <strong className="font-mono">{waiting.reference}</strong>.</span>
          {online && waiting.onlineStatus !== "needs_a_person" && <PayOnline businessId={workspace.businessId} orderId={waiting.id} returnPath={returnPath} label={`Pay ${ghs(waiting.amount)} by MoMo or card`} />}
          {bankDetails() && <span className="whitespace-pre-line text-[12.5px] text-neutral-700">{bankDetails()}</span>}
          <CancelOrder businessId={workspace.businessId} orderId={waiting.id} />
        </div>
      );
    } else if (!canBuy) {
      buy = <p className="text-[13px] text-neutral-700">Ask the owner to add capacity, or do the rest by hand.</p>;
    } else if (rec) {
      const m = await activeMembership<{ id: string; business_id: string }>(workspace.personId, "id, business_id");
      const q = m && m.business_id === workspace.businessId ? await openQuote(workspace.businessId, m.id, rec.sku) : null;
      if (q && q.ok) {
        buy = (
          <QuoteSheet
            businessId={workspace.businessId}
            quote={{
              id: q.quote.id,
              reference: q.quote.reference,
              title: "Bulk Setup quote",
              lines: [{ label: `Bulk Setup, ${n(rec.units)} records`, amount: q.quote.amount, detail: "Capacity for 90 days, for imports or supplier updates" }],
              amount: q.quote.amount,
              heldUntil: q.quote.heldUntil,
              terms: q.quote.terms,
              freeAlternative: "Do the rest by hand, free",
              freeAlternativeHref: null,
            }}
            ownAvailable={billing.balance.ownAvailable}
            sponsored={billing.balance.sponsored}
            online={online}
            returnPath={returnPath}
          />
        );
      }
    }
  }

  return (
    <ModulePage identity={shell.identity} title="Supplier update" tabs={shell.tabs}>
      {back}
      <div className="flex flex-col gap-4">
        {head(total > 0 ? "Ready to review" : "Nothing to change", total > 0 ? "bg-info-light text-info-ink" : "bg-neutral-100 text-neutral-700")}
        {!sup.ready && <p className="rounded-[12px] bg-gold-100 px-3.5 py-2.5 text-[13px] text-gold-700">Supplier updates switch on after this week&apos;s update. You can look at the changes now.</p>}
        <Tiles
          items={[
            ["New products", n(up.fresh.length), "Not yet in your catalogue", false],
            ["Cost changes", n(total), "Your selling price is your call", false],
            ["Unchanged", n(up.unchanged + up.noCost), up.noCost > 0 ? `Never charged, ${n(up.noCost)} with no cost` : "Never charged", false],
            ["Conflicts", n(up.conflicts.length), up.conflicts.length > 0 ? "Wait for you, never charged" : "None", up.conflicts.length > 0],
          ]}
        />
        {total > 0 ? (
          <CostChanges
            businessId={workspace.businessId}
            jobId={job.id}
            rows={up.changes.slice(0, MAX_ROWS).map((c) => ({ line: c.line, name: c.name, oldCost: c.oldCost, newCost: c.newCost, price: c.price, marginPrice: c.marginPrice }))}
            total={total}
            capacityLeft={access.bulkLeft}
            canPrice={ctx.permissions.has("prices.change")}
            buy={buy}
          />
        ) : (
          <section className={card}>
            <h3 className="font-heading text-[16px] font-bold text-ink-heading">Every cost in this file matches what you have</h3>
            <p className="text-[13.5px] text-neutral-700">Nothing to approve and nothing charged. Products missing from this file stay exactly as they are.</p>
          </section>
        )}
        {up.conflicts.length > 0 && (
          <section className={card} aria-labelledby="conflicts">
            <h3 id="conflicts" className="font-heading text-[16px] font-bold text-ink-heading">Conflicts wait for you</h3>
            <ul className="flex flex-col divide-y divide-neutral-100">
              {up.conflicts.slice(0, 50).map((c) => (
                <li key={c.line} className="py-2 text-[13.5px]"><strong className="text-ink">{c.name}</strong><span className="text-neutral-600"> · line {c.line} · {c.why}</span></li>
              ))}
            </ul>
            {up.conflicts.length > 50 && <p className="text-[12.5px] text-neutral-600">And {n(up.conflicts.length - 50)} more in the export after you approve.</p>}
            <p className="text-[12.5px] text-neutral-600">Fix the product on Products, or the row in your file, then bring the file in again.</p>
          </section>
        )}
        {up.fresh.length > 0 && job.status === "analysed" && (
          <section className={card}>
            <h3 className="font-heading text-[16px] font-bold text-ink-heading">{n(up.fresh.length)} new product{up.fresh.length === 1 ? "" : "s"} in this file</h3>
            <p className="text-[13.5px] text-neutral-700">
              {up.fresh.slice(0, 5).map((f) => f.name).join(", ")}
              {up.fresh.length > 5 ? ` and ${n(up.fresh.length - 5)} more` : ""}. Bring them in through the review, before or after this update.
            </p>
            <Link href={`/products/setup/${job.id}/review`} className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800">Review the new products</Link>
          </section>
        )}
        <p className="rounded-[12px] bg-gold-100 px-3.5 py-2.5 text-[12.5px] font-semibold text-gold-700">Pack prices are Ghana price tests, not approved prices. Live prices always come from the approved price list.</p>
      </div>
    </ModulePage>
  );
}
