"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { callApi } from "@/lib/http";
import { primaryAction, secondaryAction } from "@/components/shell/Page";
import LeftOpenShift from "@/components/devices/LeftOpenShift";
import { MODE_LABEL, timeAgo, type DeploymentMode } from "@/lib/devices/states";

// The controls on a device's page (Devices spec v1.0, 9 and 11). Ordinary
// actions sit together; revoking access is apart, behind a confirmation
// that says plainly what it does and what it cannot promise.

const inputCls =
  "h-11 rounded-control border-[1.5px] border-line-brand bg-white px-3 text-[16px] font-normal text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none";

export function StoppedShift(props: Omit<Parameters<typeof LeftOpenShift>[0], "onClosed">) {
  const router = useRouter();
  return <LeftOpenShift {...props} onClosed={() => router.refresh()} />;
}

/** Records Mobile, Smart or Counter on a till that was never asked (0214). */
export function KindPicker({ deviceId, current, fallback }: { deviceId: string; current: DeploymentMode | null; fallback: string | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<DeploymentMode | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(mode: DeploymentMode) {
    setBusy(mode);
    setError(null);
    const r = await callApi("/api/devices/kind", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId, deploymentMode: mode }),
    });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setEditing(false);
    router.refresh();
  }

  if (!editing) {
    return (
      <span className="flex flex-wrap items-center gap-x-2">
        {current ? MODE_LABEL[current] : fallback ?? "Not recorded"}
        <button type="button" onClick={() => setEditing(true)} className="tap min-h-[44px] text-[13px] font-bold text-teal-dark">
          {current ? "Change" : "Say which"}
        </button>
      </span>
    );
  }
  return (
    <span className="mt-1 flex flex-col gap-2">
      <span className="flex flex-wrap gap-2">
        {(Object.keys(MODE_LABEL) as DeploymentMode[]).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={current === m}
            disabled={busy !== null}
            onClick={() => save(m)}
            className={`tap min-h-[44px] rounded-full px-3.5 text-[13px] font-bold disabled:opacity-60 ${current === m ? "bg-teal-800 text-white" : "bg-white text-teal-800 ring-1 ring-line-brand"}`}
          >
            {busy === m ? "Saving..." : MODE_LABEL[m]}
          </button>
        ))}
      </span>
      <button type="button" onClick={() => setEditing(false)} className="tap self-start text-[13px] font-bold text-teal-dark">
        Leave it as it is
      </button>
      {error && <span role="alert" className="text-[13px] font-semibold text-danger-ink">{error}</span>}
    </span>
  );
}

const REASONS: Array<{ key: string; label: string }> = [
  { key: "lost", label: "It was lost or stolen" },
  { key: "replaced", label: "We replaced it" },
  { key: "unused", label: "We no longer use it" },
  { key: "untrusted", label: "I no longer trust it" },
  { key: "other", label: "Another reason" },
];

export function DeviceManagement({
  device,
}: {
  device: { id: string; label: string; queueCount: number; queueReportedAt: string | null; lastContactAt: string | null; hasSession: boolean };
}) {
  const router = useRouter();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(device.label);
  const [revoking, setRevoking] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function rename() {
    setBusy(true);
    setError(null);
    const r = await callApi("/api/devices/rename", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: device.id, label: name }),
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setRenaming(false);
    router.refresh();
  }

  async function revoke() {
    if (!reason) return setError("Say why, so the history makes sense later.");
    setBusy(true);
    setError(null);
    const r = await callApi("/api/devices/pairing-code", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: device.id, reason }),
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setRevoking(false);
    router.refresh();
  }

  const quiet = !device.lastContactAt || Date.now() - new Date(device.lastContactAt).getTime() > 30 * 60_000;

  return (
    <section className="rounded-[18px] border border-line-brand bg-white px-5 py-4">
      <h2 className="mb-2 font-sans text-base font-semibold text-ink-heading">Manage this device</h2>

      {renaming ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            rename();
          }}
          className="flex flex-col gap-2"
        >
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
            What should this till be called?
            <input value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} placeholder="Front counter" autoFocus className={inputCls} />
          </label>
          <p className="text-[12.5px] text-neutral-600">Only the name changes. Receipts already printed keep its till number.</p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className={`${primaryAction} disabled:opacity-60`}>{busy ? "Saving the name..." : "Save the name"}</button>
            <button type="button" onClick={() => setRenaming(false)} className={secondaryAction}>Keep the old name</button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => { setRevoking(false); setError(null); setRenaming(true); }} className={`${secondaryAction} w-full justify-center`}>
          Rename this till
        </button>
      )}

      <p className="mt-3 text-[12.5px] leading-relaxed text-neutral-600">
        Replacing a broken device? Revoke this one, then connect the new device from Devices. Its past sales stay where they are.
      </p>

      <div className="mt-3 border-t border-neutral-100 pt-3">
        {!revoking ? (
          <button
            type="button"
            onClick={() => { setRenaming(false); setError(null); setRevoking(true); }}
            className="tap flex min-h-[44px] w-full items-center justify-center rounded-control border-[1.5px] border-danger-soft/40 bg-white px-4 text-[13.5px] font-bold text-danger-ink hover:border-danger-soft"
          >
            Revoke device access
          </button>
        ) : (
          <div role="dialog" aria-labelledby="revoke-title" className="flex flex-col gap-3 rounded-[14px] bg-danger-tint px-4 py-4">
            <h3 id="revoke-title" className="font-sans text-[15px] font-semibold text-danger-ink">Revoke {device.label}&apos;s access?</h3>
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[13px] text-ink">
              <li>It will no longer be able to act for your business once the restriction reaches it.</li>
              <li>Its past sales, receipts and shifts stay in your records.</li>
              {device.queueReportedAt ? (
                device.queueCount > 0 ? (
                  <li>
                    It last said {device.queueCount} sale{device.queueCount === 1 ? " was" : "s were"} waiting to send, {timeAgo(device.queueReportedAt)}. Sales made before you revoke it can still arrive when it next has network, for up to 14 days.
                  </li>
                ) : (
                  <li>It last said nothing was waiting to send, {timeAgo(device.queueReportedAt)}.</li>
                )
              ) : (
                <li>We cannot confirm whether sales are waiting on it.</li>
              )}
              {quiet && <li>We have not heard from it recently. If it is offline, it will not lock until it reaches the network.</li>}
              {device.hasSession && <li>Its open shift stays open. You can count that drawer from this page afterwards.</li>}
              <li>This cannot be switched back on. To use the device again, connect it as a new till.</li>
            </ul>
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
              Why are you revoking it?
              <select value={reason ?? ""} onChange={(e) => setReason(e.target.value || null)} className={inputCls}>
                <option value="">Pick a reason</option>
                {REASONS.map((r) => (
                  <option key={r.key} value={r.key}>{r.label}</option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={revoke} disabled={busy} className="tap inline-flex min-h-[44px] items-center rounded-control bg-danger-ink px-4 text-[13.5px] font-bold text-white disabled:opacity-60">
                {busy ? "Revoking access..." : "Revoke access"}
              </button>
              <button type="button" onClick={() => setRevoking(false)} className={secondaryAction}>Keep its access</button>
            </div>
          </div>
        )}
      </div>

      {error && <p role="alert" className="mt-3 text-[13px] font-semibold text-danger-ink">{error}</p>}
    </section>
  );
}
