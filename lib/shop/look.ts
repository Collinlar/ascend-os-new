// The Shop's look and its approved colours: safe for the browser, so the
// storefront and the editors can import it (0209). The loaders that read
// the database are in lib/shop/appearance.ts.

/** The approved colours (6.1: "approved brand colours", not a free picker).
 *  Each carries white text at 4.5:1 or better, so buttons stay readable. */
export const ACCENTS = {
  teal: { label: "Ascend teal", hex: "#007A6F", tint: "#EEFCF9" },
  forest: { label: "Forest", hex: "#2E6B3F", tint: "#EEF6F0" },
  navy: { label: "Navy", hex: "#1F3A5F", tint: "#EDF2F8" },
  plum: { label: "Plum", hex: "#6E2C5E", tint: "#F7EEF5" },
  clay: { label: "Clay", hex: "#9A4320", tint: "#FBF0EA" },
  ink: { label: "Charcoal", hex: "#1F2937", tint: "#F3F4F6" },
} as const;
export type AccentKey = keyof typeof ACCENTS;
export const isAccent = (v: unknown): v is AccentKey => typeof v === "string" && v in ACCENTS;

export const LAYOUTS = {
  auto: "Automatic",
  visual: "Large product photos",
  services: "Services first",
} as const;
export type Layout = keyof typeof LAYOUTS;
export const isLayout = (v: unknown): v is Layout =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(LAYOUTS, v);

export interface Look {
  layout?: Layout;
  logoUrl: string | null;
  coverUrl: string | null;
  accent: AccentKey;
  summary: string | null;
}

export const DEFAULT_LOOK: Look = { logoUrl: null, coverUrl: null, accent: "teal", summary: null };

export interface Collection {
  id: string;
  name: string;
  featured: boolean;
  archived: boolean;
  itemIds: string[];
}
