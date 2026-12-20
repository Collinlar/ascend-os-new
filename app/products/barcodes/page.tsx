import Link from "next/link";
import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import BarcodeDesk from "@/components/catalogue/BarcodeDesk";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// Barcodes, fast (20 December 2026): one box per product, scan and move on.
// Products with no barcode by default, grouped as the shelf usually is
// (by group, then name); ?all=1 shows every product, to correct a code.

const LIMIT = 500;

export default async function BarcodesPage({ searchParams }: { searchParams: { all?: string } }) {
  await checkPageAccess("/products/barcodes");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/products");
  const ctx = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  const canManage = !!ctx?.active && ctx.permissions.has("catalogue.manage");
  const all = searchParams.all === "1";

  let q = supabaseServer()
    .from("catalogue_item")
    .select("id, name, category, barcode", { count: "exact" })
    .eq("business_id", workspace.businessId)
    .eq("active", true)
    .eq("kind", "product");
  if (!all) q = q.is("barcode", null);
  const { data, count } = await q.order("category", { ascending: true, nullsFirst: false }).order("name").limit(LIMIT);
  const rows = (data ?? []) as Array<{ id: string; name: string; category: string | null; barcode: string | null }>;
  // Barcodes Ascend can make (0224), giving the free ones the first time.
  // Null before the migration, and the page is as it was.
  let codesLeft: number | null = null;
  if (canManage) {
    // 0224 adds the barcode pack to the price book; without it, no making.
    const { data: entry } = await supabaseServer().from("price_book_entry").select("id").eq("sku", "barcode_codes_100").limit(1).maybeSingle();
    if (entry) {
      const { data: left, error } = await supabaseServer().rpc("ensure_free_pack", { p_business: workspace.businessId, p_capability: "barcode_codes" });
      codesLeft = error ? null : Number(left ?? 0);
    }
  }

  return (
    <ModulePage identity={MODULES.products} title="Barcodes">
      <Link href="/products" className="tap mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
        <Icon name="back" size={16} />
        Products
      </Link>
      {!canManage ? (
        <EmptyState title="Barcodes are for whoever manages your products." detail="Ask the owner or a manager to add them." />
      ) : (
        <BarcodeDesk businessId={workspace.businessId} rows={rows} total={count ?? rows.length} all={all} codesLeft={codesLeft} />
      )}
    </ModulePage>
  );
}
