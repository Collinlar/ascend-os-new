import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import Locations, { type LocationRow } from "@/components/office/Locations";
import { MODULES } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { supabaseServer } from "@/lib/supabase";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { loadActivity, type ActivityRow } from "@/lib/team/activity";

export const dynamic = "force-dynamic";

// Business settings (Office, People & Operations spec v1.0, 4.1 and O6).
//
// Two things that used to sit under the staff directory and were not about
// staff: where the business trades from, and the business-wide activity
// history. A till switched off or a price changed is the business's record,
// not a fact about a team member. Which people work at which place stays on
// Team; this is where the places themselves are kept.

async function load(): Promise<{
  businessId: string;
  locations: LocationRow[];
  canManageLocations: boolean;
  isOwner: boolean;
  verification: string;
} | null> {
  const personId = await currentPersonId();
  if (!personId) return null;
  const membership = await activeMembership<{ id: string; business_id: string; role: { key: string } | null }>(
    personId,
    "id, business_id, role:role_id(key)"
  );
  if (!membership) return null;
  const db = supabaseServer();
  const [places, tills, bookings, authority, biz] = await Promise.all([
    db.from("location").select("id, name, address, city, active").eq("business_id", membership.business_id).order("name").limit(50),
    // A place with a till or a booking against it is one somebody is
    // actually using, which is worth saying before they close it.
    db.from("pos_shift").select("location_id").eq("business_id", membership.business_id).limit(200),
    db.from("service_booking").select("location_id").eq("business_id", membership.business_id).limit(200),
    db.rpc("membership_authority", { p_membership: membership.id }),
    db.from("business").select("identity_verification").eq("id", membership.business_id).maybeSingle(),
  ]);
  const permissions = new Set<string>(((authority.data as { permissions?: string[] } | null)?.permissions) ?? []);
  const used = new Set<string>();
  for (const row of [...(tills.data ?? []), ...(bookings.data ?? [])]) if (row.location_id) used.add(row.location_id as string);
  const role = membership.role as unknown as { key: string } | Array<{ key: string }> | null;
  const roleKey = Array.isArray(role) ? role[0]?.key : role?.key;
  return {
    businessId: membership.business_id,
    locations: (places.data ?? []).map((l) => ({
      id: l.id,
      name: l.name,
      address: l.address,
      city: l.city,
      active: l.active,
      inUse: used.has(l.id),
    })),
    // The database refuses anyone without business.settings (0079), so the
    // controls are offered only to someone who holds it.
    canManageLocations: permissions.has("business.settings"),
    isOwner: roleKey === "owner",
    verification: String(biz.data?.identity_verification ?? "unverified"),
  };
}

export default async function Settings() {
  await checkPageAccess("/settings");
  const data = await load().catch(() => null);
  // The activity history has been the owner's alone since it was built
  // (canvas screen 16). It stays that way.
  const activity = data?.isOwner ? await loadActivity(data.businessId, 40).catch(() => null) : undefined;

  return (
    <ModulePage identity={MODULES.settings}>
      {data === null ? (
        <EmptyState title="Sign in to see your business settings." detail="We send a code to the WhatsApp number your business is set up with." />
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="flex min-w-0 flex-col gap-4">
            <Locations locations={data.locations} canManage={data.canManageLocations} />
            {activity !== undefined && <ActivityHistory rows={activity} />}
          </div>
          <aside className="flex flex-col gap-2 rounded-[20px] border border-line-brand bg-white px-[18px] py-4">
            <h2 className="font-heading text-base font-bold text-ink-heading">Who works where</h2>
            <p className="text-[13px] leading-relaxed text-neutral-700">
              Which places each person can open is part of their role. Change it on Team.
            </p>
            <Link href="/team" className="tap flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-dark">
              Open Team
            </Link>
            <h2 className="mt-3 border-t border-neutral-100 pt-4 font-heading text-base font-bold text-ink-heading">Checkout</h2>
            <p className="text-[13px] leading-relaxed text-neutral-700">
              What every till offers, such as whether services show at the counter.
            </p>
            <Link href="/settings/checkout" className="tap flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-dark">
              Open checkout settings
            </Link>
            {data.isOwner && (
              <>
                <h2 className="mt-3 border-t border-neutral-100 pt-4 font-heading text-base font-bold text-ink-heading">Verification</h2>
                <p className="text-[13px] leading-relaxed text-neutral-700">
                  {data.verification === "verified"
                    ? "Ascend has verified who runs this business. The mark shows on your shop and documents."
                    : data.verification === "documents_submitted"
                      ? "Ascend is checking your Ghana Card and TIN."
                      : "Send your Ghana Card and TIN once, free, for a verified mark on your shop and documents."}
                </p>
                <Link href="/settings/verification" className="tap flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-dark">
                  {data.verification === "verified" ? "See your verification" : data.verification === "documents_submitted" ? "See what you sent" : "Verify my business"}
                </Link>
              </>
            )}
          </aside>
        </div>
      )}
    </ModulePage>
  );
}

// Who approved, refunded, changed a role, switched off a till or shared the
// records. Read from audit_log (lib/team/activity.ts). An entry that does
// not say who acted is shown as not recorded: older entries were written
// without an actor, and naming anyone for them would be a guess.
function ActivityHistory({ rows }: { rows: ActivityRow[] | null }) {
  const unknown = rows?.some((r) => r.actor === "not_recorded") ?? false;
  return (
    <section className="flex flex-col gap-2 rounded-[20px] border border-line-brand bg-white px-[18px] py-4" aria-labelledby="activity-history">
      <div className="flex flex-col gap-0.5">
        <h2 id="activity-history" className="font-heading text-base font-bold text-ink-heading">
          Activity history
        </h2>
        <p className="text-[13px] text-neutral-600">Refunds, discounts, roles, tills, prices and shared records. Only you see this.</p>
      </div>
      {rows === null ? (
        <p className="text-[13.5px] text-neutral-600">We could not load the history just now. Refresh in a moment.</p>
      ) : rows.length === 0 ? (
        <p className="text-[13.5px] text-neutral-600">Nothing yet. When someone approves a refund, changes a role or adds a till, it shows here.</p>
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-neutral-100">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:gap-4">
                <span className="num w-[150px] flex-none text-[12.5px] text-neutral-600">{whenAccra(r.at)}</span>
                <span className="min-w-0 flex-1 text-[13.5px] text-ink">
                  {r.actor === "not_recorded" ? (
                    <>
                      <span className="text-neutral-700">{r.what}.</span>{" "}
                      <span className="text-neutral-600">Who did it was not recorded.</span>
                    </>
                  ) : (
                    <>
                      <span className="font-semibold">{r.who}</span>
                      <span className="text-neutral-700"> {lower(r.what)}</span>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {unknown && (
            <p className="rounded-panel bg-neutral-100 px-3 py-2.5 text-[12.5px] leading-relaxed text-neutral-700">
              Some older entries were saved without the person who acted. We show them as not recorded rather than guess.
            </p>
          )}
        </>
      )}
    </section>
  );
}

function lower(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function whenAccra(iso: string): string {
  const d = new Date(iso);
  const day = (x: Date) => x.toLocaleDateString("en-GB", { timeZone: "Africa/Accra" });
  const time = d.toLocaleTimeString("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" });
  const now = new Date();
  if (day(d) === day(now)) return `Today ${time}`;
  if (day(d) === day(new Date(now.getTime() - 864e5))) return `Yesterday ${time}`;
  return `${d.toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short" })} ${time}`;
}
