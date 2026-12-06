// Bulk Setup (round 8, R4): the free analysis of a POS export or
// spreadsheet, from the December design (Ascend Products and Setup, screens
// 21 and 22). Pure functions, used in the browser (matching columns) and on
// the server (counting everything again before a job is saved).
//
// The rules of the free import (lib/catalogue/import.ts) hold here too:
// missing is shown as missing, never zero; matches are by SKU or barcode;
// a name is never merged on its own; codes are kept as text, so leading
// zeros are safe; nothing is created until the owner reviews it (R5).

import { readNumber } from "@/lib/catalogue/import";

export const BULK_FIELDS = ["name", "category", "price", "cost", "sku", "barcode", "stock", "unit", "pack_size", "description"] as const;
export type BulkField = (typeof BULK_FIELDS)[number];
export type Mapping = Partial<Record<BulkField, number>>;

export const BULK_LABEL: Record<BulkField, string> = {
  name: "Product name",
  category: "Category",
  price: "Selling price",
  cost: "Cost price",
  sku: "SKU",
  barcode: "Barcode",
  stock: "Opening stock",
  unit: "Unit of sale",
  pack_size: "Pack size",
  description: "Description",
};

export const MAX_BULK_ROWS = 10000;
export const MAX_BULK_BYTES = 4_000_000;
export const MAX_CELL = 500;

const GUESS: Record<BulkField, RegExp> = {
  name: /^(product( name)?|item( name)?|name|product\/service|description of item|item description)$/i,
  category: /^(category|group|type|department|section|class)$/i,
  price: /^(selling price|sale price|unit price|price|sp|retail( price)?|amount)( \(?gh[s₵c]?\)?)?$/i,
  cost: /^(cost( price)?|buying price|cp|purchase price|unit cost|cost each)( \(?gh[s₵c]?\)?)?$/i,
  sku: /^(sku|item code|product code|code|ref(erence)?|item no\.?|item number|plu)$/i,
  barcode: /^(barcode|bar code|ean|upc|gtin)$/i,
  stock: /^(stock|qty|quantity|on hand|in stock|stock on hand|opening stock|balance|qty on hand)$/i,
  unit: /^(unit|uom|unit of (sale|measure)|packing|pack type)$/i,
  pack_size: /^(pack size|case size|units per (pack|carton|case|box)|(pcs|pieces|qty) per (pack|carton|case|box)|carton size)$/i,
  description: /^(description|details|notes?)$/i,
};

/** Which column holds each field, guessed from the header row. A
 *  "Description" column becomes the name when nothing else is. */
export function guessMapping(headers: string[]): Mapping {
  const out: Mapping = {};
  headers.forEach((h, i) => {
    const t = h.trim();
    for (const f of BULK_FIELDS) {
      if (out[f] === undefined && GUESS[f].test(t)) {
        out[f] = i;
        break;
      }
    }
  });
  if (out.name === undefined && out.description !== undefined) {
    out.name = out.description;
    delete out.description;
  }
  return out;
}

/** Headers as a business's old system writes them: the key a saved
 *  mapping is found again by. */
export function headerKey(headers: string[]): string {
  return headers.map((h) => h.trim().toLowerCase()).join("\u001f");
}

/** A mapping cleaned against the headers: known fields, real columns, one
 *  field per column. */
export function cleanMapping(raw: unknown, columns: number): Mapping {
  const out: Mapping = {};
  const used = new Set<number>();
  if (!raw || typeof raw !== "object") return out;
  for (const f of BULK_FIELDS) {
    const v = (raw as Record<string, unknown>)[f];
    if (Number.isInteger(v) && (v as number) >= 0 && (v as number) < columns && !used.has(v as number)) {
      out[f] = v as number;
      used.add(v as number);
    }
  }
  return out;
}

const MULTI = /^(carton|ctn|cartons|box|boxes|bx|case|cases|cs|pack|packs|pk|dozen|doz|dz|crate|crates|bale|bales|bundle|bundles|sack|sacks|roll|rolls|tray|trays|outer)$/i;
const FORMULA = /^[=+\-@]/;

export interface FieldStatus {
  field: BulkField;
  column: string;
  filled: number;
  empty: number;
  note: string;
  warn: boolean;
}

export interface Analysis {
  rows: number;
  columns: number;
  products: number;
  noName: number;
  categories: number;
  topCategory: string | null;
  duplicates: number;
  duplicateBy: { barcode: number; sku: number; name: number };
  alreadyHere: number;
  missingPrices: number;
  packsNeeded: number;
  problems: number;
  stockUnits: number | null;
  leadingZeros: number;
  /** Products that would come in: they are what uses capacity. */
  capacityNeeded: number;
  fields: FieldStatus[];
  examples: { missingPrice: string[]; duplicate: string[]; pack: string[] };
}

export interface Catalogue {
  skus: Set<string>;
  barcodes: Set<string>;
  /** Active product names, lower case: a name already here is skipped,
   *  never merged, as in the free import. */
  names?: Set<string>;
}

/** The duplicate key of a row: its barcode, else its SKU, else its name.
 *  Rows sharing a key are one product; one is kept. */
export function rowKey(name: string, sku: string, barcode: string): string {
  return barcode ? `b:${barcode}` : sku ? `s:${sku}` : `n:${name.toLowerCase()}`;
}

/** A multi-unit word: a carton bought, a piece sold. */
export const isMulti = (unit: string) => MULTI.test(unit.trim());

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

