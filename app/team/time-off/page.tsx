import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { SubNav } from "@/components/office/SubNav";
import TimeOff from "@/components/office/TimeOff";
import { MODULES, officeTabs } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { teamViews } from "@/lib/office/views";
import { loadTimeOff, officeContext } from "@/lib/office/load";

export const dynamic = "force-dynamic";

// Team, Time off (Office, People & Operations spec v1.0, 8.3).
//
// Asking, deciding and seeing who is away, in one place. The decision is
// the same approval Approvals shows (0061), so the two can never disagree.
// The reason somebody gives is seen by them and whoever decides it, never
// by the rest of the team (approved leave is not a public disclosure).

export default async function TimeOffPage() {
  await checkPageAccess("/team/time-off");
  const ctx = await officeContext();
  if (ctx === "not_included") redirect("/grow");
  if (ctx === "signed_out" || ctx === "unreadable") {
    return (
      <ModulePage identity={MODULES.office} title="Team">
        <EmptyState title={ctx === "signed_out" ? "Sign in to see time off." : "We could not open time off just now."} detail="Refresh in a moment. Nothing has changed." />
      </ModulePage>
    );
  }
  if (!ctx.modules.leave) redirect(ctx.modules.schedule ? "/team/schedule" : "/work");

  const rows = await loadTimeOff(ctx).catch(() => null);
  const deciders = ctx.permissions.has("approvals.decide");

  return (
    <ModulePage identity={MODULES.office} title="Team" tabs={officeTabs(ctx.capabilities, "/team", { runsThePlace: ctx.runsThePlace })}>
      <div className="flex flex-col gap-4">
        <SubNav label="Team views" items={teamViews(ctx, "/team/time-off")} />
        {rows === null ? (
          <EmptyState title="We could not load time off just now." detail="Refresh in a moment. Nothing has changed." />
        ) : (
          <TimeOff rows={rows} me={ctx.membershipId} manager={ctx.runsThePlace} canDecide={ctx.runsThePlace && deciders} />
        )}
      </div>
    </ModulePage>
  );
}
