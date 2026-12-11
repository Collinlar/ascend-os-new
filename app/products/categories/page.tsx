import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, secondaryAction } from "@/components/shell/Page";
import { MODULES, productsTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { supabaseServer } from "@/lib/supabase";
import { loadCategories } from "@/lib/catalogue/categories";
import { loadRecentJobs } from "@/lib/setup/load";
import CategoryManager from "@/components/catalogue/CategoryManager";

export const dynamic = "force-dynamic";

// Categories (Products, Catalogue & Setup spec v1.0): every name the
// business has put on its products, with how many carry it, to rename,
// merge or take away in one place instead of product by product.

export default async function CategoriesPage() {
  await checkPageAccess("/products/categories");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.products} title="Products">
        <EmptyState title="Sign in to manage your categories." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const db = supabaseServer();
  const [summary, history] = await Promise.all([
    loadCategories(db, workspace.businessId).catch(() => null),
    loadRecentJobs(workspace.businessId, 1).catch(() => []),
  ]);

  return (
    <ModulePage identity={MODULES.products} title="Products" tabs={productsTabs("categories", history.length > 0)}>
      {summary === null ? (
        <EmptyState
          title="We could not load your categories just now."
          detail="Your products are safe. Try again in a moment."
          action={<Link href="/products/categories" className={secondaryAction}>Load my categories again</Link>}
        />
      ) : (
        <CategoryManager businessId={workspace.businessId} summary={summary} />
      )}
    </ModulePage>
  );
}
