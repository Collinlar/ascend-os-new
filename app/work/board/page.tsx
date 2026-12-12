import Link from "next/link";
import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, primaryAction } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import TaskBoard from "@/components/office/TaskBoard";
import { SubNav } from "@/components/office/SubNav";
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

  const [tasks, members, approvals] = await Promise.all([
    loadTasks(ctx).catch(() => null),
    loadMembers(ctx.businessId),
    ctx.modules.approvals && ctx.runsThePlace ? loadApprovals(ctx).catch(() => []) : Promise.resolve([]),
  ]);
  const waiting = approvals.filter((a) => a.canDecide).length;
  // Someone who does not run the place writes tasks for themselves or for
  // whoever picks them up; the server refuses anything else (OE10).
  const team = members
    .filter((m) => ctx.runsThePlace || m.membershipId === ctx.membershipId)
    .map((m) => ({ membershipId: m.membershipId, name: m.name }));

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
      <SubNav
        label="Work views"
        items={[
          { label: "Tasks", href: "/work/board", current: true },
          { label: "Routines", href: "/work/routines", current: false },
        ]}
      />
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
        />
      )}
      </div>
    </ModulePage>
  );
}
