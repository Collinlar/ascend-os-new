// Bulk Setup review (round 8, R5), from the December design (Ascend
// Products and Setup, screen 23). From a job's kept cells, its columns and
// the owner's choices, the exact products an import would create, and
// everything left out with its reason. Run on the server for the review
// page and again, unchanged, when the owner approves.
//
// Prices come from the file or from the owner, never from us. Duplicate
// rows are one product: the owner picks which row is kept when their
// prices differ. A carton gets a pack size from the owner, or is sold by
// the carton as written.

import { readNumber } from "@/lib/catalogue/import";
import { isMulti, rowKey, type Catalogue, type Mapping } from "./bulk";

export interface Decisions {
  /** Line in the file: the selling price the owner typed. */
  prices: Record<string, string>;
  /** Duplicate key: the line kept. */
  keep: Record<string, number>;
  pack: { mode: "size" | "as_is" | null; size: number | null };
  /** Leave products with no price out, to add by hand later. */
  skipMissing: boolean;
  /** The moment the opening stock was counted, ISO. */
  cutoff: string | null;
}

export const NO_DECISIONS: Decisions = { prices: {}, keep: {}, pack: { mode: null, size: null }, skipMissing: false, cutoff: null };

export interface ManifestRow {
  line: number;
  name: string;
  category: string;
  description: string;
  sku: string;
  barcode: string;
  price: string;
  cost: string;
  stock: string;
}

export interface GroupRow {
  line: number;
  name: string;
  price: number | null;
  /** Stock as the review counts it (pieces where the file gives a pack size). */
  stock: number | null;
  carton: boolean;
}

export interface DupGroup {
  key: string;
  label: string;
  rows: GroupRow[];
  keep: number;
  pricesDiffer: boolean;
}

export interface Left {
  line: number;
  name: string;
  why: string;
}

export interface Review {
  rows: ManifestRow[];
  /** No price yet; stock is in pieces where the file gives a pack size, carton when the owner must give one. */
  missing: Array<{ line: number; name: string; sku: string; barcode?: string; category?: string; cost: number | null; stock: number | null; carton: boolean }>;
  held: Left[];
  groups: DupGroup[];
  skipped: Left[];
  alreadyHere: Left[];
  problems: Left[];
  noName: number;
  cartons: Array<{ line: number; name: string; stock: number | null }>;
  /** Units of stock in the manifest, after any pack conversion. */
  stockUnits: number;
  /** For the browser: stock on cartons as written, and on everything else. */
  cartonStock: number;
  otherStock: number;
  ready: boolean;
  blockers: string[];
}

const FORMULA = /^[=+\-@]/;
const num = (n: number) => String(Math.round(n * 1000) / 1000);

export function cleanDecisions(raw: unknown): Decisions {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const prices: Record<string, string> = {};
  if (o.prices && typeof o.prices === "object") {
    for (const [k, v] of Object.entries(o.prices as Record<string, unknown>).slice(0, 10000)) {
      if (/^\d{1,6}$/.test(k) && typeof v === "string" && v.trim() !== "") prices[k] = v.trim().slice(0, 20);
    }
  }
  const keep: Record<string, number> = {};
  if (o.keep && typeof o.keep === "object") {
    for (const [k, v] of Object.entries(o.keep as Record<string, unknown>).slice(0, 10000)) {
      if (k.length <= 140 && Number.isInteger(v)) keep[k] = v as number;
    }
  }
  const p = (o.pack && typeof o.pack === "object" ? o.pack : {}) as Record<string, unknown>;
  const size = Number(p.size);
  const pack: Decisions["pack"] =
    p.mode === "as_is" ? { mode: "as_is", size: null } : p.mode === "size" && Number.isInteger(size) && size >= 2 && size <= 1000 ? { mode: "size", size } : { mode: null, size: null };
  const cutoff = typeof o.cutoff === "string" && !Number.isNaN(Date.parse(o.cutoff)) ? new Date(o.cutoff).toISOString() : null;
  return { prices, keep, pack, skipMissing: o.skipMissing === true, cutoff };
}

