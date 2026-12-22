// A Create campaign draft, as kept on the server (migration 0218; Growth
// spec v1.0, 6.1 and GRX-45). Shared by the form, the page that loads it
// and the route that saves it, so all three agree on what a draft may hold.
//
// A draft is only what the merchant chose so far. It is checked again in
// full when the campaign is submitted (create_campaign), so this only keeps
// the stored shape small and sane.

export type DraftGoal = "products" | "bookings" | "walkins";

export interface CampaignDraft {
  goal: DraftGoal | null;
  listingId: string | null;
  placeIds: string[];
  interests: string[] | null;
  daily: number;
  days: number;
  step: number;
}

export interface SavedDraft {
  draft: CampaignDraft;
  version: number;
  updatedAt: string | null;
}

const GOALS: DraftGoal[] = ["products", "bookings", "walkins"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A draft from anywhere (a request body, a stored row), or null when it is not one. */
export function cleanDraft(input: unknown): CampaignDraft | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const d = input as Record<string, unknown>;
  const goal = GOALS.includes(d.goal as DraftGoal) ? (d.goal as DraftGoal) : null;
  const listingId = typeof d.listingId === "string" && UUID.test(d.listingId) ? d.listingId : null;
  const placeIds = Array.isArray(d.placeIds) ? d.placeIds.filter((x): x is string => typeof x === "string" && UUID.test(x)).slice(0, 20) : [];
  const interests = Array.isArray(d.interests)
    ? d.interests
        .filter((x): x is string => typeof x === "string")
        .map((w) => w.trim().toLowerCase().slice(0, 30))
        .filter(Boolean)
        .slice(0, 8)
    : null;
  const daily = Number(d.daily);
  const days = Number(d.days);
  const step = Number(d.step);
  return {
    goal,
    listingId,
    placeIds,
    interests,
    daily: Number.isFinite(daily) && daily > 0 && daily <= 1000 ? daily : 10,
    days: Number.isFinite(days) && days > 0 && days <= 30 ? Math.round(days) : 7,
    step: Number.isInteger(step) && step >= 1 && step <= 4 ? step : 1,
  };
}
