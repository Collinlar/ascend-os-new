import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { marketingStatus, observedInterval, purchasesByCustomer, type CoreAdjustment, type CoreTransaction, type MarketingStatus } from "./metrics";

// One customer (Modules M5): who they are, what they have spent and still
// owe, how often they come, whether they agreed to offers and the record
// of it, and one history across the till, the shop, bookings, documents,
// payments and the messages Ascend sent them. Each entry links to its own
// record where Ascend has a page for it.

export type HistoryKind = "sale" | "order" | "booking" | "document" | "payment" | "message";

export interface HistoryEntry {
  id: string;
  kind: HistoryKind;
  at: string;
  title: string;
  detail: string;
  amount: number | null;
  href: string | null;
  /** The product set it came from, as a tag. */
  from: string;
  tone: "teal" | "ok" | "warn" | "bad" | "info" | "mute";
}

export interface CustomerProfile {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  /** For the stale-edit check when correcting details. */
  updatedAt: string;
  createdVia: string;
  createdAt: string;
  marketingConsent: boolean;
  marketing: MarketingStatus;
  /** Every marketing preference recorded, newest first. */
  consentHistory: ConsentEntry[];
  figures: {
    spent: number;
    owed: number;
    /** Qualifying completed purchases (lib/customers/metrics.ts). */
    purchases: number;
    lastPurchaseAt: string | null;
    /** Days between purchases, only with three or more purchase days. */
    intervalDays: number | null;
    lastActivity: { at: string; kind: HistoryKind } | null;
    firstInteraction: { at: string; kind: HistoryKind } | null;
  };
  history: HistoryEntry[];
  /** Null until 0210 has run. */
  notes: CustomerNote[] | null;
  businessName: string;
}

export interface ConsentEntry {
  id: string;
  grantedAt: string;
  withdrawnAt: string | null;
  channel: string | null;
  source: string | null;
  method: string | null;
  note: string | null;
  /** grant: they agreed. refusal: a no recorded for someone who never agreed (0212). */
  kind: "grant" | "refusal";
  /** How the withdrawal came: merchant_recorded, whatsapp_reply, replaced_by_new_record... */
  withdrawnSource: string | null;
  /** For a no recorded in the profile: how they said it. */
  withdrawnMethod: string | null;
}

export interface CustomerNote {
  id: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  authorName: string | null;
  edited: boolean;
}

const METHOD: Record<string, string> = { cash: "cash", mobile_money: "Mobile Money", card: "card", bank_transfer: "bank transfer", payment_link: "pay link" };
const TYPE: Record<string, string> = { quotation: "Quotation", proforma: "Proforma", invoice: "Invoice", receipt: "Receipt", credit_note: "Credit note", purchase_order: "Purchase order" };
const MESSAGE: Record<string, string> = {
  "document.issued": "Document sent",
  "document.issued.email": "Document emailed",
  "receipt.sent": "Receipt sent",
  "receipt.sent.email": "Receipt emailed",
  "invoice.reminder": "Payment reminder",
  "invoice.reminder.email": "Payment reminder emailed",
  "order.confirmed": "Order confirmation",
};
const BOOKING: Record<string, string> = {
  requested: "asked to book",
  quoted: "price sent",
  confirmed: "booked",
  in_progress: "happening",
  completed: "done",
  cancelled: "cancelled",
  no_show: "did not come",
};

