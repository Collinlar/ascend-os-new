import "server-only";

import { supabaseServer } from "@/lib/supabase";
import type { StartOption } from "@/lib/documents/new";
import type { Tone } from "@/components/shell/Parts";

// Records from the older Ascend (0233): a read-only history. Nothing here is
// income, money owed or score evidence, so no other module reads this table.
// A business holds a few hundred at most and never gains more by trading, so
// a list is read whole and filtered here.

export type OlderKind = "invoice" | "receipt" | "proforma" | "order" | "booking" | "expense";
export type OlderView = "all" | "unpaid" | "invoices" | "receipts" | "proformas" | "orders" | "expenses";

export const OLDER_KIND: Record<OlderKind, string> = {
  invoice: "Invoice",
  receipt: "Receipt",
  proforma: "Proforma",
  order: "Shop order",
  booking: "Booking",
  expense: "Expense",
};

export const OLDER_VIEWS: Array<{ key: OlderView; label: string; kinds: OlderKind[] }> = [
  { key: "all", label: "All", kinds: ["invoice", "receipt", "proforma", "order", "booking", "expense"] },
  { key: "unpaid", label: "Unpaid", kinds: ["invoice"] },
  { key: "invoices", label: "Invoices", kinds: ["invoice"] },
  { key: "receipts", label: "Receipts", kinds: ["receipt"] },
  { key: "proformas", label: "Proformas", kinds: ["proforma"] },
  { key: "orders", label: "Orders and bookings", kinds: ["order", "booking"] },
  { key: "expenses", label: "Expenses", kinds: ["expense"] },
];

export interface OlderRow {
  id: string;
  kind: OlderKind;
  number: string | null;
  on: string;
  customerId: string | null;
  party: string | null;
  phone: string | null;
  total: number | null;
  state: string;
  period: string | null;
  deal: string;
  repeat: boolean;
  answer: "owed" | "not_owed" | null;
  documentId: string | null;
}

export interface OlderRecord extends OlderRow {
  email: string | null;
  lines: Array<{ description: string; quantity: number; price: number | null }>;
  details: Record<string, string | number>;
  photoUrl: string | null;
  answeredAt: string | null;
  document: { id: string; number: string | null; status: string } | null;
  related: OlderRow[];
}

type Raw = Record<string, unknown>;
const ROW = "id, kind, number, happened_on, customer_id, party_name, party_phone, total, state, period:details->>period, deal, repeat, answer, document_id";
const toRow = (r: Raw): OlderRow => ({
  id: r.id as string,
  kind: r.kind as OlderKind,
  number: (r.number as string) ?? null,
  on: r.happened_on as string,
  customerId: (r.customer_id as string) ?? null,
  party: (r.party_name as string) ?? null,
  phone: (r.party_phone as string) ?? null,
  total: r.total === null ? null : Number(r.total),
  state: r.state as string,
  period: (r.period as string) ?? null,
  deal: r.deal as string,
  repeat: r.repeat === true,
  answer: (r.answer as OlderRow["answer"]) ?? null,
  documentId: (r.document_id as string) ?? null,
});

/** An invoice nobody has said is owed or not. One for GHS 0 asks nothing. */
export const needsAnswer = (r: OlderRow) => r.kind === "invoice" && r.state === "pending" && (r.total ?? 0) > 0 && r.answer === null;

/** Where it stood in the older app, or what was answered here since. */
export function olderState(r: OlderRow): { text: string; tone: Tone } {
  if (r.kind === "receipt") return r.repeat ? { text: "Written twice", tone: "warn" } : { text: "Received", tone: "ok" };
  if (r.kind === "expense") return { text: "Spent", tone: "mute" };
  if (r.kind === "invoice" && r.state === "pending") {
    if (r.answer === "owed") return { text: "New invoice made", tone: "teal" };
    if (r.answer === "not_owed") return { text: "Not owed", tone: "mute" };
    return needsAnswer(r) ? { text: "Unpaid", tone: "warn" } : { text: "No amount", tone: "mute" };
  }
  const said: Record<string, { text: string; tone: Tone }> = {
    paid: { text: "Paid", tone: "ok" },
    void: { text: "Cancelled", tone: "mute" },
    cancelled: { text: "Cancelled", tone: "mute" },
    proforma: { text: "Proforma only", tone: "mute" },
    converted: { text: "Became an invoice", tone: "ok" },
    draft: { text: "Not taken up", tone: "mute" },
    delivered: { text: "Delivered", tone: "ok" },
    fulfilled: { text: "Done", tone: "ok" },
    confirmed: { text: "Confirmed", tone: "info" },
    pending: { text: "Not completed", tone: "mute" },
  };
  return said[r.state] ?? { text: r.state.charAt(0).toUpperCase() + r.state.slice(1).replace(/_/g, " "), tone: "mute" };
}

export const olderDay = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });
export const olderMonth = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", month: "long", year: "numeric" });

async function readAll(businessId: string): Promise<OlderRow[]> {
  const db = supabaseServer();
  const out: OlderRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("old_record").select(ROW).eq("business_id", businessId)
      .order("happened_on", { ascending: false }).order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as unknown as Raw[]).map(toRow));
    if ((data ?? []).length < 1000) return out;
  }
}

export interface OlderList {
  rows: OlderRow[];
  matched: number;
  page: number;
  pages: number;
  counts: Record<OlderView, number>;
  /** Every unanswered invoice, oldest first, whatever the view. */
  unanswered: OlderRow[];
  /** Null for someone who may not see the business's money. */
  years: Array<{ year: string; received: number; spent: number }> | null;
  repeats: number;
  any: boolean;
}

