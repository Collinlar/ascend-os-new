// Suggested follow-ups (Customers spec v1.0, 8.3; 0212).
//
// Ascend offers a follow-up where the records say one is due: an invoice
// past its due date and still owed, or a quotation sent three or more days
// ago with no answer yet. They are offered, never created on their own, and
// a suggestion disappears once a follow-up about that document is open or
// was finished in the last seven days. Before 0212 runs the task has no
// "about" column, so nothing is suggested.

import { supabaseServer } from "@/lib/supabase";

export interface Suggestion {
  kind: "overdue_invoice" | "quote_waiting";
  documentId: string;
  number: string;
  customerId: string;
  customerName: string;
  /** The follow-up's words if they take it. */
  title: string;
  /** Why it is suggested, one line. */
  why: string;
  amount: number;
}

const QUOTE_WAIT_DAYS = 3;
const QUIET_AFTER_DONE_DAYS = 7;
const ACCRA = "Africa/Accra";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: ACCRA });
const ghs = (n: number) => `GHS ${n.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export async function loadSuggestions(businessId: string, opts: { customerId?: string; limit?: number } = {}): Promise<Suggestion[]> {
  const db = supabaseServer();
  const limit = opts.limit ?? 20;

  // Follow-ups already about a document: open, or finished in the last week.
  const since = new Date(Date.now() - QUIET_AFTER_DONE_DAYS * 864e5).toISOString();
  const about = await db
    .from("task")
    .select("about_entity_id, status, updated_at")
    .eq("business_id", businessId)
    .eq("source_entity_type", "customer")
    .not("about_entity_id", "is", null)
    .or(`status.in.(open,in_progress,blocked),updated_at.gte.${since}`)
    .limit(2000);
  if (about.error) return [];
  const covered = new Set((about.data ?? []).map((r) => r.about_entity_id as string));

  const out: Suggestion[] = [];

  // Overdue invoices, oldest first.
  const aging = await db.rpc("receivables_aging", { p_business: businessId });
  const overdue = ((aging.data ?? []) as Array<{ origin_type: string; document_number: string | null; customer_id: string | null; customer_name: string | null; outstanding: number | string; days_overdue: number | null }>)
    .filter((r) => r.origin_type === "document" && r.document_number && r.customer_id && Number(r.outstanding) > 0.005 && (r.days_overdue ?? 0) > 0)
    .filter((r) => !opts.customerId || r.customer_id === opts.customerId)
    .sort((a, b) => (b.days_overdue ?? 0) - (a.days_overdue ?? 0));
  if (overdue.length) {
    const { data: docs } = await db
      .from("document")
      .select("id, number, customer_id")
      .eq("business_id", businessId)
      .eq("type", "invoice")
      .in("number", overdue.slice(0, 200).map((r) => r.document_number as string));
    const byNumber = new Map((docs ?? []).map((d) => [d.number as string, d]));
    for (const r of overdue) {
      const d = byNumber.get(r.document_number as string);
      if (!d || covered.has(d.id as string)) continue;
      const days = r.days_overdue ?? 0;
      out.push({
        kind: "overdue_invoice",
        documentId: d.id as string,
        number: r.document_number as string,
        customerId: r.customer_id as string,
        customerName: r.customer_name ?? "A customer",
        title: `Ask about ${r.document_number}, ${ghs(Number(r.outstanding))} still owed`,
        why: `Invoice ${r.document_number} is ${days} day${days === 1 ? "" : "s"} past its due date with ${ghs(Number(r.outstanding))} still owed.`,
        amount: Number(r.outstanding),
      });
    }
  }

  // Quotations sent a few days ago with no answer and no invoice made from them.
  const before = new Date(Date.now() - QUOTE_WAIT_DAYS * 864e5).toISOString();
  let q = db
    .from("document")
    .select("id, number, total, issued_at, valid_until, customer_id, customer:customer_id(display_name)")
    .eq("business_id", businessId)
    .eq("type", "quotation")
    .in("status", ["issued", "sent", "delivered", "viewed"])
    .not("number", "is", null)
    .not("customer_id", "is", null)
    .lte("issued_at", before)
    .or(`valid_until.is.null,valid_until.gte.${today()}`)
    .order("issued_at", { ascending: true })
    .limit(100);
  if (opts.customerId) q = q.eq("customer_id", opts.customerId);
  const quotes = (await q).data ?? [];
  if (quotes.length) {
    const { data: kids } = await db
      .from("document")
      .select("converted_from")
      .eq("business_id", businessId)
      .in("converted_from", quotes.map((d) => d.id as string));
    const converted = new Set((kids ?? []).map((k) => k.converted_from as string));
    for (const d of quotes) {
      if (converted.has(d.id as string) || covered.has(d.id as string)) continue;
      const days = Math.floor((Date.now() - new Date(d.issued_at as string).getTime()) / 864e5);
      out.push({
        kind: "quote_waiting",
        documentId: d.id as string,
        number: d.number as string,
        customerId: d.customer_id as string,
        customerName: (d.customer as unknown as { display_name: string | null } | null)?.display_name ?? "A customer",
        title: `Ask whether they want to go ahead with ${d.number as string}`,
        why: `Quotation ${d.number as string} went out ${days} days ago and they have not answered yet.`,
        amount: Number(d.total ?? 0),
      });
    }
  }

  return out.slice(0, limit);
}
