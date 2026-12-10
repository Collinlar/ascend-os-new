"use client";

import { useState } from "react";
import { callApi } from "@/lib/http";
import { useRouter } from "next/navigation";
import { formatGHS } from "@/lib/money";
import { EmptyState, Panel, primaryAction, secondaryAction } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import ThisPhoneTill from "@/components/pos/ThisPhoneTill";

export interface DeviceRow {
  id: string;
  label: string;
  /** The place this till sells from. */
  place: string | null;
  status: string;
  /** terminal (a dedicated till) or business_mobile (a phone). */
  mode: string;
  model: string | null;
  serial: string | null;
  lastSyncAt: string | null;
  pendingCount: number;
  leaseExpiresAt: string | null;
  /** What this till has rung up today. */
  takingsToday: number;
  /** Whether somebody has a shift open on it right now. */
  selling: boolean;
  /** A shift still open on a till that was stopped: only the office can close it now. */
  leftOpen?: { shiftId: string; openedAt: string; cashier: string | null; expectedCash: number } | null;
}

const STATUS_LABEL: Record<string, string> = {
  registered: "Waiting for first sale",
  active: "Selling",
  revoked: "Stopped",
  retired: "Retired",
};

export default function DeviceManager({
  businessId,
  locations,
  devices,
}: {
  businessId: string;
  /** The places a till can be set up for. */
  locations: Array<{ id: string; name: string }>;
  devices: DeviceRow[];
}) {
  const router = useRouter();
  const [code, setCode] = useState<string | null>(null);
  // With more than one place, which one the new till is for. Asked before
  // the code is made, because the till is bound to its place for good.
  const [choosingPlace, setChoosingPlace] = useState(false);
  // The "Sell from this phone" offer is on screen: the code button steps back.
  const [oneTap, setOneTap] = useState(false);
  const [codePlace, setCodePlace] = useState<string | null>(null);
  // What the server named the new till: numbered within its place.
  const [codeName, setCodeName] = useState<string | null>(null);
  const manyPlaces = locations.length > 1;
  // Name each till's place whenever there is more than one to tell apart.
  const showPlace = manyPlaces || new Set(devices.map((d) => d.place)).size > 1;
  const [copied, setCopied] = useState(false);

  // The address the new device has to open. Built from wherever this
  // dashboard is being used, so it is right on localhost and in production
  // without anything being configured.
  const tillUrl =
    typeof window === "undefined"
      ? "/pos"
      : `${window.location.origin}/pos${code ? `?code=${encodeURIComponent(code)}` : ""}`;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  // Which till is being renamed, and the name being typed.
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  // Stopped tills pile up with every swap and every lost phone. They stay on
  // record, out of the way, unless one still has a drawer to count.
  const [showStopped, setShowStopped] = useState(false);
  const isStopped = (d: DeviceRow) => d.status === "revoked" || d.status === "retired";
  const tucked = devices.filter((d) => isStopped(d) && !d.leftOpen);
  const shown = showStopped ? devices : devices.filter((d) => !isStopped(d) || d.leftOpen);

  function startSetup() {
    if (locations.length === 0) {
      setError("Add a place to your business first, then set up its till.");
      return;
    }
    setError(null);
    if (manyPlaces) setChoosingPlace(true);
    else generateCode(locations[0]);
  }

  async function generateCode(place: { id: string; name: string }) {
    setBusy(true);
    setError(null);
    try {
      // The server names it, numbered within the place (lib/pos/till-names).
      const result = await callApi<{ code: string; label?: string }>("/api/devices/pairing-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId, locationId: place.id }),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setChoosingPlace(false);
      setCodePlace(place.name);
      setCodeName(result.data.label ?? null);
      setCode(result.data.code);
    } finally {
      setBusy(false);
    }
  }

  function startRename(device: DeviceRow) {
    setConfirming(null);
    setRenameError(null);
    setNewName(device.label);
    setRenaming(device.id);
  }

  async function saveName(deviceId: string) {
    setBusy(true);
    setRenameError(null);
    const result = await callApi<{ renamed: boolean; label: string }>("/api/devices/rename", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId, label: newName }),
    });
    setBusy(false);
    if (!result.ok) {
      setRenameError(result.error);
      return;
    }
    setRenaming(null);
    router.refresh();
  }

  async function stopDevice(deviceId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/devices/pairing-code", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "We could not stop that till. Tap again.");
        return;
      }
      setConfirming(null);
      router.refresh();
    } catch {
      setError("We could not reach the network just now. Tap again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <p className="rounded-panel bg-gold-light px-4 py-3 text-sm font-semibold text-gold-ink">
          {error}
        </p>
      )}

      {code ? (
        <div className="rounded-[18px] border border-teal-pale bg-teal-light px-5 py-6 text-center">
          {/* A code alone is not instructions. The device that needs it has
              never been told to open the till, and its owner is standing in
              front of a marketing page wondering where to type. */}
          {(codeName || (manyPlaces && codePlace)) && (
            <p className="mb-3 text-sm text-teal-dark">
              {codeName ? <span className="font-semibold">{codeName}</span> : "This till"}
              {manyPlaces && codePlace ? (
                <>
                  {" "}will sell at <span className="font-semibold">{codePlace}</span>, from its stock.
                </>
              ) : (
                ". You can rename it once it is set up."
              )}
            </p>
          )}
          <p className="text-sm font-semibold text-teal-dark">
            On the other device, open this address
          </p>
          <p className="num mt-2 break-all rounded-panel bg-white px-3 py-2 text-sm text-ink">
            {tillUrl}
          </p>

          <p className="mt-4 text-sm text-teal-dark">then type this code</p>
          <p className="mt-1 text-4xl font-semibold tracking-widest text-teal-dark">
            {code}
          </p>
          <p className="mt-3 text-sm text-teal-dark">
            It works once, for 30 minutes. We will not show it again.
          </p>

          <button
            onClick={() => {
              navigator.clipboard?.writeText(tillUrl).then(
                () => setCopied(true),
                () => setCopied(false)
              );
            }}
            className="tap mt-4 rounded-control border border-teal px-4 py-2 text-sm font-semibold text-teal-dark"
          >
            {copied ? "Link copied" : "Copy the link"}
          </button>

          <p className="mt-3 text-xs text-teal-dark">
            Opening that link on this device would turn this one into the new
            till instead.
          </p>

          <button
            onClick={() => {
              setCode(null);
              setCodePlace(null);
              router.refresh();
            }}
            className="tap mt-4 text-sm font-semibold text-teal-dark underline"
          >
            The new till is set up
          </button>
        </div>
      ) : choosingPlace ? (
        <div className="rounded-[18px] border border-teal-pale bg-teal-light px-5 py-5">
          <p className="text-sm font-semibold text-teal-dark">Which place is this till for?</p>
          <p className="mt-1 text-sm text-teal-dark">
            It sells that place&apos;s stock, and its sales count there. This cannot be changed later.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {locations.map((place) => (
              <button
                key={place.id}
                onClick={() => generateCode(place)}
                disabled={busy}
                className="tap rounded-control border border-teal bg-white px-4 text-sm font-semibold text-teal-dark disabled:opacity-60"
              >
                {place.name}
              </button>
            ))}
          </div>
          <button
            onClick={() => setChoosingPlace(false)}
            disabled={busy}
            className="tap mt-3 text-sm font-semibold text-teal-dark underline"
          >
            Not now
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <ThisPhoneTill onShown={() => setOneTap(true)} />
        <div className="flex justify-end">
          <button onClick={startSetup} disabled={busy} className={`${oneTap ? secondaryAction : primaryAction} w-full justify-center disabled:opacity-60 sm:w-auto`}>
            <Icon name="plus" size={16} />
            {busy ? "Creating your code..." : "Set up a new till"}
          </button>
        </div>
        </div>
      )}

      {devices.length > 0 && shown.length === 0 ? (
        <EmptyState
          title="No working tills right now."
          detail={`Every till you set up has been stopped. Set up a new one above, or show the ${tucked.length} stopped below.`}
        />
      ) : devices.length === 0 ? (
        <EmptyState
          title="No tills set up yet."
          detail="Create a code above, then type it on the selling device."
        />
      ) : (
        <Panel>
          <div
            aria-hidden
            className={`hidden bg-neutral-50 px-5 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-neutral-500 ${COLS}`}
          >
            <span>Device</span>
            <span>Kind</span>
            <span className="text-right">Today</span>
            <span>Last sync</span>
            <span>Status</span>
            <span />
          </div>
          {shown.map((device, i) => {
            const stopped = device.status === "revoked" || device.status === "retired";
            const chip = statusChip(device, stopped);
            const phone = device.mode === "business_mobile";
            return (
              <div key={device.id} className={i > 0 ? "border-t border-neutral-100" : "lg:border-t lg:border-neutral-100"}>
                <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3 text-[13.5px] ${COLS}`}>
                  <div className={`flex min-w-0 basis-full items-center gap-3 lg:basis-auto ${stopped ? "opacity-60" : ""}`}>
                    <span
                      aria-hidden
                      className="flex h-10 w-10 flex-none items-center justify-center rounded-[10px] bg-teal-50 text-teal-800"
                    >
                      <Icon name={phone ? "phone" : "device"} />
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-[14px] font-semibold text-ink">{device.label}</span>
                      <span className="truncate text-xs text-neutral-500">
                        {[showPlace ? device.place : null, shortModel(device.model), device.serial].filter(Boolean).join(" · ") || (phone ? "A phone" : "A till")}
                        <span className="lg:hidden">
                          {" · "}
                          {device.lastSyncAt ? `last sent ${timeAgo(device.lastSyncAt)}` : "never sent a sale"}
                          {" · "}
                          {formatGHS(device.takingsToday)} today
                        </span>
                      </span>
                    </span>
                  </div>
                  <span className="hidden text-neutral-600 lg:block">
                    <span className="sr-only">Kind: </span>
                    {phone ? "Phone" : "Till"}
                  </span>
                  <span className="num hidden text-right font-semibold text-ink lg:block">
                    <span className="sr-only">Today: </span>
                    {formatGHS(device.takingsToday)}
                  </span>
                  <span className="hidden text-neutral-600 lg:block">
                    <span className="sr-only">Last sync: </span>
                    {device.lastSyncAt ? timeAgo(device.lastSyncAt) : "Never"}
                  </span>
                  <span className="flex-none">
                    <span className="sr-only">Status: </span>
                    <span className={`whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11.5px] font-bold ${chip.cls}`}>{chip.text}</span>
                  </span>
                  <span className="ml-auto flex flex-none flex-wrap justify-end gap-2 lg:ml-0">
                    {renaming !== device.id && confirming !== device.id && (
                      <button
                        onClick={() => startRename(device)}
                        className="tap flex items-center rounded-control border border-line-brand px-3.5 text-[13px] font-bold text-teal-800 hover:border-teal-brand"
                      >
                        Rename
                      </button>
                    )}
                    {!stopped && confirming !== device.id && renaming !== device.id && (
                      <button
                        onClick={() => setConfirming(device.id)}
                        className="tap flex items-center rounded-control border border-line-brand px-3.5 text-[13px] font-bold text-danger-ink hover:border-danger-soft"
                      >
                        Stop this till
                      </button>
                    )}
                  </span>
                </div>
                {renaming === device.id && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveName(device.id);
                    }}
                    className="flex flex-wrap items-end justify-end gap-2 px-5 pb-3"
                  >
                    <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-[13px] font-semibold text-ink sm:flex-none">
                      What should this till be called?
                      <input
                        value={newName}
                        onChange={(e) => setNewName(e.target.value.slice(0, 40))}
                        placeholder="Front counter"
                        autoFocus
                        className="h-11 rounded-control border-[1.5px] border-line-brand bg-white px-3 text-[16px] font-normal text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none"
                      />
                    </label>
                    <button type="submit" disabled={busy} className={`${primaryAction} disabled:opacity-60`}>
                      {busy ? "Saving the name..." : "Save the name"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenaming(null)}
                      className="tap flex items-center rounded-control border border-line-brand px-3.5 text-[13px] font-bold text-teal-800"
                    >
                      Keep the old name
                    </button>
                    {renameError && (
                      <p className="basis-full text-right text-[13px] font-semibold text-danger-ink" role="alert">
                        {renameError}
                      </p>
                    )}
                  </form>
                )}
                {stopped && device.leftOpen && (
                  <LeftOpenShift device={device} shift={device.leftOpen} onClosed={() => router.refresh()} />
                )}
                {!stopped && confirming === device.id && (
                  <div className="flex flex-wrap items-center justify-end gap-2 px-5 pb-3">
                    <span className="text-[13px] text-neutral-600">
                      Stop {device.label}? It locks the next time it reaches the network, and cannot be switched back on.
                      {" "}Sales it made before you stop it still come in when it next has network, for up to 14 days.
                      {device.pendingCount > 0 ? ` It last said ${device.pendingCount} sale${device.pendingCount === 1 ? " was" : "s were"} waiting to send.` : ""}
                    </span>
                    <button
                      onClick={() => stopDevice(device.id)}
                      disabled={busy}
                      className="tap flex items-center rounded-control bg-danger-tint px-3.5 text-[13px] font-bold text-danger-ink disabled:opacity-60"
                    >
                      {busy ? "Stopping it..." : "Yes, stop it"}
                    </button>
                    <button
                      onClick={() => setConfirming(null)}
                      className="tap flex items-center rounded-control border border-line-brand px-3.5 text-[13px] font-bold text-teal-800"
                    >
                      Keep it
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </Panel>
      )}

      {tucked.length > 0 && (
        <button onClick={() => setShowStopped((v) => !v)} className={secondaryAction}>
          {showStopped
            ? "Hide stopped tills"
            : `Show ${tucked.length} stopped till${tucked.length === 1 ? "" : "s"}`}
        </button>
      )}
    </div>
  );
}

function timeAgo(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return `${Math.round(hours / 24)} days ago`;
}

// The design's device table, from 1024px: device, kind, today, last sync,
// status, and the way to stop it.
const COLS = "lg:grid lg:grid-cols-[minmax(0,1fr)_80px_120px_120px_150px_220px] lg:items-center lg:gap-4";

function statusChip(device: DeviceRow, stopped: boolean): { text: string; cls: string } {
  if (stopped) {
    // What it last said it still held. A stopped till can never send it, so
    // the owner needs to know how many sales to ask the cashier about.
    const label = STATUS_LABEL[device.status] ?? "Stopped";
    return {
      text: device.pendingCount > 0 ? `${label}, ${device.pendingCount} unsent` : label,
      cls: "bg-danger-tint text-danger-ink",
    };
  }
  if (device.pendingCount > 0) return { text: `${device.pendingCount} unsent`, cls: "bg-gold-100 text-gold-700" };
  if (device.selling) return { text: "Selling now", cls: "bg-success-tint text-success-ink" };
  if (device.status === "registered") return { text: "Waiting for first sale", cls: "bg-info-light text-info-ink" };
  return { text: "Not open", cls: "bg-neutral-100 text-neutral-700" };
}

// A till that runs in a browser reports its whole user-agent string as its
// model ("Mozilla/5.0 (Windows NT 10.0; Win64; x64)..."), which says nothing
// to an owner. Name the browser and the system instead. A real model from a
// native shell ("Sunmi V2s") is short and is shown as it is.
function shortModel(model: string | null): string | null {
  if (!model || !/^Mozilla\//.test(model)) return model;
  const system = /Android/.test(model)
    ? "Android"
    : /iPhone|iPad/.test(model)
      ? "iPhone or iPad"
      : /Windows/.test(model)
        ? "Windows"
        : /Mac OS X/.test(model)
          ? "Mac"
          : /Linux/.test(model)
            ? "Linux"
            : null;
  const browser = /Edg\//.test(model)
    ? "Edge"
    : /Chrome\//.test(model)
      ? "Chrome"
      : /Firefox\//.test(model)
        ? "Firefox"
        : /Safari\//.test(model)
          ? "Safari"
          : "A browser";
  return system ? `${browser} on ${system}` : browser;
}

// A stopped till's shift, counted from the office. The till cannot be used
// to close it any more (app/api/devices/close-shift).
function LeftOpenShift({
  device,
  shift,
  onClosed,
}: {
  device: DeviceRow;
  shift: NonNullable<DeviceRow["leftOpen"]>;
  onClosed: () => void;
}) {
  const [counting, setCounting] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const counted = amount.trim() === "" ? null : Number(amount);
  const off = counted === null || !Number.isFinite(counted) ? 0 : Math.round((counted - shift.expectedCash) * 100) / 100;
  const whose = shift.cashier ? `${shift.cashier}'s shift` : "A shift";
  const opened = new Date(shift.openedAt).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  async function close(withCount: boolean) {
    if (withCount && (counted === null || !Number.isFinite(counted) || counted < 0)) {
      setError("Enter what is in the drawer, like 250 or 250.50.");
      return;
    }
    setBusy(true);
    setError(null);
    const result = await callApi<{ expectedCash: number; difference: number | null }>("/api/devices/close-shift", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shiftId: shift.shiftId, declaredCash: withCount ? counted : null, note }),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const d = result.data.difference;
    setDone(
      d === null
        ? "Shift closed without a count."
        : d === 0
          ? "Shift closed. The drawer balanced."
          : `Shift closed. The drawer was ${formatGHS(Math.abs(d))} ${d < 0 ? "short" : "over"}.`
    );
    onClosed();
  }

  if (done) {
    return <p className="mx-5 mb-3 rounded-panel bg-teal-50 px-4 py-3 text-[13.5px] font-semibold text-teal-800" role="status">{done}</p>;
  }

  return (
    <div className="mx-5 mb-3 rounded-panel bg-gold-light px-4 py-3 text-[13.5px] text-gold-ink">
      <p className="font-bold">
        {whose} on {device.label} was left open when the till was stopped.
      </p>
      <p className="mt-1">
        Opened {opened}. The drawer should hold <span className="num font-bold">{formatGHS(shift.expectedCash)}</span>.
        {device.pendingCount > 0
          ? ` The till last said ${device.pendingCount} sale${device.pendingCount === 1 ? " was" : "s were"} waiting to send. If they still come in, this shift's figures are worked out again.`
          : ""}
      </p>

      {!counting ? (
        <button onClick={() => setCounting(true)} className={`${secondaryAction} mt-3`}>
          Count this drawer
        </button>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          <label className="flex flex-col gap-1 font-semibold">
            What is in the drawer, in GHS?
            <input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
              placeholder={shift.expectedCash.toFixed(2)}
              className="num h-11 w-40 rounded-control border-[1.5px] border-line-brand bg-white px-3 text-[16px] font-normal text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none"
            />
          </label>
          {counted !== null && off !== 0 && (
            <label className="flex flex-col gap-1 font-semibold">
              {formatGHS(Math.abs(off))} {off < 0 ? "short" : "over"}. Do you know why?
              <input
                value={note}
                onChange={(e) => setNote(e.target.value.slice(0, 300))}
                placeholder="A refund handed back, change given wrong..."
                className="h-11 rounded-control border-[1.5px] border-line-brand bg-white px-3 text-[16px] font-normal text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none"
              />
            </label>
          )}
          {error && <p className="font-semibold text-danger-ink" role="alert">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button onClick={() => close(true)} disabled={busy} className={`${primaryAction} disabled:opacity-60`}>
              {busy ? "Closing the shift..." : "Close the shift with this count"}
            </button>
            <button onClick={() => close(false)} disabled={busy} className={`${secondaryAction} disabled:opacity-60`}>
              I cannot count this drawer
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
