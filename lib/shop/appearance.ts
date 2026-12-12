// The storefront's own look, collections, pause and the unanswered-request
// rule (Shop spec v1.0, 5.3, 6.1, 9.1; migration 0209). Every loader here
// answers with the old behaviour until 0209 is run: no logo, no cover, the
// Ascend teal, no collections, open for orders, nothing cancelled.

import type { SupabaseClient } from "@supabase/supabase-js";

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

export interface Look {
  logoUrl: string | null;
  coverUrl: string | null;
  accent: AccentKey;
  summary: string | null;
}

export interface Appearance {
  /** 0209 has been run: the columns are there. */
  available: boolean;
  live: Look;
  /** Saved and not yet on the public Shop; null when there is none. */
  draft: Partial<Look> | null;
  publishedAt: string | null;
  paused: boolean;
  pausedNote: string | null;
  /** Cancel requests nobody answered after this many days; null is off. */
  unansweredDays: number | null;
  unansweredFrom: string | null;
}

export const DEFAULT_LOOK: Look = { logoUrl: null, coverUrl: null, accent: "teal", summary: null };

const EMPTY: Appearance = {
  available: false,
  live: DEFAULT_LOOK,
  draft: null,
  publishedAt: null,
  paused: false,
  pausedNote: null,
  unansweredDays: null,
  unansweredFrom: null,
};

function draftFrom(raw: unknown): Partial<Look> | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  const out: Partial<Look> = {};
  if ("logo_url" in d) out.logoUrl = (d.logo_url as string | null) || null;
  if ("cover_url" in d) out.coverUrl = (d.cover_url as string | null) || null;
  if ("accent" in d) out.accent = isAccent(d.accent) ? d.accent : "teal";
  if ("public_summary" in d) out.summary = (d.public_summary as string | null) || null;
  return Object.keys(out).length ? out : null;
}

export async function loadAppearance(db: SupabaseClient, businessId: string): Promise<Appearance> {
  const { data, error } = await db
    .from("shop_settings")
    .select("logo_url, cover_url, accent, public_summary, storefront_draft, published_at, paused, paused_note, unanswered_cancel_days, unanswered_cancel_from")
    .eq("business_id", businessId)
    .maybeSingle();
  if (error) return EMPTY; // before 0209
  if (!data) return { ...EMPTY, available: true };
  const r = data as Record<string, unknown>;
  return {
    available: true,
    live: {
      logoUrl: (r.logo_url as string | null) ?? null,
      coverUrl: (r.cover_url as string | null) ?? null,
      accent: isAccent(r.accent) ? r.accent : "teal",
      summary: (r.public_summary as string | null) ?? null,
    },
    draft: draftFrom(r.storefront_draft),
    publishedAt: (r.published_at as string | null) ?? null,
    paused: r.paused === true,
    pausedNote: (r.paused_note as string | null) ?? null,
    unansweredDays: r.unanswered_cancel_days === null || r.unanswered_cancel_days === undefined ? null : Number(r.unanswered_cancel_days),
    unansweredFrom: (r.unanswered_cancel_from as string | null) ?? null,
  };
}

/** Live values with the draft laid over them: what the Shop will look like. */
export function withDraft(a: Appearance): Look {
  return { ...a.live, ...(a.draft ?? {}) };
}

export interface Collection {
  id: string;
  name: string;
  featured: boolean;
  archived: boolean;
  itemIds: string[];
}

export async function loadCollections(db: SupabaseClient, businessId: string, opts: { archived?: boolean } = {}): Promise<Collection[]> {
  let q = db
    .from("shop_collection")
    .select("id, name, featured, archived, position, shop_collection_item(item_id, position)")
    .eq("business_id", businessId)
    .order("position", { ascending: true })
    .limit(50);
  if (!opts.archived) q = q.eq("archived", false);
  const { data, error } = await q;
  if (error || !data) return []; // before 0209
  return (data as Array<Record<string, unknown>>).map((c) => ({
    id: c.id as string,
    name: c.name as string,
    featured: c.featured === true,
    archived: c.archived === true,
    itemIds: ((c.shop_collection_item ?? []) as Array<{ item_id: string; position: number }>)
      .sort((a, b) => a.position - b.position)
      .map((i) => i.item_id),
  }));
}

/** Where an old Shop address now points, or null (0209, shop_slug_history). */
export async function movedShopSlug(db: SupabaseClient, slug: string): Promise<string | null> {
  const { data, error } = await db.from("shop_slug_history").select("business_id").eq("old_slug", slug).maybeSingle();
  if (error || !data) return null;
  const { data: b } = await db.from("business").select("shop_slug").eq("id", data.business_id as string).maybeSingle();
  const to = (b?.shop_slug as string | null) ?? null;
  return to && to !== slug ? to : null;
}
