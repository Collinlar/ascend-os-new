// A device's printer and scanner, as its till reported them (Devices spec
// v1.0, 12.1). Configured, tested and connected are different things: this
// shows what was set up and when it last passed a test, and says plainly
// that Ascend cannot see a printer from here.

import type { EquipmentRow } from "@/lib/devices/load";
import { PRINTER_METHOD_LABEL, SCANNER_METHOD_LABEL, TEST_SOURCE_LABEL, type PrinterMethod, type ScannerMethod, type TestSource } from "@/lib/devices/equipment";

const WHEN = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" });

function testLine(row: EquipmentRow, what: string): { text: string; good: boolean | null } {
  if (!row.lastTestAt || row.lastTestOk === null) return { text: `No ${what} test yet.`, good: null };
  const how = row.lastTestSource ? TEST_SOURCE_LABEL[row.lastTestSource as TestSource] ?? row.lastTestSource : "";
  return {
    text: `${row.lastTestOk ? "Last test worked" : "Last test did not work"}, ${WHEN(row.lastTestAt)}${how ? `, ${how}` : ""}.${row.lastTestDetail ? ` ${row.lastTestDetail}` : ""}`,
    good: row.lastTestOk,
  };
}

function Line({ k, v, test }: { k: string; v: string; test?: { text: string; good: boolean | null } }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[12.5px] text-neutral-500">{k}</dt>
      <dd className="text-[14px] text-ink">{v}</dd>
      {test && <dd className={`text-[13px] ${test.good === false ? "font-semibold text-gold-700" : "text-neutral-600"}`}>{test.text}</dd>}
    </div>
  );
}

export default function EquipmentCard({ rows, stopped }: { rows: EquipmentRow[] | null; stopped: boolean }) {
  if (rows === null) {
    return (
      <p className="text-[13px] leading-relaxed text-neutral-700">
        Receipts print through the device&apos;s own print option. Ascend cannot see from here whether a printer is connected.
      </p>
    );
  }
  const printer = rows.find((r) => r.kind === "printer");
  const scanner = rows.find((r) => r.kind === "scanner");
  if (!printer && !scanner) {
    return (
      <p className="text-[13px] leading-relaxed text-neutral-700">
        {stopped
          ? "Nothing was set up on this till before it stopped."
          : "Not set up on this till yet. On the till, open Printer and scanner (the menu on a phone, the Printer button on a counter) and print a test receipt."}
      </p>
    );
  }

  let printerText = "";
  if (printer) {
    const how = PRINTER_METHOD_LABEL[printer.method as PrinterMethod] ?? printer.method;
    printerText =
      printer.method === "none"
        ? "Set to print nothing. Receipts show on screen or go by WhatsApp."
        : `${printer.method === "built_in" && printer.label ? printer.label : how}${printer.paperWidthMm ? `, ${printer.paperWidthMm}mm paper` : ""}. ${
            printer.printAfterSale ? "Prints after every sale." : "Prints when the cashier taps Print."
          }`;
  }

  return (
    <div className="flex flex-col gap-3">
      <dl className="flex flex-col gap-3">
        <Line
          k="Receipts"
          v={printer ? printerText : "Not set up yet."}
          test={printer && printer.method !== "none" ? testLine(printer, "print") : undefined}
        />
        <Line
          k="Barcodes"
          v={scanner ? SCANNER_METHOD_LABEL[scanner.method as ScannerMethod] ?? scanner.method : "Not set up yet."}
          test={scanner && scanner.method === "keyboard" ? testLine(scanner, "scan") : undefined}
        />
      </dl>
      <p className="text-[12.5px] leading-relaxed text-neutral-600">
        As the till reported it. Ascend cannot see whether a printer is connected right now: a test shows it worked at that time.
      </p>
    </div>
  );
}
