// Receipt printers the till reaches directly, without a driver (Collins,
// 21 Dec: use the printers most shops in Ghana use).
//
// What is on counters in Ghana, and how each is reached:
// - USB 58mm and 80mm thermal printers sold in Accra and Kumasi markets:
//   Xprinter XP-58 and XP-80 series, and the unbranded "POS-58" and "POS-80"
//   (often a Winbond, STM or GD32 chip inside), Gprinter, Rongta, and
//   Epson TM-T20 and TM-T82 in bigger shops. All speak ESC/POS. From Chrome
//   on Android (an OTG cable) WebUSB reaches them. On a Windows computer the
//   printer's driver holds it, so it stays on the computer's print option.
// - Portable Bluetooth 58mm printers carried by sellers and riders: PT-210,
//   Goojprt MTP-II, MPT-II, Xprinter portables and their clones. Most are
//   dual mode and offer BLE on one of a few known services, which Web
//   Bluetooth reaches. A printer that only speaks Bluetooth Classic cannot
//   be reached from a browser; it needs the Ascend app for Android.
// - Cash drawers with an RJ11 plug go into the printer and open with the
//   printer's drawer pulse, so they work through either.
//
// The status a printer answers (ESC/POS DLE EOT) is read over USB, where the
// printer has a way back. Bluetooth printers rarely answer, so for those the
// till only knows connected or not.

import { drawerKickBytes, encodeReceipt } from "./escpos";
import type { PrinterAdapter, PrintResult } from "./types";
import type { ReceiptDoc } from "../receipt";

// --- The little of WebUSB and Web Bluetooth used here (no type package) ---
interface UsbEndpoint { endpointNumber: number; direction: "in" | "out"; type: "bulk" | "interrupt" | "isochronous" }
interface UsbAlternate { interfaceClass: number; endpoints: UsbEndpoint[] }
interface UsbInterface { interfaceNumber: number; alternate: UsbAlternate }
interface UsbConfiguration { interfaces: UsbInterface[] }
interface UsbDevice {
  vendorId: number;
  productId: number;
  serialNumber?: string;
  productName?: string;
  manufacturerName?: string;
  opened: boolean;
  configuration: UsbConfiguration | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(n: number): Promise<void>;
  claimInterface(n: number): Promise<void>;
  transferOut(ep: number, data: BufferSource): Promise<{ status: string }>;
  transferIn(ep: number, length: number): Promise<{ status: string; data?: DataView }>;
}
interface Usb extends EventTarget {
  requestDevice(o: { filters: Array<Record<string, number>> }): Promise<UsbDevice>;
  getDevices(): Promise<UsbDevice[]>;
}
interface GattCharacteristic {
  uuid: string;
  properties: { write: boolean; writeWithoutResponse: boolean };
  writeValueWithoutResponse?(v: BufferSource): Promise<void>;
  writeValueWithResponse?(v: BufferSource): Promise<void>;
  writeValue(v: BufferSource): Promise<void>;
}
interface GattService { uuid: string; getCharacteristics(): Promise<GattCharacteristic[]> }
interface GattServer { connected: boolean; connect(): Promise<GattServer>; disconnect(): void; getPrimaryServices(): Promise<GattService[]> }
interface BtDevice extends EventTarget { id: string; name?: string; gatt?: GattServer }
interface Bluetooth {
  requestDevice(o: { filters?: Array<Record<string, unknown>>; acceptAllDevices?: boolean; optionalServices?: string[] }): Promise<BtDevice>;
  getDevices?(): Promise<BtDevice[]>;
}
const nav = () => (typeof navigator !== "undefined" ? (navigator as unknown as { usb?: Usb; bluetooth?: Bluetooth }) : {});

// --- What Ghanaian counters have ---

/** USB makers of the receipt printers sold in Ghana, for a name when the printer gives none. */
export const USB_PRINTER_MAKERS: Record<number, string> = {
  0x0483: "POS-58 or POS-80 receipt printer",
  0x0416: "POS-58 or POS-80 receipt printer",
  0x28e9: "Xprinter receipt printer",
  0x1fc9: "Xprinter receipt printer",
  0x6868: "Gprinter receipt printer",
  0x0fe6: "Receipt printer",
  0x04b8: "Epson TM receipt printer",
  0x0dd4: "Receipt printer",
  0x154f: "SNBC receipt printer",
  0x1504: "Bixolon receipt printer",
  0x0519: "Star receipt printer",
};

