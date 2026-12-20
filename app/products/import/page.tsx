import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { PastImports, type PastImport } from "@/components/catalogue/ImportProducts";
import { redirect } from "next/navigation";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// Lists a business imported itself (round 6, S4), kept so each can still be
// undone until anything from it sells. Importing here closed on 20
// December 2026: every list goes through Bulk Setup now.

export default async function ImportPage() {
  await checkPageAccess("/products/import");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.products} title="Your earlier imports">
        <EmptyState title="Sign in to see your earlier imports." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const { data, error } = await supabaseServer()
    .from("catalogue_import")
    .select("id, reference, file_name, created_at, created_count, skipped_count, status")
    .eq("business_id", workspace.businessId)
    .order("created_at", { ascending: false })
    .limit(10);
  const past: PastImport[] | null = error
    ? null
    : ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        id: r.id as string,
        reference: r.reference as string,
        fileName: (r.file_name as string) ?? null,
        createdAt: r.created_at as string,
        created: Number(r.created_count),
        skipped: Number(r.skipped_count),
        status: r.status as string,
      }));
  // No free import since 20 December 2026: a list goes through Bulk Setup.
  // This page stays only so imports made before can still be undone.
  if (!past || past.length === 0) redirect("/products/add/list");

  return (
    <ModulePage identity={MODULES.products} title="Your earlier imports">
      <Link href="/products/add/list" className="tap mb-3 inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
        Upload a product list
      </Link>
      <div className="flex max-w-[760px] flex-col gap-3">
        <p className="text-[13.5px] text-neutral-700">
          Lists you imported yourself before December 2026. You can undo one until anything from it sells. A new list goes through Bulk Setup: Ascend counts it for free and shows the price first.
        </p>
        <PastImports businessId={workspace.businessId} past={past} />
      </div>
    </ModulePage>
  );
}
