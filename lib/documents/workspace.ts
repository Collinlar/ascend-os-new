import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { DOCUMENT_TEMPLATES, communicationStates, unknownPriceLines, type CommState } from "./states";

// Documents (Ascend Documents, Commercial Transactions & Document Lifecycle
// Experience spec v1.0, sections 4 and 9).
//
// Two loaders:
// - the Overview: what needs the merchant, the four invoice figures with
//   their scope said plainly, and a short list of recent work in which till
//   receipts are counted rather than listed;
// - the register: every document, filtered and paged on the server, so a
//   supermarket with 15,000 receipts never loads them all at once.
//
// Balances come from the Financial Foundation (receivables_aging, 0102), so
// "owed" is the same number Money shows for invoices. Money's own total also
// counts sales on credit, Shop orders and bookings that have no invoice, so
// the two can differ, and each page says what it counts.

const ACCRA = "Africa/Accra";
const accraDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: ACCRA });

const SOURCE: Record<string, string> = {
  sale: "Till sale",
  shop_order: "Shop order",
  service_booking: "Booking",
  project: "Job",
  stock_order: "Stock order",
};

export const TYPE_LABEL: Record<string, string> = {
  quotation: "Quotation",
  proforma: "Proforma",
  invoice: "Invoice",
  receipt: "Receipt",
  credit_note: "Credit note",
  purchase_order: "Purchase order",
  delivery_note: "Delivery note",
};

export interface ListDoc {
  id: string;
  type: string;
  status: string;
  number: string | null;
  total: number | null;
  dueDate: string | null;
  createdAt: string;
  issuedAt: string | null;
  /** Still owed after payments and credits; null when nothing is or the kind is not payable. */
  outstanding: number | null;
  /** The customer or supplier, or how an unnamed one reads. */
  partyName: string;
  /** True when no customer was recorded (a walk-in at the till). */
  partyMissing: boolean;
  /** Where it came from: "Booking", "Shop order", "From QUO-0012". */
  cameFrom: string;
  /** A purchase order with at least one line still to be priced. */
  priceToConfirm: boolean;
  comm: CommState;
}

export interface DocFigures {
  /** The day the balances are as of. */
  asOf: string;
  outstanding: number;
  openCount: number;
  overdue: number;
  overdueCount: number;
  oldestOverdueDays: number | null;
  /** First day of the collection period (this month in Accra). */
  periodStart: string;
  collectedThisMonth: number;
  paymentsThisMonth: number;
  /** Share of this month's money that came through pay links, 0 to 100. */
  viaPayLinks: number;
  /** Days from issue to the last payment, invoices paid in full in the last 90 days. */
  avgDaysToPay: number | null;
  paidInvoices90: number;
}

export interface Attention {
  overdue: Array<{ id: string; number: string | null; customer: string | null; outstanding: number; daysOverdue: number; reachable: boolean }>;
  /** Quotations the customer accepted that have no invoice yet. */
  accepted: Array<{ id: string; number: string | null; customer: string | null; total: number | null }>;
  drafts: Array<{ id: string; type: string; customer: string | null; total: number | null }>;
  /** Issued documents whose message did not go, with nothing since. */
  failedSends: Array<{ id: string; type: string; number: string | null; customer: string | null; why: string }>;
  /** Open purchase orders with lines still to be priced. */
  unpriced: Array<{ id: string; number: string | null; supplier: string | null; lines: number }>;
  /** Documents waiting for someone's approval. */
  approvals: Array<{ id: string; type: string; number: string | null; customer: string | null }>;
}

export interface OverviewData {
  figures: DocFigures;
  attention: Attention;
  recent: ListDoc[];
  receipts: { total: number; last30: number };
  totalDocuments: number;
}

type Row = Record<string, unknown>;
const DOC_COLUMNS =
  "id, type, status, number, total, due_date, created_at, issued_at, source_entity_type, converted_from, payment_id, lines, customer:customer_id(display_name, phone_e164, email), supplier:supplier_id(name)";

const partyOf = (d: Row): string | null =>
  (d.supplier as { name: string } | null)?.name ?? (d.customer as { display_name: string } | null)?.display_name ?? null;

