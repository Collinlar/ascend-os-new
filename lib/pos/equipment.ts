// How this till prints and scans (Devices spec v1.0, 8.4 and 12.1).
//
// The setup lives on the till, because the printer is plugged in or paired
// here and nowhere else. Ascend is told what it is and the last test, so the
// device's page can show it, but the till never waits on that: a setup made
// offline is kept and sent the next time the till reaches Ascend.

import { apiUrl } from "@/lib/http";
import { getMeta, setMeta } from "./db";
import { getDeviceToken, noteTillAnswer } from "./registration";
import { builtInPrinterFound, resetPrinterCache, setPrinterPreferences } from "./printer";
import { restoreDirect, type DirectConnection } from "./printer/direct";
import type { EquipmentTest, PrinterMethod, ScannerMethod } from "@/lib/devices/equipment";
import type { ReceiptDoc } from "./receipt";

const KEY = "equipment";
const UNSENT = "equipmentUnsent";

export interface PrinterSetup {
  method: PrinterMethod;
  paperWidthMm: 58 | 80;
  /** Print by itself after every sale, or wait for the Print button. */
  printAfterSale: boolean;
  label?: string;
  test?: EquipmentTest;
  /** A USB or Bluetooth printer the till reaches itself, and which one. */
  connection?: DirectConnection;
  deviceKey?: string;
  /** A cash drawer plugged into the printer: it opens after a cash sale. */
  cashDrawer?: boolean;
}

export interface ScannerSetup {
  method: ScannerMethod;
  test?: EquipmentTest;
}

export interface Equipment {
  printer?: PrinterSetup;
  scanner?: ScannerSetup;
  /** The setup prompt was answered or skipped, so it stops asking. */
  settled?: boolean;
}

export async function getEquipment(): Promise<Equipment> {
  return (await getMeta<Equipment>(KEY)) ?? {};
}

/** What the till would print with if nobody set anything up. */
export async function suggestedPrinter(): Promise<PrinterSetup> {
  const builtIn = await builtInPrinterFound();
  return builtIn.found
    ? { method: "built_in", paperWidthMm: builtIn.paperWidthMm ?? 58, printAfterSale: true, label: builtIn.label }
    : { method: "system_print", paperWidthMm: 58, printAfterSale: false };
}

/** Points the printer at what was set up. Called on boot and after a save. */
export async function applyEquipment(eq?: Equipment): Promise<Equipment> {
  const now = eq ?? (await getEquipment());
  const p = now.printer;
  setPrinterPreferences(p ? { method: p.method, paperWidthMm: p.paperWidthMm, connection: p.method === "built_in" ? p.connection : undefined } : undefined);
  // Get the USB or Bluetooth printer back without asking, where the browser allows.
  if (p?.method === "built_in" && p.connection && p.deviceKey) {
    restoreDirect(p.connection, p.deviceKey, p.label).then(() => resetPrinterCache()).catch(() => {});
  }
  return now;
}

export async function saveEquipment(next: Equipment): Promise<Equipment> {
  await setMeta(KEY, next);
  await setMeta(UNSENT, true);
  await applyEquipment(next);
  sendEquipment().catch(() => {});
  return next;
}

/** Sends the setup to Ascend if it has changed since it was last sent. */
export async function sendEquipment(): Promise<boolean> {
  if (!(await getMeta<boolean>(UNSENT))) return true;
  const token = await getDeviceToken();
  if (!token) return false;
  const eq = await getEquipment();
  const body: Record<string, unknown> = {};
  if (eq.printer) {
    body.printer = {
      method: eq.printer.method,
      paperWidthMm: eq.printer.method === "none" ? null : eq.printer.paperWidthMm,
      printAfterSale: eq.printer.printAfterSale,
      label: eq.printer.label,
      test: eq.printer.test,
    };
  }
  if (eq.scanner) body.scanner = { method: eq.scanner.method, test: eq.scanner.test };
  if (!body.printer && !body.scanner) {
    await setMeta(UNSENT, false);
    return true;
  }
  try {
    const response = await fetch(apiUrl("/api/pos/equipment"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    await noteTillAnswer(response);
    // A refusal for a reason the till cannot fix (a bad value) is not worth
    // resending forever; only an outage or a missing table is.
    if (response.ok || (response.status >= 400 && response.status < 500 && response.status !== 401 && response.status !== 408 && response.status !== 429)) {
      await setMeta(UNSENT, false);
    }
    return response.ok;
  } catch {
    return false;
  }
}

/** A receipt that proves the printer works and is plainly not a sale. */
export function testReceipt(businessName: string | null | undefined, locationName: string | null | undefined, tillLabel: string | null | undefined): ReceiptDoc {
  return {
    businessName: businessName || "Your business",
    locationName: locationName ?? undefined,
    receiptNumber: "TEST",
    issuedAt: new Date(),
    lines: [{ name: `Test receipt${tillLabel ? ` from ${tillLabel}` : ""}. Not a sale.`, quantity: 1, unitPrice: 0, amount: 0 }],
    subtotal: 0,
    total: 0,
    paymentMethod: "Nothing taken",
    footerNote: "If you can read this clearly, the printer works.",
  };
}