export function buildReview(headers: string[], cells: string[][], mapping: Mapping, existing: Catalogue, d: Decisions): Review {
  const get = (r: string[], f: keyof Mapping) => (mapping[f] === undefined ? "" : (r[mapping[f] as number] ?? "").trim());
  const lines = cells.map((r, i) => ({ r, line: i + 2, name: get(r, "name") }));

  // Duplicate groups first, so the kept row can be any of them.
  const byKey = new Map<string, Array<{ r: string[]; line: number; name: string }>>();
  for (const x of lines) {
    if (x.name.length < 2) continue;
    const k = rowKey(x.name, get(x.r, "sku"), get(x.r, "barcode"));
    const list = byKey.get(k) ?? [];
    list.push(x);
    byKey.set(k, list);
  }
  const groups: DupGroup[] = [];
  const kept = new Map<string, number>();
  byKey.forEach((list, key) => {
    if (list.length < 2) return;
    const choice = d.keep[key];
    const keep = list.some((x) => x.line === choice) ? (choice as number) : list[0].line;
    kept.set(key, keep);
    const rows = list.map((x) => {
      const p = readNumber(get(x.r, "price"));
      const q = readNumber(get(x.r, "stock"));
      const multi = isMulti(get(x.r, "unit"));
      const pk = readNumber(get(x.r, "pack_size"));
      const fs = multi && pk !== null && !Number.isNaN(pk) && pk > 1 ? pk : null;
      return {
        line: x.line,
        name: x.name,
        price: p === null || Number.isNaN(p) ? null : p,
        stock: q === null || Number.isNaN(q) ? null : q * (fs ?? 1),
        carton: multi && fs === null,
      };
    });
    const prices = new Set(rows.map((r) => r.price));
    groups.push({
      key,
      label: key[0] === "b" ? `Barcode ${key.slice(2)}` : key[0] === "s" ? `SKU ${key.slice(2)}` : "Same name, no code",
      rows,
      keep,
      pricesDiffer: prices.size > 1,
    });
  });

  const out: Review = {
    rows: [], missing: [], held: [], groups, skipped: [], alreadyHere: [], problems: [], noName: 0, cartons: [],
    stockUnits: 0, cartonStock: 0, otherStock: 0, ready: false, blockers: [],
  };

  for (const { r, line, name } of lines) {
    if (name.length < 2) {
      out.noName += 1;
      continue;
    }
    const sku = get(r, "sku");
    const barcode = get(r, "barcode");
    const key = rowKey(name, sku, barcode);
    const keep = kept.get(key);
    if (keep !== undefined && keep !== line) {
      out.skipped.push({ line, name, why: `Duplicate of line ${keep}` });
      continue;
    }
    if ((sku && existing.skus.has(sku)) || (barcode && existing.barcodes.has(barcode)) || existing.names?.has(name.toLowerCase())) {
      out.alreadyHere.push({ line, name, why: "Already in your catalogue" });
      continue;
    }
    const cat = get(r, "category");
    const filePrice = readNumber(get(r, "price"));
    const cost = readNumber(get(r, "cost"));
    const qty = readNumber(get(r, "stock"));
    const why: string[] = [];
    if ([name, sku, barcode, cat].some((c) => FORMULA.test(c))) why.push("A cell starts like a formula");
    if (name.length > 120) why.push("The name is longer than 120 letters");
    if (Number.isNaN(filePrice) || (filePrice !== null && filePrice <= 0)) why.push("The price is not a price");
    if (Number.isNaN(cost) || (cost !== null && cost < 0)) why.push("The cost is not a number");
    if (Number.isNaN(qty) || (qty !== null && qty < 0)) why.push("The stock is not a number");
    if (sku.length > 60 || barcode.length > 60) why.push("The SKU or barcode is too long");
    if (why.length) {
      out.problems.push({ line, name, why: why.join("; ") });
      continue;
    }

    const carton = isMulti(get(r, "unit"));
    const pk = readNumber(get(r, "pack_size"));
    const fileSize = carton && pk !== null && !Number.isNaN(pk) && pk > 1 ? pk : null;

    let price = filePrice;
    if (price === null) {
      const typed = d.prices[String(line)];
      const t = typed === undefined ? null : readNumber(typed);
      if (t !== null && !Number.isNaN(t) && t > 0) price = t;
    }
    if (price === null) {
      if (d.skipMissing) out.held.push({ line, name, why: "Waiting for a price, add it by hand" });
      else out.missing.push({ line, name, sku, barcode, category: cat, cost: cost as number | null, stock: qty === null ? null : (qty as number) * (fileSize ?? 1), carton: carton && fileSize === null });
      continue;
    }

    let stock = qty as number | null;
    let unitCost = cost as number | null;
    if (carton) {
      if (fileSize !== null) {
        // The file says how many are in a pack: the stock is in pieces.
        if (stock !== null) stock *= fileSize;
        if (unitCost !== null) unitCost /= fileSize;
      } else {
        out.cartons.push({ line, name, stock });
        if (stock !== null) out.cartonStock += stock;
        if (d.pack.mode === "size" && d.pack.size) {
          if (stock !== null) stock *= d.pack.size;
          if (unitCost !== null) unitCost /= d.pack.size;
        }
      }
    } else if (stock !== null) out.otherStock += stock;

    if (stock !== null) out.stockUnits += stock;
    out.rows.push({
      line,
      name,
      category: cat.slice(0, 60),
      description: get(r, "description").slice(0, 500),
      sku,
      barcode,
      price: num(price),
      cost: unitCost === null ? "" : String(Math.round(unitCost * 10000) / 10000),
      stock: stock === null ? "" : num(stock),
    });
  }

  if (out.missing.length > 0) out.blockers.push(`${out.missing.length} product${out.missing.length === 1 ? " has" : "s have"} no selling price`);
  if (out.cartons.length > 0 && d.pack.mode === null) out.blockers.push("Cartons need a pack size, or sell them by the carton");
  if (out.rows.length === 0) out.blockers.push("Nothing would come in");
  out.ready = out.blockers.length === 0;
  return out;
}

/** What approving keeps beside the manifest, for the report and its export. */
export function summaryOf(rv: Review, d: Decisions) {
  const cap = <T,>(a: T[]) => a.slice(0, 5000);
  return {
    create: rv.rows.length,
    duplicates: rv.skipped.length,
    already: rv.alreadyHere.length,
    problems: rv.problems.length,
    held: rv.held.length,
    noName: rv.noName,
    stockUnits: rv.stockUnits,
    pack: d.pack,
    skipped: cap(rv.skipped),
    alreadyHere: cap(rv.alreadyHere),
    problemRows: cap(rv.problems),
    heldRows: cap(rv.held),
  };
}