/** Turns rows into list entries, with where each came from, its reach and its pricing state. */
async function toListDocs(businessId: string, rows: Row[], owedBy: Map<string, number>): Promise<ListDoc[]> {
  const db = supabaseServer();
  const byId = new Map(rows.map((d) => [d.id as string, d]));
  const missingParents = rows.map((d) => d.converted_from as string | null).filter((x): x is string => !!x && !byId.has(x));
  const parents = new Map<string, string | null>();
  const [ps, comm, unpriced] = await Promise.all([
    missingParents.length > 0
      ? db.from("document").select("id, number").eq("business_id", businessId).in("id", Array.from(new Set(missingParents)))
      : Promise.resolve({ data: [] as Row[] }),
    communicationStates(businessId, rows.filter((d) => d.number).map((d) => d.id as string)),
    unknownPriceLines(rows.map((d) => ({ id: d.id as string, type: d.type as string, lines: d.lines }))),
  ]);
  for (const p of (ps.data ?? []) as Row[]) parents.set(p.id as string, (p.number as string | null) ?? null);

  return rows.map((d) => {
    const parentId = d.converted_from as string | null;
    const parentNumber = parentId ? ((byId.get(parentId)?.number as string | null | undefined) ?? parents.get(parentId) ?? null) : null;
    const cameFrom = parentId
      ? parentNumber
        ? `From ${parentNumber}`
        : "Made from another"
      : d.payment_id
        ? "A payment"
        : d.source_entity_type && SOURCE[d.source_entity_type as string]
          ? SOURCE[d.source_entity_type as string]
          : "Made here";
    const name = partyOf(d);
    const type = d.type as string;
    const payable = type === "invoice" && Boolean(d.number);
    return {
      id: d.id as string,
      type,
      status: d.status as string,
      number: (d.number as string | null) ?? null,
      total: d.total === null || d.total === undefined ? null : Number(d.total),
      dueDate: (d.due_date as string | null) ?? null,
      createdAt: d.created_at as string,
      issuedAt: (d.issued_at as string | null) ?? null,
      outstanding: payable ? owedBy.get(d.number as string) ?? 0 : null,
      partyName: name ?? (type === "receipt" ? "Walk-in customer" : type === "purchase_order" ? "No supplier named" : "Customer not recorded"),
      partyMissing: !name,
      cameFrom,
      priceToConfirm: unpriced.has(d.id as string),
      comm: comm.get(d.id as string) ?? { kind: "none" },
    };
  });
}

/** What each issued invoice still owes, by number, and the invoice-only figures. */
async function owedFromAging(businessId: string) {
  const db = supabaseServer();
  const aging = await db.rpc("receivables_aging", { p_business: businessId });
  const owedBy = new Map<string, number>();
  const fig = { outstanding: 0, openCount: 0, overdue: 0, overdueCount: 0, oldestOverdueDays: null as number | null };
  for (const r of (aging.data ?? []) as Array<{ document_number: string | null; origin_type: string; outstanding: number | string; days_overdue: number | null }>) {
    // Only invoices count here. A Shop order linked to an invoice reads
    // as the invoice, once (spec 9: never add a linked obligation twice).
    if (r.origin_type !== "document" || !r.document_number) continue;
    owedBy.set(r.document_number, (owedBy.get(r.document_number) ?? 0) + Number(r.outstanding));
    fig.outstanding += Number(r.outstanding);
    fig.openCount += 1;
    if ((r.days_overdue ?? 0) > 0) {
      fig.overdue += Number(r.outstanding);
      fig.overdueCount += 1;
      fig.oldestOverdueDays = Math.max(fig.oldestOverdueDays ?? 0, r.days_overdue ?? 0);
    }
  }
  return { owedBy, fig, failed: Boolean(aging.error) };
}

