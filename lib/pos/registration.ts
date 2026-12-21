// Terminal-side registration state. The device token lives only on this
// device, in the local store, and is sent as a Bearer credential on sync
// and catalogue calls.

import { apiUrl } from "@/lib/http";
import {
  getAll,
  getMeta,
  put,
  remove,
  replaceCatalogue,
  setMeta,
  STORE,
  type LocalItem,
  type LocalSale,
  type OutboxItem,
} from "./db";
import { secureGet, secureRemove, secureSet } from "./durable";
import { noteCataloguePulled } from "./shelf";

const TOKEN_KEY = "deviceToken";
const DEVICE_KEY = "deviceContext";

export interface ReceiptDetails {
  tradingName: string | null;
  address: string | null;
  phone: string | null;
  tin: string | null;
}

export interface DeviceContext {
  deviceId: string;
  businessId: string;
  locationId: string;
  label: string | null;
  /** The business and the place, as the customer sees them on a receipt. */
  businessName?: string | null;
  locationName?: string | null;
  /** Printed under the name on every receipt (from /api/pos/catalogue). */
  receiptDetails?: ReceiptDetails | null;
  leaseExpiresAt: string;
  /** This till's number within the business. Receipt numbers are built
      from it, so two counters never issue the same one. */
  deviceNumber?: number | null;
}

// The token routes through durable storage: it is the one credential that,
// if lost, takes the till offline until an owner re-pairs it by hand.
export async function getDeviceToken(): Promise<string | undefined> {
  return secureGet<string>(TOKEN_KEY);
}

export async function getDeviceContext(): Promise<DeviceContext | undefined> {
  return getMeta<DeviceContext>(DEVICE_KEY);
}

/**
 * The till as people should read it: whose till, then which one, as in
 * "CLASmart · Tablet". A till's own name ("Phone", "Main") says nothing
 * about the business, and a device that was one business's till looks the
 * same as another's until its PIN fails.
 */
export function tillTitle(context: Pick<DeviceContext, "businessName" | "label"> | undefined | null): string | null {
  if (!context) return null;
  const parts = [context.businessName, context.label].filter((p): p is string => !!p && p.trim() !== "");
  return parts.length ? parts.join(" · ") : null;
}

export async function isRegistered(): Promise<boolean> {
  return Boolean(await getDeviceToken());
}

// A terminal whose lease has run out must reach the server before it can
// sell again (POS-OFF-006). This is what stops a lost till from operating
// indefinitely on its own.
export function leaseExpired(context: DeviceContext | undefined): boolean {
  if (!context) return false;
  return new Date(context.leaseExpiresAt).getTime() < Date.now();
}

export type PairResult =
  | { ok: true; context: DeviceContext }
  | { ok: false; error: string };

