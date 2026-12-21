import { startsWords } from "@/lib/billing/held";
import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, primaryAction, secondaryAction } from "@/components/shell/Page";
import { Pill } from "@/components/billing/Parts";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { ascendWhatsApp, ghs, loadBilling } from "@/lib/billing/load";
import { loadAccess } from "@/lib/reports/advanced";
import { supabaseServer } from "@/lib/supabase";
import { loadPackages } from "@/lib/billing/package";

export const dynamic = "force-dynamic";

// Explore services (Commercial Simplification PRD, section 5.4): the one
// place a business owner looks at what else Ascend can do, on purpose.
// Three propositions at most, no catalogue grid and no suggested feed.
// Prices come from the price book; a proposition with nothing released is
// left out; one the business already has says so and opens it. It is not a
// Billing tab and has no sidebar entry: My Services, Help and the products
// link here.

interface Proposition {
  key: "growth" | "intelligence" | "automation";
  eyebrow: string;
  headline: string;
  line: string;
  price: string;
  /** Already covered by something the business has. */
  included: boolean;
  /** Covered by a business solution (Package Builder, Phase 3). */
  inPackage?: boolean;
  /** A free step comes first, and nothing is sold until it is done. */
  prerequisite?: string;
  action: { label: string; href: string };
}

export default async function ExplorePage() {
  await checkPageAccess("/explore");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.billing} title="Explore services">
        <EmptyState title="Sign in to see this." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const [d, access, intel, auto, autoHeld, pkgs] = await Promise.all([
    loadBilling(workspace.businessId),
    loadAccess(workspace.businessId),
    supabaseServer().from("price_book_entry").select("amount, duration_days, offer_mode").eq("sku", "intelligence_30d").eq("country_code", "GH").eq("active", true).maybeSingle(),
    supabaseServer().from("price_book_entry").select("amount, duration_days, offer_mode").eq("sku", "automation_30d").eq("country_code", "GH").eq("active", true).maybeSingle(),
    supabaseServer()
      .from("entitlement")
      .select("id", { count: "exact", head: true })
      .eq("business_id", workspace.businessId)
      .eq("product_set_key", "automation")
      .in("status", ["active", "grace"])
      .gt("expires_at", new Date().toISOString()),
    loadPackages(workspace.businessId).catch(() => []),
  ]);
  const pkgSets = new Set(pkgs.flatMap((p) => p.setsOn));

  const items: Proposition[] = [];

  // Growth: a campaign for new customers on Discover, or bringing back
  // customers who agreed to hear from you. Grow my business (/growth) asks
  // who to reach and shows the free steps first when nobody can be reached.
  items.push({
    key: "growth",
    eyebrow: "Ascend Growth",
    headline: "Get more customers.",
    line: "Reach new customers and bring existing ones back.",
    price: "Choose your campaign budget.",
    included: false,
    action: { label: "Grow my business", href: "/growth" },
  });

  // Intelligence: the 30-day pass once it is on sale; until then the
  // advanced reports that are sold today, from their own price.
  const pass = intel.data && intel.data.offer_mode === "buy" ? intel.data : null;
  if (pass || access.prices.single !== null || access.pass) {
    items.push({
      key: "intelligence",
      eyebrow: "Ascend Intelligence",
      headline: "Know your business better.",
      line: "Understand what is working, what needs attention and what to do next.",
      price: access.passWaiting
        ? `In your ${access.passWaiting.packageName} package. ${startsWords(access.passWaiting)}`
        : pass
          ? `${ghs(Number(pass.amount))} for ${pass.duration_days ?? 30} days`
        : access.prices.single !== null
          ? `Reports from ${ghs(access.prices.single)} each`
          : "",
      included: !!access.pass?.covers.all,
      inPackage: !!access.pass?.covers.all && pkgSets.has("intelligence"),
      action: access.pass?.covers.all
        ? { label: "Use now", href: "/reports" }
        : access.passWaiting
          ? { label: "In your package", href: `/billing/package/${access.passWaiting.packageOrderId}` }
          : { label: "Explore Intelligence", href: pass ? "/billing/get/intelligence_30d?from=explore" : "/reports" },
    });
  }

  // Automation: free reminders for everyone; the pass (0184) for the
  // workflows that take a slot, priced from the price book once it is sold.
  const autoPass = auto.data && auto.data.offer_mode === "buy" ? auto.data : null;
  const autoHolds = (autoHeld.count ?? 0) > 0;
  items.push({
    key: "automation",
    eyebrow: "Ascend Automation",
    headline: "Make work easier.",
    line: "Let Ascend take care of the routine, while you stay in control.",
    price: autoPass ? `${ghs(Number(autoPass.amount))} for ${autoPass.duration_days ?? 30} days. Reminders stay free.` : "Invoice and booking reminders are free.",
    included: autoHolds,
    inPackage: autoHolds && pkgSets.has("automation"),
    action: { label: autoHolds ? "Use now" : "Explore Automation", href: "/automation" },
  });

  const talk = ascendWhatsApp(d.manager, `Hello, this is ${d.businessName}. I would like help getting set up on Ascend.`);

  return (
    <ModulePage identity={MODULES.billing} title="Explore services">
      <div className="flex max-w-[860px] flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <h2 className="font-heading text-[26px] font-extrabold leading-[1.15] text-ink-heading sm:text-[32px]">What would you like to do better?</h2>
          <p className="text-[14.5px] text-neutral-600">Your everyday business tools are free. Choose extra help whenever you need it.</p>
        </div>

        <ul className="flex flex-col overflow-hidden rounded-[20px] border border-line-brand bg-white">
          {items.map((p) => (
            <li key={p.key} className="flex flex-col gap-4 border-t border-neutral-100 px-[18px] py-5 first:border-t-0 sm:px-6 md:flex-row md:items-center md:gap-8">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">{p.eyebrow}</span>
                <h3 className="font-heading text-[21px] font-bold leading-tight text-ink-heading">{p.headline}</h3>
                <p className="text-[14px] leading-relaxed text-neutral-600">{p.line}</p>
                {p.prerequisite && <p className="mt-1 text-[13px] text-neutral-600">{p.prerequisite}</p>}
              </div>
              <div className="flex flex-none flex-col gap-2 md:w-[230px] md:items-end">
                {p.included ? (
                  <span className="self-start md:self-end">
                    <Pill tone="ok">{p.inPackage ? "Included in your package" : "Included in your purchase"}</Pill>
                  </span>
                ) : (
                  p.price && !p.prerequisite && <span className="text-[13.5px] font-semibold text-ink md:text-right">{p.price}</span>
                )}
                <Link href={p.action.href} className={`${p.included || p.prerequisite ? secondaryAction : primaryAction} self-start md:self-end`}>
                  {p.action.label}
                </Link>
              </div>
            </li>
          ))}
        </ul>

        <div className="flex flex-col gap-2 text-[13.5px] text-neutral-600 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6">
          <span>
            Need help getting set up or equipping your business?{" "}
            {talk ? (
              <a href={talk} target="_blank" rel="noopener noreferrer" className="font-bold text-teal-700 underline-offset-2 hover:underline">
                Talk to Ascend
              </a>
            ) : (
              <Link href="/billing/add?job=setup" className="font-bold text-teal-700 underline-offset-2 hover:underline">
                Talk to Ascend
              </Link>
            )}
          </span>
          <Link href="/billing/add" className="tap inline-flex min-h-[44px] items-center font-semibold text-teal-700 underline-offset-2 hover:underline">
            Looking for something specific? Find a service
          </Link>
        </div>
      </div>
    </ModulePage>
  );
}
