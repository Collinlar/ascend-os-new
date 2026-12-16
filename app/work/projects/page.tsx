import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { SubNav } from "@/components/office/SubNav";
import Projects from "@/components/office/Projects";
import { MODULES, officeTabs } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { workViews } from "@/lib/office/views";
import { loadMembers, loadProjects, officeContext } from "@/lib/office/load";

export const dynamic = "force-dynamic";

// Work, Projects (Office, People & Operations spec v1.0, 6.3).
//
// A project is related work toward one outcome: a new branch, a client job,
// a season's campaign. It is not a second task engine: its tasks are the
// same tasks the board shows, and a project is complete only when they and
// its milestones are (OE17). Part of the Office set; basic tasks stay free
// (Collins, 12 Dec 2026).

export default async function ProjectsPage({ searchParams }: { searchParams: { project?: string; new?: string } }) {
  await checkPageAccess("/work/projects");
  const ctx = await officeContext();
  if (ctx === "not_included") redirect("/grow");
  if (ctx === "signed_out" || ctx === "unreadable") {
    return (
      <ModulePage identity={MODULES.office} title="Work">
        <EmptyState title={ctx === "signed_out" ? "Sign in to see your projects." : "We could not open projects just now."} detail="Refresh in a moment. Nothing has changed." />
      </ModulePage>
    );
  }
  if (!ctx.modules.projects) redirect("/work/board");

  const [projects, members] = await Promise.all([loadProjects(ctx).catch(() => null), loadMembers(ctx.businessId)]);
  const focus = /^[0-9a-f-]{36}$/i.test(searchParams.project ?? "") ? searchParams.project! : null;

  return (
    <ModulePage identity={MODULES.office} title="Work" tabs={officeTabs(ctx.capabilities, "/work/board", { runsThePlace: ctx.runsThePlace })}>
      <div className="flex flex-col gap-4">
        <SubNav label="Work views" items={workViews(ctx, "/work/projects")} />
        {projects === null ? (
          <EmptyState title="We could not load your projects just now." detail="Refresh in a moment. Nothing has changed." />
        ) : (
          <Projects
            projects={projects}
            me={ctx.membershipId}
            runsThePlace={ctx.runsThePlace}
            team={members.map((m) => ({ membershipId: m.membershipId, name: m.name, places: m.places }))}
            places={ctx.places}
            defaultPlace={ctx.placeFilter ?? ""}
            focus={focus}
            startAdding={searchParams.new === "project" && ctx.runsThePlace}
          />
        )}
      </div>
    </ModulePage>
  );
}
