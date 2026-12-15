"use client";

// A barcode scanner plugged in by USB, or paired by Bluetooth, behaves as a
// keyboard: it types the code very fast and presses Enter. People type far
// slower than that. So a burst of keys, each within a few tens of
// milliseconds of the last, ending in Enter, is a scan, wherever the focus
// happens to be. Without this a scan only worked when the cursor sat in the
// search box, and on a phone there is usually no cursor at all.
//
// A box someone is typing into keeps its own keys: the listener stands back
// when the focus is in an input, a text area or anything editable. The
// till's search boxes take a scan themselves, on Enter.

import { useEffect, useRef } from "react";

/** Gap between keys, in ms, beyond which it is a person typing. */
const MAX_GAP = 50;
/** The shortest code worth treating as a scan. */
const MIN_LENGTH = 4;

function editable(el: Element | null): boolean {
  if (!el) return false;
  if ((el as HTMLElement).isContentEditable) return true;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function useScannerKeys(onScan: (code: string) => void, enabled = true): void {
  const handler = useRef(onScan);
  handler.current = onScan;

  useEffect(() => {
    if (!enabled) return;
    let buffer = "";
    let last = 0;

    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (editable(document.activeElement)) return;
      const now = performance.now();
      if (now - last > MAX_GAP) buffer = "";
      last = now;
      if (e.key === "Enter") {
        const code = buffer;
        buffer = "";
        if (code.length >= MIN_LENGTH) {
          e.preventDefault();
          handler.current(code);
        }
        return;
      }
      if (e.key.length === 1) buffer += e.key;
    }

    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [enabled]);
}
