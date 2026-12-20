// Quotes (round 5, K1): before any money moves, a business sees the price
// held for a stated time, what it includes, the terms and the free way to
// do it. Opening the same offer again while a quote is held returns that
// quote, at the held price (create_ascend_quote, 0154).

import "server-only";

import { supabaseServer } from "@/lib/supabase";

export interface QuoteLine {
  label: string;
  amount: number;
  detail: string | null;
}

export interface Quote {
  id: string;
  reference: string;
  sku: string;
  description: string;
  lines: QuoteLine[];
  amount: number;
  currency: string;
  days: number | null;
  terms: string[];
  freeAlternative: string | null;
  freeAlternativeHref: string | null;
  /** switches_on, needs_approval, prepared */
  delivery: string;
  heldUntil: string;
  /** A quote Ascend wrote for a request (round 6, S1): what is and is not
   *  included, what the owner provides, and an estimate for this job. */
  scope: QuoteScope | null;
  /** A package a sponsor pays for (0195): the owner accepts it, never pays. */
  paidBySponsor: boolean;
}

export interface QuoteScope {
  included: string[];
  excluded: string[];
  ownerProvides: string[];
  estimate: string;
}

export type QuoteResult =
  | { ok: true; quote: Quote }
  | { ok: false; why: "denied" | "not_for_sale" | "not_ready" | "unavailable" };

// The free way a quote points to. Bulk Setup's price book row (0172) still
// says "Use the free import instead"; that import closed on 20 December
// 2026, so its quotes point to adding products by hand. Kept here so no
// migration is needed for a line of copy.
function freeWay(r: Record<string, unknown>): { text: string | null; href: string | null } {
  if (typeof r.sku === "string" && r.sku.startsWith("bulk_setup")) return { text: "Add products one at a time myself, free", href: "/products/add?way=hand" };
  return { text: (r.free_alternative as string) ?? null, href: (r.free_alternative_href as string) ?? null };
}

function toQuote(r: Record<string, unknown>): Quote {
  const free = freeWay(r);
  const lines = Array.isArray(r.lines) ? (r.lines as Array<Record<string, unknown>>) : [];
  return {
    id: r.id as string,
    reference: r.reference as string,
    sku: r.sku as string,
    description: r.description as string,
    lines: lines.map((l) => ({ label: String(l.label ?? ""), amount: Number(l.amount ?? 0), detail: (l.detail as string) ?? null })),
    amount: Number(r.amount),
    currency: (r.currency_code as string) ?? "GHS",
    days: (r.duration_days as number) ?? null,
    terms: (r.terms as string[]) ?? [],
    freeAlternative: free.text,
    freeAlternativeHref: free.href,
    delivery: (r.delivery as string) ?? "switches_on",
    heldUntil: r.held_until as string,
    scope: toScope(r.scope),
    paidBySponsor: !!r.sponsor_contract_id,
  };
}

export function toScope(v: unknown): QuoteScope | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const list = (x: unknown) => (Array.isArray(x) ? x.map(String) : []);
  return { included: list(o.included), excluded: list(o.excluded), ownerProvides: list(o.owner_provides), estimate: String(o.estimate ?? "") };
}

export { toQuote };

/** Where a purchase started (0183, PRD section 13), from a page's `from`:
 *  an offer rule id is "offer", a known place is itself, anything else is
 *  "direct". Only these words are stored, never free text. */
const ENTRIES = ["explore", "reports", "growth", "find", "my_services", "customer_return", "automation"] as const;
export function entryFrom(from?: string): string {
  if (from && /^[TA][0-9]{2}$/.test(from)) return "offer";
  return from && (ENTRIES as readonly string[]).includes(from) ? from : "direct";
}

/** from: the offer rule that led here (K3), recorded once on a new quote,
 *  or the place the purchase started. */
export async function openQuote(businessId: string, membershipId: string, sku: string, from?: string): Promise<QuoteResult> {
  const db = supabaseServer();
  const { data, error } = await db.rpc("create_ascend_quote", {
    p: { business_id: businessId, actor_membership_id: membershipId, sku, from: from && /^[TA][0-9]{2}$/.test(from) ? from : "" },
  });
  if (error) {
    if (/permission_denied/.test(error.message)) return { ok: false, why: "denied" };
    if (/not_for_sale_here|not_in_the_price_book/.test(error.message)) return { ok: false, why: "not_for_sale" };
    if (/function .* does not exist|Could not find the function/.test(error.message)) return { ok: false, why: "not_ready" };
    return { ok: false, why: "unavailable" };
  }
  const quote = toQuote(data as Record<string, unknown>);
  // First touch only; before 0183 the column is missing and this is a no-op.
  await db.from("ascend_quote").update({ entry: entryFrom(from) }).eq("id", quote.id).is("entry", null).then(() => null, () => null);
  return { ok: true, quote };
}
