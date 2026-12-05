// Importing products from a spreadsheet (round 6, S4). Pure functions,
// used in the browser (reading the file, matching columns) and on the
// server (checking every row again before anything is saved).
//
// Rules from the Setup and Migration PRD (section 10): missing values are
// shown as missing, never as zero; matches are by SKU or barcode only, and
// a product with the same name is never merged; cells that look like
// spreadsheet formulas are refused; nothing is saved until the owner has
// seen the check.

export const IMPORT_FIELDS = ["name", "category", "price", "cost", "sku", "barcode", "stock", "description"] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

export const FIELD_LABEL: Record<ImportField, string> = {
  name: "Product name",
  category: "Category",
  price: "Selling price (GHS)",
  cost: "Cost price (GHS)",
  sku: "SKU or item code",
  barcode: "Barcode",
  stock: "Stock you have now",
  description: "Description",
};

export const MAX_ROWS = 2000;
export const MAX_BYTES = 1_000_000;

/** A CSV file as rows of cells. Handles quotes, doubled quotes, CRLF, a
 *  leading byte-order mark, and semicolon files (common in some Excel
 *  settings). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.slice(0, src.indexOf("\n") === -1 ? src.length : src.indexOf("\n"));
  const delim = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === delim) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

const GUESS: Record<ImportField, RegExp> = {
  name: /^(product( name)?|item( name)?|name|product\/service)$/i,
  category: /^(category|group|type|department|section)$/i,
  price: /^(selling price|sale price|unit price|price|sp|retail( price)?|amount)( \(?gh[s₵c]?\)?)?$/i,
  cost: /^(cost( price)?|buying price|cp|purchase price|unit cost)( \(?gh[s₵c]?\)?)?$/i,
  sku: /^(sku|item code|product code|code|ref(erence)?)$/i,
  barcode: /^(barcode|bar code|ean|upc|gtin)$/i,
  stock: /^(stock|qty|quantity|on hand|in stock|stock on hand|opening stock|balance)$/i,
  description: /^(description|details|notes?)$/i,
};

/** Which column holds each field, guessed from the header row. */
export function guessColumns(headers: string[]): Partial<Record<ImportField, number>> {
  const out: Partial<Record<ImportField, number>> = {};
  headers.forEach((h, i) => {
    const t = h.trim();
    for (const f of IMPORT_FIELDS) {
      if (out[f] === undefined && GUESS[f].test(t)) {
        out[f] = i;
        break;
      }
    }
  });
  return out;
}

export interface ImportRow {
  /** 1-based line in the file, counting the header as line 1. */
  line: number;
  name: string;
  category: string;
  price: string;
  cost: string;
  sku: string;
  barcode: string;
  stock: string;
  description: string;
}

/** The rows under the header, as the mapped fields (raw text, trimmed). */
export function mapRows(rows: string[][], columns: Partial<Record<ImportField, number>>): ImportRow[] {
  const cell = (r: string[], f: ImportField) => (columns[f] === undefined ? "" : (r[columns[f] as number] ?? "").trim());
  return rows.slice(1).map((r, k) => ({
    line: k + 2,
    name: cell(r, "name"),
    category: cell(r, "category"),
    price: cell(r, "price"),
    cost: cell(r, "cost"),
    sku: cell(r, "sku"),
    barcode: cell(r, "barcode"),
    stock: cell(r, "stock"),
    description: cell(r, "description"),
  }));
}

/** A money or count cell as a number: "GHS 1,200.50" is 1200.5. Empty is
 *  null (missing, never zero); something unreadable is NaN. */
