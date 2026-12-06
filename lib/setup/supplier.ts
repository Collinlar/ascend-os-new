// Supplier update (round 8, R6), from the December design (Ascend Products
// and Setup, screen 26). A repeat file from a supplier, matched to products
// already in the catalogue by SKU and barcode: new products, cost changes,
// unchanged rows and conflicts. Run on the server for the page and again,
// unchanged, when the owner approves.
//
// Only costs come from the file. The selling price is the owner's call:
// kept as it is, or moved with the cost so the margin stays (worked out
// the same way as apply_supplier_update in 0174). A product the file
// leaves out is never touched.

import { readNumber } from "@/lib/catalogue/import";
import { isMulti, type Mapping } from "./bulk";

export interface SupplierItem {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  price: number | null;
  /** The cost the margin is kept against: the last supplier cost, else the average. */
  cost: number | null;
  active: boolean;
}

export interface CostChange {
  line: number;
  itemId: string;
  name: string;
  oldCost: number | null;
  newCost: number;
  price: number | null;
  /** The selling price if the margin is kept; null when it cannot be worked out. */
  marginPrice: number | null;
}

export interface Conflict {
  line: number;
  name: string;
  why: string;
}

export interface SupplierUpdate {
  matched: number;
  changes: CostChange[];
  unchanged: number;
  /** Matched rows the file gives no cost for: left as they are. */
  noCost: number;
  /** Rows that would be new products, brought in through the review. */
  fresh: Array<{ line: number; name: string }>;
  conflicts: Conflict[];
  /** A second row for a product already matched: the first row counts. */
  repeats: number;
}

export const marginPrice = (price: number | null, oldCost: number | null, newCost: number): number | null => {
  if (price === null || oldCost === null || oldCost <= 0) return null;
  // Up to the next 10 pesewas, as 0174 does; toFixed clears float noise first.
  const v = Math.ceil(Number(((Math.round(((price * newCost) / oldCost) * 10000) / 10000) * 10).toFixed(6))) / 10;
  return v > 0 ? v : null;
};

export function buildSupplierUpdate(cells: string[][], mapping: Mapping, items: SupplierItem[]): SupplierUpdate {
  const get = (r: string[], f: keyof Mapping) => (mapping[f] === undefined ? "" : (r[mapping[f] as number] ?? "").trim());
  const bySku = new Map<string, SupplierItem>();
  const byBarcode = new Map<string, SupplierItem>();
  const byName = new Map<string, SupplierItem>();
  for (const it of items) {
    if (it.barcode) byBarcode.set(it.barcode, it);
    if (!it.active) continue;
    if (it.sku) bySku.set(it.sku, it);
    byName.set(it.name.toLowerCase(), it);
  }
  const out: SupplierUpdate = { matched: 0, changes: [], unchanged: 0, noCost: 0, fresh: [], conflicts: [], repeats: 0 };
  const seen = new Set<string>();
  const freshKeys = new Set<string>();

  cells.forEach((r, i) => {
    const line = i + 2;
    const name = get(r, "name");
    const sku = get(r, "sku");
    const barcode = get(r, "barcode");
    const label = name || sku || barcode || `Line ${line}`;
    const s = sku ? bySku.get(sku) : undefined;
    const b = barcode ? byBarcode.get(barcode) : undefined;

    if (b && !b.active) {
      out.conflicts.push({ line, name: label, why: `The barcode belongs to ${b.name}, which is archived` });
      return;
    }
    if (s && b && s.id !== b.id) {
      out.conflicts.push({ line, name: label, why: `The SKU is ${s.name} but the barcode is ${b.name}` });
      return;
    }
    const it = s ?? b;
    if (!it) {
      if (name.length < 2) return;
      const same = byName.get(name.toLowerCase());
      if (same) {
        out.conflicts.push({ line, name: label, why: `Same name as ${same.name}, but no SKU or barcode in common` });
        return;
      }
      const k = barcode ? `b:${barcode}` : sku ? `s:${sku}` : `n:${name.toLowerCase()}`;
      if (freshKeys.has(k)) {
        out.repeats += 1;
        return;
      }
      freshKeys.add(k);
      out.fresh.push({ line, name });
      return;
    }
    if (s && barcode && it.barcode && it.barcode !== barcode) {
      out.conflicts.push({ line, name: label, why: `Same SKU as ${it.name}, but a different barcode` });
      return;
    }
    if (seen.has(it.id)) {
      out.repeats += 1;
      return;
    }
    seen.add(it.id);
    out.matched += 1;

    const raw = readNumber(get(r, "cost"));
    if (raw === null) {
      out.noCost += 1;
      return;
    }
    if (Number.isNaN(raw) || raw < 0) {
      out.conflicts.push({ line, name: it.name, why: "The cost is not a number" });
      return;
    }
    let cost = raw;
    if (isMulti(get(r, "unit"))) {
      const pk = readNumber(get(r, "pack_size"));
      if (pk === null || Number.isNaN(pk) || pk <= 1) {
        out.conflicts.push({ line, name: it.name, why: "Priced by the carton with no pack size" });
        return;
      }
      cost = raw / pk;
    }
    cost = Math.round(cost * 10000) / 10000;
    if (it.cost !== null && Math.abs(it.cost - cost) < 0.005) {
      out.unchanged += 1;
      return;
    }
    out.changes.push({ line, itemId: it.id, name: it.name, oldCost: it.cost, newCost: cost, price: it.price, marginPrice: marginPrice(it.price, it.cost, cost) });
  });
  return out;
}
