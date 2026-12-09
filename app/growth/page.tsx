import Link from "next/link";
import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, primaryAction, secondaryAction } from "@/components/shell/Page";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { growthRoutes, WHY, type Why } from "@/lib/growth/routes";

export const dynamic = "force-dynamic";

// Grow my business (Commercial Simplification PRD 4.1, E4). One question
// first. Both routes when both can be delivered; straight to the only one
// that can, saying why; and the free steps when neither can yet.

export default async function GrowthPage() {
  await checkPageAccess("/growth");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.growth}>
        <EmptyState title="Sign in to see this." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const authority = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  const routes = await growthRoutes(workspace.businessId, workspace.capabilities, authority?.permissions ?? new Set<string>());
  const open = routes.filter((r) => r.eligible);
  if (open.length === 1 && routes.length > 1) {
    const other = routes.find((r) => !r.eligible);
    const href = open[0].action.href;
    redirect(`${href}${href.includes("?") ? "&" : "?"}from=growth${other?.why ? `&why=${other.why}` : ""}`);
  }

  return (
    <ModulePage identity={MODULES.growth}>
      <div className="flex max-w-[860px] flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <h2 className="font-heading text-[26px] font-extrabold leading-[1.15] text-ink-heading sm:text-[32px]">Who do you want to reach?</h2>
          <p className="text-[14.5px] text-neutral-600">
            {open.length === 0
              ? "There is nobody Ascend can reach for you yet. These free steps change that."
              : "You choose the budget, see one total before you pay, and approve what goes out."}
          </p>
        </div>

        <ul className="flex flex-col overflow-hidden rounded-[20px] border border-line-brand bg-white">
          {routes.map((r) => (
            <li key={r.key} className="flex flex-col gap-4 border-t border-neutral-100 px-[18px] py-5 first:border-t-0 sm:px-6 md:flex-row md:items-center md:gap-8">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <h3 className="font-heading text-[21px] font-bold leading-tight text-ink-heading">{r.title}</h3>
                <p className="text-[14px] leading-relaxed text-neutral-600">{r.eligible ? r.line : r.why ? whyLine(r.why) : r.line}</p>
              </div>
              <div className="flex flex-none md:w-[230px] md:justify-end">
                {r.eligible ? (
                  <Link href={r.action.href} className={`${primaryAction} self-start`}>
                    {r.action.label}
                  </Link>
                ) : (
                  r.prerequisite && (
                    <Link href={r.prerequisite.href} className={`${secondaryAction} self-start`}>
                      {r.prerequisite.label}
                    </Link>
                  )
                )}
              </div>
            </li>
          ))}
        </ul>

        <Link href="/explore" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-semibold text-teal-700 underline-offset-2 hover:underline">
          Back to Explore services
        </Link>
      </div>
    </ModulePage>
  );
}

const whyLine = (w: Why) => WHY[w];
