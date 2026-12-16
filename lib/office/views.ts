import type { OfficeContext } from "@/lib/office/load";

// The views inside Work and inside Team (Office spec v1.0, 4.1), listed once
// so every page shows the same ones. A view appears only where the business
// has it and the person may use it: no placeholders for what is not there.

type View = { label: string; href: string; current: boolean };

export function workViews(ctx: Pick<OfficeContext, "modules">, current: "/work/board" | "/work/projects" | "/work/routines"): View[] {
  const views = [
    { label: "Tasks", href: "/work/board", shown: true },
    { label: "Projects", href: "/work/projects", shown: ctx.modules.projects },
    { label: "Routines", href: "/work/routines", shown: true },
  ];
  return views.filter((v) => v.shown).map(({ label, href }) => ({ label, href, current: href === current }));
}

export function teamViews(
  ctx: Pick<OfficeContext, "modules" | "runsThePlace">,
  current: "/team" | "/team/attendance" | "/team/schedule" | "/team/time-off"
): View[] {
  const views = [
    { label: "Members", href: "/team", shown: ctx.runsThePlace },
    { label: "Attendance", href: "/team/attendance", shown: ctx.runsThePlace && ctx.modules.attendance },
    { label: "Schedule", href: "/team/schedule", shown: ctx.modules.schedule },
    { label: "Time off", href: "/team/time-off", shown: ctx.modules.leave },
  ];
  return views.filter((v) => v.shown).map(({ label, href }) => ({ label, href, current: href === current }));
}
