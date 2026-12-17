"use client";

// Printer and scanner, set up on the till where they are plugged in or paired
// (Devices spec v1.0, 8.4 and 12.1). A test receipt is never a sale, and a
// printer that fails never undoes one. The browser cannot see whether paper
// came out, so for a printer reached through the print option the cashier
// says whether the test worked, and Devices shows that it was the cashier.

import { useEffect, useRef, useState } from "react";
import TillSheet from "@/components/pos/TillSheet";
import { builtInPrinterFound } from "@/lib/pos/printer";
import { suggestedPrinter, type Equipment, type PrinterSetup, type ScannerSetup } from "@/lib/pos/equipment";
import { matchesBarcode, scanCapability } from "@/lib/pos/scan";
import type { EquipmentTest, PrinterMethod, ScannerMethod } from "@/lib/devices/equipment";
import type { Till } from "@/lib/pos/useTill";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" });

function choice(on: boolean) {
  return `tap flex w-full flex-col items-start gap-0.5 rounded-control border-[1.5px] px-3.5 py-2.5 text-left ${
    on ? "border-teal bg-teal-50" : "border-line-brand bg-white"
  }`;
}

const pill = (on: boolean) =>
  `tap flex items-center rounded-full border-[1.5px] px-4 text-[14px] font-bold ${on ? "border-teal bg-teal text-white" : "border-line-brand bg-white text-neutral-700"}`;

function LastTest({ test, what }: { test?: EquipmentTest; what: string }) {
  if (!test) return <p className="text-[13px] text-neutral-600">No {what} test yet on this till.</p>;
  const how = test.source === "cashier_confirmed" ? "the cashier said so" : test.source === "printer_reported" ? "the printer answered" : "a code was read";
  return (
    <p className={`text-[13px] font-semibold ${test.ok ? "text-teal-800" : "text-gold-700"}`}>
      Last test {when(test.at)}: {test.ok ? "worked" : "did not work"}, {how}.
      {test.detail ? ` ${test.detail}` : ""}
    </p>
  );
}

