import Link from "next/link";
import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import PictureSync from "@/components/catalogue/PictureSync";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { smartSetupLeft } from "@/lib/billing/packs";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// Picture Sync (20 December 2026): photos for products already here, from
// Products' "No photo" flag, Add products, and the end of a Bulk Setup import.

export default async function PhotosForProductsPage() {
  await checkPageAccess("/products/photos");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/products");
  const ctx = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  const canManage = !!ctx?.active && ctx.permissions.has("catalogue.manage");
  const [{ data }, left] = await Promise.all([
    supabaseServer().from("catalogue_item").select("id, name").eq("business_id", workspace.businessId).eq("active", true).is("photo_url", null).order("name").limit(5000),
    smartSetupLeft(workspace.businessId).catch(() => null),
  ]);
  const products = (data ?? []) as Array<{ id: string; name: string }>;

  return (
    <ModulePage identity={MODULES.products} title="Photos for your products">
      <Link href="/products" className="tap mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
        <Icon name="back" size={16} />
        Products
      </Link>
      {!canManage ? (
        <EmptyState title="Matching photos is for whoever manages your products." detail="Ask the owner or a manager to bring the photos in." />
      ) : (
        <PictureSync businessId={workspace.businessId} products={products} unitsLeft={left} aiOn={!!process.env.GROQ_API_KEY} />
      )}
    </ModulePage>
  );
}
