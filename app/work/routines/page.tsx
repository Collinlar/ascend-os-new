import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { SubNav } from "@/components/office/SubNav";
import Routines from "@/components/office/Routines";
import { MODULES, officeTabs } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { supabaseServer } from "@/lib/supabase";
import { loadMembers, loadRoutines, officeContext } from "@/lib/office/load";

export const dynamic = "force-dynamic";

// Work, Routines (Office, People & Operations spec v1.0, 7; O7).
//
// A checklist the business writes once, like Daily opening or Closing up,
// and starts each day. Starting it turns each step into a task for the
// routine's person, due at the end of the day; ticking a step completes
// that task. Free wherever Office is. Nothing starts on its own: a daily
// run on a timer belongs to Automation, and is said so on the page.

export default async function RoutinesPage() {
  await checkPageAccess("/work/routines");
  const ctx = await officeContext();
  if (ctx === "not_included") redirect("/grow");
  if (ctx === "signed_out" || ctx === "unreadable") {
    return (
      <ModulePage identity={MODULES.office} title="Work">
        <EmptyState title={ctx === "signed_out" ? "Sign in to see your routines." : "We could not open routines just now."} detail="Refresh in a moment. Nothing has changed." />
      </ModulePage>
    );
  }
  if (!ctx.modules.tasks) redirect("/work");

  const db = supabaseServer();
  const [routines, members, { data: places }] = await Promise.all([
    loadRoutines(ctx).catch(() => null),
    ctx.runsThePlace ? loadMembers(ctx.businessId) : Promise.resolve([]),
    ctx.runsThePlace
      ? db.from("location").select("id, name").eq("business_id", ctx.businessId).eq("active", true).order("created_at")
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
  ]);

  return (
    <ModulePage identity={MODULES.office} title="Work" tabs={officeTabs(ctx.capabilities, "/work/board", { runsThePlace: ctx.runsThePlace })}>
      <div className="flex flex-col gap-4">
        <SubNav
          label="Work views"
          items={[
            { label: "Tasks", href: "/work/board", current: false },
            { label: "Routines", href: "/work/routines", current: true },
          ]}
        />
        {routines === null ? (
          <EmptyState title="We could not load your routines just now." detail="Refresh in a moment. Nothing has changed." />
        ) : (
          <Routines
            routines={routines}
            canSetUp={ctx.runsThePlace}
            me={ctx.membershipId}
            team={members.map((m) => ({ membershipId: m.membershipId, name: m.name }))}
            places={(places ?? []).map((p) => ({ id: p.id as string, name: p.name as string }))}
          />
        )}
      </div>
    </ModulePage>
  );
}