export async function pairTerminal(code: string): Promise<PairResult> {
  try {
    const response = await fetch(apiUrl("/api/pos/pair"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        deviceFingerprint: await deviceFingerprint(),
        model: navigator.userAgent.slice(0, 120),
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      return { ok: false, error: data.error ?? "We could not set up this till. Try again." };
    }

    const context: DeviceContext = {
      deviceId: data.deviceId,
      businessId: data.businessId,
      locationId: data.locationId,
      label: data.label ?? null,
      leaseExpiresAt: data.leaseExpiresAt,
      deviceNumber: data.deviceNumber ?? null,
    };
    await secureSet(TOKEN_KEY, data.token);
    await setMeta(DEVICE_KEY, context);
    return { ok: true, context };
  } catch {
    return {
      ok: false,
      error: "We could not reach the network. This till needs network once to set up.",
    };
  }
}

// "Sell from this phone": the signed-in owner or manager makes the phone in
// their hand a till in one request (api/devices/this-phone), with no code to
// read off one screen and type into another. Stored exactly as pairTerminal
// stores a paired till.
export async function pairThisPhone(businessId: string, locationId: string): Promise<PairResult> {
  try {
    const response = await fetch(apiUrl("/api/devices/this-phone"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessId,
        locationId,
        label: "Phone",
        deviceFingerprint: await deviceFingerprint(),
        model: navigator.userAgent.slice(0, 120),
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      return { ok: false, error: data.error ?? "We could not set up this phone just now. Tap again in a moment." };
    }
    const context: DeviceContext = {
      deviceId: data.deviceId,
      businessId: data.businessId,
      locationId: data.locationId,
      label: "Phone",
      leaseExpiresAt: data.leaseExpiresAt,
      deviceNumber: data.deviceNumber ?? null,
    };
    await secureSet(TOKEN_KEY, data.token);
    await setMeta(DEVICE_KEY, context);
    return { ok: true, context };
  } catch {
    return {
      ok: false,
      error: "We could not reach the network. This phone needs network once to become a till.",
    };
  }
}

// Pulls prices and stock for this till's business and location. Called
// after pairing and on each successful sync window (POS-SYN-007).
export async function pullCatalogue(): Promise<{ ok: boolean; count: number }> {
  const token = await getDeviceToken();
  if (!token) return { ok: false, count: 0 };

  // Taken before asking: a sale the office accepts after this moment may not
  // be in the counts that come back, so the shelf keeps taking it off.
  const askedAt = new Date().toISOString();
  try {
    const response = await fetch(apiUrl("/api/pos/catalogue"), {
      headers: { Authorization: `Bearer ${token}` },
      // The till is asking precisely because it wants to know what changed.
      cache: "no-store",
    });
    await noteTillAnswer(response);
    if (!response.ok) return { ok: false, count: 0 };

    const data = (await response.json()) as {
      items: LocalItem[];
      incoming?: unknown[];
      leaseExpiresAt: string;
      label: string | null;
      businessName?: string | null;
      locationName?: string | null;
      receiptDetails?: ReceiptDetails | null;
      deviceNumber?: number | null;
      receiptSeqHigh?: number;
    };
    // Barcodes attached at the counter but not yet accepted by the server
    // are re-applied on top of what the server sent. Without this a refresh
    // silently undoes the cashier's work: they attach a code, the catalogue
    // pulls a few minutes later, and the till stops recognising the product
    // again until the queue happens to drain.
    await replaceCatalogue(applyPendingBarcodes(data.items, await pendingBarcodes()));
    await noteCataloguePulled(askedAt);
    // Goods on the way here (0131). Older servers send nothing; keep what
    // the till already knew rather than forgetting it.
    if (Array.isArray(data.incoming)) await setMeta("incoming", data.incoming);

    // Never go backwards: a till mid-day knows better than the server, which
    // has only seen what reached it. Only a counter that fell behind is
    // caught up, which is exactly the cleared-storage case.
    if (typeof data.receiptSeqHigh === "number" && data.receiptSeqHigh > 0) {
      const localSeq = (await getMeta<number>("receiptSeq")) ?? 0;
      if (data.receiptSeqHigh > localSeq) {
        await setMeta("receiptSeq", data.receiptSeqHigh);
      }
    }

    const context = await getDeviceContext();
    if (context) {
      await setMeta(DEVICE_KEY, {
        ...context,
        leaseExpiresAt: data.leaseExpiresAt,
        label: data.label ?? context.label,
        businessName: data.businessName ?? context.businessName ?? null,
        locationName: data.locationName ?? context.locationName ?? null,
        // Older servers send nothing: keep what the till knew.
        receiptDetails: data.receiptDetails ?? context.receiptDetails ?? null,
        // Tills paired before numbering existed pick theirs up here.
        deviceNumber: data.deviceNumber ?? context.deviceNumber ?? null,
      });
    }
    return { ok: true, count: data.items.length };
  } catch {
    return { ok: false, count: 0 };
  }
}

// Clears device credentials, to set the device up as another till. Completed
// sales stay on the device as the merchant's record.
export async function clearRegistration(): Promise<void> {
  await secureRemove(TOKEN_KEY);
  await setMeta(DEVICE_KEY, undefined);
  await setMeta(STOPPED_KEY, undefined);
  // Everything below belongs to the till this device was. Kept here as plain
  // keys rather than through lib/pos/customers and lib/pos/staff, which
  // import this file.
  await setMeta("customers", undefined);
  await setMeta("refundDecisions", undefined);
  await setMeta("staffRoster", undefined);
  // A sale kept for whoever locked the till this device was.
  await setMeta("lockedSales", undefined);
}

export type LeaveResult = { ok: true } | { ok: false; reason: "shift_open" | "no_network" };

// This device stops being the till it is, to be set up as another one (a
// pairing link opened on a till already set up, or "Set up as a different
// till" on the PIN screen). The caller has already made sure nothing is
// waiting to send.
//
// The server is told first, so the old till is retired on Devices rather
// than left "active" with no device behind it. That needs network, which
// pairing the new till needs anyway. An open shift must be closed first:
// the drawer is counted on the till it was opened on, and a shift left open
// on the server would never close.
export async function leaveThisTill(cashierMembershipId?: string): Promise<LeaveResult> {
  const shift = await getAll<{ id: string; held?: unknown; closed?: boolean }>(STORE.shift);
  // Closing a shift keeps its row ("active", closed: true) for the close
  // screen and the next open to read. Only a row not marked closed is an
  // open shift. Checking the id alone refused every till that had ever
  // closed a shift, so none of them could be set up as another till
  // (found 17 December 2026 on CLASmart's Tablet).
  if (shift.some((row) => row.id === "active" && !row.closed)) return { ok: false, reason: "shift_open" };

  const token = await getDeviceToken();
  if (token) {
    try {
      const response = await fetch(apiUrl("/api/pos/retire"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ cashierMembershipId }),
      });
      // 401 is a till already stopped or retired: nothing left to set aside.
      if (!response.ok && response.status !== 401) return { ok: false, reason: "no_network" };
    } catch {
      return { ok: false, reason: "no_network" };
    }
  }

  // Parked baskets belong to the till this device was.
  for (const row of shift) await remove(STORE.shift, row.id);
  await setMeta("activeCashier", undefined);
  await clearRegistration();
  return { ok: true };
}

