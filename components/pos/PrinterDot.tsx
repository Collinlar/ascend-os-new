"use client";

// A mark on the till's Printer button when a USB or Bluetooth printer needs
// the cashier: not connected, out of paper, cover open, or paper low. Nothing
// shows when it is fine or when the till prints another way.

import { useEffect, useState } from "react";
import { statusWords, subscribeDirect, type DirectState } from "@/lib/pos/printer/direct";

export default function PrinterDot({ corner = false }: { corner?: boolean }) {
  const [s, setS] = useState<DirectState>({ state: "idle" });
  useEffect(() => subscribeDirect(setS), []);
  if (s.state === "idle") return null;
  const w = statusWords(s);
  if (w.tone === "ok") return null;
  return (
    <>
      <span aria-hidden className={`absolute ${corner ? "-right-0.5 -top-0.5" : "right-3 top-2.5"} h-2.5 w-2.5 rounded-full ring-2 ring-white ${w.tone === "bad" ? "bg-danger" : "bg-gold"}`} />
      <span className="sr-only">{w.text}</span>
    </>
  );
}
