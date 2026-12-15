import "server-only";

// Reads the selling devices a person may see, as DeviceFacts (states.ts).
// One reader for the register and the detail, so the counts on the page and
// the state on a device can never disagree (spec 5.2, DV05).
//
// Scope is the shared place context (spec 4): the place chosen in the top
// bar, and never beyond the places a limited manager is granted (DV04).

import { supabaseServer } from "@/lib/supabase";
import type { DeploymentMode, DeviceFacts } from "./states";

const ACCRA = "Africa/Accra";

const BASE = "id, label, status, mode, model, serial_number, device_number, last_sync_at, pending_transaction_count, receipt_seq_reported_at, unaccounted_sales, offline_lease_expires_at, paired_at, revoked_at, location_id";
// Added by 0214. Read when present, so the page still opens before it is run.
const WITH_0214 = `${BASE}, deployment_mode, revoke_reached_at`;

type Row = Record<string, unknown>;

export interface DeviceScope {
  businessId: string;
  /** The place being looked at; null for the whole business. */
  placeFilter: string | null;
  /** The places a limited member is granted; null when not limited. */
  locationScope: string[] | null;
}

export interface LoadedDevices {
  devices: DeviceFacts[];
  /** False until migration 0214 is run: the experience is not yet recorded. */
  hasDeploymentMode: boolean;
}

export async function loadDevices(scope: DeviceScope, onlyId?: string): Promise<LoadedDevices> {
  const db = supabaseServer();

  const query = (cols: string) => {
    let q = db.from("device_registration").select(cols).eq("business_id", scope.businessId);
    if (onlyId) q = q.eq("id", onlyId);
    if (scope.placeFilter) q = q.eq("location_id", scope.placeFilter);
    if (scope.locationScope) q = q.in("location_id", scope.locationScope);
    return q.order("paired_at", { ascending: false, nullsFirst: false });
  };

  let hasDeploymentMode = true;
  let res = await query(WITH_0214);
  if (res.error) {
    hasDeploymentMode = false;
    res = await query(BASE);
  }
  if (res.error) throw new Error(res.error.message);
  const rows = (res.data ?? []) as unknown as Row[];
  if (rows.length === 0) return { devices: [], hasDeploymentMode };

  const ids = rows.map((r) => r.id as string);
  const placeIds = Array.from(new Set(rows.map((r) => r.location_id as string | null).filter(Boolean) as string[]));
  const today = new Date().toLocaleDateString("en-CA", { timeZone: ACCRA });

  const [places, sales, shifts] = await Promise.all([
    placeIds.length ? db.from("location").select("id, name").in("id", placeIds) : Promise.resolve({ data: [] as Row[] }),
    // A refund at the till is the original sale marked reversed plus a
    // negative sale that cancels it. Both are counted so they cancel.
    db.from("sale").select("device_id, total").eq("business_id", scope.businessId).eq("business_date", today).in("status", ["completed", "reversed"]).in("device_id", ids),
    db.from("pos_shift").select("id, device_id, opened_at, cashier_membership_id").eq("business_id", scope.businessId).eq("status", "open").in("device_id", ids),
  ]);

  const placeName = new Map(((places.data ?? []) as Row[]).map((p) => [p.id as string, (p.name as string) ?? "Your shop"]));
  const takings = new Map<string, number>();
  for (const s of (sales.data ?? []) as Row[]) {
    const d = s.device_id as string;
    takings.set(d, (takings.get(d) ?? 0) + Number(s.total ?? 0));
  }

  const openShifts = (shifts.data ?? []) as Row[];
  const cashierIds = Array.from(new Set(openShifts.map((s) => s.cashier_membership_id as string).filter(Boolean)));
  const names = new Map<string, string>();
  if (cashierIds.length) {
    const { data: members } = await db.from("business_membership").select("id, person:person_id(full_name)").in("id", cashierIds);
    for (const m of (members ?? []) as Row[]) {
      const n = (m.person as { full_name?: string } | null)?.full_name;
      if (n) names.set(m.id as string, n);
    }
  }
  const sessionOf = new Map<string, DeviceFacts["session"]>();
  for (const s of openShifts) {
    sessionOf.set(s.device_id as string, {
      id: s.id as string,
      openedAt: s.opened_at as string,
      cashier: names.get(s.cashier_membership_id as string) ?? null,
    });
  }

  const devices: DeviceFacts[] = rows.map((d) => {
    const mode = d.deployment_mode as string | null | undefined;
    return {
      id: d.id as string,
      label: (d.label as string | null) ?? "Till",
      placeId: (d.location_id as string | null) ?? null,
      place: d.location_id ? placeName.get(d.location_id as string) ?? null : null,
      status: String(d.status ?? ""),
      mode: String(d.mode ?? ""),
      deploymentMode: mode === "mobile" || mode === "smart" || mode === "counter" ? (mode as DeploymentMode) : null,
      model: (d.model as string | null) ?? null,
      serial: (d.serial_number as string | null) ?? null,
      deviceNumber: (d.device_number as number | null) ?? null,
      pairedAt: (d.paired_at as string | null) ?? null,
      lastContactAt: (d.last_sync_at as string | null) ?? null,
      leaseExpiresAt: (d.offline_lease_expires_at as string | null) ?? null,
      queueCount: Number(d.pending_transaction_count ?? 0),
      queueReportedAt: (d.receipt_seq_reported_at as string | null) ?? null,
      unaccounted: Number(d.unaccounted_sales ?? 0),
      revokedAt: (d.revoked_at as string | null) ?? null,
      revokeReachedAt: (d.revoke_reached_at as string | null | undefined) ?? null,
      reachKnown: hasDeploymentMode,
      session: sessionOf.get(d.id as string) ?? null,
      recordedToday: takings.get(d.id as string) ?? 0,
    };
  });

  return { devices, hasDeploymentMode };
}

