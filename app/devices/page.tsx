import Link from "next/link";
import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { MODULES } from "@/lib/nav/modules";
import { EmptyState, FigureRow, primaryAction } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { OfferSlot } from "@/components/commercial/OfferSlot";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { currentWorkspace } from "@/lib/nav/workspace";
import { supabaseServer } from "@/lib/supabase";
import { loadDevices } from "@/lib/devices/load";
import { isStopped, needsReview } from "@/lib/devices/states";
import DeviceRegister from "@/components/devices/DeviceRegister";
import ConnectDevice from "@/components/devices/ConnectDevice";
import ThisPhoneTill from "@/components/pos/ThisPhoneTill";
import StaffPinManager, { type StaffRow } from "@/components/pos/StaffPinManager";
import Disclosure from "@/components/devices/Disclosure";

export const dynamic = "force-dynamic";

// Devices (Ascend Devices, POS Deployment & Hardware Management Experience
// spec v1.0, wave 1). The owner's view of the equipment the business sells
// through: what is authorized, what needs a person, and how to connect more.
// One page, no tabs (spec 4). A sole trader with one phone sees that phone
// and nothing that looks like a fleet dashboard (spec 5.3, DV01).
//
// Status is never one word any more: an open shift is not "selling now",
// and a quiet device is not "offline" (lib/devices/states.ts).

