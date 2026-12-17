import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { ReviewScreen } from "@/components/setup/PhoneReview";
import { MODULES, productsTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { catalogueOf, loadJob, loadJobCells, loadSetupAccess } from "@/lib/setup/load";
import { NO_DECISIONS, buildReview, cleanDecisions } from "@/lib/setup/review";

export const dynamic = "force-dynamic";

// Review before anything goes live (round 8, R5), from the December design
// (Ascend Products and Setup, screen 23). Prices the owner sets, duplicates
// kept one of each, pack sizes, the stock cut-off, and the manifest that
// approving brings in. Nothing is created until the owner approves.

const MAX_PRICE_ROWS = 200;

export default async function SetupReviewPage({ params }: { params: { id: string } }) {
  await checkPageAccess("/products/setup");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/signin");
  const ctx = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  if (!ctx || !ctx.permissions.has("catalogue.manage")) {
    return (
      <ModulePage identity={MODULES.products} title="Review your import">
        <EmptyState title="Bulk Setup is for whoever manages your products." detail="Ask the owner if you need to see it." />
      </ModulePage>
    );
  }
  const job = await loadJob(workspace.businessId, params.id);
  if (!job || job.status === "cancelled") notFound();
  if (job.status !== "analysed") redirect(`/products/setup/${job.id}`);
  const [cells, catalogue, access] = await Promise.all([loadJobCells(workspace.businessId, job.id), catalogueOf(workspace.businessId), loadSetupAccess(workspace.businessId)]);
  const shell = { identity: MODULES.products, tabs: productsTabs("history", true) };

  const back = (
    <Link href={`/products/setup/${job.id}`} className="tap mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
      <Icon name="back" size={16} />
      The free count
    </Link>
  );

  if (!cells || cells.length === 0 || job.mapping.name === undefined) {
    return (
      <ModulePage identity={shell.identity} title="Review your import" tabs={shell.tabs}>
        {back}
        <EmptyState title={job.mapping.name === undefined ? "Choose the column with the product name first." : "This job has no rows left."} detail={job.mapping.name === undefined ? "Go back to the free count and change a column." : "Bring the file in again."} />
      </ModulePage>
    );
  }

  const rv = buildReview(job.headers, cells, job.mapping, catalogue, NO_DECISIONS);
  const differ = rv.groups.filter((g) => g.pricesDiffer);
  const places = workspace.places.map((p) => ({ id: p.id, name: p.name }));

  return (
    <ModulePage identity={shell.identity} title="Review your import" tabs={shell.tabs}>
      {back}
      <div className="flex flex-col gap-4">
        <section className="flex flex-col gap-1 rounded-[16px] border border-neutral-200 bg-white px-5 py-4">
          <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">{job.reference} · {job.fileName ?? "Your file"}</span>
          <h2 className="font-heading text-[22px] font-medium leading-tight text-ink-heading">Nothing is live yet. Check what needs you, then approve.</h2>
          <p className="text-[13.5px] text-neutral-700">Your products go to the Counter and Mobile POS the moment the import finishes. Capacity is only used for products that come in.</p>
        </section>
        <ReviewScreen
          reference={job.reference}
          fileName={job.fileName ?? "Your file"}
          placesWithStock={job.locationId ? 1 : places.length}
          initial={job.draft ? cleanDecisions(job.draft) : undefined}
          businessId={workspace.businessId}
          jobId={job.id}
          base={rv.rows.length}
          missing={rv.missing.slice(0, MAX_PRICE_ROWS)}
          missingTotal={rv.missing.length}
          groups={differ.slice(0, 100).map((g) => ({ key: g.key, label: g.label, rows: g.rows, keep: g.keep }))}
          sameGroups={rv.groups.length - differ.length}
          duplicates={rv.skipped.length}
          cartons={rv.cartons.slice(0, 6).map((c) => c.name)}
          cartonCount={rv.cartons.length}
          cartonStock={rv.cartonStock}
          otherStock={rv.otherStock}
          alreadyHere={rv.alreadyHere.length}
          problems={rv.problems.length}
          noName={rv.noName}
          capacityLeft={access.bulkLeft}
          places={places}
          placeId={job.locationId ?? workspace.places[0]?.id ?? ""}
          hasStock={job.mapping.stock !== undefined}
          canStock={ctx.permissions.has("inventory.manage")}
        />
      </div>
    </ModulePage>
  );
}