// A stopped till.
//
// The owner stops a till from Devices, and from then on every till route
// answers 401. The till used to notice only when somebody tapped the sync
// pill with sales waiting, and forgot again on a reload, so a stopped till
// went on selling for up to its whole 14 day lease. Now any 401 from any
// till route marks it stopped, on disk, and the till locks.
//
// It is undone by any call the server accepts, so a 401 that was not really
// a stop (an edge or a deploy answering oddly) costs one "Check again".
const STOPPED_KEY = "tillStopped";
export const TILL_STATUS_EVENT = "pos:till-status";

export async function isStopped(): Promise<boolean> {
  return Boolean(await getMeta<string>(STOPPED_KEY));
}

export async function markStopped(): Promise<void> {
  const already = await isStopped();
  if (!already) await setMeta(STOPPED_KEY, new Date().toISOString());
  // Nothing personal stays on a device the owner no longer trusts: not the
  // customers' numbers, not the staff PIN hashes, not who was signed in.
  await setMeta("customers", undefined);
  await setMeta("staffRoster", undefined);
  await setMeta("activeCashier", undefined);
  if (!already) announce();
}

export async function markActive(): Promise<void> {
  if (!(await isStopped())) return;
  await setMeta(STOPPED_KEY, undefined);
  announce();
}

function announce() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(TILL_STATUS_EVENT));
}

/** Reads a till route's answer for what it says about the till itself. */
export async function noteTillAnswer(response: Response): Promise<void> {
  if (response.status === 401) await markStopped();
  else if (response.ok) await markActive();
}

export interface UnsentFromStoppedTill {
  clientRef: string;
  kind: OutboxItem["kind"];
  receiptNumber?: string;
  total?: number;
  createdAt: string;
  payload: unknown;
}

/** What a stopped till still holds that never reached the office. */
export async function unsentHere(): Promise<Array<{ receiptNumber: string; total: number }>> {
  const queued = (await getAll<OutboxItem>(STORE.outbox)).filter((i) => i.state !== "synced");
  const sales = new Map((await getAll<LocalSale>(STORE.sales)).map((s) => [s.clientRef, s]));
  return queued
    .filter((i) => i.kind === "sale.completed")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((i) => {
      const sale = sales.get(i.clientRef);
      return { receiptNumber: sale?.receiptNumber ?? i.clientRef, total: sale?.total ?? 0 };
    });
}

