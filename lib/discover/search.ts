export type Intent = "all" | "products" | "services" | "businesses";
export type Params = Record<string, string | undefined>;
export interface Offer {
  listing_id: string;
  business_listing: string;
  business_id: string;
  business_name: string;
  shop_slug: string;
  logo_url: string | null;
  public_summary: string | null;
  item_id: string;
  item_name: string;
  kind: "products" | "services";
  category: string | null;
  category_label: string | null;
  city: string | null;
  areas: string[];
  pickup: boolean;
  delivery: boolean;
  quote: boolean;
  starting: boolean;
  price: number | null;
  photo_url: string | null;
  campaign_id: string | null;
}
export type Card = Offer & {
  business?: boolean;
  channels?: Offer["kind"][];
  promoted?: boolean;
  ticket?: string;
};

const normalize = (s: string) =>
  s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(new RegExp("[^\\p{L}\\p{N}]+", "gu"), " ")
    .trim();
const synonyms = [
  ["groceries", "grocery", "supermarket"],
  ["photography", "photographer", "photos"],
  ["plumber", "plumbing"],
  ["electrician", "electrical"],
  ["beauty", "cosmetics"],
  ["fashion", "clothing", "clothes"],
  ["bridal", "wedding"],
  ["hairdresser", "hairdressing", "salon"],
];
function similar(a: string, b: string) {
  if (a.length < 4 || b.length < 4 || Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false;
  if (a.length > b.length) return similar(b, a);
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return (
    a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  );
}

function score(r: Offer, q: string) {
  if (!q) return 1;
  const item = normalize(r.item_name),
    name = normalize(r.business_name);
  if (item === q || name === q) return 100;
  if (item.includes(q) || name.includes(q)) return 85;
  const words = normalize([item, name, r.category_label].join(" ")).split(" ");
  let rank = 70;
  for (const term of q.split(" ")) {
    if (words.some((w) => w === term || (term.length >= 3 && w.startsWith(term)))) continue;
    const group = synonyms.find((g) => g.includes(term));
    if (group && words.some((w) => group.includes(w))) rank = Math.min(rank, 60);
    else if (words.some((w) => similar(term, w))) rank = Math.min(rank, 45);
    else return 0;
  }
  return rank;
}

export function search(supply: Offer[], p: Params, day: number) {
  const intent = (["products", "services", "businesses"].includes(p.type ?? "") ? p.type : "all") as Intent;
  const places = Array.from(
    new Set(supply.flatMap((r) => [r.city, ...r.areas]).filter((x): x is string => !!x)),
  ).sort();
  const query = p.q?.trim().slice(0, 100) ?? "";
  const match = query.match(/^(.+)\s+in\s+(.+)$/i);
  const area = p.city || match?.[2]?.trim() || "";
  const q = normalize(match?.[1] ?? query);
  const local = supply.filter((r) => !area || [r.city, ...r.areas].some((a) => a && normalize(a) === normalize(area)));
  const typed = local.filter((r) => intent === "all" || intent === "businesses" || r.kind === intent);
  const categories = Array.from(
    new Map(
      typed.flatMap((r) => (r.category && r.category_label ? [[r.category, r.category_label] as const] : [])),
    ).entries(),
  ).sort((a, b) => a[1].localeCompare(b[1]));
  const priced = intent === "products" || intent === "services";
  const amount = (value?: string) => (value && /^\d+(\.\d{1,2})?$/.test(value) ? Number(value) : undefined);
  const min = amount(p.min),
    max = amount(p.max);
  const rows = typed.flatMap((r) => {
    if (p.category && r.category !== p.category) return [];
    if (
      intent === "products" &&
      ((p.mode === "pickup" && (!r.pickup || (area && normalize(r.city ?? "") !== normalize(area)))) ||
        (p.mode === "delivery" && (!r.delivery || (area && !r.areas.some((a) => normalize(a) === normalize(area))))))
    )
      return [];
    if (intent === "services" && ((p.mode === "quote" && !r.quote) || (p.mode === "book" && r.quote))) return [];
    if (intent === "businesses" && p.mode && r.kind !== p.mode) return [];
    if (
      priced &&
      (min !== undefined || max !== undefined) &&
      (r.price === null || (r.quote && !r.price) || r.price < (min ?? 0) || r.price > (max ?? Infinity))
    )
      return [];
    const relevance = score(r, q);
    return relevance ? [{ r, relevance }] : [];
  });
  // Rotate equal matches daily and take one per merchant before repeating.
  const rotate = (id: string) => Array.from(id).reduce((n, c) => Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0, day);
  rows.sort(
    (a, b) =>
      b.relevance - a.relevance ||
      rotate(a.r.business_id) - rotate(b.r.business_id) ||
      Number(!!b.r.photo_url) - Number(!!a.r.photo_url) ||
      a.r.listing_id.localeCompare(b.r.listing_id),
  );
  const seen = new Map<string, number>();
  const ranked = rows
    .map(({ r, relevance }) => {
      const key = r.business_id + ":" + relevance;
      const repeat = seen.get(key) ?? 0;
      seen.set(key, repeat + 1);
      return { r, relevance, repeat };
    })
    .sort((a, b) => b.relevance - a.relevance || a.repeat - b.repeat);
  if (priced && (p.sort === "low" || p.sort === "high")) {
    const price = (r: Offer) =>
      r.price === null || (r.quote && !r.price) ? Infinity : r.price * (p.sort === "low" ? 1 : -1);
    ranked.sort((a, b) => price(a.r) - price(b.r));
  }
  const channels = new Map<string, Set<Offer["kind"]>>();
  for (const r of local) {
    if (!channels.has(r.business_id)) channels.set(r.business_id, new Set());
    channels.get(r.business_id)!.add(r.kind);
  }
  const businesses: Card[] = [];
  const added = new Set<string>();
  for (const { r } of ranked)
    if (!added.has(r.business_id)) {
      added.add(r.business_id);
      businesses.push({
        ...r,
        business: true,
        listing_id: r.business_listing,
        campaign_id: null,
        channels: Array.from(channels.get(r.business_id)!),
      });
    }
  const offers = ranked.map((x) => x.r);
  return { intent, area, places, categories, businesses, offers, typed };
}

// Only move one eligible candidate per full group. Never override price sort.
export function placements(rows: Card[], paid: boolean): Card[] {
  const result: Card[] = [];
  for (let i = 0; i < rows.length; i += 5) {
    const group = rows.slice(i, i + 5);
    const index = paid && group.length === 5 ? group.findIndex((r) => r.campaign_id) : -1;
    if (index >= 0) result.push({ ...group.splice(index, 1)[0], promoted: true });
    result.push(...group.map((r) => ({ ...r, promoted: false, campaign_id: null })));
  }
  return result;
}

export function destination(row: Card, kind = row.kind) {
  const path = (kind === "products" ? "/s/" : "/b/") + encodeURIComponent(row.shop_slug);
  return row.business
    ? path
    : path + (kind === "products" ? "?product=" : "?service=") + encodeURIComponent(row.item_id);
}