const PAGE = 40;

export async function loadOlder(
  businessId: string,
  { view, q, page, canSeeFigures }: { view: OlderView; q: string; page: number; canSeeFigures: boolean }
): Promise<OlderList> {
  // What the business spent follows Money's permission, as it does in Money.
  const all = (await readAll(businessId)).filter((r) => canSeeFigures || r.kind !== "expense");
  const needle = q.trim().toLowerCase();
  const digits = needle.replace(/\D/g, "").replace(/^0/, "");
  const found = needle
    ? all.filter((r) => (r.number ?? "").toLowerCase().includes(needle) || (r.party ?? "").toLowerCase().includes(needle) || (digits.length >= 4 && (r.phone ?? "").includes(digits)))
    : all;
  const inView = (v: OlderView) => {
    const kinds = OLDER_VIEWS.find((x) => x.key === v)!.kinds;
    return found.filter((r) => kinds.includes(r.kind) && (v !== "unpaid" || needsAnswer(r)));
  };
  const list = inView(view);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const at = Math.min(Math.max(1, Math.floor(page) || 1), pages);

  const years = new Map<string, { received: number; spent: number }>();
  for (const r of all) {
    if (r.total === null || (r.kind !== "receipt" && r.kind !== "expense") || r.repeat) continue;
    const y = years.get(r.on.slice(0, 4)) ?? { received: 0, spent: 0 };
    if (r.kind === "receipt") y.received += r.total;
    else y.spent += r.total;
    years.set(r.on.slice(0, 4), y);
  }
  return {
    rows: list.slice((at - 1) * PAGE, at * PAGE),
    matched: list.length,
    page: at,
    pages,
    counts: Object.fromEntries(OLDER_VIEWS.map((v) => [v.key, inView(v.key).length])) as Record<OlderView, number>,
    unanswered: all.filter(needsAnswer).reverse(),
    years: canSeeFigures ? Array.from(years, ([year, v]) => ({ year, ...v })).sort((a, b) => (a.year < b.year ? 1 : -1)) : null,
    repeats: all.filter((r) => r.repeat).length,
    any: all.length > 0,
  };
}

/** For the links into this history. None, or not brought over yet, is 0. */
export async function countOlder(businessId: string): Promise<{ total: number; unanswered: number }> {
  const db = supabaseServer();
  const rows = () => db.from("old_record").select("id", { count: "exact", head: true }).eq("business_id", businessId);
  const [all, open] = await Promise.all([rows().neq("kind", "expense"), rows().eq("kind", "invoice").eq("state", "pending").gt("total", 0).is("answer", null)]);
  return { total: all.count ?? 0, unanswered: open.count ?? 0 };
}

/** One customer's older records, newest first. */
export async function olderForCustomer(businessId: string, customerId: string): Promise<OlderRow[]> {
  const { data } = await supabaseServer().from("old_record").select(ROW).eq("business_id", businessId).eq("customer_id", customerId)
    .order("happened_on", { ascending: false }).order("id").limit(200);
  return ((data ?? []) as unknown as Raw[]).map(toRow);
}

export async function loadOlderRecord(businessId: string, id: string, canSeeFigures: boolean): Promise<OlderRecord | null> {
  const db = supabaseServer();
  const { data, error } = await db.from("old_record").select(`${ROW}, party_email, lines, details, photo, answered_at, document:document_id(id, number, status)`)
    .eq("business_id", businessId).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const r = data as unknown as Raw;
  const row = toRow(r);
  if (row.kind === "expense" && !canSeeFigures) return null;
  const [{ data: rest }, photo] = await Promise.all([
    db.from("old_record").select(ROW).eq("business_id", businessId).eq("deal", row.deal).neq("id", row.id).order("happened_on").order("id"),
    // Private: the address stops working after ten minutes.
    r.photo ? db.storage.from("money-receipts").createSignedUrl(r.photo as string, 600) : null,
  ]);
  return {
    ...row,
    email: (r.party_email as string) ?? null,
    lines: (r.lines as OlderRecord["lines"]) ?? [],
    details: (r.details as OlderRecord["details"]) ?? {},
    photoUrl: photo?.data?.signedUrl ?? null,
    answeredAt: (r.answered_at as string) ?? null,
    document: (r.document as OlderRecord["document"]) ?? null,
    related: ((rest ?? []) as unknown as Raw[]).map(toRow),
  };
}

/** Fills the invoice editor from an unpaid older invoice, to check and send. */
export async function olderInvoiceStart(businessId: string, id: string): Promise<StartOption | null> {
  const r = await loadOlderRecord(businessId, id, false);
  if (!r || !needsAnswer(r)) return null;
  const name = r.party ?? "";
  return {
    id: r.id,
    label: r.number ? `Older invoice ${r.number}` : "Older invoice",
    sub: [name || "No name given", olderDay(r.on)].join(" · "),
    total: r.total ?? 0,
    customerId: r.customerId,
    customerName: r.party,
    contact: { name, phone: r.phone ?? "", email: r.email ?? "" },
    note: `Replaces invoice ${r.number ? `${r.number} ` : ""}of ${olderDay(r.on)}${r.period ? `, for ${olderMonth(r.period)}` : ""}.`,
    lines: r.lines.map((l) => ({ itemId: null, description: l.description, quantity: l.quantity, unitPrice: l.price ?? 0 })),
  };
}
