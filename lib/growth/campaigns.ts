// Where a campaign stands, said the same way on the Growth overview, the
// campaign list and the campaign itself (Growth, Promotions & Discover
// Experience spec v1.0, sections 9 and 9.1).
//
// Status, delivery and reporting are kept apart: a campaign inside its
// approved dates is not proof that anyone saw it. A live campaign that has
// had a full day on Discover and recorded no impressions says so, rather
// than sitting at "Live" with zeros beside it.

import type { Tone } from "@/components/shell/Parts";
import type { CampaignFigures } from "@/lib/promote/load";

const ACCRA = "Africa/Accra";

/** How long a live campaign runs before no impressions counts as a delivery
 *  question (spec 9.1: configurable, never a promise for the first hour). */
export const DELIVERY_CHECK_HOURS = 24;

export type Health = "review" | "declined" | "listing" | "paused" | "no_delivery" | "stale" | "live" | "balance" | "completed" | "draft";

export interface CampaignState {
  text: string;
  tone: Tone;
  health: Health;
  /** Sort order: what needs attention first, then what is running. */
  rank: number;
  /** One line on what is happening, for the overview and the detail page. */
  line: string | null;
}

export const day = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short" });

export function daysLeft(endsAt: string | null): number | null {
  if (!endsAt) return null;
  return Math.max(0, Math.round((new Date(`${endsAt}T23:59:59Z`).getTime() - Date.now()) / 864e5));
}

/** stale: Discover has recorded nothing anywhere for longer than the
 *  delivery check (lib/growth/delivery.ts), so a zero cannot be trusted. */
export function campaignState(c: CampaignFigures, opts: { stale?: boolean } = {}): CampaignState {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: ACCRA });
  // Review first: nothing runs or is charged before it passes.
  if (c.reviewStatus === "pending")
    return { text: "In review", tone: "warn", health: "review", rank: 2, line: "Ascend is checking it against Discover rules. Nothing is charged before it starts." };
  if (c.reviewStatus === "declined")
    return { text: "Not approved", tone: "bad", health: "declined", rank: 5, line: c.reviewNote ? `Ascend: ${c.reviewNote}` : "Ascend did not approve it. Nothing was charged." };
  if (c.status === "running" && c.listingStatus === "suspended")
    return { text: "Stopped", tone: "bad", health: "listing", rank: 0, line: "The listing was taken off Discover, so the campaign is not showing. Nothing is charged while it is off. See it in Visibility." };
  if (c.status === "running" && c.listingStatus === "pending_review")
    return { text: "Waiting on listing review", tone: "warn", health: "listing", rank: 0, line: "The listing is being reviewed, so the campaign is not showing. Nothing is charged meanwhile." };
  if (c.status === "paused") return { text: "Paused by you", tone: "mute", health: "paused", rank: 3, line: "Not showing and not charged until you resume it." };
  if (c.status === "exhausted") {
    if (c.spent < c.budget - 0.005)
      return { text: "Stopped, Balance too low", tone: "warn", health: "balance", rank: 0, line: "It stopped before using its budget because your available Balance ran out." };
    return { text: "Budget used", tone: "mute", health: "completed", rank: 4, line: "It used its full budget and has stopped." };
  }
  if (c.status === "ended" || (c.endsAt && c.endsAt < today))
    return { text: c.endsAt ? `Completed ${day(c.endsAt)}` : "Completed", tone: "mute", health: "completed", rank: 4, line: null };
  if (c.status === "draft") return { text: "Not started", tone: "mute", health: "draft", rank: 4, line: null };

  const left = daysLeft(c.endsAt);
  const leftText = left === null ? "" : ` · ${left} day${left === 1 ? "" : "s"} left`;
  const since = new Date(c.startsAt.length === 10 ? `${c.startsAt}T00:00:00Z` : c.startsAt).getTime();
  const hours = (Date.now() - since) / 36e5;
  if (c.seen === 0 && hours >= DELIVERY_CHECK_HOURS && opts.stale)
    return {
      text: `Reporting delayed${leftText}`,
      tone: "info",
      health: "stale",
      rank: 1,
      line: "Reporting delayed. Discover has recorded no activity for over a day, so we cannot yet tell whether anyone saw this campaign. Nothing is charged without a recorded click.",
    };
  if (c.seen === 0 && hours >= DELIVERY_CHECK_HOURS)
    return {
      text: `No impressions yet${leftText}`,
      tone: "warn",
      health: "no_delivery",
      rank: 0,
      line: "No impressions recorded yet. It is approved and inside its dates, but nobody has been shown it on Discover. Nothing is charged until someone clicks.",
    };
  return {
    text: `Live${leftText}`,
    tone: "ok",
    health: "live",
    rank: 1,
    line: opts.stale
      ? "Reporting delayed. Discover has recorded no activity for over a day, so these figures may be behind."
      : c.seen === 0
        ? "Approved and starting. Impressions show here as people see it."
        : null,
  };
}

/** Attention first, then running, then newest. */
export function sortCampaigns<T extends CampaignFigures>(list: T[], opts: { stale?: boolean } = {}): T[] {
  return [...list].sort((a, b) => campaignState(a, opts).rank - campaignState(b, opts).rank || b.createdAt.localeCompare(a.createdAt));
}