export interface DeviceEvent {
  at: string;
  what: string;
  who: string | null;
}

const ACTION: Record<string, (d: Row) => string> = {
  "device.registered": () => "Set up and authorized",
  "device.renamed": (d) => `Renamed from ${d.from ?? "its old name"} to ${d.to ?? "a new name"}`,
  "device.revoked": (d) => `Access revoked${d.reason ? `: ${reasonText(String(d.reason))}` : ""}`,
  "device.retired": () => "Retired, because the device was set up as another till",
  "device.kind.recorded": (d) => `Recorded as ${d.to ?? "a selling device"}`,
  "pos.sequence.regressed": () => "Its receipt numbers went backwards, so its storage was probably cleared",
  "pos.sales.unaccounted": () => "Receipts went missing between the device and Ascend",
};

const REASONS: Record<string, string> = {
  lost: "lost or stolen",
  replaced: "replaced by another device",
  unused: "no longer used",
  untrusted: "no longer trusted",
  other: "other reason",
};
export function reasonText(key: string): string {
  return REASONS[key] ?? key;
}

/** What happened to one device, newest first, from the audit log. */
export async function deviceHistory(businessId: string, deviceId: string): Promise<DeviceEvent[]> {
  const db = supabaseServer();
  const { data } = await db
    .from("audit_log")
    .select("action, detail, created_at, actor:actor_membership_id(person:person_id(full_name))")
    .eq("business_id", businessId)
    .eq("entity_id", deviceId)
    .order("created_at", { ascending: false })
    .limit(20);
  return ((data ?? []) as Row[])
    .filter((r) => ACTION[r.action as string])
    .map((r) => {
      const actor = r.actor as { person?: { full_name?: string } | null } | null;
      return {
        at: r.created_at as string,
        what: ACTION[r.action as string]((r.detail as Row) ?? {}),
        who: actor?.person?.full_name ?? null,
      };
    });
}
