// Picking a printer.
//
// The till asks for the best backend available and gets one, without
// knowing whether it is a Sunmi handheld, a Bluetooth roll or a browser.
// Selection is by capability, never by guessing from the user agent.

import type { ReceiptDoc } from "../receipt";
import { encodeReceipt, drawerKickBytes } from "./escpos";
import type { PrinterAdapter, PrinterKind, PrintResult } from "./types";
import { NO_PRINTER } from "./types";
import { webPrinter } from "./web";
import { directAdapter, type DirectConnection } from "./direct";

export type { PrinterAdapter, PrinterKind, PrintResult } from "./types";
export { encodeReceipt, COLUMNS } from "./escpos";
export { receiptHtml } from "./web";

// The shape a native shell injects. Capacitor, or a plain Android
// JavascriptInterface, exposes this on the window; the vendor SDK
// differences (Sunmi AIDL, PAX NeptuneLite, Bluetooth SPP) live behind it
// on the Java side, because none of them are reachable from a WebView.
export interface NativePrinterBridge {
  kind: PrinterKind;
  label?: string;
  paperWidthMm?: 58 | 80;
  /** Base64 ESC/POS payload, since the bridge carries strings. */
  printBytes(base64: string): Promise<boolean> | boolean;
  openDrawer?(): Promise<void> | void;
  isReady?(): Promise<boolean> | boolean;
}

declare global {
  interface Window {
    AscendPrinter?: NativePrinterBridge;
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function nativeAdapter(bridge: NativePrinterBridge): PrinterAdapter {
  const paper = bridge.paperWidthMm ?? 58;
  return {
    kind: bridge.kind,
    label: bridge.label ?? "Built in printer",
    paperWidthMm: paper,

    async isAvailable() {
      try {
        return bridge.isReady ? await bridge.isReady() : true;
      } catch {
        return false;
      }
    },

    async print(doc: ReceiptDoc): Promise<PrintResult> {
      try {
        const ok = await bridge.printBytes(toBase64(encodeReceipt(doc, paper)));
        return ok
          ? { ok: true }
          : {
              ok: false,
              // The most common cause by far, and the one a cashier can fix.
              message: "The printer did not respond. Check the paper and try again.",
            };
      } catch {
        return {
          ok: false,
          message: "The printer did not respond. Check the paper and try again.",
        };
      }
    },

    async openDrawer() {
      try {
        if (bridge.openDrawer) await bridge.openDrawer();
        else await bridge.printBytes(toBase64(drawerKickBytes()));
      } catch {
        // A drawer that will not open must not fail a completed sale.
      }
    },
  };
}

let cached: PrinterAdapter | undefined;
let installed: NativePrinterBridge | undefined;

/**
 * Install the bridge directly, for a native app that has no window to hang
 * it on (React Native). Checked before window.AscendPrinter.
 */
export function setNativePrinter(bridge: NativePrinterBridge): void {
  installed = bridge;
  cached = undefined;
}

// What the till was set up to print with (lib/pos/equipment.ts). Until
// someone sets it up, the till picks the best printer it can reach.
export interface PrinterPreferences {
  method: "none" | "system_print" | "built_in";
  paperWidthMm: 58 | 80;
  /** A printer the till reaches itself, by USB or Bluetooth (direct.ts). */
  connection?: DirectConnection;
}
let preferences: PrinterPreferences | undefined;

export function setPrinterPreferences(next: PrinterPreferences | undefined): void {
  preferences = next;
  cached = undefined;
}

/** Whether a printer the Ascend app reaches directly is on this device. */
export async function builtInPrinterFound(): Promise<{ found: boolean; label?: string; paperWidthMm?: 58 | 80 }> {
  const bridge = installed ?? (typeof window !== "undefined" ? window.AscendPrinter : undefined);
  if (!bridge) return { found: false };
  const adapter = nativeAdapter(bridge);
  return (await adapter.isAvailable())
    ? { found: true, label: adapter.label, paperWidthMm: adapter.paperWidthMm }
    : { found: false };
}

function sizedWebPrinter(width: 58 | 80): PrinterAdapter {
  return width === (webPrinter.paperWidthMm ?? 58) ? webPrinter : { ...webPrinter, paperWidthMm: width };
}

export async function getPrinter(force = false): Promise<PrinterAdapter> {
  if (cached && !force) return cached;

  if (preferences?.method === "none") {
    cached = NO_PRINTER;
    return NO_PRINTER;
  }
  // A USB or Bluetooth printer the till was set up with. When it is not
  // reachable the sale still finishes and the cashier is told why; the till
  // does not quietly switch to the print window instead.
  if (preferences?.method === "built_in" && preferences.connection) {
    cached = directAdapter(preferences.paperWidthMm);
    return cached;
  }
  if (preferences?.method === "system_print" && (await webPrinter.isAvailable())) {
    cached = sizedWebPrinter(preferences.paperWidthMm);
    return cached;
  }

  // A native shell wins whenever it is present: it reaches the built in
  // roll, which is the reason a merchant bought the handheld.
  const bridge = installed ?? (typeof window !== "undefined" ? window.AscendPrinter : undefined);
  if (bridge) {
    const adapter = nativeAdapter(bridge);
    if (await adapter.isAvailable()) {
      cached = adapter;
      return adapter;
    }
  }

  // Note on Bluetooth: a printer that only speaks Bluetooth Classic (Serial
  // Port Profile) cannot be reached by Web Bluetooth, which speaks BLE. The
  // many dual mode portables are reached through direct.ts once the cashier
  // connects one; Classic only ones need the native bridge above.

  if (await webPrinter.isAvailable()) {
    cached = sizedWebPrinter(preferences?.paperWidthMm ?? 58);
    return cached;
  }

  cached = NO_PRINTER;
  return NO_PRINTER;
}

export function resetPrinterCache(): void {
  cached = undefined;
}
