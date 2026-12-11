import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { MODULES, productsTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { loadRecentJobs } from "@/lib/setup/load";

export const dynamic = "force-dynamic";

// Setup history (spec v1.0, section 10): a practical list of the lists and
// imports brought in, to resume, review or check. Not a list of offers,
// and never a reason to buy again: a job waiting is picked up, not redone.

const STATUS: Record<string, [string, string]> = {
  analysed: ["Needs review", "bg-gold-100 text-gold-700"],
  reviewing: ["Needs review", "bg-gold-100 text-gold-700"],
  importing: ["In progress", "bg-info-light text-info-ink"],
  done: ["Completed", "bg-success-tint text-success-ink"],
  undone: ["Undone", "bg-neutral-100 text-neutral-700"],
};

const VIEWS: Array<[string, string, (s: string) => boolean]> = [
  ["all", "Everything", () => true],
  ["open", "Waiting for you", (s) => s === "analysed" || s === "reviewing" || s === "importing"],
  ["done", "Completed", (s) => s === "done"],
];

const btn2 = "tap inline-flex min-h-[44px] items-center justify-center rounded-control border-[1.5px] border-neutral-200 bg-white px-3.5 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand";

export default async function SetupHistoryPage({ searchParams }: { searchParams: { show?: string } }) {
  await checkPageAccess("/products/setup");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.products} title="Setup history">
        <EmptyState title="Sign in to see your setup history." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const jobs = await loadRecentJobs(workspace.businessId, 100).catch(() => null);
  const view = VIEWS.find(([k]) => k === searchParams.show) ?? VIEWS[0];
  const shown = (jobs ?? []).filter((j) => view[2](j.status));
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });

  return (
    <ModulePage identity={MODULES.products} title="Products" tabs={productsTabs("history", true)}>
      {jobs === null ? (
        <EmptyState
          title="We could not load your setup history just now."
          detail="Your products are safe. Try again in a moment."
          action={<Link href="/products/setup/history" className={btn2}>Load my history again</Link>}
        />
      ) : jobs.length === 0 ? (
        <EmptyState
          title="Nothing brought in yet."
          detail="Lists you upload show here, so you can pick one up where you stopped."
          action={<Link href="/products/add" className={btn2}>Add products</Link>}
        />
      ) : (
        <div className="flex max-w-[960px] flex-col gap-3">
          <nav aria-label="Filter setup history" className="flex flex-wrap gap-2">
            {VIEWS.map(([k, label]) => (
              <Link
                key={k}
                href={k === "all" ? "/products/setup/history" : `/products/setup/history?show=${k}`}
                aria-current={view[0] === k ? "page" : undefined}
                className={`tap inline-flex min-h-[40px] items-center rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${view[0] === k ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"}`}
              >
                {label}
              </Link>
            ))}
          </nav>
          <section className="rounded-[16px] border border-line-brand bg-white px-5 py-2">
            {shown.length === 0 ? (
              <p className="py-4 text-[13.5px] text-neutral-700">Nothing here. Everything you brought in is under Everything.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-neutral-100">
                {shown.map((j) => {
                  const [label, tone] = STATUS[j.status] ?? [j.status, "bg-neutral-100 text-neutral-700"];
                  const waiting = j.status === "analysed" || j.status === "reviewing" || j.status === "importing";
                  return (
                    <li key={`${j.kind}-${j.id}`} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-3">
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <strong className="truncate text-[14px] text-ink">{j.name}</strong>
                        <span className="text-[12.5px] text-neutral-600">
                          {day(j.at)} · {j.detail}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-bold ${tone}`}>{label}</span>
                        {j.href && (
                          <Link href={j.href} className={btn2}>
                            {j.kind === "import" ? "See imports" : waiting ? "Pick up where I stopped" : "See the report"}
                          </Link>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}
    </ModulePage>
  );
}
