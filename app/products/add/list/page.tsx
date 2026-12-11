import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import UploadList from "@/components/setup/UploadList";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { MAX_ROWS } from "@/lib/catalogue/import";
import { loadSetupAccess } from "@/lib/setup/load";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// Upload a product list (spec v1.0, section 7): one intake for the free
// import and Ascend's preparation (Bulk Setup). ?job= reopens a counted
// file in the free import, when the merchant chose "Prepare and import it
// myself for free" on its assessment: the rows Ascend already holds for
// that job, so the file is not chosen twice.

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
  const canStock = !!ctx?.active && ctx.permissions.has("inventory.manage");
  const access = await loadSetupAccess(workspace.businessId).catch(() => null);

  let initial: { grid: string[][]; name: string } | null = null;
  let tooLong = false;
  const jobId = searchParams.job ?? "";
  if (canManage && /^[0-9a-f-]{36}$/.test(jobId)) {
    const { data } = await supabaseServer()
      .from("setup_job")
      .select("file_name, headers, rows, status")
      .eq("business_id", workspace.businessId)
      .eq("id", jobId)
      .maybeSingle();
    const headers = (data?.headers ?? null) as string[] | null;
    const rows = (data?.rows ?? null) as string[][] | null;
    if (data && data.status === "analysed" && headers && rows) {
      if (rows.length > MAX_ROWS) tooLong = true;
      else initial = { grid: [headers, ...rows], name: (data.file_name as string) || "Your file" };
    }
  }

  return (
    <ModulePage identity={MODULES.products} title="Upload a product list">
      <Link href={initial ? `/products/setup/${jobId}` : "/products/add"} className="tap mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
        <Icon name="back" size={16} />
        {initial ? "Back to the assessment" : "Add products"}
      </Link>
      {!canManage ? (
        <EmptyState title="Uploading a list is for whoever manages your products." detail="Ask the owner or a manager to bring the file in." />
      ) : (
        <>
          {tooLong && (
            <p className="mb-3 max-w-[720px] rounded-[12px] bg-gold-100 px-3.5 py-2.5 text-[13px] text-gold-700">
              That file is longer than the {MAX_ROWS.toLocaleString("en-GB")} rows you can import yourself at once. Split it, then choose each part here.
            </p>
          )}
          <UploadList
            businessId={workspace.businessId}
            places={workspace.places.map((p) => ({ id: p.id, name: p.name }))}
            canStock={canStock}
            canPrepare={!!access?.ready}
            coveredLeft={access?.bulkLeft ?? 0}
            initial={initial}
          />
        </>
      )}
    </ModulePage>
  );
}