export default async function Devices({ searchParams }: { searchParams: { connect?: string } }) {
  await checkPageAccess("/devices");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/signin");

  const authority = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  const locationScope = authority?.locationScope?.length ? authority.locationScope : null;
  const now = Date.now();

  const [loaded, staff] = await Promise.all([
    loadDevices({ businessId: workspace.businessId, placeFilter: workspace.placeFilter, locationScope }).catch(() => null),
    loadStaff(workspace.businessId).catch(() => [] as StaffRow[]),
  ]);

  // Where a new till can be set up: the places this person reaches, and the
  // place in view first when one is chosen.
  const places = workspace.places
    .filter((p) => !locationScope || locationScope.includes(p.id))
    .sort((a, b) => (a.id === workspace.placeFilter ? -1 : b.id === workspace.placeFilter ? 1 : 0));

  const devices = loaded?.devices ?? [];
  const working = devices.filter((d) => !isStopped(d));
  const review = devices.filter((d) => needsReview(d, now));
  const open = working.filter((d) => d.session);
  const connecting = searchParams.connect === "1";
  const scopeName = workspace.placeFilter ? workspace.locationName : workspace.places.length > 1 ? "All places" : null;

  const connectAction = connecting ? null : (
    <Link href="/devices?connect=1" className={primaryAction}>
      <Icon name="plus" size={16} />
      Connect device
    </Link>
  );

  return (
    <ModulePage identity={MODULES.devices} action={connectAction}>
      <div className="flex flex-col gap-5">
        {connecting && (
          <ConnectDevice businessId={workspace.businessId} places={places} />
        )}

        {/* This browser, if it is a till already, or the one-tap way to make it one. */}
        {!connecting && <ThisPhoneTill />}

        {loaded === null ? (
          <EmptyState title="We couldn't load your devices." detail="Refresh the page in a moment. Your tills keep selling while this page is away." />
        ) : devices.length === 0 ? (
          !connecting && (
            <EmptyState
              title="Start selling with a device you already have."
              detail="A phone, a tablet or a computer at the counter. Ascend's till software is free on equipment you own; buying hardware is never required."
              action={
                <Link href="/devices?connect=1" className={primaryAction}>
                  <Icon name="plus" size={16} />
                  Connect device
                </Link>
              }
            />
          )
        ) : (
          <>
            {/* A one-device business does not need a row of figures (DV01). */}
            {working.length > 1 && (
              <FigureRow
                figures={[
                  { label: "Registered devices", value: String(working.length), sub: scopeName ?? "Authorized to sell" },
                  { label: "Open shifts reported", value: String(open.length), sub: "Recorded open, not proof of selling" },
                  { label: "Need review", value: String(review.length), sub: review.length ? "See below" : "No device issues reported", tone: review.length ? "warn" : undefined },
                ]}
              />
            )}

            {review.length > 0 && (
              <section aria-labelledby="attention" className="rounded-[18px] border border-gold/40 bg-gold-light px-5 py-4">
                <h2 id="attention" className="font-sans text-[15px] font-semibold text-gold-ink">
                  {attentionLine(review.length, review.filter((d) => d.session).length)}
                </h2>
                <p className="mt-1 text-[13.5px] text-gold-ink">
                  Open each one to see what we know, how recent it is, and what to do.
                </p>
              </section>
            )}

            <DeviceRegister devices={devices} now={now} showPlace={!workspace.placeFilter && workspace.places.length > 1} scopeName={scopeName} />

            {!loaded.hasDeploymentMode && (
              <p className="text-[12.5px] text-neutral-500">
                Mobile, Smart or Counter is recorded for tills once a pending Ascend update is applied.
              </p>
            )}
          </>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Disclosure
            id="cashiers"
            title="Who can open a till"
            summary={cashierSummary(staff)}
            openLabel="Manage till PINs"
            closeLabel="Hide till PINs"
          >
            <p className="mb-3 text-[13px] text-neutral-600">
              A till PIN only opens a till on a device you have already authorized. It is not a password, and it cannot approve anything a person's role does not allow. Roles and places are set on{" "}
              <Link href="/team" className="font-bold text-teal-dark underline">Team</Link>.
            </p>
            <StaffPinManager businessId={workspace.businessId} staff={staff} bare />
          </Disclosure>

          <aside className="flex flex-col gap-2 rounded-[18px] border border-line-brand bg-white px-5 py-4">
            <h2 className="font-sans text-base font-semibold text-ink-heading">Checkout settings</h2>
            <p className="text-[13px] leading-relaxed text-neutral-700">
              What every till offers, such as whether services show at the counter. Set once for the whole business.
            </p>
            <Link href="/settings/checkout" className="tap flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-dark">
              Manage checkout settings
            </Link>
          </aside>
        </div>
      </div>

      {/* An offer, if the rules allow one: a checkout problem the team
          reported (T07). After the work, never before it; owners only. */}
      <OfferSlot surface="devices" className="mt-6" />
    </ModulePage>
  );
}

function attentionLine(total: number, withShift: number): string {
  if (total === 1) return withShift ? "One device with an open shift needs a look." : "One device needs a look.";
  if (withShift === total) return `${total} devices with open shifts need a look.`;
  return `${total} devices need a look.`;
}

function cashierSummary(staff: StaffRow[]): string {
  if (staff.length === 0) return "Nobody can open a till yet. Give someone a PIN to start selling.";
  const ready = staff.filter((s) => s.hasPin).length;
  const missing = staff.length - ready;
  const need = `${missing} ${missing === 1 ? "person still needs" : "people still need"} one`;
  if (ready === 0) return `Nobody has a till PIN yet. ${need}.`;
  const who = `${ready} ${ready === 1 ? "person has" : "people have"} a till PIN`;
  return missing ? `${who}. ${need}.` : `${who}.`;
}

async function loadStaff(businessId: string): Promise<StaffRow[]> {
  const { data } = await supabaseServer()
    .from("business_membership")
    .select("id, staff_pin_hash, person:person_id(full_name), role:role_id(key)")
    .eq("business_id", businessId)
    .eq("status", "active");
  return (data ?? [])
    .map((m) => ({
      membershipId: m.id as string,
      displayName: (m.person as unknown as { full_name: string } | null)?.full_name ?? "Team member",
      roleKey: (m.role as unknown as { key: string } | null)?.key ?? "cashier",
      hasPin: Boolean(m.staff_pin_hash),
    }))
    .filter((m) => ["owner", "manager", "cashier"].includes(m.roleKey));
}
