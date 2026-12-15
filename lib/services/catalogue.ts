// A service as Services screens read it (Services spec v1.0, 5.3 and 5.4).
// One reader for the catalogue page, the Overview, New booking and the
// offerings API, so a price on quotation or a paused service reads the same
// everywhere.

import { priceModeOf, publicationOf, type PriceMode, type Publication } from "./states";

export interface ServiceRow {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  durationMinutes: number;
  bufferMinutes: number;
  depositAmount: number | null;
  active: boolean;
  /** How it is booked (round 4, S3): a time, a class, or a quotation first. */
  bookingModel: "fixed_slot" | "class_session" | "quote_first";
  /** Also at the customer's home, with a flat travel fee (decision 2). */
  home: { enabled: boolean; travelFee: number; areas: string };
  /** The deposit on an accepted quotation, as a share of it. */
  depositPercent: number | null;
  /** How the price reads to a customer (Services spec v1.0, 5.3). */
  priceMode: PriceMode;
  /** Draft, live, paused or archived (spec 5.4). Only live takes bookings. */
  publication: Publication;
  /** How the deposit is worked out (spec 10.1). */
  depositMode: "none" | "fixed" | "percent" | "full";
  /** Who can do it; empty means everyone (0213). */
  providerIds: string[];
}

const MODELS = ["fixed_slot", "class_session", "quote_first"];

export function toServiceRow(item: {
  id: string;
  name: string;
  description: string | null;
  base_price: number | string | null;
  active: boolean;
  service_attributes: Record<string, unknown> | null;
}): ServiceRow {
  const attrs = item.service_attributes ?? {};
  return {
    id: item.id,
    name: item.name,
    description: item.description,
    price: item.base_price === null ? null : Number(item.base_price),
    durationMinutes: Number(attrs.duration_minutes ?? 60),
    bufferMinutes: Number(attrs.buffer_minutes ?? 0),
    depositAmount: attrs.deposit_amount ? Number(attrs.deposit_amount) : null,
    active: item.active,
    bookingModel: (MODELS.includes(String(attrs.booking_model)) ? attrs.booking_model : "fixed_slot") as ServiceRow["bookingModel"],
    home: (() => {
      const h = (attrs.home ?? {}) as { enabled?: boolean; travel_fee?: number; areas?: string };
      return { enabled: h.enabled === true, travelFee: Number(h.travel_fee ?? 0), areas: h.areas ?? "" };
    })(),
    depositPercent: attrs.deposit_percent === undefined ? null : Number(attrs.deposit_percent),
    priceMode: priceModeOf(attrs, item.base_price === null ? null : Number(item.base_price), String(attrs.booking_model ?? "")),
    publication: publicationOf(item.active, attrs),
    depositMode: (["none", "fixed", "percent", "full"].includes(String(attrs.deposit_mode))
      ? attrs.deposit_mode
      : attrs.deposit_amount
        ? "fixed"
        : "none") as ServiceRow["depositMode"],
    providerIds: Array.isArray(attrs.provider_ids) ? (attrs.provider_ids as string[]) : [],
  };
}

