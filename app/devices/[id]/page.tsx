import Link from "next/link";
import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { MODULES } from "@/lib/nav/modules";
import { EmptyState } from "@/components/shell/Page";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { currentWorkspace } from "@/lib/nav/workspace";
import { supabaseServer } from "@/lib/supabase";
import { formatGHS } from "@/lib/money";
import { cashExpected } from "@/lib/pos/shift-left-open";
import { deviceEquipment, deviceHistory, loadDevices } from "@/lib/devices/load";
import EquipmentCard from "@/components/devices/EquipmentCard";
import {
  TONE_CHIP,
  accessLabel,
  contactLabel,
  equipmentLabel,
  experienceLabel,
  headline,
  isBrowser,
  isStopped,
  issuesOf,
  leaseExpired,
  queueLabel,
  sessionLabel,
  timeAgo,
  type DeviceFacts,
} from "@/lib/devices/states";
import { DeviceManagement, KindPicker, StoppedShift } from "@/components/devices/DeviceActions";

export const dynamic = "force-dynamic";

// One device (Devices spec v1.0, 9): what we know about it, how fresh that
// is, why an issue matters and the safe way to deal with it. Nothing here is
// shown as live unless it is: no till name, connection or queue count is
// made up, and controls a device class cannot support are left out.

