// Pairing codes this browser made on Devices.
//
// A pairing link opened on the computer that made it sets that computer up
// as the till. That is how Woody's Car Wash's till became the owner's Mac a
// minute after the code was made, while the device meant to be the till
// stayed another business's (17 December 2026). The till asks first when the
// code in its address is one this browser made.

const KEY = "ascend:madePairingCodes";
const KEEP_MS = 60 * 60 * 1000;

type Made = { code: string; at: number };

const norm = (code: string) => code.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();

function read(): Made[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as Made[];
    return Array.isArray(list) ? list.filter((m) => m && typeof m.code === "string" && Date.now() - m.at < KEEP_MS) : [];
  } catch {
    return [];
  }
}

export function rememberMadeCode(code: string): void {
  try {
    const list = [{ code: norm(code), at: Date.now() }, ...read()].slice(0, 5);
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Private mode: the till simply does not ask.
  }
}

export function madeHere(code: string): boolean {
  const c = norm(code);
  return c.length > 0 && read().some((m) => m.code === c);
}