export function readNumber(v: string): number | null {
  const t = v.replace(/gh[s₵c]?|₵|cedis?/gi, "").replace(/[,\s]/g, "");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

const FORMULA = /^[=+\-@]/;

export type RowVerdict = "new" | "update" | "skip" | "problem";

/** One field of a product the file would change (round 6, S5). */
export interface FieldChange {
  field: "name" | "category" | "price" | "description";
  from: string;
  to: string;
}

export interface CheckedRow {
  line: number;
  name: string;
  verdict: RowVerdict;
  /** Why it is skipped or a problem, or what is missing on a new row. */
  notes: string[];
  price: number | null;
  cost: number | null;
  stock: number | null;
  sku: string;
  barcode: string;
  category: string;
  description: string;
  /** An update (S5): the product it changes, and what changes. */
  itemId?: string;
  changes?: FieldChange[];
}

export interface ExistingItem {
  id: string;
  name: string;
  category: string | null;
  price: number | null;
  description: string | null;
}

export interface Existing {
  skus: Set<string>;
  barcodes: Set<string>;
  names: Set<string>;
  /** Active products by SKU and by barcode, to update in a refresh (S5). */
  bySku?: Map<string, ExistingItem>;
  byBarcode?: Map<string, ExistingItem>;
}

const money = (n: number | null) => (n === null ? "no price" : `GHS ${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

/** What the row would change on a product it matches. Empty cells never
 *  clear anything: missing is not "remove". */
function changesFor(item: ExistingItem, r: ImportRow, price: number | null): FieldChange[] {
  const out: FieldChange[] = [];
  if (r.name.length >= 2 && r.name !== item.name) out.push({ field: "name", from: item.name, to: r.name });
  if (r.category && r.category !== (item.category ?? "")) out.push({ field: "category", from: item.category ?? "none", to: r.category });
  if (price !== null && price !== item.price) out.push({ field: "price", from: money(item.price), to: money(price) });
  if (r.description && r.description !== (item.description ?? "")) out.push({ field: "description", from: item.description ?? "none", to: r.description });
  return out;
}

/** Every row checked against itself, the rest of the file, and what the
 *  business already has. */
export function checkRows(rows: ImportRow[], existing: Existing): CheckedRow[] {
  const seenSku = new Set<string>();
  const seenBarcode = new Set<string>();
  const seenName = new Set<string>();
  return rows.map((r) => {
    const notes: string[] = [];
    const problems: string[] = [];
    const price = readNumber(r.price);
    const cost = readNumber(r.cost);
    const stock = readNumber(r.stock);
    const cells = [r.name, r.category, r.sku, r.barcode, r.description];
    if (cells.some((c) => FORMULA.test(c))) problems.push("A cell starts like a spreadsheet formula (=, +, - or @)");
    if (r.name.length < 2) problems.push("No product name");
    else if (r.name.length > 120) problems.push("The name is longer than 120 letters");
    if (Number.isNaN(price)) problems.push(`The price "${r.price}" is not a number`);
    else if (price !== null && price <= 0) problems.push("The price must be more than zero");
    if (Number.isNaN(cost)) problems.push(`The cost "${r.cost}" is not a number`);
    else if (cost !== null && cost < 0) problems.push("The cost cannot be below zero");
    if (Number.isNaN(stock)) problems.push(`The stock "${r.stock}" is not a number`);
    else if (stock !== null && stock < 0) problems.push("The stock cannot be below zero");
    if (r.sku.length > 60 || r.barcode.length > 60) problems.push("The SKU or barcode is longer than 60 characters");
    if (r.sku && seenSku.has(r.sku)) problems.push(`SKU ${r.sku} is used twice in this file`);
    if (r.barcode && seenBarcode.has(r.barcode)) problems.push(`Barcode ${r.barcode} is used twice in this file`);

    const lower = r.name.toLowerCase();
    let skip: string | null = null;
    // A refresh (S5): a row matching a product you have by SKU or barcode
    // updates it, never by name. Stock and cost are never changed this way.
    const match = !problems.length ? ((r.sku && existing.bySku?.get(r.sku)) || (r.barcode && existing.byBarcode?.get(r.barcode)) || null) : null;
    if (match) {
      const changes = changesFor(match, r, Number.isNaN(price) ? null : price);
      const asides: string[] = [];
      if (stock !== null) asides.push("Stock is not changed by an update. Count or receive it in Inventory");
      if (cost !== null) asides.push("Cost is not changed by an update. It comes from what you receive");
      if (r.sku) seenSku.add(r.sku);
      if (r.barcode) seenBarcode.add(r.barcode);
      if (r.name) seenName.add(lower);
      return {
        line: r.line,
        name: r.name || match.name,
        verdict: changes.length ? ("update" as const) : ("skip" as const),
        notes: changes.length ? asides : [`Already in your catalogue as ${match.name}, nothing to change`, ...asides],
        price: Number.isNaN(price) ? null : price,
        cost: Number.isNaN(cost) ? null : cost,
        stock: Number.isNaN(stock) ? null : stock,
        sku: r.sku,
        barcode: r.barcode,
        category: r.category.slice(0, 60),
        description: r.description.slice(0, 500),
        itemId: match.id,
        changes,
      };
    }
    if (!problems.length) {
      if (r.sku && existing.skus.has(r.sku)) skip = `SKU ${r.sku} is already in your catalogue`;
      else if (r.barcode && existing.barcodes.has(r.barcode)) skip = `Barcode ${r.barcode} is already in your catalogue`;
      else if (existing.names.has(lower)) skip = "A product with this name is already in your catalogue. It is not merged";
      else if (seenName.has(lower)) skip = "The same name appears earlier in this file";
    }
    if (r.sku) seenSku.add(r.sku);
    if (r.barcode) seenBarcode.add(r.barcode);
    if (r.name) seenName.add(lower);

    if (!problems.length && !skip) {
      if (price === null) notes.push("No price yet. It comes in without one");
      if (stock === null) notes.push("No stock recorded");
    }
    return {
      line: r.line,
      name: r.name,
      verdict: problems.length ? "problem" : skip ? "skip" : "new",
      notes: problems.length ? problems : skip ? [skip] : notes,
      price: Number.isNaN(price) ? null : price,
      cost: Number.isNaN(cost) ? null : cost,
      stock: Number.isNaN(stock) ? null : stock,
      sku: r.sku,
      barcode: r.barcode,
      category: r.category.slice(0, 60),
      description: r.description.slice(0, 500),
    };
  });
}
