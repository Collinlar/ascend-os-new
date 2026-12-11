import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, secondaryAction } from "@/components/shell/Page";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { supabaseServer } from "@/lib/supabase";
import { GAPS, loadReadiness, type Gap, type ReadyScope } from "@/lib/catalogue/readiness";
import { smartSetupLeft } from "@/lib/billing/packs";
import ShopReadiness from "@/components/catalogue/ShopReadiness";

export const dynamic = "force-dynamic";

// Get products ready for your Shop (spec v1.0, 9.3 and 11): what each
// product is missing that a customer looks for, fixed by hand or with
// Ascend drafting the words for the merchant to check.

const UUID = /^[0-9a-f-]{36}$/i;

export default async function ReadyPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  await checkPageAccess("/products/ready");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.products} title="Ready for your Shop">
        <EmptyState title="Sign in to get your products ready." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const sellsOnline = workspace.capabilities.has("shop.storefront");
  const ids = (searchParams.ids ?? "").split(",").filter((x) => UUID.test(x)).slice(0, 50);
  // Products chosen in the list are shown whether or not they are on the Shop.
  const scope: ReadyScope = ids.length || searchParams.scope === "all" || !sellsOnline ? "all" : "shop";
  const gap = ids.length ? "" : (GAPS as string[]).includes(searchParams.gap ?? "") ? (searchParams.gap as Gap) : "";
  const page = ids.length ? 1 : Math.max(1, Math.min(200, Math.floor(Number(searchParams.page) || 1)));
  const db = supabaseServer();
  const aiReady = !!process.env.GROQ_API_KEY;
  const [data, left] = await Promise.all([
    loadReadiness(db, workspace.businessId, { scope, gap, page, ids }).catch(() => null),
    aiReady ? smartSetupLeft(workspace.businessId).catch(() => null) : Promise.resolve(null),
  ]);

  return (
    <ModulePage identity={MODULES.products} title={sellsOnline ? "Ready for your Shop" : "Product details"}>
      <Link href="/products" className="tap mb-3 inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
        Back to all products
      </Link>
      {data === null ? (
        <EmptyState
          title="We could not check your products just now."
          detail="Your products are safe. Try again in a moment."
          action={<Link href="/products/ready" className={secondaryAction}>Check my products again</Link>}
        />
      ) : (
        <ShopReadiness
          key={`${scope}|${gap}|${page}|${ids.join(",")}`}
          businessId={workspace.businessId}
          data={data}
          gap={gap}
          page={page}
          ids={ids}
          sellsOnline={sellsOnline}
          aiReady={aiReady}
          covered={left}
        />
      )}
    </ModulePage>
  );
}
