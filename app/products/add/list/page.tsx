import Link from "next/link";
import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import UploadList from "@/components/setup/UploadList";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { loadSetupAccess } from "@/lib/setup/load";
import { unitsHeld } from "@/lib/billing/held";
import { HeldUnits } from "@/components/billing/HeldUnits";

export const dynamic = "force-dynamic";

// Upload a product list (spec v1.0, section 7): every spreadsheet goes to
// Bulk Setup's free count, then its assessment and price. No free import.

export default async function UploadListPage({ searchParams }: { searchParams: { job?: string } }) {
  await checkPageAccess("/products/add");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.products} title="Upload a product list">
        <EmptyState title="Sign in to add your products." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const ctx = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  const canManage = !!ctx?.active && ctx.permissions.has("catalogue.manage");
  const [access, held] = await Promise.all([
    loadSetupAccess(workspace.businessId).catch(() => null),
    unitsHeld(workspace.businessId, ["bulk_setup"]).catch(() => null),
  ]);

  // ?job= used to reopen a counted file in the free import. There is no free
  // import now (20 December 2026): the file's own assessment is where it goes.
  const jobId = searchParams.job ?? "";
  if (/^[0-9a-f-]{36}$/.test(jobId)) redirect(`/products/setup/${jobId}`);

  return (
    <ModulePage identity={MODULES.products} title="Upload a product list">
      <Link href="/products/add" className="tap mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
        <Icon name="back" size={16} />
        Add products
      </Link>
      {!canManage ? (
        <EmptyState title="Uploading a list is for whoever manages your products." detail="Ask the owner or a manager to bring the file in." />
      ) : (
        <>
          <div className="mb-4 max-w-[760px]">
            <HeldUnits held={held?.bulk_setup} title="Your products to set up" />
          </div>
          <UploadList businessId={workspace.businessId} canPrepare={!!access?.ready} coveredLeft={held?.bulk_setup.left ?? 0} />
        </>
      )}
    </ModulePage>
  );
}