// Setting a stopped till up again. What it never sent cannot go now: the
// server refuses this device, and sending it under the next till's token
// could put it in a different business. So it leaves the queue, is kept on
// the device under its own key with the sales marked "not sent", and the
// shift, the cashier and the parked baskets of the stopped till go with it.
export async function setAsideForNewTill(): Promise<void> {
  const queued = (await getAll<OutboxItem>(STORE.outbox)).filter((i) => i.state !== "synced");
  const sales = new Map((await getAll<LocalSale>(STORE.sales)).map((s) => [s.clientRef, s]));
  const kept = (await getMeta<UnsentFromStoppedTill[]>(UNSENT_KEY)) ?? [];
  for (const item of queued) {
    const sale = item.kind === "sale.completed" ? sales.get(item.clientRef) : undefined;
    kept.push({
      clientRef: item.clientRef,
      kind: item.kind,
      receiptNumber: sale?.receiptNumber,
      total: sale?.total,
      createdAt: item.createdAt,
      payload: item.payload,
    });
    if (sale) await put(STORE.sales, { ...sale, notSent: true });
    await remove(STORE.outbox, item.clientRef);
  }
  await setMeta(UNSENT_KEY, kept);
  // The shift store holds the open shift and the parked baskets (lib/pos/held).
  for (const row of await getAll<{ id: string }>(STORE.shift)) await remove(STORE.shift, row.id);
  await setMeta("activeCashier", undefined);
}
const UNSENT_KEY = "unsentFromStoppedTill";

async function deviceFingerprint(): Promise<string> {
  const existing = await getMeta<string>("deviceFingerprint");
  if (existing) return existing;
  const generated =
    globalThis.crypto?.randomUUID?.() ?? `fp-${Date.now()}-${Math.random()}`;
  await setMeta("deviceFingerprint", generated);
  return generated;
}

// Keeping the shelf current.
//
// The catalogue used to be pulled once, when the till booted, and never
// again. An owner adding a product or changing a price on their phone would
// watch the counter keep selling yesterday's list until somebody thought to
// reload the page, which is not a thing anyone in a shop thinks to do.
//
// Refreshes are driven by the moments that matter rather than by a fast
// timer: coming back online, and returning to the till, which is exactly
// when someone has just finished changing something elsewhere. The interval
// is deliberately slow, because a full catalogue pull costs the merchant
// data and most minutes of a shift change nothing.
const REFRESH_MS = 10 * 60 * 1000;

export function startCatalogueRefresh(
  onRefreshed: (count: number) => void
): () => void {
  if (typeof window === "undefined") return () => {};

  let running = false;
  const run = async () => {
    if (running || !navigator.onLine) return;
    running = true;
    try {
      const { ok, count } = await pullCatalogue();
      if (ok) onRefreshed(count);
    } catch {
      // The till keeps its last known catalogue, which is the whole point.
    } finally {
      running = false;
    }
  };

  window.addEventListener("online", run);
  window.addEventListener("focus", run);
  const timer = window.setInterval(run, REFRESH_MS);

  return () => {
    window.removeEventListener("online", run);
    window.removeEventListener("focus", run);
    window.clearInterval(timer);
  };
}

interface PendingBarcode {
  itemId: string;
  barcode: string;
}

async function pendingBarcodes(): Promise<PendingBarcode[]> {
  try {
    const rows = await getAll<OutboxItem>(STORE.outbox);
    return rows
      .filter((r) => r.kind === "catalogue.barcode.attached" && r.state !== "synced")
      .map((r) => r.payload as PendingBarcode)
      .filter((p) => p && p.itemId && p.barcode);
  } catch {
    return [];
  }
}

function applyPendingBarcodes(
  items: LocalItem[],
  pending: PendingBarcode[]
): LocalItem[] {
  if (pending.length === 0) return items;
  const byItem = new Map(pending.map((p) => [p.itemId, p.barcode]));
  return items.map((item) =>
    byItem.has(item.id) ? { ...item, barcode: byItem.get(item.id) as string } : item
  );
}