export default function EquipmentSheet({ till, onClose }: { till: Till; onClose: () => void }) {
  const [printer, setPrinter] = useState<PrinterSetup | null>(till.equipment.printer ?? null);
  const [scanner, setScanner] = useState<ScannerSetup>(till.equipment.scanner ?? { method: "keyboard" });
  const [builtIn, setBuiltIn] = useState<{ found: boolean; label?: string }>({ found: false });
  const [printing, setPrinting] = useState(false);
  const [asking, setAsking] = useState(false);
  const [printNote, setPrintNote] = useState<string | null>(null);
  const [scanText, setScanText] = useState("");
  const [scanNote, setScanNote] = useState<string | null>(null);
  const scanBox = useRef<HTMLInputElement>(null);
  const camera = scanCapability();

  useEffect(() => {
    builtInPrinterFound().then(setBuiltIn).catch(() => {});
    if (!printer) suggestedPrinter().then(setPrinter).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const p = printer ?? { method: "system_print" as PrinterMethod, paperWidthMm: 58 as const, printAfterSale: false };

  // Every change is kept straight away, so a test result is never lost by
  // closing the sheet.
  async function keep(next: { printer?: PrinterSetup; scanner?: ScannerSetup }) {
    const eq: Equipment = { ...till.equipment, printer: next.printer ?? p, scanner: next.scanner ?? scanner, settled: true };
    await till.setEquipment(eq);
  }

  function changePrinter(patch: Partial<PrinterSetup>) {
    // A different way of printing needs a new test.
    const changed = patch.method !== undefined && patch.method !== p.method;
    const next: PrinterSetup = {
      ...p,
      ...patch,
      ...(patch.method === "built_in" ? { label: builtIn.label } : patch.method ? { label: undefined } : {}),
      ...(changed ? { test: undefined, printAfterSale: patch.method === "built_in" } : {}),
    };
    setPrinter(next);
    setAsking(false);
    setPrintNote(null);
    keep({ printer: next });
  }

  function changeScanner(method: ScannerMethod) {
    const next: ScannerSetup = method === scanner.method ? scanner : { method };
    setScanner(next);
    setScanNote(null);
    keep({ scanner: next });
  }

  async function testPrint() {
    setPrinting(true);
    setPrintNote(null);
    setAsking(false);
    const result = await till.printTest();
    setPrinting(false);
    if (result.reported) {
      const next = { ...p, test: { at: new Date().toISOString(), ok: result.ok, source: "printer_reported" as const } };
      setPrinter(next);
      keep({ printer: next });
      if (!result.ok) setPrintNote(result.message ?? "The printer did not respond. Check the paper and try again.");
    } else if (result.ok) {
      setAsking(true);
    } else {
      setPrintNote(result.message ?? "The test receipt did not print. Check the printer and try again.");
    }
  }

  function answer(ok: boolean) {
    const next = { ...p, test: { at: new Date().toISOString(), ok, source: "cashier_confirmed" as const } };
    setPrinter(next);
    setAsking(false);
    keep({ printer: next });
    if (!ok) setPrintNote("Check the printer is on, has paper, and is the one this device prints to. Then print another test.");
  }

  function readScan() {
    const code = scanText.trim();
    setScanText("");
    if (code.length < 3) return;
    const item = till.catalogue.find((i) => matchesBarcode(i.barcode, code));
    const detail = item ? `Read ${code}: ${item.name}.` : `Read ${code}: no product on this till has it yet.`;
    setScanNote(detail);
    const next: ScannerSetup = { method: "keyboard", test: { at: new Date().toISOString(), ok: true, source: "code_read", detail: detail.slice(0, 120) } };
    setScanner(next);
    keep({ scanner: next });
  }

  return (
    <TillSheet title="Printer and scanner" onClose={onClose}>
      <div className="flex min-h-0 flex-col gap-5 overflow-y-auto p-4">
        <section aria-labelledby="eq-printer" className="flex flex-col gap-2.5">
          <h2 id="eq-printer" className="font-heading text-[15.5px] font-extrabold text-ink-heading">
            Receipts
          </h2>
          {builtIn.found && (
            <button type="button" aria-pressed={p.method === "built_in"} onClick={() => changePrinter({ method: "built_in" })} className={choice(p.method === "built_in")}>
              <span className="text-[14.5px] font-bold text-ink">{builtIn.label ?? "Built in printer"}</span>
              <span className="text-[13px] text-neutral-600">Found on this device. Prints by itself after each sale.</span>
            </button>
          )}
          <button type="button" aria-pressed={p.method === "system_print"} onClick={() => changePrinter({ method: "system_print" })} className={choice(p.method === "system_print")}>
            <span className="text-[14.5px] font-bold text-ink">This device&apos;s print option</span>
            <span className="text-[13px] text-neutral-600">For a printer installed on this computer or phone. It can also save a PDF to send on WhatsApp.</span>
          </button>
          <button type="button" aria-pressed={p.method === "none"} onClick={() => changePrinter({ method: "none" })} className={choice(p.method === "none")}>
            <span className="text-[14.5px] font-bold text-ink">No printer</span>
            <span className="text-[13px] text-neutral-600">The customer sees the receipt on screen or gets it on WhatsApp.</span>
          </button>

          {p.method !== "none" && (
            <>
              <div className="flex items-center gap-2" role="group" aria-label="Paper width">
                <span className="mr-1 text-[13.5px] font-semibold text-ink">Paper</span>
                {([58, 80] as const).map((w) => (
                  <button key={w} type="button" aria-pressed={p.paperWidthMm === w} onClick={() => changePrinter({ paperWidthMm: w })} className={pill(p.paperWidthMm === w)}>
                    {w}mm
                  </button>
                ))}
              </div>
              <label className="flex min-h-[44px] items-start gap-3 text-[14px] text-ink">
                <input
                  type="checkbox"
                  checked={p.printAfterSale}
                  onChange={(e) => changePrinter({ printAfterSale: e.target.checked })}
                  className="mt-1 h-5 w-5 flex-none accent-teal-700"
                />
                <span>
                  <span className="font-semibold">Print after every sale</span>
                  <span className="block text-[13px] text-neutral-600">
                    {p.method === "system_print"
                      ? "Opens the print window after each sale. Leave it off on a phone, where the window covers the till."
                      : "The receipt comes out as soon as the sale is saved."}
                  </span>
                </span>
              </label>

              <LastTest test={p.test} what="print" />
              {asking ? (
                <div className="flex flex-col gap-2 rounded-control bg-neutral-50 p-3">
                  <p className="text-[14px] font-semibold text-ink">Did the test receipt come out clearly?</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => answer(true)} className="tap flex items-center rounded-control bg-teal-700 px-4 text-[14px] font-bold text-white">
                      Yes, it printed clearly
                    </button>
                    <button type="button" onClick={() => answer(false)} className="tap flex items-center rounded-control border-[1.5px] border-line-brand bg-white px-4 text-[14px] font-bold text-ink">
                      No, something was wrong
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={testPrint}
                  disabled={printing}
                  className="tap flex items-center justify-center gap-2 rounded-control border-[1.5px] border-teal-700 bg-white text-[14.5px] font-bold text-teal-800 disabled:opacity-60"
                >
                  {printing ? "Sending the test receipt" : "Print a test receipt"}
                </button>
              )}
              {printNote && <p className="text-[13.5px] font-semibold text-gold-700">{printNote}</p>}
              <p className="text-[12.5px] text-neutral-600">The test receipt says it is not a sale. It is not counted anywhere.</p>
            </>
          )}
          {!builtIn.found && (
            <p className="text-[12.5px] text-neutral-600">
              A Bluetooth receipt printer cannot be reached from a browser. It needs the Ascend app for Android, which is not out yet.
            </p>
          )}
        </section>

        <section aria-labelledby="eq-scanner" className="flex flex-col gap-2.5 border-t border-neutral-100 pt-4">
          <h2 id="eq-scanner" className="font-heading text-[15.5px] font-extrabold text-ink-heading">
            Barcodes
          </h2>
          <button type="button" aria-pressed={scanner.method === "keyboard"} onClick={() => changeScanner("keyboard")} className={choice(scanner.method === "keyboard")}>
            <span className="text-[14.5px] font-bold text-ink">A barcode scanner</span>
            <span className="text-[13px] text-neutral-600">Plugged in by USB, or paired by Bluetooth in the device&apos;s settings. It types the code for you.</span>
          </button>
          <button type="button" aria-pressed={scanner.method === "camera"} onClick={() => changeScanner("camera")} className={choice(scanner.method === "camera")}>
            <span className="text-[14.5px] font-bold text-ink">The camera</span>
            <span className="text-[13px] text-neutral-600">
              {camera.kind === "ready"
                ? "This device can read barcodes with its camera. Tap Scan when selling."
                : camera.kind === "no_detector"
                  ? "This browser cannot read barcodes from the camera. Chrome on Android can."
                  : "This device has no camera Ascend can use."}
            </span>
          </button>
          <button type="button" aria-pressed={scanner.method === "none"} onClick={() => changeScanner("none")} className={choice(scanner.method === "none")}>
            <span className="text-[14.5px] font-bold text-ink">No scanning</span>
            <span className="text-[13px] text-neutral-600">Find products by name or picture.</span>
          </button>

          {scanner.method === "keyboard" && (
            <>
              <label htmlFor="eq-scan" className="text-[13.5px] font-semibold text-ink">
                Scan any product to test
              </label>
              <input
                id="eq-scan"
                ref={scanBox}
                value={scanText}
                onChange={(e) => setScanText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    readScan();
                  }
                }}
                inputMode="none"
                autoComplete="off"
                placeholder="Tap here, then scan"
                className="h-12 rounded-control border-[1.5px] border-line-brand px-3 text-[16px] text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none"
              />
              {scanNote ? <p className="text-[13.5px] font-semibold text-teal-800">{scanNote}</p> : <LastTest test={scanner.test} what="scan" />}
            </>
          )}
        </section>

        <button type="button" onClick={onClose} className="tap flex items-center justify-center rounded-control bg-teal-700 text-[15px] font-bold text-white">
          Back to selling
        </button>
      </div>
    </TillSheet>
  );
}
