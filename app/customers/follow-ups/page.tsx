import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, primaryAction } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { FollowUpList, NewFollowUp, SuggestedFollowUps } from "@/components/customers/FollowUps";
import { MODULES, customersTabs } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { customersContext } from "@/lib/customers/context";
import { loadFollowups, loadTeam, type FollowUp } from "@/lib/customers/followups";
import { loadSuggestions } from "@/lib/customers/suggestions";

export const dynamic = "force-dynamic";

// Follow-ups (Customers spec v1.0, 8): an action inbox, not another customer
// database. Today, Upcoming, Overdue, No date and Completed are views over
// the same tasks Office shows. Staff see their own and anyone's; an owner or
// a manager can switch to the whole team.

type View = "today" | "upcoming" | "overdue" | "unscheduled" | "completed";
const VIEWS: Array<{ key: View; label: string }> = [
  { key: "today", label: "Today" },
  { key: "upcoming", label: "Upcoming" },
  { key: "overdue", label: "Overdue" },
  { key: "unscheduled", label: "No date" },
  { key: "completed", label: "Completed" },
];
const ACCRA = "Africa/Accra";
const accraDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: ACCRA });

function viewOf(f: FollowUp): View {
  if (f.status === "done") return "completed";
  if (!f.dueAt) return "unscheduled";
  if (new Date(f.dueAt).getTime() < Date.now()) return "overdue";
  return accraDay(new Date(f.dueAt)) === accraDay(new Date()) ? "today" : "upcoming";
}

export default async function FollowUps({ searchParams }: { searchParams: { view?: string; who?: string; new?: string } }) {
  await checkPageAccess("/customers");
  const ctx = await customersContext().catch(() => null);
  if (!ctx) {
    return (
      <ModulePage identity={MODULES.customers}>
        <EmptyState title="Sign in to see your follow-ups." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const team = ctx.runsThePlace && searchParams.who === "team";
  // Suggestions name invoice balances, so they are for owners and managers,
  // who already see them in Documents and Money.
  const [load, members, suggested] = await Promise.all([
    loadFollowups(ctx.businessId, { onlyFor: team ? null : ctx.membershipId }).catch(() => null),
    ctx.runsThePlace ? loadTeam(ctx.businessId).catch(() => []) : Promise.resolve([]),
    ctx.runsThePlace ? loadSuggestions(ctx.businessId).catch(() => []) : Promise.resolve([]),
  ]);
  const items = load?.items ?? [];
  const counts = Object.fromEntries(VIEWS.map((v) => [v.key, items.filter((f) => viewOf(f) === v.key).length])) as Record<View, number>;
  const requested = VIEWS.find((v) => v.key === searchParams.view)?.key;
  const view: View = requested ?? (counts.overdue > 0 ? "overdue" : counts.today > 0 ? "today" : "upcoming");
  const shown = items.filter((f) => viewOf(f) === view);
  const href = (over: { view?: View; who?: string }) => {
    const p = new URLSearchParams();
    p.set("view", over.view ?? view);
    const w = over.who ?? (team ? "team" : "");
    if (w) p.set("who", w);
    return `/customers/follow-ups?${p.toString()}`;
  };

  return (
    <ModulePage
      identity={MODULES.customers}
      title="Follow-ups"
      tabs={customersTabs("/customers/follow-ups", counts.overdue)}
      action={
        load?.available ? (
          <Link href={`${href({})}&new=1`} className={primaryAction}>
            <Icon name="plus" size={16} />
            New follow-up
          </Link>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-sans text-[18px] font-semibold text-ink-heading">Never lose track of a customer conversation.</h2>
          <p className="text-[13.5px] text-neutral-600">The same follow-ups appear on Office&apos;s Work board. Finishing one in either place finishes it in both.</p>
        </div>

        {load === null ? (
          <EmptyState title="We could not open your follow-ups just now." detail="Nothing was lost. Refresh the page in a moment." />
        ) : !load.available ? (
          <EmptyState title="Follow-ups arrive with this week's update to Ascend." detail="Until then, keep using Office's Work board for customer tasks." />
        ) : (
          <>
            {searchParams.new === "1" && <NewFollowUp team={members} me={ctx.membershipId} runsThePlace={ctx.runsThePlace} startOpen />}
            <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
              <nav aria-label="Follow-up views" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
                {VIEWS.map((v) => (
                  <Link
                    key={v.key}
                    href={href({ view: v.key })}
                    aria-current={view === v.key ? "page" : undefined}
                    className={`tap flex min-h-[40px] flex-none items-center whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
                      view === v.key ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
                    }`}
                  >
                    {v.label}
                    {counts[v.key] > 0 && v.key !== "completed" ? ` (${counts[v.key]})` : ""}
                  </Link>
                ))}
              </nav>
              {ctx.runsThePlace && (
                <nav aria-label="Whose follow-ups" className="flex gap-1 self-start rounded-full bg-neutral-100 p-1">
                  {[
                    { k: "", label: "Mine" },
                    { k: "team", label: "Everyone's" },
                  ].map((o) => (
                    <Link
                      key={o.k}
                      href={href({ who: o.k })}
                      aria-current={(team ? "team" : "") === o.k ? "page" : undefined}
                      className={`tap flex min-h-[40px] items-center rounded-full px-4 text-[13px] font-semibold ${(team ? "team" : "") === o.k ? "bg-white text-ink shadow-sm" : "text-neutral-600 hover:text-ink"}`}
                    >
                      {o.label}
                    </Link>
                  ))}
                </nav>
              )}
            </div>
            {!team && <p className="-mt-2 text-xs text-neutral-600">Yours, and any left for anyone on the team.</p>}
            <FollowUpList
              items={shown}
              me={ctx.membershipId}
              runsThePlace={ctx.runsThePlace}
              emptyText={
                items.length === 0
                  ? "You're up to date. Add a follow-up whenever a customer needs your attention."
                  : view === "overdue"
                    ? "Nothing overdue."
                    : view === "today"
                      ? "Nothing due today."
                      : view === "completed"
                        ? "Nothing finished in the last 30 days."
                        : "Nothing here."
              }
            />
            {view !== "completed" && <SuggestedFollowUps items={suggested} />}
          </>
        )}
      </div>
    </ModulePage>
  );
}
