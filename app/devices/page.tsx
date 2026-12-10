import { supabaseServer } from "@/lib/supabase";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import DeviceManager, { type DeviceRow } from "@/components/pos/DeviceManager";
import StaffPinManager, { type StaffRow } from "@/components/pos/StaffPinManager";
import TillServices from "@/components/pos/TillServices";
import { kindLabel, tillShowsServices } from "@/lib/pos/till-services";
import { EmptyState, PageHeader, PageShell } from "@/components/shell/Page";
import { OfferSlot } from "@/components/commercial/OfferSlot";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { cashExpected } from "@/lib/pos/shift-left-open";

export const dynamic = "force-dynamic";

// Owner view of registered tills: what is out there, when each last checked
// in, how much is still sitting unsent, and the ability to stop a lost one
// (POS-013, POS-022, HWD-001).

interface PageData {
  businessId: string;
  /** The places a till can be set up for, oldest first. */
  locations: Array<{ id: string; name: string }>;
  devices: DeviceRow[];
  staff: StaffRow[];
  /** Services at the till (0198); null before it is run. */
  tillServices: { choice: boolean | null; shows: boolean; kind: string | null; archetype: string | null; services: number; canChange: boolean } | null;
}

async function load(): Promise<PageData | null> {
  try {
    const personId = await currentPersonId();
    if (!personId) return null;

    const db = supabaseServer();
    const membership = await activeMembership<{ business_id: string }>(personId);
    if (!membership) return null;

    // Every place a till can sell from. It used to be the first one only, so
    // a business with a second shop could not give that shop a till: every
    // till sold the first shop's stock and its sales landed there.
    const { data: places } = await db
      .from("location")
      .select("id, name")
      .eq("business_id", membership.business_id)
      .eq("active", true)
      .order("created_at");
    // A manager limited to some places sets tills up for those only.
    const authority = await resolveAuthority(personId, membership.business_id).catch(() => null);
    const scope = authority?.locationScope?.length ? authority.locationScope : null;

    // Services at the till: the choice, the kind of business and how many services it affects.
    const [biz, svc] = await Promise.all([
      db.from("business").select("archetype, till_shows_services").eq("id", membership.business_id).maybeSingle(),
      db.from("catalogue_item").select("id", { count: "exact", head: true }).eq("business_id", membership.business_id).eq("kind", "service").eq("active", true).not("base_price", "is", null),
    ]);
    const bizRow = biz.data as { archetype: string | null; till_shows_services: boolean | null } | null;
    const tillServices = biz.error || !bizRow
      ? null
      : {
          choice: bizRow.till_shows_services,
          shows: tillShowsServices(bizRow.till_shows_services, bizRow.archetype),
          kind: kindLabel(bizRow.archetype),
          archetype: bizRow.archetype,
          services: svc.count ?? 0,
          canChange: !!authority?.permissions.has("catalogue.manage"),
        };
    const locations = (places ?? [])
      .filter((p) => !scope || scope.includes(p.id as string))
      .map((p) => ({ id: p.id as string, name: (p.name as string) ?? "Your shop" }));
    const placeName = new Map((places ?? []).map((p) => [p.id as string, p.name as string]));

    const { data: devices } = await db
      .from("device_registration")
      .select("id, label, status, mode, model, serial_number, last_sync_at, pending_transaction_count, offline_lease_expires_at, paired_at, location_id")
      .eq("business_id", membership.business_id)
      .order("paired_at", { ascending: false, nullsFirst: false });

    // What each till has actually taken today. A card that says a till is
    // selling without saying how much is a status light, not a report.
    const today = new Date().toISOString().slice(0, 10);
    const { data: todaysSales } = await db
      .from("sale")
      .select("device_id, total")
      .eq("business_id", membership.business_id)
      .eq("business_date", today)
      // A refund at the till is the original sale marked reversed plus a
      // negative sale that cancels it. Both are counted so they cancel; with
      // only "completed" the refund came off twice (a GHS 12 day read -26).
      .in("status", ["completed", "reversed"]);

    const takings = new Map<string, number>();
    for (const row of todaysSales ?? []) {
      if (!row.device_id) continue;
      takings.set(row.device_id, (takings.get(row.device_id) ?? 0) + Number(row.total));
    }

    // Which tills have somebody behind them right now.
    const { data: openShifts } = await db
      .from("pos_shift")
      .select("id, device_id, opened_at, opening_cash, cashier_membership_id")
      .eq("business_id", membership.business_id)
      .eq("status", "open");
    const selling = new Set(
      (openShifts ?? []).map((r) => r.device_id).filter(Boolean) as string[]
    );

    // Who could stand at a till, and whether they can open one yet. A till
    // gates on a PIN, so a business with none has paired hardware it cannot
    // sell from.
    const { data: members } = await db
      .from("business_membership")
      .select("id, staff_pin_hash, person:person_id(full_name), role:role_id(key)")
      .eq("business_id", membership.business_id)
      .eq("status", "active");

    const nameOf = new Map(
      (members ?? []).map((m) => [m.id as string, (m.person as unknown as { full_name: string } | null)?.full_name ?? null])
    );

    // A stopped till's shift can never be closed on the till, so the owner
    // counts it here (app/api/devices/close-shift). What the drawer should
    // hold is worked out the way the close works it out.
    const stoppedIds = new Set(
      (devices ?? []).filter((d) => d.status === "revoked" || d.status === "retired").map((d) => d.id as string)
    );
    const leftOpen = new Map<string, NonNullable<DeviceRow["leftOpen"]>>();
    for (const shift of openShifts ?? []) {
      if (!shift.device_id || !stoppedIds.has(shift.device_id as string)) continue;
      leftOpen.set(shift.device_id as string, {
        shiftId: shift.id as string,
        openedAt: shift.opened_at as string,
        cashier: nameOf.get(shift.cashier_membership_id as string) ?? null,
        expectedCash: await cashExpected(db, { id: shift.id as string, opening_cash: shift.opening_cash }),
      });
    }

    const staff: StaffRow[] = (members ?? [])
      .map((m) => ({
        membershipId: m.id as string,
        displayName:
          (m.person as unknown as { full_name: string } | null)?.full_name ?? "Team member",
        roleKey: (m.role as unknown as { key: string } | null)?.key ?? "cashier",
        hasPin: Boolean(m.staff_pin_hash),
      }))
      .filter((m) => ["owner", "manager", "cashier"].includes(m.roleKey));

    return {
      businessId: membership.business_id,
      locations,
      staff,
      tillServices,
      devices: (devices ?? []).map((d) => ({
        id: d.id,
        label: d.label ?? "Till",
        place: d.location_id ? placeName.get(d.location_id as string) ?? null : null,
        status: d.status,
        mode: String(d.mode ?? ""),
        model: d.model,
        serial: (d.serial_number as string | null) ?? null,
        lastSyncAt: d.last_sync_at,
        takingsToday: takings.get(d.id) ?? 0,
      selling: selling.has(d.id),
      pendingCount: d.pending_transaction_count ?? 0,
        leftOpen: leftOpen.get(d.id) ?? null,
        leaseExpiresAt: d.offline_lease_expires_at,
      })),
    };
  } catch {
    return null;
  }
}

export default async function Devices() {
  // Phase 1 authority check: records what it decides here, and acts on it
  // only once this page's group is enforced (lib/authority/enforce.ts).
  await checkPageAccess("/devices");

  const data = await load();

  return (
    <PageShell>
      <PageHeader
        title="Devices"
        intro="Every till that sells for your business. Set up a new one, see which are selling, and stop one you no longer trust."
      />

      {data === null ? (
        <EmptyState
          title="Sign in to manage your tills."
          detail="We send a code to the WhatsApp number your business is set up with."
        />
      ) : (
        <div className="flex flex-col gap-6">
          <DeviceManager
            businessId={data.businessId}
            locations={data.locations}
            devices={data.devices}
          />
          <StaffPinManager businessId={data.businessId} staff={data.staff} />
          {data.tillServices && <TillServices businessId={data.businessId} {...data.tillServices} />}
        </div>
      )}
      {/* An offer, if the rules allow one: a checkout problem the team
          reported (T07). After the work, never before it; owners only. */}
      <OfferSlot surface="devices" className="mt-6" />
    </PageShell>
  );
}
