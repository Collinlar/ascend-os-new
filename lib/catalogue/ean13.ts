// EAN-13, the barcode on nearly every pack in Ghana's shops. Pure, so labels
// can be drawn anywhere (an SVG on a label sheet) and checked on a desk.

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
// Which of L or G each of the left six digits uses, chosen by the first digit.
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

export function ean13CheckDigit(twelve: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(twelve[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

export function isEan13(code: string): boolean {
  return /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === Number(code[12]);
}

/** The 95 modules of an EAN-13, 1 for a bar, or null if the code is not one. */
export function ean13Modules(code: string): string | null {
  if (!isEan13(code)) return null;
  const first = Number(code[0]);
  let out = "101";
  for (let i = 1; i <= 6; i++) out += (PARITY[first][i - 1] === "L" ? L : G)[Number(code[i])];
  out += "01010";
  for (let i = 7; i <= 12; i++) out += R[Number(code[i])];
  return out + "101";
}

/** Bars as [x, width] runs, for drawing. */
export function ean13Bars(code: string): [number, number][] | null {
  const m = ean13Modules(code);
  if (!m) return null;
  const bars: [number, number][] = [];
  for (let i = 0; i < m.length; i++) {
    if (m[i] !== "1") continue;
    const last = bars[bars.length - 1];
    if (last && last[0] + last[1] === i) last[1] += 1;
    else bars.push([i, 1]);
  }
  return bars;
}