/** BLE services the portable 58mm printers offer (PT-210, MTP-II, Xprinter portables and clones). */
export const BLE_PRINTER_SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "0000fee7-0000-1000-8000-00805f9b34fb",
];
/** Names these printers show when pairing. */
const BLE_NAME_PREFIXES = ["PT-", "MTP", "MPT", "XP-", "Printer", "BlueTooth Printer", "BT Printer", "RPP", "POS", "Inner", "QS", "JP"];

export type DirectConnection = "usb" | "bluetooth";

export interface PrinterStatus {
  /** The printer answered at all. */
  answered: boolean;
  paper: "ok" | "low" | "out" | "unknown";
  cover: "closed" | "open" | "unknown";
  drawer: "open" | "closed" | "unknown";
}

export interface DirectState {
  /** idle: none set up. ready: connected. lost: set up, not reachable now. */
  state: "idle" | "ready" | "lost";
  connection?: DirectConnection;
  name?: string;
  /** usb: vendor:product:serial. bluetooth: the browser's id for it. */
  key?: string;
  status?: PrinterStatus;
  checkedAt?: number;
}

interface Link {
  connection: DirectConnection;
  name: string;
  key: string;
  write(bytes: Uint8Array): Promise<void>;
  /** USB only, null where the printer has no way back. */
  status(): Promise<PrinterStatus | null>;
}

let link: Link | null = null;
let current: DirectState = { state: "idle" };
const listeners = new Set<(s: DirectState) => void>();

function publish(next: DirectState) {
  current = next;
  listeners.forEach((l) => l(current));
}

export function directState(): DirectState {
  return current;
}

export function subscribeDirect(listener: (s: DirectState) => void): () => void {
  listeners.add(listener);
  listener(current);
  return () => listeners.delete(listener);
}

/** What this browser can reach. */
export function directSupport(): { usb: boolean; bluetooth: boolean } {
  const n = nav();
  return { usb: !!n.usb, bluetooth: !!n.bluetooth };
}

// --- USB ---

const usbKey = (d: UsbDevice) => `${d.vendorId}:${d.productId}:${d.serialNumber ?? ""}`;
const usbName = (d: UsbDevice) =>
  (d.productName && d.productName.trim() && !/^usb/i.test(d.productName.trim()) ? d.productName.trim() : USB_PRINTER_MAKERS[d.vendorId] ?? "Receipt printer").slice(0, 60);

async function openUsb(device: UsbDevice): Promise<Link> {
  if (!device.opened) await device.open();
  if (!device.configuration) await device.selectConfiguration(1);
  const interfaces = device.configuration?.interfaces ?? [];
  // The printer class first (7), else any interface with a bulk way out.
  const pick =
    interfaces.find((i) => i.alternate.interfaceClass === 7 && i.alternate.endpoints.some((e) => e.direction === "out" && e.type === "bulk")) ??
    interfaces.find((i) => i.alternate.endpoints.some((e) => e.direction === "out" && e.type === "bulk"));
  if (!pick) throw new Error("not_a_printer");
  await device.claimInterface(pick.interfaceNumber);
  const out = pick.alternate.endpoints.find((e) => e.direction === "out" && e.type === "bulk")!;
  const back = pick.alternate.endpoints.find((e) => e.direction === "in" && e.type === "bulk");
  let busy: Promise<unknown> = Promise.resolve();
  const serial = <T,>(job: () => Promise<T>): Promise<T> => {
    const run = busy.then(job, job);
    busy = run.catch(() => {});
    return run;
  };
  const ask = async (n: number): Promise<number | null> => {
    if (!back) return null;
    await device.transferOut(out.endpointNumber, new Uint8Array([0x10, 0x04, n]));
    const answer = await Promise.race([
      device.transferIn(back.endpointNumber, 64).then((r) => (r.data && r.data.byteLength ? r.data.getUint8(r.data.byteLength - 1) : null)),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 900)),
    ]);
    return answer;
  };
  return {
    connection: "usb",
    name: usbName(device),
    key: usbKey(device),
    write: (bytes) =>
      serial(async () => {
        // Small pieces: cheap printers drop a large transfer.
        for (let i = 0; i < bytes.length; i += 4096) await device.transferOut(out.endpointNumber, bytes.slice(i, i + 4096));
      }),
    status: () =>
      serial(async () => {
        if (!back) return null;
        const s1 = await ask(1);
        if (s1 === null) return { answered: false, paper: "unknown", cover: "unknown", drawer: "unknown" } as PrinterStatus;
        const s2 = await ask(2);
        const s4 = await ask(4);
        return {
          answered: true,
          // DLE EOT 4: bits 5 and 6 paper end, bits 2 and 3 near the end.
          paper: s4 === null ? "unknown" : s4 & 0x60 ? "out" : s4 & 0x0c ? "low" : "ok",
          // DLE EOT 2: bit 2 cover open.
          cover: s2 === null ? "unknown" : s2 & 0x04 ? "open" : "closed",
          // DLE EOT 1: bit 2 is the drawer pin; most drawers read high when open.
          drawer: s1 & 0x04 ? "open" : "closed",
        } as PrinterStatus;
      }),
  };
}

