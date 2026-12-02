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
}

export type QuoteResult =
  | { ok: true; quote: Quote }
  | { ok: false; why: "denied" | "not_for_sale" | "not_ready" | "unavailable" };

function toQuote(r: Record<string, unknown>): Quote {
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
    freeAlternative: (r.free_alternative as string) ?? null,
    freeAlternativeHref: (r.free_alternative_href as string) ?? null,
    delivery: (r.delivery as string) ?? "switches_on",
    heldUntil: r.held_until as string,
  };
}

/** from: the offer rule that led here (K3), recorded once on a new quote. */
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
  return { ok: true, quote: toQuote(data as Record<string, unknown>) };
}
