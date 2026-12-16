import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import { supabaseServer } from "@/lib/supabase";
import { placements, search, type Card, type Offer, type Params } from "./search";

function sign(payload: string) {
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || process.env.NEXT_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Missing server key");
  return createHmac("sha256", key)
    .update("discover-v1:" + payload)
    .digest("base64url");
}

function issue(data: object) {
  const payload = Buffer.from(JSON.stringify({ ...data, id: randomUUID(), expires: Date.now() + 1800000 })).toString(
    "base64url",
  );
  return payload + "." + sign(payload);
}

export function verify(ticket: unknown) {
  if (typeof ticket !== "string" || ticket.length > 1024) return null;
  const [payload, mac, extra] = ticket.split(".");
  if (!mac || extra !== undefined) return null;
  const expected = Buffer.from(sign(payload));
  if (Buffer.byteLength(mac) !== expected.length || !timingSafeEqual(expected, Buffer.from(mac))) return null;
  const data = JSON.parse(Buffer.from(payload, "base64url").toString());
  return data.expires > Date.now() ? data : null;
}

export async function marketplace(params: Params) {
  const db = supabaseServer();
  const supply: Offer[] = [];
  // Read every page before ranking so a large first shop cannot hide other merchants.
  for (;;) {
    const { data, error, count } = await db
      .from("discover_supply")
      .select("*", { count: "exact" })
      .order("listing_id")
      .range(supply.length, supply.length + 499);
    if (error || !data || count === null || (!data.length && supply.length < count))
      throw new Error("Discover unavailable");
    supply.push(...(data as Offer[]));
    if (supply.length >= count) break;
  }
  const { intent, places, area, categories, offers, businesses, typed } = search(
    supply,
    params,
    Math.floor(Date.now() / 86400000),
  );
  const home = intent === "all" && !params.q && !params.category;
  // Keep offerings in the first screen even when dozens of merchants match.
  const rows =
    intent === "businesses"
      ? businesses
      : intent === "all"
        ? offers.flatMap((offer, i) => (businesses[i] ? [offer, businesses[i]] : [offer]))
        : offers;
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / 20));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(params.page) || 1)));
  const decorate = (items: Card[]) =>
    placements(items, process.env.DISCOVER_PAID_ENABLED === "true" && !params.sort).map((r) => ({
      ...r,
      ticket: issue({ listing: r.listing_id, campaign: r.campaign_id, business: !!r.business }),
    }));
  const results = decorate(rows.slice((page - 1) * 20, page * 20));
  const shelves = home
    ? {
        businesses: decorate(businesses.slice(0, 4)),
        products: decorate(offers.filter((r) => r.kind === "products").slice(0, 8)),
        services: decorate(offers.filter((r) => r.kind === "services").slice(0, 8)),
      }
    : null;
  const modes =
    intent === "products"
      ? [typed.some((r) => r.pickup) && "pickup", typed.some((r) => r.delivery) && "delivery"]
      : intent === "services"
        ? [typed.some((r) => r.quote) && "quote", typed.some((r) => !r.quote) && "book"]
        : intent === "businesses"
          ? ["products", "services"].filter((k) => typed.some((r) => r.kind === k))
          : [];
  const metric = issue({ intent, has_query: !!params.q, has_area: !!area, results: total });
  return { intent, area, places, categories, results, total, page, pages, shelves, modes, metric };
}