let usbWatching = false;
function watchUsb() {
  const usb = nav().usb;
  if (!usb || usbWatching) return;
  usbWatching = true;
  usb.addEventListener("disconnect", (e) => {
    const d = (e as unknown as { device: UsbDevice }).device;
    if (link?.connection === "usb" && link.key === usbKey(d)) {
      link = null;
      publish({ ...current, state: "lost", status: undefined });
    }
  });
  usb.addEventListener("connect", (e) => {
    const d = (e as unknown as { device: UsbDevice }).device;
    if (current.connection === "usb" && current.key === usbKey(d) && current.state !== "ready") {
      openUsb(d).then(adopt).catch(() => {});
    }
  });
}

/** Asks for a USB printer. Must run from a tap. */
export async function connectUsbPrinter(): Promise<DirectState> {
  const usb = nav().usb;
  if (!usb) throw new Error("usb_unsupported");
  const filters: Array<Record<string, number>> = [{ classCode: 7 }, ...Object.keys(USB_PRINTER_MAKERS).map((v) => ({ vendorId: Number(v) }))];
  const device = await usb.requestDevice({ filters });
  watchUsb();
  return adopt(await openUsb(device));
}

// --- Bluetooth (BLE) ---

async function openBle(device: BtDevice): Promise<Link> {
  if (!device.gatt) throw new Error("not_a_printer");
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  const services = await server.getPrimaryServices();
  let char: GattCharacteristic | null = null;
  // Known printer services first, then anything that takes writes.
  const ordered = [...services].sort((a, b) => Number(BLE_PRINTER_SERVICES.includes(b.uuid)) - Number(BLE_PRINTER_SERVICES.includes(a.uuid)));
  for (const s of ordered) {
    const chars = await s.getCharacteristics().catch(() => [] as GattCharacteristic[]);
    char = chars.find((c) => c.properties.writeWithoutResponse) ?? chars.find((c) => c.properties.write) ?? null;
    if (char) break;
  }
  if (!char) throw new Error("not_a_printer");
  const c = char;
  const quick = c.properties.writeWithoutResponse && c.writeValueWithoutResponse;
  let busy: Promise<unknown> = Promise.resolve();
  const key = device.id;
  device.addEventListener("gattserverdisconnected", () => {
    if (link?.key === key) {
      link = null;
      publish({ ...current, state: "lost", status: undefined });
      // Printers drop the link to save battery; try once to get it back.
      setTimeout(() => openBle(device).then(adopt).catch(() => {}), 1500);
    }
  });
  return {
    connection: "bluetooth",
    name: (device.name || "Bluetooth receipt printer").slice(0, 60),
    key,
    write: (bytes) => {
      const run = busy.then(async () => {
        // BLE carries little at a time; these printers take about 100 bytes a write.
        for (let i = 0; i < bytes.length; i += 100) {
          const piece = bytes.slice(i, i + 100);
          if (quick) {
            await c.writeValueWithoutResponse!(piece);
            await new Promise((r) => setTimeout(r, 12));
          } else {
            await (c.writeValueWithResponse ?? c.writeValue).call(c, piece);
          }
        }
      });
      busy = run.catch(() => {});
      return run;
    },
    status: async () => null,
  };
}

