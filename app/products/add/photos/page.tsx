import Link from "next/link";
import { redirect } from "next/navigation";
import AddProducts from "@/components/catalogue/AddProducts";
import { ModulePage } from "@/components/shell/Module";
import { Icon } from "@/components/shell/icons";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { smartSetupLeft } from "@/lib/billing/packs";
import { unitsHeld } from "@/lib/billing/held";
import { HeldUnits } from "@/components/billing/HeldUnits";

export const dynamic = "force-dynamic";

// Add from photos (spec v1.0, section 9): the merchant's photos become
// draft products they review. What used to be called AI Bulk Setup; the
// convenience is the name, not the technology. Same rules as before: only
// approved products use a unit, prices and stock are never suggested.

export default async function AddFromPhotosPage() {
  // Same rule as Add products: the photo route was its default before.
  await checkPageAccess("/products/add");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/products/add");
  // Without the AI model there is nothing to prepare: the form to add a
  // product by hand (with its own photo) is the honest alternative.
  if (!process.env.GROQ_API_KEY) redirect("/products/add?way=hand");
  const [left, held] = await Promise.all([
    smartSetupLeft(workspace.businessId).catch(() => null),
    unitsHeld(workspace.businessId, ["smart_setup"]).catch(() => null),
  ]);

  return (
    <ModulePage identity={MODULES.products} title="Add from photos">
      <Link href="/products/add" className="tap mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
        <Icon name="back" size={16} />
        Add products
      </Link>
      <div className="mb-4 max-w-[640px]">
        <HeldUnits held={held?.smart_setup} title="Your products from photos" />
      </div>
      <AddProducts businessId={workspace.businessId} sellsOnline={workspace.capabilities.has("shop.storefront")} setupLeft={left} />
    </ModulePage>
  );
}
