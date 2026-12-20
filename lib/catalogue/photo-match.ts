// Picture Sync (20 December 2026): matching photos to products a business
// already has. Pure, so it can be tested without a model or a database.
//
// Two signals, cheapest first:
//   1. The file name. Owners and suppliers often name photos by SKU,
//      barcode or product ("MILO-400G.jpg", "6001234500017.png"). An exact
//      SKU or barcode in the name is a sure match, and no AI is asked.
//   2. What the model reads in the photo (its suggested name and the words
//      it can see), scored against every product name.
// Nothing is attached here: the owner approves every pair.

export interface MatchProduct {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  category: string | null;
}

export interface MatchCandidate {
  id: string;
  name: string;
  /** 0 to 1. */
  score: number;
}

export type MatchVia = "code" | "file_name" | "photo" | "none";

const STOP = new Set(["the", "and", "with", "for", "of", "a", "an", "img", "image", "photo", "pic", "picture", "dsc", "whatsapp", "copy", "final", "new", "jpg", "jpeg", "png", "webp", "heic"]);

/** Words and numbers worth comparing: "Milo 400g Tin" -> ["milo", "400g", "tin"]. */
export function tokens(text: string): string[] {
  return (text ?? "")
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,4}$/i, "")
    // 400 g, 400-g and 400g read the same.
    .replace(/(\d)\s*[-_ ]?\s*(g|kg|ml|l|cl|pcs|pc|pack|x)\b/g, "$1$2")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

/** Long digit runs in a file name: barcodes. */
function codes(fileName: string): string[] {
  const base = fileName.replace(/\.[a-z0-9]{2,4}$/i, "");
  return Array.from(new Set([...(base.match(/\d{6,14}/g) ?? []), base.trim().toLowerCase()]));
}

/** How much of the product's name the text covers, weighted to the product. */
export function similarity(text: string[], product: string[]): number {
  if (!text.length || !product.length) return 0;
  const set = new Set(text);
  let hit = 0;
  let weight = 0;
  for (const t of product) {
    // Numbers (sizes) say more than words: 400g against 900g is a different product.
    const w = /\d/.test(t) ? 2 : 1;
    weight += w;
    if (set.has(t)) hit += w;
    else if (t.length > 4 && Array.from(set).some((s) => s.length > 4 && (s.startsWith(t) || t.startsWith(s)))) hit += w * 0.6;
  }
  const cover = hit / weight;
  // A product whose size number is absent from the photo's text cannot be sure.
  const sizes = product.filter((t) => /\d/.test(t));
  const sizeMiss = sizes.some((s) => !set.has(s)) && text.some((t) => /\d/.test(t));
  return Math.max(0, Math.min(1, sizeMiss ? cover * 0.6 : cover));
}

/** Ranked products for one photo: by code in the file name, then by its words. */
export function rankByFileName(fileName: string, products: MatchProduct[]): { via: MatchVia; candidates: MatchCandidate[] } {
  const inName = codes(fileName);
  const exact = products.filter(
    (p) => (p.barcode && inName.includes(p.barcode.toLowerCase())) || (p.sku && inName.includes(p.sku.toLowerCase()))
  );
  if (exact.length === 1) return { via: "code", candidates: [{ id: exact[0].id, name: exact[0].name, score: 1 }] };
  const words = tokens(fileName);
  const ranked = rank(words, products);
  if (ranked[0] && ranked[0].score >= 0.85 && (!ranked[1] || ranked[1].score < ranked[0].score - 0.2)) return { via: "file_name", candidates: ranked };
  return { via: "none", candidates: ranked };
}

export function rank(words: string[], products: MatchProduct[], limit = 3): MatchCandidate[] {
  return products
    .map((p) => ({ id: p.id, name: p.name, score: similarity(words, tokens(p.name)) }))
    .filter((c) => c.score >= 0.34)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** How sure, in words an owner reads. */
export function sureness(score: number): "Sure" | "Likely" | "Check this one" {
  return score >= 0.85 ? "Sure" : score >= 0.6 ? "Likely" : "Check this one";
}