const DAY = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default async function DeviceDetail({ params }: { params: { id: string } }) {
  await checkPageAccess("/devices");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/signin");
  const authority = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  const locationScope = authority?.locationScope?.length ? authority.locationScope : null;
  const now = Date.now();

  // Not filtered by the place in the top bar: a link to a device opens it
  // wherever the owner happens to be looking. Grants still apply (DV04).
  const loaded = await loadDevices({ businessId: workspace.businessId, placeFilter: null, locationScope }, params.id).catch(() => null);
  const device = loaded?.devices[0];

  if (!loaded || !device) {
    return (
      <ModulePage identity={MODULES.devices} title="Device">
        <EmptyState
          title={loaded ? "We could not find that device." : "We couldn't load this device."}
          detail={loaded ? "It may belong to a place you do not manage." : "Refresh the page in a moment."}
          action={<Link href="/devices" className="tap font-bold text-teal-dark underline">Back to all devices</Link>}
        />
      </ModulePage>
    );
  }

  const stopped = isStopped(device);
  const issues = issuesOf(device, now);
  const chip = headline(device, now);
  const contact = contactLabel(device, now);
  const kind = experienceLabel(device);
  const [history, leftOpen, equipment] = await Promise.all([
    deviceHistory(workspace.businessId, device.id).catch(() => []),
    stopped && device.session ? stoppedShift(device) : Promise.resolve(null),
    deviceEquipment(workspace.businessId, device.id).catch(() => null),
  ]);

  const statusRows: Array<[string, string]> = [
    ["Access", accessLabel(device)],
    ["Shift", device.session ? `Reported open since ${timeAgo(device.session.openedAt, now)}${device.session.cashier ? `, ${device.session.cashier}` : ""}` : sessionLabel(device)],
    ["Last heard from", device.lastContactAt ? `${timeAgo(device.lastContactAt, now)} (${DAY(device.lastContactAt)})` : "Never"],
    ["Connection now", contact.inTouch ? "In touch" : "Not confirmed. Devices are only heard from when they call in."],
    ["Waiting to send", queueLabel(device, now)],
  ];
  if (device.unaccounted > 0) statusRows.push(["Missing receipts", `${device.unaccounted}`]);
  if (!stopped && device.leaseExpiresAt) {
    statusRows.push(["Offline permission", leaseExpired(device, now) ? "Ran out. It must reconnect before it sells again." : `Until ${DAY(device.leaseExpiresAt)}, renewed each time it calls in`]);
  }
  if (stopped && device.revokedAt) {
    statusRows.push([device.status === "retired" ? "Retired" : "Revoked", DAY(device.revokedAt)]);
    if (device.status === "revoked" && device.reachKnown) {
      statusRows.push(["Reached the device", device.revokeReachedAt ? `Yes, ${DAY(device.revokeReachedAt)}. It is locked.` : "Not yet. It locks when it next reaches the network."]);
    }
  }

  return (
    <ModulePage identity={MODULES.devices} title={device.label}>
      <Link href="/devices" className="tap mb-3 inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-dark">
        All devices
      </Link>

      <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="text-[14px] text-neutral-700">
          {[device.place, kind ?? "Kind not recorded", isBrowser(device.model) ? "Runs in a browser" : null].filter(Boolean).join(" · ")}
        </p>
        <span className={`rounded-full px-2.5 py-[3px] text-[11.5px] font-bold ${TONE_CHIP[chip.tone]}`}>{chip.text}</span>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          {/* A left-open drawer has its own panel just below. */}
          {issues.filter((i) => !(leftOpen && i.key === "stopped_shift")).map((i) => (
            <div key={i.key} role={i.tone === "bad" ? "alert" : undefined} className={`rounded-[16px] px-5 py-4 ${i.tone === "bad" ? "bg-danger-tint text-danger-ink" : i.tone === "warn" ? "bg-gold-light text-gold-ink" : "bg-info-light text-info-ink"}`}>
              <p className="text-[14px] font-bold">{i.title}</p>
              <p className="mt-1 text-[13.5px]">{i.detail}</p>
            </div>
          ))}

          {leftOpen && <StoppedShift device={{ label: device.label, pendingCount: device.queueCount }} shift={leftOpen} />}

          <Card title="Device status">
            <dl className="divide-y divide-neutral-100">
              {statusRows.map(([k, v]) => (
                <div key={k} className="grid grid-cols-1 gap-0.5 py-2.5 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-4">
                  <dt className="text-[13px] text-neutral-500">{k}</dt>
                  <dd className="text-[14px] text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card title="Sales on this device">
            <p className="text-[13px] text-neutral-500">Recorded today, as far as it has synced</p>
            <p className="num font-heading text-[28px] font-extrabold text-ink-heading">{formatGHS(device.recordedToday)}</p>
            {device.queueCount > 0 && device.queueReportedAt && (
              <p className="text-[13px] text-gold-ink">Sales still waiting on the device are not in this figure.</p>
            )}
            {!device.queueReportedAt && !stopped && (
              <p className="text-[13px] text-neutral-600">We cannot confirm whether more are waiting on the device.</p>
            )}
            <div className="mt-2 flex flex-wrap gap-x-5">
              <Link href={`/sales?device=${device.id}`} className="tap flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-dark">
                View this device&apos;s sales
              </Link>
              <Link href="/sales?tab=shifts" className="tap flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-dark">
                View shifts
              </Link>
            </div>
          </Card>

          {history.length > 0 && (
            <Card title="Activity history">
              <ul className="divide-y divide-neutral-100">
                {history.map((h, i) => (
                  <li key={i} className="py-2.5">
                    <p className="text-[14px] text-ink">{h.what}</p>
                    <p className="text-[12.5px] text-neutral-500">
                      {DAY(h.at)}
                      {h.who ? `, by ${h.who}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <aside className="flex flex-col gap-4">
          <Card title="About this device">
            <dl className="flex flex-col gap-2.5 text-[13.5px]">
              <Fact k="Selling experience">
                {stopped || !loaded.hasDeploymentMode ? kind ?? "Not recorded" : <KindPicker deviceId={device.id} current={device.deploymentMode} fallback={kind} />}
              </Fact>
              <Fact k="Place">{device.place ?? "Not recorded"}</Fact>
              <Fact k="Equipment">{equipmentLabel(device.model) ?? "Not reported"}</Fact>
              {device.deviceNumber && <Fact k="Till number">{`T${String(device.deviceNumber).padStart(2, "0")}, on every receipt it prints`}</Fact>}
              {device.serial && <Fact k="Serial">{device.serial}</Fact>}
              {device.pairedAt && <Fact k="Connected">{DAY(device.pairedAt)}</Fact>}
            </dl>
            {isBrowser(device.model) && (
              <p className="mt-3 text-[12.5px] text-neutral-600">
                A browser till is identified by what it stored when it was set up, not by the physical machine. Clearing the browser&apos;s data disconnects it.
              </p>
            )}
          </Card>

          <Card title="Printer and scanner">
            <EquipmentCard rows={equipment} stopped={stopped} />
          </Card>

          {!stopped && <DeviceManagement device={{ id: device.id, label: device.label, queueCount: device.queueCount, queueReportedAt: device.queueReportedAt, lastContactAt: device.lastContactAt, hasSession: !!device.session }} />}
        </aside>
      </div>
    </ModulePage>
  );
}

async function stoppedShift(device: DeviceFacts) {
  if (!device.session) return null;
  const db = supabaseServer();
  const { data } = await db.from("pos_shift").select("id, opening_cash").eq("id", device.session.id).maybeSingle();
  if (!data) return null;
  return {
    shiftId: device.session.id,
    openedAt: device.session.openedAt,
    cashier: device.session.cashier,
    expectedCash: await cashExpected(db, { id: data.id as string, opening_cash: data.opening_cash }),
  };
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[18px] border border-line-brand bg-white px-5 py-4">
      <h2 className="mb-2 font-heading text-base font-bold text-ink-heading">{title}</h2>
      {children}
    </section>
  );
}

function Fact({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[12.5px] text-neutral-500">{k}</dt>
      <dd className="text-ink">{children}</dd>
    </div>
  );
}
