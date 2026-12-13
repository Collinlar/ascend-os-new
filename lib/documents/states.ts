import "server-only";

import { supabaseServer } from "@/lib/supabase";

// Two facts the document row alone cannot tell (Documents spec v1.0, 8.1
// and 6.3), read from the records that can:
//
// - Communication. A document's stored status says "issued" from the moment
//   it is numbered. Whether it reached anyone is a separate fact, held by the
//   messages Ascend sent and by the merchant opening their own WhatsApp to
//   share it. Issued is never shown as sent without one of those.
// - Unknown prices on purchase orders. A stock order placed with no agreed
//   cost writes 0.00 on the document's line, but keeps the cost as unknown
//   on stock_order_line (0132). A purchase order made in Documents marks such
//   a line price_state "to_confirm". Either way the line reads "Price to be
//   confirmed", never a free zero.

export type CommState =
  | { kind: "none" }
  | { kind: "shared"; at: string }
  | { kind: "sending"; at: string; channel: "whatsapp" | "email" }
  | { kind: "sent"; at: string; channel: "whatsapp" | "email" }
  | { kind: "delivered"; at: string; channel: "whatsapp" | "email" }
  | { kind: "read"; at: string; channel: "whatsapp" | "email" }
  | { kind: "failed"; at: string; channel: "whatsapp" | "email"; why: string };

/** The templates that carry the document itself, not reminders. */
export const DOCUMENT_TEMPLATES = ["document.issued", "document.issued.email", "receipt.sent", "receipt.sent.email"];

const RANK: Record<string, number> = { failed: 1, sending: 2, sent: 3, delivered: 4, read: 5 };

export function failureWhy(status: string): string {
  switch (status) {
    case "blocked_no_balance":
      return "Ascend Balance ran out";
    case "blocked_no_consent":
      return "No consent to message them";
    case "blocked_limit":
      return "The daily message limit was reached";
    case "blocked_restricted":
      return "Messaging is paused on this business";
    case "bounced":
      return "The email address bounced";
    default:
      return "The message did not go";
  }
}

/** The best communication evidence for each document: the furthest any message got, else the merchant's own share. */
export async function communicationStates(businessId: string, documentIds: string[]): Promise<Map<string, CommState>> {
  const out = new Map<string, CommState>();
  if (documentIds.length === 0) return out;
  const db = supabaseServer();
  const ids = Array.from(new Set(documentIds));
  const [messages, shares] = await Promise.all([
    db
      .from("message")
      .select("source_entity_id, channel, status, created_at, sent_at, delivered_at")
      .eq("business_id", businessId)
      .eq("source_entity_type", "document")
      .in("source_entity_id", ids)
      .in("template_key", DOCUMENT_TEMPLATES)
      .limit(2000),
    db
      .from("audit_log")
      .select("entity_id, created_at")
      .eq("business_id", businessId)
      .eq("action", "document.share_opened")
      .in("entity_id", ids)
      .order("created_at", { ascending: false })
      .limit(2000),
  ]);

  for (const m of messages.data ?? []) {
    const id = m.source_entity_id as string;
    const channel = (m.channel as string) === "email" ? "email" : "whatsapp";
    const s = m.status as string;
    const state: CommState =
      s === "read"
        ? { kind: "read", at: (m.delivered_at as string) ?? (m.created_at as string), channel }
        : s === "delivered"
          ? { kind: "delivered", at: (m.delivered_at as string) ?? (m.created_at as string), channel }
          : s === "sent"
            ? { kind: "sent", at: (m.sent_at as string) ?? (m.created_at as string), channel }
            : s === "queued"
              ? { kind: "sending", at: m.created_at as string, channel }
              : { kind: "failed", at: m.created_at as string, channel, why: failureWhy(s) };
    const have = out.get(id);
    if (!have || (RANK[state.kind] ?? 0) > (RANK[have.kind] ?? 0)) out.set(id, state);
  }
  for (const s of shares.data ?? []) {
    const id = s.entity_id as string;
    const have = out.get(id);
    // A share by the merchant outranks only a failure or nothing: Ascend's
    // own delivery evidence is stronger than a share sheet being opened.
    if (!have || have.kind === "failed") out.set(id, { kind: "shared", at: s.created_at as string });
  }
  return out;
}

/** How a document's reach reads in a list or header. */
export function commLabel(c: CommState | undefined): { text: string; tone: "ok" | "info" | "warn" | "mute" } {
  const on = (ch: "whatsapp" | "email") => (ch === "email" ? "email" : "WhatsApp");
  switch (c?.kind) {
    case "read":
      return { text: `Read on ${on(c.channel)}`, tone: "ok" };
    case "delivered":
      return { text: `Delivered on ${on(c.channel)}`, tone: "ok" };
    case "sent":
      return { text: `Sent on ${on(c.channel)}`, tone: "info" };
    case "sending":
      return { text: `Sending on ${on(c.channel)}`, tone: "info" };
    case "failed":
      return { text: "Not delivered", tone: "warn" };
    case "shared":
      return { text: "Shared by you", tone: "info" };
    default:
      return { text: "Delivery not confirmed", tone: "mute" };
  }
}

export interface LineLike {
  item_id?: string | null;
  price_state?: string | null;
}

/**
 * For each purchase order, the indexes of the lines whose price is not
 * agreed yet. Other kinds of document never have one. The documents must
 * already be known to belong to the business.
 */
export async function unknownPriceLines(
  docs: Array<{ id: string; type: string; lines: unknown }>
): Promise<Map<string, Set<number>>> {
  const out = new Map<string, Set<number>>();
  const pos = docs.filter((d) => d.type === "purchase_order");
  if (pos.length === 0) return out;
  const db = supabaseServer();
  const { data: orderLines } = await db
    .from("stock_order_line")
    .select("document_id, item_id, unit_cost")
    .in("document_id", pos.map((d) => d.id))
    .is("unit_cost", null)
    .limit(4000);
  const uncosted = new Map<string, Set<string>>();
  for (const l of orderLines ?? []) {
    const set = uncosted.get(l.document_id as string) ?? new Set<string>();
    set.add(l.item_id as string);
    uncosted.set(l.document_id as string, set);
  }
  for (const d of pos) {
    const lines = (Array.isArray(d.lines) ? d.lines : []) as LineLike[];
    const fromOrder = uncosted.get(d.id);
    const idx = new Set<number>();
    lines.forEach((l, i) => {
      if (l.price_state === "to_confirm" || (l.item_id && fromOrder?.has(l.item_id))) idx.add(i);
    });
    if (idx.size > 0) out.set(d.id, idx);
  }
  return out;
}
