"use client";

// Printer and scanner, set up on the till where they are plugged in or paired
// (Devices spec v1.0, 8.4 and 12.1). A test receipt is never a sale, and a
// printer that fails never undoes one. The browser cannot see whether paper
// came out, so for a printer reached through the print option the cashier
// says whether the test worked, and Devices shows that it was the cashier.

import { useEffect, useRef, useState } from "react";
import TillSheet from "@/components/pos/TillSheet";
import { builtInPrinterFound, resetPrinterCache } from "@/lib/pos/printer";
import {
  connectBluetoothPrinter,
  connectUsbPrinter,
  directSupport,
  refreshDirectStatus,
  restoreDirect,
  statusWords,
  subscribeDirect,
  type DirectConnection,
  type DirectState,
} from "@/lib/pos/printer/direct";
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
  const [direct, setDirect] = useState<DirectState>({ state: "idle" });
  const [support, setSupport] = useState({ usb: false, bluetooth: false });
  const [linking, setLinking] = useState<DirectConnection | null>(null);
  const [drawerNote, setDrawerNote] = useState<string | null>(null);

  useEffect(() => {
    setSupport(directSupport());
    const stop = subscribeDirect(setDirect);
    // Ask the printer how it is while the sheet is open (USB answers).
    refreshDirectStatus().catch(() => {});
    const t = setInterval(() => refreshDirectStatus().catch(() => {}), 15000);
    return () => {
      stop();
      clearInterval(t);
    };
  }, []);

  useEffect(() => {
    builtInPrinterFound().then(setBuiltIn).catch(() => {});
    if (!printer) suggestedPrinter().then(setPrinter).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const p = printer ?? { method: "system_print" as PrinterMethod, paperWidthMm: 58 as const, printAfterSale: false };
  const directOn = p.method === "built_in" && !!p.connection;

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
      ...(patch.method === "built_in" ? { label: builtIn.label, connection: undefined, deviceKey: undefined } : patch.method ? { label: undefined, connection: undefined, deviceKey: undefined } : {}),
      ...(changed ? { test: undefined, printAfterSale: patch.method === "built_in" } : {}),
    };
    setPrinter(next);
    setAsking(false);
    setPrintNote(null);
    keep({ printer: next });
  }

  // A USB or Bluetooth printer, chosen from the browser's own list.
  async function linkPrinter(how: DirectConnection) {
    setLinking(how);
    setPrintNote(null);
    try {
      const got = how === "usb" ? await connectUsbPrinter() : await connectBluetoothPrinter();
      const label = `${got.name ?? "Receipt printer"}, by ${how === "usb" ? "USB" : "Bluetooth"}`.slice(0, 80);
      const next: PrinterSetup = {
        ...p,
        method: "built_in",
        connection: how,
        deviceKey: got.key,
        label,
        printAfterSale: true,
        test: undefined,
        // Portable Bluetooth printers are nearly all 58mm.
        paperWidthMm: how === "bluetooth" ? 58 : p.paperWidthMm,
      };
      setPrinter(next);
      resetPrinterCache();
      await keep({ printer: next });
    } catch (e) {
      const name = (e as { name?: string; message?: string })?.name ?? "";
      const msg = (e as { message?: string })?.message ?? "";
      if (name === "NotFoundError" && !/not_a_printer/.test(msg)) {
        // The cashier closed the list, or no printer showed up in it.
        setPrintNote(how === "usb" ? "No printer chosen. Check it is plugged in and switched on, then tap again." : "No printer chosen. Check it is switched on and close by, then tap again.");
      } else if (/not_a_printer/.test(msg)) {
        setPrintNote(how === "usb" ? "That device does not take receipts. Choose the printer in the list." : "That printer does not take printing from a browser. It needs the Ascend app for Android.");
      } else if (name === "SecurityError" || name === "NetworkError" || name === "InvalidStateError") {
        setPrintNote(
          /Windows/i.test(navigator.userAgent) && how === "usb"
            ? "Windows is using this printer through its own driver. Choose This device's print option for it instead."
            : "Another app is using this printer. Close it, unplug the printer and plug it back in, then tap again.",
        );
      } else {
        setPrintNote("We could not reach that printer. Switch it off and on, then tap again.");
      }
    } finally {
      setLinking(null);
    }
  }

  async function reconnect() {
    if (!p.connection || !p.deviceKey) return;
    const back = await restoreDirect(p.connection, p.deviceKey, p.label);
    resetPrinterCache();
    // The browser forgot it: choose it again from the list.
    if (back.state !== "ready") await linkPrinter(p.connection);
  }

  async function testDrawer() {
    setDrawerNote(null);
    const ok = await till.openDrawerTest();
    setDrawerNote(ok ? "Sent the drawer pulse. If the drawer did not open, check its cable goes into the printer's drawer port." : "The printer is not connected, so the drawer cannot open.");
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
            <button type="button" aria-pressed={p.method === "built_in" && !p.connection} onClick={() => changePrinter({ method: "built_in" })} className={choice(p.method === "built_in" && !p.connection)}>
              <span className="text-[14.5px] font-bold text-ink">{builtIn.label ?? "Built in printer"}</span>
              <span className="text-[13px] text-neutral-600">Found on this device. Prints by itself after each sale.</span>
            </button>
          )}
          {support.usb && (
            <button type="button" aria-pressed={directOn && p.connection === "usb"} disabled={linking !== null} onClick={() => linkPrinter("usb")} className={choice(directOn && p.connection === "usb")}>
              <span className="text-[14.5px] font-bold text-ink">{linking === "usb" ? "Choose the printer in the list" : directOn && p.connection === "usb" ? p.label : "A USB receipt printer"}</span>
              <span className="text-[13px] text-neutral-600">
                {directOn && p.connection === "usb"
                  ? "This till prints to it. Tap to choose a different USB printer."
                  : "Xprinter, POS-58, POS-80, Gprinter, Epson TM and most others. Plug it in (on a phone, with an OTG adapter), then tap here and choose it."}
              </span>
            </button>
          )}
          {support.bluetooth && (
            <button type="button" aria-pressed={directOn && p.connection === "bluetooth"} disabled={linking !== null} onClick={() => linkPrinter("bluetooth")} className={choice(directOn && p.connection === "bluetooth")}>
              <span className="text-[14.5px] font-bold text-ink">
                {linking === "bluetooth" ? "Choose the printer in the list" : directOn && p.connection === "bluetooth" ? p.label : "A Bluetooth receipt printer"}
              </span>
              <span className="text-[13px] text-neutral-600">
                {directOn && p.connection === "bluetooth"
                  ? "This till prints to it. Tap to choose a different Bluetooth printer."
                  : "PT-210, MTP-II and most portable 58mm printers. Switch it on, keep it close, then tap here and choose it."}
              </span>
            </button>
          )}
          {directOn && (
            <div className="flex flex-col gap-2 rounded-control bg-neutral-50 p-3" aria-live="polite">
              <p className={`flex items-center gap-2 text-[14px] font-bold ${statusWords(direct).tone === "ok" ? "text-teal-800" : statusWords(direct).tone === "warn" ? "text-gold-700" : "text-danger-ink"}`}>
                <span aria-hidden className={`h-2.5 w-2.5 flex-none rounded-full ${statusWords(direct).tone === "ok" ? "bg-teal" : statusWords(direct).tone === "warn" ? "bg-gold" : "bg-danger"}`} />
                {direct.state === "idle" ? "Getting the printer back" : statusWords(direct).text}
              </p>
              {direct.state === "ready" && direct.connection === "usb" && direct.status && !direct.status.answered && (
                <p className="text-[12.5px] text-neutral-600">This printer does not report paper or cover, so check the roll yourself.</p>
              )}
              {direct.state === "ready" && direct.connection === "bluetooth" && <p className="text-[12.5px] text-neutral-600">Bluetooth printers do not report paper, so check the roll yourself.</p>}
              {direct.state !== "ready" && (
                <button type="button" onClick={reconnect} className="tap flex items-center justify-center rounded-control border-[1.5px] border-teal-700 bg-white text-[14px] font-bold text-teal-800">
                  Reconnect the printer
                </button>
              )}
            </div>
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

              {p.method === "built_in" && (
                <label className="flex min-h-[44px] items-start gap-3 text-[14px] text-ink">
                  <input
                    type="checkbox"
                    checked={!!p.cashDrawer}
                    onChange={(e) => changePrinter({ cashDrawer: e.target.checked })}
                    className="mt-1 h-5 w-5 flex-none accent-teal-700"
                  />
                  <span>
                    <span className="font-semibold">A cash drawer is plugged into the printer</span>
                    <span className="block text-[13px] text-neutral-600">It opens by itself after a cash sale.</span>
                  </span>
                </label>
              )}
              {p.method === "built_in" && p.cashDrawer && (
                <>
                  <button type="button" onClick={testDrawer} className="tap flex items-center justify-center rounded-control border-[1.5px] border-line-brand bg-white text-[14px] font-bold text-ink">
                    Open the drawer to test it
                  </button>
                  {drawerNote && <p className="text-[13px] text-neutral-700">{drawerNote}</p>}
                </>
              )}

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
          {!builtIn.found && !support.usb && !support.bluetooth && (
            <p className="text-[12.5px] text-neutral-600">
              This browser cannot reach a USB or Bluetooth printer. Open the till in Chrome on an Android phone or a computer to connect one, or print through this device&apos;s print
              option.
            </p>
          )}
          {!builtIn.found && support.bluetooth && (
            <p className="text-[12.5px] text-neutral-600">
              Bluetooth printer not in the list? Some only speak older Bluetooth, which a browser cannot reach. Those need the Ascend app for Android, which is not out yet.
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
