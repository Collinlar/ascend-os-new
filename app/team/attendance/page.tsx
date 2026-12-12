import Link from "next/link";
import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { SubNav } from "@/components/office/SubNav";
import AttendanceDay, { type DayRow } from "@/components/office/AttendanceDay";
import { MODULES, officeTabs } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { loadAttendanceDay, loadMembers, officeContext, ROLE_LABEL } from "@/lib/office/load";

export const dynamic = "force-dynamic";

// Team, Attendance (Office, People & Operations spec v1.0, 8.2; O5).
//
// One day, everyone on the team, with two things side by side that are not
// the same thing: when the person was working (attendance) and when they
// ran a till (a POS shift). A till can close while its cashier keeps
// working, and somebody who never touches a till still works (OE28). Nothing
// here is labelled absent or late: Ascend keeps no schedule yet, so a
// missing check-in is only that (OE25).

const ACCRA = "Africa/Accra";
const accraDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: ACCRA });

export default async function Attendance({ searchParams }: { searchParams: { day?: string } }) {
  await checkPageAccess("/team/attendance");
  const ctx = await officeContext();
  if (ctx === "not_included") redirect("/grow");
  if (ctx === "signed_out" || ctx === "unreadable") {
    return (
      <ModulePage identity={MODULES.office} title="Team">
        <EmptyState title={ctx === "signed_out" ? "Sign in to see attendance." : "We could not open attendance just now."} detail="Refresh in a moment. Nothing has changed." />
      </ModulePage>
    );
  }
  if (!ctx.runsThePlace || !ctx.modules.attendance) redirect("/team");

  const today = accraDay(new Date());
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.day ?? "") ? searchParams.day! : today;
  // The last 60 days, and never the future.
  const oldest = accraDay(new Date(Date.now() - 60 * 864e5));
  const day = asked > today ? today : asked < oldest ? oldest : asked;
  const shift = (n: number) => accraDay(new Date(new Date(`${day}T12:00:00Z`).getTime() + n * 864e5));

  const [members, data] = await Promise.all([loadMembers(ctx.businessId), loadAttendanceDay(ctx.businessId, day).catch(() => null)]);
  const isOwner = ctx.roleKey === "owner";

  const rows: DayRow[] = members.map((m) => ({
    membershipId: m.membershipId,
    name: m.name,
    role: ROLE_LABEL[m.roleKey] ?? m.roleKey,
    sessions: data ? data.sessions.filter((s) => s.membershipId === m.membershipId) : [],
    shifts: data ? data.shifts.filter((s) => s.membershipId === m.membershipId) : [],
    onLeave: data ? data.onLeave.has(m.membershipId) : false,
    // A manager does not correct their own hours; the owner may (0208).
    canCorrect: m.membershipId !== ctx.membershipId || isOwner,
  }));
  const label = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: ACCRA, weekday: "long", day: "numeric", month: "long" });

  return (
    <ModulePage identity={MODULES.office} title="Team" tabs={officeTabs(ctx.capabilities, "/team", { runsThePlace: true })}>
      <div className="flex flex-col gap-4">
        <SubNav
          label="Team views"
          items={[
            { label: "Members", href: "/team", current: false },
            { label: "Attendance", href: "/team/attendance", current: true },
          ]}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 className="font-heading text-[20px] font-extrabold text-ink-heading">{day === today ? `Today, ${label}` : label}</h2>
            <p className="text-[13px] text-neutral-600">Hours worked and tills run are kept apart. One does not stand in for the other.</p>
          </div>
          <div className="flex items-center gap-1.5">
            {day > oldest && (
              <Link href={`/team/attendance?day=${shift(-1)}`} className="tap flex min-h-[44px] items-center rounded-[10px] border border-line-brand bg-white px-3 text-[13px] font-semibold text-ink hover:border-teal-brand">
                Day before
              </Link>
            )}
            {day < today && (
              <>
                <Link href={`/team/attendance?day=${shift(1)}`} className="tap flex min-h-[44px] items-center rounded-[10px] border border-line-brand bg-white px-3 text-[13px] font-semibold text-ink hover:border-teal-brand">
                  Day after
                </Link>
                <Link href="/team/attendance" className="tap flex min-h-[44px] items-center px-2 text-[13px] font-bold text-teal-dark">
                  Today
                </Link>
              </>
            )}
          </div>
        </div>
        {data === null ? (
          <EmptyState title="We could not load that day just now." detail="Refresh in a moment. Nothing has changed." />
        ) : (
          <AttendanceDay rows={rows} day={day} isToday={day === today} />
        )}
      </div>
    </ModulePage>
  );
}
