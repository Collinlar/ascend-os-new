import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import ImportProducts, { type PastImport } from "@/components/catalogue/ImportProducts";
import { MODULES, inventoryTabs } from "@/lib/nav/modules";
import { currentWorkspace, earns } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { currentPersonId } from "@/lib/auth/session";
import { resolveAuthority } from "@/lib/authority/context";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// Import products from a spreadsheet (round 6, S4): free, checked before
// anything is saved, and undone until anything from it sells. Paid help
// (Ascend moving your records in) is a quote on its own page.

export default async function ImportPage({ searchParams }: { searchParams: { from?: string } }) {
  await checkPageAccess("/products/import");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.products} title="Import from a spreadsheet">
        <EmptyState title="Sign in to import your products." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const personId = await currentPersonId();
  const ctx = personId ? await resolveAuthority(personId, workspace.businessId).catch(() => null) : null;
  const canStock = !!ctx?.active && ctx.permissions.has("inventory.manage");
  const canAsk = !!ctx?.active && ctx.permissions.has("business.settings");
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
  const inInventory = earns(workspace.capabilities, "/inventory");
  // From Products with a catalogue already here: a refresh (T24, S5).
  const refresh = searchParams.from === "T24";

  return (
    <ModulePage
      identity={inInventory ? MODULES.inventory : MODULES.products}
      title="Import from a spreadsheet"
      tabs={inInventory ? inventoryTabs(workspace.capabilities, "products") : []}
    >
      <Link href="/products" className="tap mb-3 inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
        Back to products
      </Link>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          {error ? (
            <EmptyState title="Importing switches on after this week's update." detail="Until then, add products one by one or from photos." />
          ) : (
            <ImportProducts businessId={workspace.businessId} places={workspace.places} canStock={canStock} past={past} />
          )}
        </div>
        <aside className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-[18px] py-4 text-[13.5px] text-ink">
          <h2 className="font-heading text-base font-bold text-ink-heading">Free, and checked first</h2>
          <p>Bring in names, prices, costs, codes, barcodes and the stock you have now. Ascend shows you every row before anything is saved.</p>
          <p>
            A new list from a supplier? Rows with a SKU or barcode you already have update those products, shown side by side first. Empty cells never clear anything, and stock is
            only changed in Inventory.
          </p>
          <p className="text-neutral-700">Customers, invoices and past sales are not imported here.</p>
          {canAsk && (
            <Link href={`/billing/ask/setup_migration?from=${refresh ? "T24" : "T02"}`} className="tap inline-flex min-h-[44px] items-center font-semibold text-teal-700">
              {refresh ? "A big supplier list? Ascend can prepare it for you" : "Records in another system? Ascend can move them for you"}
            </Link>
          )}
        </aside>
      </div>
    </ModulePage>
  );
}
