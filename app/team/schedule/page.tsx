import Link from "next/link";
import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { SubNav } from "@/components/office/SubNav";
import ScheduleWeek from "@/components/office/ScheduleWeek";
import { MODULES, officeTabs } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { teamViews } from "@/lib/office/views";
import { loadMembers, loadWeek, officeContext } from "@/lib/office/load";

export const dynamic = "force-dynamic";

// Team, Schedule (Office, People & Operations spec v1.0, 8.3).
//
// Who is meant to work when, and where, one week at a time. An owner or a
// manager drafts shifts and publishes the week; each person sees their own
// once it is published, and says they have seen it. A change after
// publishing asks them to look again. Planning is not attendance: a shift
// says when someone should be in, the check-in says when they were.

const ACCRA = "Africa/Accra";
const accraDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: ACCRA });

/** The Monday on or before an Accra date (Accra is UTC all year). */
function mondayOf(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  return accraDay(new Date(d.getTime() - back * 864e5));
}

export default async function SchedulePage({ searchParams }: { searchParams: { week?: string } }) {
  await checkPageAccess("/team/schedule");
  const ctx = await officeContext();
  if (ctx === "not_included") redirect("/grow");
  if (ctx === "signed_out" || ctx === "unreadable") {
    return (
      <ModulePage identity={MODULES.office} title="Team">
        <EmptyState title={ctx === "signed_out" ? "Sign in to see the schedule." : "We could not open the schedule just now."} detail="Refresh in a moment. Nothing has changed." />
      </ModulePage>
    );
  }
  if (!ctx.modules.schedule) redirect(ctx.modules.leave ? "/team/time-off" : "/work");

  const today = accraDay(new Date());
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.week ?? "") ? searchParams.week! : today;
  const week = mondayOf(asked);
  const shiftWeek = (n: number) => accraDay(new Date(new Date(`${week}T12:00:00Z`).getTime() + n * 7 * 864e5));

  const [data, members] = await Promise.all([
    loadWeek(ctx, week).catch(() => null),
    ctx.runsThePlace ? loadMembers(ctx.businessId) : Promise.resolve([]),
  ]);
  const last = accraDay(new Date(new Date(`${week}T12:00:00Z`).getTime() + 6 * 864e5));
  const label = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short" });

  return (
    <ModulePage identity={MODULES.office} title="Team" tabs={officeTabs(ctx.capabilities, "/team", { runsThePlace: ctx.runsThePlace })}>
      <div className="flex flex-col gap-4">
        <SubNav label="Team views" items={teamViews(ctx, "/team/schedule")} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 className="font-heading text-[20px] font-extrabold text-ink-heading">
              {week <= today && today <= last ? "This week" : "Week"}, {label(week)} to {label(last)}
            </h2>
            <p className="text-[13px] text-neutral-600">
              {ctx.runsThePlace
                ? "Plan who works when. Nobody sees a shift until you publish the week."
                : "Your shifts, as your manager published them."}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <Link href={`/team/schedule?week=${shiftWeek(-1)}`} className="tap flex min-h-[44px] items-center rounded-[10px] border border-line-brand bg-white px-3 text-[13px] font-semibold text-ink hover:border-teal-brand">
              Week before
            </Link>
            <Link href={`/team/schedule?week=${shiftWeek(1)}`} className="tap flex min-h-[44px] items-center rounded-[10px] border border-line-brand bg-white px-3 text-[13px] font-semibold text-ink hover:border-teal-brand">
              Week after
            </Link>
            {!(week <= today && today <= last) && (
              <Link href="/team/schedule" className="tap flex min-h-[44px] items-center px-2 text-[13px] font-bold text-teal-dark">
                This week
              </Link>
            )}
          </div>
        </div>
        {data === null ? (
          <EmptyState title="We could not load that week just now." detail="Refresh in a moment. Nothing has changed." />
        ) : (
          <ScheduleWeek
            week={week}
            today={today}
            shifts={data.shifts}
            leave={data.leave}
            planner={ctx.runsThePlace}
            team={members.map((m) => ({ membershipId: m.membershipId, name: m.name, places: m.places }))}
            places={ctx.places}
            defaultPlace={ctx.placeFilter ?? ""}
          />
        )}
      </div>
    </ModulePage>
  );
}