/** Asks for a Bluetooth printer. Must run from a tap. */
export async function connectBluetoothPrinter(): Promise<DirectState> {
  const bt = nav().bluetooth;
  if (!bt) throw new Error("bluetooth_unsupported");
  const device = await bt.requestDevice({
    filters: [...BLE_PRINTER_SERVICES.map((s) => ({ services: [s] })), ...BLE_NAME_PREFIXES.map((namePrefix) => ({ namePrefix }))],
    optionalServices: BLE_PRINTER_SERVICES,
  });
  return adopt(await openBle(device));
}

// --- Shared ---

async function adopt(l: Link): Promise<DirectState> {
  link = l;
  publish({ state: "ready", connection: l.connection, name: l.name, key: l.key });
  await refreshDirectStatus();
  return current;
}

/** Asks the printer how it is (USB only). Quietly does nothing where it cannot answer. */
export async function refreshDirectStatus(): Promise<DirectState> {
  if (!link) return current;
  try {
    const status = await link.status();
    if (status) publish({ ...current, status, checkedAt: Date.now() });
  } catch {
    link = null;
    publish({ ...current, state: "lost", status: undefined });
  }
  return current;
}

/**
 * Gets back the printer this till was set up with, without asking: the
 * browser remembers a USB printer it was allowed to use, and some remember
 * Bluetooth ones. Where it cannot, the till shows "Reconnect".
 */
export async function restoreDirect(connection: DirectConnection, key: string, name?: string): Promise<DirectState> {
  if (link?.key === key) return current;
  publish({ state: "lost", connection, key, name });
  try {
    if (connection === "usb") {
      watchUsb();
      const d = (await nav().usb?.getDevices())?.find((x) => usbKey(x) === key);
      if (d) return await adopt(await openUsb(d));
    } else {
      const d = (await nav().bluetooth?.getDevices?.())?.find((x) => x.id === key);
      if (d) return await adopt(await openBle(d));
    }
  } catch {
    // Stays "lost"; the cashier can reconnect from the sheet.
  }
  return current;
}

export function forgetDirect(): void {
  link = null;
  publish({ state: "idle" });
}

/** Words for a printer's state, for the till. */
export function statusWords(s: DirectState): { text: string; tone: "ok" | "warn" | "bad" } {
  if (s.state === "idle") return { text: "No direct printer", tone: "warn" };
  if (s.state === "lost") return { text: s.connection === "usb" ? "Printer not connected. Check the cable." : "Printer not connected. Switch it on and tap Reconnect.", tone: "bad" };
  const st = s.status;
  if (st?.answered && st.paper === "out") return { text: "Out of paper. Put in a new roll.", tone: "bad" };
  if (st?.answered && st.cover === "open") return { text: "The printer's cover is open.", tone: "bad" };
  if (st?.answered && st.paper === "low") return { text: "Paper is running low.", tone: "warn" };
  return { text: "Printer ready", tone: "ok" };
}

/** The printer the till uses when one is reached directly. */
export function directAdapter(paperWidthMm: 58 | 80): PrinterAdapter {
  const lostMessage = () =>
    current.connection === "usb"
      ? "The USB printer is not connected. Check its cable, then print again. The sale is saved."
      : "The Bluetooth printer is not connected. Switch it on, then tap Reconnect in Printer and scanner. The sale is saved.";
  return {
    kind: current.connection === "bluetooth" ? "bluetooth" : "usb",
    label: current.name ?? "Receipt printer",
    paperWidthMm,
    async isAvailable() {
      return !!link;
    },
    async print(doc: ReceiptDoc): Promise<PrintResult> {
      if (!link) return { ok: false, message: lostMessage() };
      // A printer that says it has no paper would take the receipt and lose it.
      if (link.connection === "usb") {
        const s = (await refreshDirectStatus()).status;
        if (s?.answered && s.paper === "out") return { ok: false, message: "The printer is out of paper. Put in a new roll and print again. The sale is saved." };
        if (s?.answered && s.cover === "open") return { ok: false, message: "The printer's cover is open. Close it and print again. The sale is saved." };
      }
      try {
        await link.write(encodeReceipt(doc, paperWidthMm));
        return { ok: true };
      } catch {
        link = null;
        publish({ ...current, state: "lost", status: undefined });
        return { ok: false, message: lostMessage() };
      }
    },
    async openDrawer() {
      try {
        await link?.write(drawerKickBytes());
      } catch {
        // A drawer that will not open must not fail a completed sale.
      }
    },
  };
}
