import Link from "next/link";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { smartSetupLeft } from "@/lib/billing/packs";
import { unitsHeld } from "@/lib/billing/held";
import { resolveAuthority } from "@/lib/authority/context";
import { ModulePage } from "@/components/shell/Module";
import { Icon, type IconName } from "@/components/shell/icons";
import { AddOneProduct } from "@/components/catalogue/AddOneProduct";
import { MODULES } from "@/lib/nav/modules";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// Add products (Products, Catalogue & Setup spec v1.0, section 6). The
// merchant picks what they have, not the technology Ascend uses: type it
// in, bring a list, or bring photos. Spreadsheet import and Bulk Setup are
// one choice now; the file is assessed first and the route follows from
// it (/products/add/list). Nothing is preselected, nothing paid starts
// here, and professional help is a quiet line under the three.

const back = "tap mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-[13.5px] font-semibold text-teal-700 hover:text-teal-800";

export default async function AddProductsPage({ searchParams }: { searchParams?: { way?: string } }) {
  // Phase 1 authority check: records what it decides here, and acts on it
  // only once this page's group is enforced (lib/authority/enforce.ts).
  await checkPageAccess("/products/add");

  const workspace = await currentWorkspace().catch(() => null);

  // Without a business there is nothing to add products to. Saying so beats
  // rendering a form whose every save fails.
  if (!workspace) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white px-5">
        <div className="max-w-sm text-center">
          <h1 className="text-xl font-semibold text-ink">
            Verify your WhatsApp number to add what you sell.
          </h1>
          <Link
            href="/onboarding"
            className="tap mt-5 inline-flex min-h-[44px] items-center rounded-control bg-teal-700 px-5 py-3 font-medium text-white"
          >
            Verify my number
          </Link>
        </div>
      </main>
    );
  }

  // Add a product: one at a time, by hand, free. Straight into the form,
  // never through a price.
  if (searchParams?.way === "hand") {
    const { data } = await supabaseServer().from("catalogue_item").select("category").eq("business_id", workspace.businessId).not("category", "is", null).limit(2000);
    const handCtx = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
    const categories = Array.from(new Set(((data ?? []) as Array<{ category: string | null }>).map((r) => (r.category ?? "").trim()).filter(Boolean))).sort().slice(0, 100);
    return (
      <ModulePage identity={MODULES.products} title="Add a product">
        <Link href="/products/add" className={back}>
          <Icon name="back" size={16} />
          Add products
        </Link>
        <AddOneProduct
          businessId={workspace.businessId}
          categories={categories}
          places={workspace.places.map((p) => ({ id: p.id, name: p.name }))}
          canStock={!!handCtx?.active && handCtx.permissions.has("inventory.manage")}
        />
      </ModulePage>
    );
  }

  // Photos need the AI model; without it the choice is left out rather
  // than offered and failing (spec 6).
  const aiReady = !!process.env.GROQ_API_KEY;
  const [photosLeft, ctx, bulkHeld] = await Promise.all([
    aiReady ? smartSetupLeft(workspace.businessId).catch(() => null) : Promise.resolve(null),
    resolveAuthority(workspace.personId, workspace.businessId).catch(() => null),
    unitsHeld(workspace.businessId, ["bulk_setup"]).catch(() => null),
  ]);
  const bulkLeft = bulkHeld?.bulk_setup.left ?? 0;
  // Asking Ascend for help is for whoever buys for the business.
  const canAsk = !!ctx?.active && ctx.permissions.has("business.settings");

  const choices: Array<{ title: string; detail: string; status: string; href: string; icon: IconName }> = [
    { title: "Add a product", detail: "Enter your product information yourself.", status: "Free", href: "/products/add?way=hand", icon: "plus" },
    { title: "Upload a product list", detail: "Bring your Excel file, CSV or existing POS catalogue.", status: bulkLeft > 0 ? `${bulkLeft.toLocaleString("en-GB")} products to set up, paid for` : "Free file assessment", href: "/products/add/list", icon: "file" },
    ...(aiReady
      ? [
          {
            title: "Add from photos",
            detail: "Let Ascend prepare product information from your photos.",
            status: photosLeft && photosLeft > 0 ? `${photosLeft.toLocaleString("en-GB")} ${photosLeft === 1 ? "product" : "products"} from photos left` : "You review every product",
            href: "/products/add/photos",
            icon: "camera" as IconName,
          },
          {
            title: "Photos for products you have",
            detail: "Bring a folder of photos. Ascend finds which product each one is, and you check every pair.",
            status: "Only approved photos use one",
            href: "/products/photos",
            icon: "camera" as IconName,
          },
        ]
      : []),
  ];

  return (
    <ModulePage identity={MODULES.products} title="Add products">
      <Link href="/products" className={back}>
        <Icon name="back" size={16} />
        Products
      </Link>
      <div className="flex max-w-[720px] flex-col gap-5">
        <p className="font-heading text-[18px] font-bold leading-snug text-ink-heading md:text-[22px] md:leading-tight">
          Choose the easiest way to bring your products into Ascend.
        </p>

        <ul className="flex flex-col gap-2.5">
          {choices.map((c) => (
            <li key={c.title}>
              <Link
                href={c.href}
                className="tap group flex min-h-[76px] items-center gap-4 rounded-[16px] border-[1.5px] border-neutral-200 bg-white px-4 py-3.5 hover:border-teal-brand sm:px-5"
              >
                <span className="flex h-11 w-11 flex-none items-center justify-center rounded-[12px] bg-teal-50 text-teal-700">
                  <Icon name={c.icon} size={20} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <strong className="font-heading text-[16px] font-bold text-ink-heading">{c.title}</strong>
                  <span className="text-[13.5px] leading-snug text-neutral-700">{c.detail}</span>
                  <span className="text-[12.5px] font-semibold text-teal-800 sm:hidden">{c.status}</span>
                </span>
                <span className="hidden flex-none text-right text-[13px] font-semibold text-teal-800 sm:block">{c.status}</span>
                <span aria-hidden className="flex-none text-neutral-500 group-hover:text-teal-700">
                  <Icon name="chev" size={18} />
                </span>
              </Link>
            </li>
          ))}
        </ul>

        {canAsk && (
          <p className="flex flex-col gap-1 border-t border-neutral-200 pt-4 text-[13.5px] text-neutral-700 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2">
            <strong className="text-ink">Want us to handle everything?</strong>
            <span>Get professional setup and migration assistance.</span>
            <Link href="/products/add/help?from=T02" className="tap inline-flex min-h-[44px] items-center font-bold text-teal-700 hover:text-teal-800">
              Get help
            </Link>
          </p>
        )}
      </div>
    </ModulePage>
  );
}
