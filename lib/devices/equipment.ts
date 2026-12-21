// Printers and scanners: the words and shapes shared by the till, the route
// that records them and the device's page (Devices spec v1.0, 12.1).
// No server imports: the till imports this too.

export type EquipmentKind = "printer" | "scanner";
export type PrinterMethod = "none" | "system_print" | "built_in";
export type ScannerMethod = "none" | "keyboard" | "camera";
export type TestSource = "cashier_confirmed" | "printer_reported" | "code_read";

export const EQUIPMENT_METHODS = {
  printer: ["none", "system_print", "built_in"],
  scanner: ["none", "keyboard", "camera"],
} as const;

export const TEST_SOURCES = ["cashier_confirmed", "printer_reported", "code_read"] as const;

export interface EquipmentTest {
  at: string;
  ok: boolean;
  source: TestSource;
  detail?: string;
}

export interface EquipmentReport {
  method: PrinterMethod | ScannerMethod;
  label?: string;
  paperWidthMm?: 58 | 80;
  printAfterSale?: boolean;
  test?: EquipmentTest;
}

export const PRINTER_METHOD_LABEL: Record<PrinterMethod, string> = {
  none: "No printer",
  system_print: "Through the phone's or computer's print option",
  built_in: "Printer the till reaches itself, by USB, Bluetooth or built in",
};

export const SCANNER_METHOD_LABEL: Record<ScannerMethod, string> = {
  none: "No scanner",
  keyboard: "A scanner that types the code (USB or Bluetooth)",
  camera: "The camera",
};

export const TEST_SOURCE_LABEL: Record<TestSource, string> = {
  cashier_confirmed: "confirmed by the cashier",
  printer_reported: "reported by the printer",
  code_read: "a code was read",
};
