import Link from "next/link";
import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, primaryAction } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import TaskBoard from "@/components/office/TaskBoard";
import { SubNav } from "@/components/office/SubNav";
import { workViews } from "@/lib/office/views";
import { supabaseServer } from "@/lib/supabase";
import { MODULES, officeTabs } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { loadApprovals, loadMembers, loadTasks, officeContext } from "@/lib/office/load";

export const dynamic = "force-dynamic";

// Office, Work (Office, People & Operations spec v1.0, 6; the Work board of
// Modules M2 before it). Everything open, as a list or by state, and what was
// completed this week. Work handed out by Shop and Services shows here with
// what it came from, beside the work the business writes down itself.
// Writing a task is free wherever Office is (12.1).

export default async function Board({ searchParams }: { searchParams: { new?: string; task?: string } }) {
  await checkPageAccess("/work/board");
  const ctx = await officeContext();
  if (ctx === "not_included") redirect("/grow");
  if (ctx === "signed_out" || ctx === "unreadable") {
    return (
      <ModulePage identity={MODULES.office} title="Work">
        <EmptyState
          title={ctx === "signed_out" ? "Sign in to see the work." : "We could not open the board just now."}
          detail={ctx === "signed_out" ? "We send a code to the WhatsApp number your business is set up with." : "Refresh in a moment. Nothing has moved."}
        />
      </ModulePage>
    );
  }
  if (!ctx.modules.tasks) redirect("/work");

  const [tasks, members, approvals, openProjects] = await Promise.all([
    loadTasks(ctx).catch(() => null),
    loadMembers(ctx.businessId),
    ctx.modules.approvals && ctx.runsThePlace ? loadApprovals(ctx).catch(() => []) : Promise.resolve([]),
    // Open projects a task can join, for whoever may put work in one.
    ctx.modules.projects && ctx.runsThePlace
      ? supabaseServer().from("project").select("id, name, location_id").eq("business_id", ctx.businessId).eq("status", "active").order("created_at", { ascending: false }).limit(50)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string; location_id: string | null }> }),
  ]);
  const waiting = approvals.filter((a) => a.canDecide).length;
  // Someone who does not run the place writes tasks for themselves or for
  // whoever picks them up; the server refuses anything else (OE10).
  const team = members
    .filter((m) => ctx.runsThePlace || m.membershipId === ctx.membershipId)
    .map((m) => ({ membershipId: m.membershipId, name: m.name, places: m.places }));
  // Places this person can put work at: the ones their membership reaches
  // (the top bar already lists only those).
  const places = ctx.places;
  const projects = ((openProjects.data ?? []) as Array<{ id: string; name: string; location_id: string | null }>)
    .filter((p) => !p.location_id || !ctx.scope || ctx.scope.length === 0 || ctx.scope.includes(p.location_id))
    .map((p) => ({ id: p.id, name: p.name }));

  return (
    <ModulePage
      identity={MODULES.office}
      title="Work"
      tabs={officeTabs(ctx.capabilities, "/work/board", { runsThePlace: ctx.runsThePlace, waiting })}
      action={
        ctx.modules.tasks ? (
          <Link href="/work/board?new=task" className={primaryAction}>
            <Icon name="plus" size={16} />
            New task
          </Link>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4">
      <SubNav label="Work views" items={workViews(ctx, "/work/board")} />
      {tasks === null ? (
        <EmptyState title="We could not load the board just now." detail="Refresh in a moment. Nothing has moved." />
      ) : (
        <TaskBoard
          tasks={tasks}
          team={team}
          me={ctx.membershipId}
          runsThePlace={ctx.runsThePlace}
          canAdd={ctx.modules.tasks}
          startAdding={searchParams.new === "task" && ctx.modules.tasks}
          focus={/^[0-9a-f-]{36}$/i.test(searchParams.task ?? "") ? searchParams.task : null}
          places={places}
          defaultPlace={ctx.placeFilter ?? ""}
          projects={projects}
        />
      )}
      </div>
    </ModulePage>
  );
}