/** The free analysis: everything counted, nothing created. */
export function analyse(headers: string[], cells: string[][], mapping: Mapping, existing: Catalogue): Analysis {
  const get = (r: string[], f: BulkField) => (mapping[f] === undefined ? "" : (r[mapping[f] as number] ?? "").trim());
  const seenKey = new Set<string>();
  const cats = new Map<string, number>();
  const by = { barcode: 0, sku: 0, name: 0 };
  const ex = { missingPrice: [] as string[], duplicate: [] as string[], pack: [] as string[] };
  let products = 0, noName = 0, duplicates = 0, alreadyHere = 0, missingPrices = 0, packsNeeded = 0, problems = 0, leadingZeros = 0;
  let stock = 0, stockSeen = false;
  let accepted = 0;

  for (const r of cells) {
    const name = get(r, "name");
    if (name.length < 2) {
      noName += 1;
      continue;
    }
    products += 1;
    const sku = get(r, "sku");
    const barcode = get(r, "barcode");
    const price = readNumber(get(r, "price"));
    const cost = readNumber(get(r, "cost"));
    const qty = readNumber(get(r, "stock"));
    const unit = get(r, "unit");
    const pack = readNumber(get(r, "pack_size"));
    const cat = get(r, "category");
    if (cat) cats.set(cat, (cats.get(cat) ?? 0) + 1);
    if (/^0\d/.test(barcode) || /^0\d/.test(sku)) leadingZeros += 1;

    const bad =
      [name, sku, barcode, cat].some((c) => FORMULA.test(c)) ||
      Number.isNaN(price) || (price !== null && price <= 0) ||
      Number.isNaN(cost) || (cost !== null && cost < 0) ||
      Number.isNaN(qty) || (qty !== null && qty < 0);

    const key = rowKey(name, sku, barcode);
    const dup: keyof typeof by | null = seenKey.has(key) ? (key[0] === "b" ? "barcode" : key[0] === "s" ? "sku" : "name") : null;
    seenKey.add(key);

    if (dup) {
      duplicates += 1;
      by[dup] += 1;
      if (ex.duplicate.length < 4) ex.duplicate.push(name);
      continue;
    }
    if ((sku && existing.skus.has(sku)) || (barcode && existing.barcodes.has(barcode)) || existing.names?.has(name.toLowerCase())) {
      alreadyHere += 1;
      continue;
    }
    if (bad) {
      problems += 1;
      continue;
    }
    accepted += 1;
    if (price === null) {
      missingPrices += 1;
      if (ex.missingPrice.length < 4) ex.missingPrice.push(name);
    }
    if (MULTI.test(unit) && (pack === null || Number.isNaN(pack) || pack <= 1)) {
      packsNeeded += 1;
      if (ex.pack.length < 4) ex.pack.push(name);
    }
    if (qty !== null && !Number.isNaN(qty)) {
      stock += qty;
      stockSeen = true;
    }
  }

  const top = Array.from(cats.entries()).sort((a, b) => b[1] - a[1])[0];
  const fields: FieldStatus[] = BULK_FIELDS.filter((f) => mapping[f] !== undefined).map((f) => {
    const values = cells.filter((r) => get(r, "name").length >= 2).map((r) => get(r, f));
    const filled = values.filter((v) => v !== "").length;
    const empty = values.length - filled;
    let note = `${plural(filled, "filled", "filled")}`;
    let warn = false;
    if (f === "price" && empty > 0) [note, warn] = [`${plural(empty, "empty", "empty")}, you set these, we never guess`, true];
    else if (f === "sku") note = "Kept as text, leading zeros safe";
    else if (f === "barcode") note = leadingZeros > 0 ? `${plural(values.filter((v) => /^0\d/.test(v)).length, "starts", "start")} with 0, kept exactly` : "Kept exactly as written";
    else if (f === "category") note = `${plural(cats.size, "category", "categories")} found`;
    else if (f === "stock") note = stockSeen ? `${stock.toLocaleString("en-GB", { maximumFractionDigits: 3 })} units in total` : "No stock filled";
    else if (f === "unit") [note, warn] = packsNeeded > 0 ? [`${plural(packsNeeded, "carton needs", "cartons need")} a pack size`, true] : ["Units read", false];
    return { field: f, column: headers[mapping[f] as number] ?? "", filled, empty, note, warn };
  });

  return {
    rows: cells.length,
    columns: headers.length,
    products,
    noName,
    categories: cats.size,
    topCategory: top ? top[0] : null,
    duplicates,
    duplicateBy: by,
    alreadyHere,
    missingPrices,
    packsNeeded,
    problems,
    stockUnits: stockSeen ? stock : null,
    leadingZeros,
    capacityNeeded: accepted,
    fields,
    examples: ex,
  };
}

export interface Pack {
  sku: string;
  units: number;
  price: number | null;
}

export const PACKS: Array<{ sku: string; units: number }> = [
  { sku: "bulk_setup_250", units: 250 },
  { sku: "bulk_setup_1000", units: 1000 },
  { sku: "bulk_setup_2500", units: 2500 },
  { sku: "bulk_setup_5000", units: 5000 },
];

/** The smallest pack that covers what the file needs beyond the capacity
 *  already held; null when nothing is needed or it is past 5,000 (a quote). */
export function recommendPack(needed: number, left: number): { sku: string; units: number } | null {
  const short = needed - left;
  if (short <= 0) return null;
  return PACKS.find((p) => p.units >= short) ?? null;
}
