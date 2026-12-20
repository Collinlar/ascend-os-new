import { redirect } from "next/navigation";
import LabelSheet from "@/components/catalogue/LabelSheet";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// Barcode labels to print (0224). The products are named in ?ids=, up to
// 200, and must be this business's and have a barcode. A page of its own,
// without the app's menus, so only the labels print.

const UUID = /^[0-9a-f-]{36}$/i;

export default async function LabelsPage({ searchParams }: { searchParams: { ids?: string } }) {
  await checkPageAccess("/products/barcodes/labels");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/products");
  const ids = (searchParams.ids ?? "").split(",").filter((x) => UUID.test(x)).slice(0, 200);
  if (ids.length === 0) redirect("/products/barcodes");
  const { data } = await supabaseServer()
    .from("catalogue_item")
    .select("id, name, base_price, barcode")
    .eq("business_id", workspace.businessId)
    .in("id", ids)
    .not("barcode", "is", null);
  const order = new Map(ids.map((id, i) => [id, i]));
  const items = (data ?? [])
    .map((r) => ({ id: r.id as string, name: r.name as string, price: Number(r.base_price ?? 0), barcode: r.barcode as string }))
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  if (items.length === 0) redirect("/products/barcodes");
  return (
    <main className="min-h-screen bg-canvas px-4 py-4 print:bg-white print:p-0">
      <LabelSheet items={items} />
    </main>
  );
}