export async function loadCustomerProfile(businessId: string, id: string): Promise<CustomerProfile | null> {
  const db = supabaseServer();
  const { data: c } = await db
    .from("customer")
    .select("id, display_name, phone_e164, email, created_via, created_at, updated_at, marketing_consent, marketing_opt_out_at")
    .eq("id", id)
    .eq("business_id", businessId)
    .maybeSingle();
  if (!c) return null;

  const [summary, consent, sales, orders, bookings, documents, payments, messages, business, core, notes] = await Promise.all([
    db.rpc("business_customers", { p_business: businessId, p_query: (c.phone_e164 as string | null) ?? (c.display_name as string) }),
    // "*" so the 0212 kind column arrives once it exists, without breaking before.
    db.from("consent_record").select("*").eq("business_id", businessId).eq("customer_id", id).eq("purpose", "marketing").order("granted_at", { ascending: false }).limit(50),
    db.from("sale").select("id, receipt_number, occurred_at, total, status, location:location_id(name)").eq("business_id", businessId).eq("customer_id", id).order("occurred_at", { ascending: false }).limit(60),
    db.from("shop_order").select("id, placed_at, total, status, fulfilment").eq("business_id", businessId).eq("customer_id", id).order("placed_at", { ascending: false }).limit(60),
    db.from("service_booking").select("id, scheduled_start, created_at, price_quoted, status, item:item_id(name), provider:assigned_membership_id(person:person_id(full_name))").eq("business_id", businessId).eq("customer_id", id).order("created_at", { ascending: false }).limit(60),
    db.from("document").select("id, type, number, issued_at, total, status, payment_id, source_entity_type").eq("business_id", businessId).eq("customer_id", id).not("number", "is", null).order("issued_at", { ascending: false }).limit(60),
    db.from("payment").select("id, amount, method, occurred_at, status, verification, source_entity_type, source_entity_id, reversal_of").eq("business_id", businessId).eq("customer_id", id)
      .neq("source_entity_type", "sale")
      .in("status", ["confirmed", "refunded"])
      .order("occurred_at", { ascending: false })
      .limit(60),
    db.from("message").select("id, template_key, status, created_at, channel, source_entity_type, source_entity_id").eq("business_id", businessId).eq("customer_id", id).order("created_at", { ascending: false }).limit(60),
    db.from("business").select("name").eq("id", businessId).maybeSingle(),
    // Purchases come from the commerce core, one per transaction (0210 rule).
    Promise.all([
      db.from("commercial_transaction").select("id, customer_id, total, status, earned_at").eq("business_id", businessId).eq("customer_id", id).not("earned_at", "is", null).limit(2000),
      db.from("commercial_transaction").select("id").eq("business_id", businessId).eq("customer_id", id).limit(2000),
    ]).then(async ([t, all]) => {
      const ids = (all.data ?? []).map((x) => x.id as string);
      const adj = ids.length ? await db.from("commerce_adjustment").select("transaction_id, kind, amount").in("transaction_id", ids) : { data: [] };
      return purchasesByCustomer((t.data ?? []) as CoreTransaction[], (adj.data ?? []) as CoreAdjustment[]).get(id) ?? [];
    }),
    db.from("customer_note").select("id, body, created_at, updated_at, created_by, updated_by, author:created_by(person:person_id(full_name))").eq("business_id", businessId).eq("customer_id", id).is("removed_at", null).order("created_at", { ascending: false }).limit(100),
  ]);

  const me = ((summary.data ?? []) as Array<{ id: string; spent: number | string; owed: number | string; last_seen: string | null }>).find((x) => x.id === id);
  const history: HistoryEntry[] = [];
  const money = (n: number) => `GHS ${n.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  for (const s of sales.data ?? []) {
    history.push({
      id: `sale:${s.id}`,
      kind: "sale",
      at: s.occurred_at as string,
      title: s.status === "voided" || s.status === "refunded" ? `Sale ${s.status}` : "Bought at the counter",
      detail: [s.receipt_number ? `Receipt ${s.receipt_number}` : null, (s.location as unknown as { name: string } | null)?.name].filter(Boolean).join(" · "),
      amount: s.total === null ? null : Number(s.total),
      href: null,
      from: "Till",
      tone: "teal",
    });
  }
  for (const o of orders.data ?? []) {
    history.push({
      id: `order:${o.id}`,
      kind: "order",
      at: o.placed_at as string,
      title: `Shop order, ${String(o.status).replace(/_/g, " ")}`,
      detail: [`Order ${String(o.id).slice(0, 8).toUpperCase()}`, o.fulfilment ? String(o.fulfilment).replace(/_/g, " ") : null].filter(Boolean).join(" · "),
      amount: o.total === null ? null : Number(o.total),
      href: `/orders/${o.id}`,
      from: "Shop",
      tone: "teal",
    });
  }
  for (const b of bookings.data ?? []) {
    const who = (b.provider as unknown as { person: { full_name: string } | null } | null)?.person?.full_name;
    history.push({
      id: `booking:${b.id}`,
      kind: "booking",
      at: ((b.scheduled_start as string | null) ?? (b.created_at as string)) as string,
      title: `${(b.item as unknown as { name: string } | null)?.name ?? "A service"}, ${BOOKING[b.status as string] ?? b.status}`,
      detail: [b.scheduled_start ? new Date(b.scheduled_start as string).toLocaleString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : null, who ? `with ${who}` : null].filter(Boolean).join(" · "),
      amount: b.price_quoted === null ? null : Number(b.price_quoted),
      href: `/bookings/${b.id}`,
      from: "Services",
      tone: b.status === "no_show" || b.status === "cancelled" ? "bad" : b.status === "completed" ? "ok" : "teal",
    });
  }
  for (const d of documents.data ?? []) {
    // A receipt made for a till sale or a payment is the paper for an entry
    // already in the history; only a receipt issued by hand stands alone.
    if (d.type === "receipt" && (d.payment_id || d.source_entity_type === "sale")) continue;
    history.push({
      id: `doc:${d.id}`,
      kind: "document",
      at: (d.issued_at as string | null) ?? new Date(0).toISOString(),
      title: `${TYPE[d.type as string] ?? d.type} ${d.number}`,
      detail: String(d.status).replace(/_/g, " "),
      amount: d.total === null ? null : Number(d.total),
      href: `/documents/${d.id}`,
      from: "Documents",
      tone: d.status === "overdue" ? "warn" : "info",
    });
  }
  for (const p of payments.data ?? []) {
    const refund = p.status === "refunded" && p.reversal_of;
    history.push({
      id: `pay:${p.id}`,
      kind: "payment",
      at: p.occurred_at as string,
      title: refund ? `${money(Number(p.amount))} refunded` : `Paid ${money(Number(p.amount))} by ${METHOD[p.method as string] ?? p.method}`,
      detail:
        (p.source_entity_type === "document" ? "Against an invoice" : p.source_entity_type === "service_booking" ? "For a booking" : p.source_entity_type === "shop_order" ? "For a shop order" : "Payment") +
        (p.verification === "provider_confirmed" ? " · confirmed by the provider" : " · recorded by the business"),
      amount: Number(p.amount),
      href: p.source_entity_type === "document" ? `/documents/${p.source_entity_id}` : p.source_entity_type === "service_booking" ? `/bookings/${p.source_entity_id}` : null,
      from: "Payments",
      tone: refund ? "bad" : "ok",
    });
  }
  for (const m of messages.data ?? []) {
    // What the provider told us, and nothing more (7.2): queued is not sent,
    // sent is not delivered, and only some channels report reading.
    const STATE: Record<string, string> = { queued: "Waiting to send", sent: "Sent", delivered: "Delivered", read: "Read", failed: "Did not send", cancelled: "Not sent", suppressed: "Not sent, they opted out" };
    const went = ["sent", "delivered", "read"].includes(m.status as string);
    history.push({
      id: `msg:${m.id}`,
      kind: "message",
      at: m.created_at as string,
      title: `${MESSAGE[m.template_key as string] ?? "Message"} ${m.channel === "email" ? "by email" : "on WhatsApp"}`,
      detail: STATE[m.status as string] ?? String(m.status ?? "").replace(/_/g, " "),
      amount: null,
      href: m.source_entity_type === "document" ? `/documents/${m.source_entity_id}` : null,
      from: "Messages",
      tone: went ? "info" : "mute",
    });
  }
  history.sort((a, b) => (a.at < b.at ? 1 : -1));

  // Activity is something the customer did with the business: bought,
  // ordered, booked, was sent a document, paid. Messages are not: a send
  // says nothing about the customer, and a failed one even less (6).
  const activity = history.filter((h) => h.kind !== "message" && new Date(h.at).getTime() <= Date.now() && new Date(h.at).getUTCFullYear() > 2000);
  const purchaseDates = core as string[];
  const consentRows = (consent.data ?? []) as Array<{ id: string; granted_at: string; withdrawn_at: string | null; source: string | null; channel: string | null; evidence: Record<string, unknown> | null; kind?: string; withdrawn_source?: string | null }>;
  const standing = consentRows.find((r) => !r.withdrawn_at && r.kind !== "refusal") ?? consentRows[0] ?? null;

  return {
    id: c.id as string,
    name: c.display_name as string,
    phone: (c.phone_e164 as string | null) ?? null,
    email: (c.email as string | null) ?? null,
    updatedAt: c.updated_at as string,
    createdVia: (c.created_via as string) ?? "manual",
    createdAt: c.created_at as string,
    marketingConsent: Boolean(c.marketing_consent),
    marketing: marketingStatus(Boolean(c.marketing_consent), (c.marketing_opt_out_at as string | null) ?? null, standing),
    consentHistory: consentRows.map((r) => ({
      id: r.id,
      grantedAt: r.granted_at,
      withdrawnAt: r.withdrawn_at,
      channel: r.channel,
      source: r.source,
      method: typeof r.evidence?.method === "string" ? (r.evidence.method as string) : null,
      note: typeof r.evidence?.note === "string" ? (r.evidence.note as string) : null,
      kind: r.kind === "refusal" ? "refusal" : "grant",
      withdrawnSource: r.withdrawn_source ?? null,
      withdrawnMethod: (() => {
        const w = r.evidence?.withdrawal as Record<string, unknown> | undefined;
        if (r.kind === "refusal") return typeof r.evidence?.method === "string" ? (r.evidence.method as string) : null;
        return typeof w?.method === "string" ? (w.method as string) : null;
      })(),
    })),
    figures: {
      spent: Number(me?.spent ?? 0),
      owed: Number(me?.owed ?? 0),
      purchases: purchaseDates.length,
      lastPurchaseAt: purchaseDates[purchaseDates.length - 1] ?? null,
      intervalDays: observedInterval(purchaseDates),
      lastActivity: activity[0] ? { at: activity[0].at, kind: activity[0].kind } : null,
      firstInteraction: activity.length ? { at: activity[activity.length - 1].at, kind: activity[activity.length - 1].kind } : null,
    },
    history,
    notes: notes.error
      ? null
      : (notes.data ?? []).map((n) => ({
          id: n.id as string,
          body: n.body as string,
          createdAt: n.created_at as string,
          updatedAt: n.updated_at as string,
          createdBy: (n.created_by as string | null) ?? null,
          authorName: (n.author as unknown as { person: { full_name: string | null } | null } | null)?.person?.full_name ?? null,
          edited: n.updated_by !== null && new Date(n.updated_at as string).getTime() - new Date(n.created_at as string).getTime() > 1000,
        })),
    businessName: (business.data?.name as string | undefined) ?? "us",
  };
}