export async function loadDocumentsOverview(businessId: string): Promise<OverviewData> {
  const db = supabaseServer();
  const today = accraDay(new Date());
  const monthStart = `${today.slice(0, 8)}01`;
  const ninetyAgo = new Date(Date.now() - 90 * 864e5).toISOString();
  const thirtyAgo = new Date(Date.now() - 30 * 864e5).toISOString();

  const [{ owedBy, fig }, monthPay, recentPay, drafts, quotes, approvals, recent, receiptsAll, receipts30, total, failedMsgs, pos] = await Promise.all([
    owedFromAging(businessId),
    db
      .from("payment")
      .select("amount, status, reversal_of, verification")
      .eq("business_id", businessId)
      .eq("source_entity_type", "document")
      .in("status", ["confirmed", "refunded"])
      .gte("occurred_at", new Date(`${monthStart}T00:00:00Z`).toISOString()),
    db
      .from("payment")
      .select("source_entity_id, occurred_at")
      .eq("business_id", businessId)
      .eq("source_entity_type", "document")
      .eq("status", "confirmed")
      .is("reversal_of", null)
      .gte("occurred_at", ninetyAgo)
      .limit(2000),
    db
      .from("document")
      .select("id, type, total, customer:customer_id(display_name), supplier:supplier_id(name)")
      .eq("business_id", businessId)
      .eq("status", "draft")
      .is("number", null)
      .order("updated_at", { ascending: false })
      .limit(50),
    db
      .from("document")
      .select("id, number, total, customer:customer_id(display_name)")
      .eq("business_id", businessId)
      .eq("type", "quotation")
      .in("status", ["accepted", "approved"])
      .order("created_at", { ascending: false })
      .limit(50),
    db
      .from("document")
      .select("id, type, number, customer:customer_id(display_name), supplier:supplier_id(name)")
      .eq("business_id", businessId)
      .eq("status", "pending_approval")
      .limit(20),
    db.from("document").select(DOC_COLUMNS).eq("business_id", businessId).neq("type", "receipt").order("created_at", { ascending: false }).limit(6),
    db.from("document").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("type", "receipt"),
    db.from("document").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("type", "receipt").gte("created_at", thirtyAgo),
    db.from("document").select("id", { count: "exact", head: true }).eq("business_id", businessId),
    db
      .from("message")
      .select("source_entity_id")
      .eq("business_id", businessId)
      .eq("source_entity_type", "document")
      .in("template_key", DOCUMENT_TEMPLATES)
      .not("status", "in", "(queued,sent,delivered,read)")
      .gte("created_at", thirtyAgo)
      .limit(200),
    db
      .from("document")
      .select("id, type, number, status, lines, supplier:supplier_id(name)")
      .eq("business_id", businessId)
      .eq("type", "purchase_order")
      .neq("status", "cancelled")
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  // Money in this month on invoices, less refunds.
  let collected = 0;
  let viaLinks = 0;
  let paymentsThisMonth = 0;
  for (const p of monthPay.data ?? []) {
    const n = Number(p.amount);
    if (p.status === "confirmed" && !p.reversal_of) {
      collected += n;
      paymentsThisMonth += 1;
      if (p.verification === "provider_confirmed") viaLinks += n;
    } else if (p.status === "refunded" && p.reversal_of) {
      collected -= n;
    }
  }

  // Days to payment: issue to the last payment, for invoices now paid in
  // full. A credited invoice is not "paid", so it never shortens this.
  const lastPaid = new Map<string, string>();
  for (const p of recentPay.data ?? []) {
    const id = p.source_entity_id as string;
    if (!lastPaid.has(id) || (p.occurred_at as string) > lastPaid.get(id)!) lastPaid.set(id, p.occurred_at as string);
  }
  const spans: number[] = [];
  if (lastPaid.size > 0) {
    const { data: paid } = await db
      .from("document")
      .select("id, issued_at")
      .eq("business_id", businessId)
      .eq("type", "invoice")
      .eq("status", "paid")
      .in("id", Array.from(lastPaid.keys()).slice(0, 500));
    for (const d of paid ?? []) {
      const at = lastPaid.get(d.id as string);
      if (!at || !d.issued_at) continue;
      spans.push(Math.max(0, (new Date(at).getTime() - new Date(d.issued_at as string).getTime()) / 864e5));
    }
  }

  // Overdue invoices, oldest first, with whether they can be reminded.
  const owedNumbers = Array.from(owedBy.entries()).filter(([, v]) => v > 0.005).map(([k]) => k);
  const overdueRows = owedNumbers.length
    ? (
        await db
          .from("document")
          .select("id, number, due_date, customer:customer_id(display_name, phone_e164, email)")
          .eq("business_id", businessId)
          .eq("type", "invoice")
          .in("number", owedNumbers.slice(0, 500))
          .lt("due_date", today)
      ).data ?? []
    : [];
  const overdue = overdueRows
    .map((d) => {
      const c = d.customer as unknown as { display_name: string | null; phone_e164: string | null; email: string | null } | null;
      return {
        id: d.id as string,
        number: d.number as string,
        customer: c?.display_name ?? null,
        outstanding: owedBy.get(d.number as string) ?? 0,
        daysOverdue: Math.round((new Date(`${today}T00:00:00Z`).getTime() - new Date(`${d.due_date}T00:00:00Z`).getTime()) / 864e5),
        reachable: Boolean(c?.phone_e164 || c?.email),
      };
    })
    .sort((a, b) => b.daysOverdue - a.daysOverdue);

  // Accepted quotations with no invoice or proforma made from them.
  const quoteRows = (quotes.data ?? []) as Row[];
  const invoiced = new Set<string>();
  if (quoteRows.length > 0) {
    const { data: kids } = await db
      .from("document")
      .select("converted_from")
      .eq("business_id", businessId)
      .in("type", ["invoice", "proforma"])
      .in("converted_from", quoteRows.map((q) => q.id as string));
    for (const k of kids ?? []) invoiced.add(k.converted_from as string);
  }
  const accepted = quoteRows
    .filter((q) => !invoiced.has(q.id as string))
    .map((q) => ({ id: q.id as string, number: (q.number as string | null) ?? null, customer: partyOf(q), total: q.total === null ? null : Number(q.total) }));

  // Messages that did not go, where nothing has gone since.
  const failedIds = Array.from(new Set((failedMsgs.data ?? []).map((m) => m.source_entity_id as string)));
  const failedSends: Attention["failedSends"] = [];
  if (failedIds.length > 0) {
    const states = await communicationStates(businessId, failedIds);
    const stillFailed = failedIds.filter((id) => states.get(id)?.kind === "failed");
    if (stillFailed.length > 0) {
      const { data: fd } = await db
        .from("document")
        .select("id, type, number, customer:customer_id(display_name)")
        .eq("business_id", businessId)
        .in("id", stillFailed)
        .neq("status", "cancelled");
      for (const d of (fd ?? []) as Row[]) {
        const s = states.get(d.id as string);
        failedSends.push({ id: d.id as string, type: d.type as string, number: (d.number as string | null) ?? null, customer: partyOf(d), why: s?.kind === "failed" ? s.why : "" });
      }
    }
  }

  // Purchase orders still waiting on a price, while the order is open.
  const poRows = (pos.data ?? []) as Row[];
  const unknown = await unknownPriceLines(poRows.map((d) => ({ id: d.id as string, type: "purchase_order", lines: d.lines })));
  const closedOrders = new Set<string>();
  if (unknown.size > 0) {
    const { data: so } = await db.from("stock_order").select("document_id, status").in("document_id", Array.from(unknown.keys()));
    for (const o of so ?? []) if (o.status !== "open") closedOrders.add(o.document_id as string);
  }
  const unpriced = poRows
    .filter((d) => unknown.has(d.id as string) && !closedOrders.has(d.id as string))
    .map((d) => ({ id: d.id as string, number: (d.number as string | null) ?? null, supplier: partyOf(d), lines: unknown.get(d.id as string)?.size ?? 0 }));

  return {
    figures: {
      asOf: today,
      ...fig,
      periodStart: monthStart,
      collectedThisMonth: Math.max(0, collected),
      paymentsThisMonth,
      viaPayLinks: collected > 0 ? Math.round((viaLinks / collected) * 100) : 0,
      avgDaysToPay: spans.length ? Math.round((spans.reduce((a, b) => a + b, 0) / spans.length) * 10) / 10 : null,
      paidInvoices90: spans.length,
    },
    attention: {
      overdue,
      accepted,
      drafts: ((drafts.data ?? []) as Row[]).map((d) => ({ id: d.id as string, type: d.type as string, customer: partyOf(d), total: d.total === null ? null : Number(d.total) })),
      failedSends,
      unpriced,
      approvals: ((approvals.data ?? []) as Row[]).map((d) => ({ id: d.id as string, type: d.type as string, number: (d.number as string | null) ?? null, customer: partyOf(d) })),
    },
    recent: await toListDocs(businessId, (recent.data ?? []) as Row[], owedBy),
    receipts: { total: receiptsAll.count ?? 0, last30: receipts30.count ?? 0 },
    totalDocuments: total.count ?? 0,
  };
}

// ------------------------------------------------------------ register --

export type RegisterView = "all" | "invoices" | "unpaid" | "quotations" | "receipts" | "purchasing" | "other" | "drafts";

export const REGISTER_VIEWS: Array<{ key: RegisterView; label: string }> = [
  { key: "all", label: "All" },
  { key: "invoices", label: "Invoices" },
  { key: "unpaid", label: "Not paid yet" },
  { key: "quotations", label: "Quotations" },
  { key: "receipts", label: "Receipts" },
  { key: "purchasing", label: "Purchasing" },
  { key: "other", label: "Other" },
  { key: "drafts", label: "Drafts" },
];

const VIEW_TYPES: Partial<Record<RegisterView, string[]>> = {
  invoices: ["invoice"],
  quotations: ["quotation", "proforma"],
  receipts: ["receipt"],
  purchasing: ["purchase_order"],
  other: ["delivery_note", "credit_note"],
};

export const PAGE_SIZE = 25;

export interface RegisterData {
  docs: ListDoc[];
  total: number;
  page: number;
  pages: number;
  counts: Partial<Record<RegisterView, number>>;
}

/** The safe form of a search word for a PostgREST filter: letters, digits, spaces and - only. */
export function cleanSearch(q: string): string {
  // Letters (including accented ones), digits, spaces and hyphens: nothing
  // that could change the meaning of the filter it is put into.
  return q.replace(/[^0-9A-Za-z\u00C0-\u024F\s-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

/**
 * The register's filter, shared by the page and the export: the view, the
 * search over number and customer or supplier name, always this business.
 */
export async function registerScope(businessId: string, rawQ: string) {
  const db = supabaseServer();
  const { owedBy } = await owedFromAging(businessId);
  const q = cleanSearch(rawQ);

  // Search reaches the number, and the customer's or supplier's name.
  let partyFilter: string | null = null;
  if (q) {
    const [cs, ss] = await Promise.all([
      db.from("customer").select("id").eq("business_id", businessId).ilike("display_name", `%${q}%`).limit(100),
      db.from("supplier").select("id").eq("business_id", businessId).ilike("name", `%${q}%`).limit(50),
    ]);
    const parts = [`number.ilike.%${q}%`];
    const cids = (cs.data ?? []).map((c) => c.id as string);
    const sids = (ss.data ?? []).map((s) => s.id as string);
    if (cids.length) parts.push(`customer_id.in.(${cids.join(",")})`);
    if (sids.length) parts.push(`supplier_id.in.(${sids.join(",")})`);
    partyFilter = parts.join(",");
  }
  const unpaidNumbers = Array.from(owedBy.entries()).filter(([, v]) => v > 0.005).map(([k]) => k);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const scoped = (query: any, view: RegisterView) => {
    let x = query.eq("business_id", businessId);
    const types = VIEW_TYPES[view];
    if (types) x = types.length === 1 ? x.eq("type", types[0]) : x.in("type", types);
    if (view === "drafts") x = x.eq("status", "draft").is("number", null);
    if (view === "unpaid") x = x.eq("type", "invoice").in("number", unpaidNumbers.length ? unpaidNumbers.slice(0, 500) : ["-"]);
    if (partyFilter) x = x.or(partyFilter);
    return x;
  };
  return { owedBy, scoped };
}

export const REGISTER_COLUMNS = DOC_COLUMNS;

export async function loadDocumentRegister(
  businessId: string,
  opts: { view: RegisterView; q: string; page: number }
): Promise<RegisterData> {
  const db = supabaseServer();
  const { owedBy, scoped } = await registerScope(businessId, opts.q);

  const page = Math.max(1, Math.floor(opts.page) || 1);
  const from = (page - 1) * PAGE_SIZE;
  const [rows, ...counts] = await Promise.all([
    scoped(db.from("document").select(DOC_COLUMNS, { count: "exact" }), opts.view)
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1),
    ...REGISTER_VIEWS.map((v) => scoped(db.from("document").select("id", { count: "exact", head: true }), v.key)),
  ]);

  const total = (rows.count as number | null) ?? 0;
  const countMap: Partial<Record<RegisterView, number>> = {};
  REGISTER_VIEWS.forEach((v, i) => {
    countMap[v.key] = ((counts[i] as { count: number | null }).count as number | null) ?? 0;
  });

  return {
    docs: await toListDocs(businessId, ((rows.data ?? []) as Row[]) ?? [], owedBy),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    counts: countMap,
  };
}
