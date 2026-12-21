// Balance & Payments read model (Balance, Billing & Payment Experience
// spec v1.0, BPE-01 to BPE-03). Presentation only: nothing here writes, and
// the ledger stays as it is. Everything is worked out on the server from
// the authoritative rows, in whole pesewas, so no total is ever summed from
// a page of rows or parsed from a displayed string.
//
// How the rows link (audit, 12 Dec 2026):
// - A top-up order, once paid, writes a balance_entry top_up whose source is
//   the order (0149 onwards). Older top-ups came through a payment_intent
//   (0016 onwards) and have no order.
// - A purchase paid from the Balance writes a deduction billing.<sku> whose
//   source is the order (pay_ascend_quote, 0154/0188/0195). The order is the
//   one purchase; the deduction is never shown as a second one.
// - A refund is recorded on the order (0167) or per package part (0189);
//   a refund to the Balance also writes a reversal whose source is the
//   order, which is the same refund and not shown twice.
// - Discover clicks and customer messages are deductions with no order:
//   Balance usage. Sponsored credit pays Discover first (balance_pots, 0154).
// - Reserved = what running or submitted campaigns may still spend
//   (budget - spent), from balance_pots.

import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { activeMembership } from "@/lib/auth/active-business";
import { OPERATOR_ROLE } from "@/lib/authority/operator";

const ACCRA = "Africa/Accra";
const toCents = (v: unknown) => Math.round(Number(v ?? 0) * 100);
const fromCents = (c: number) => c / 100;

// ---------------------------------------------------------------------------
// Who may see the Balance
// ---------------------------------------------------------------------------

/** Whether this person may see the business's commercial funds (spec 9 and
 *  10.2): business.settings, as Billing asks. Cashiers and Ascend's setup
 *  operators never see them. Unknown means no. */
export async function canSeeBalance(personId: string, businessId: string): Promise<boolean> {
  try {
    const m = await activeMembership<{ id: string; business_id: string; role: { key: string } | null }>(personId, "id, business_id, role:role_id(key)");
    if (!m || m.business_id !== businessId || m.role?.key === OPERATOR_ROLE) return false;
    const { data, error } = await supabaseServer().rpc("membership_authority", { p_membership: m.id });
    if (error || !data) return false;
    const a = data as { active: boolean; permissions: string[] | null };
    return a.active && (a.permissions ?? []).includes("business.settings");
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Balance summary
// ---------------------------------------------------------------------------

export type BalanceSummary =
  | {
      ok: true;
      /** The business's own money: unspent, what campaigns hold, and what is left to spend. */
      own: number;
      ownReserved: number;
      ownAvailable: number;
      /** Sponsored or promotional credit, Discover only. */
      sponsored: number;
      sponsoredReserved: number;
      sponsoredAvailable: number;
      sponsorName: string | null;
      sponsorUntil: string | null;
      reserved: number;
      asOf: string;
    }
  | { ok: false };

/** The Balance as balance_pots works it out. Never a made-up zero: a failed read says so. */
export async function loadBalanceSummary(businessId: string): Promise<BalanceSummary> {
  const db = supabaseServer();
  const pots = await db.rpc("balance_pots", { p_business: businessId });
  if (pots.error || !pots.data) return { ok: false };
  const p = pots.data as Record<string, number | string>;
  const own = toCents(p.own);
  const ownAvailable = toCents(p.own_available);
  const sponsored = toCents(p.sponsored);
  const sponsoredAvailable = toCents(p.sponsored_available ?? 0);
  let sponsorName: string | null = null;
  let sponsorUntil: string | null = null;
  if (sponsored > 0) {
    const { data } = await db
      .from("balance_entry")
      .select("kind, sponsorship:sponsorship_id(ends_at, institution:institution_id(name))")
      .eq("business_id", businessId)
      .in("kind", ["sponsor_credit", "promo_credit"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const sp = (data as { sponsorship: { ends_at: string | null; institution: { name: string } | null } | null } | null)?.sponsorship;
    sponsorName = sp?.institution?.name ?? null;
    sponsorUntil = sp?.ends_at ?? null;
  }
  return {
    ok: true,
    own: fromCents(own),
    ownReserved: fromCents(Math.max(0, own - ownAvailable)),
    ownAvailable: fromCents(ownAvailable),
    sponsored: fromCents(sponsored),
    sponsoredReserved: fromCents(Math.max(0, sponsored - sponsoredAvailable)),
    sponsoredAvailable: fromCents(sponsoredAvailable),
    sponsorName,
    sponsorUntil,
    reserved: fromCents(toCents(p.reserved)),
    asOf: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Reservations
// ---------------------------------------------------------------------------

export interface Reservation {
  id: string;
  name: string;
  reserved: number;
  used: number;
  status: string;
  endsAt: string | null;
  href: string;
}

/** What live and submitted campaigns hold: the same rows balance_pots counts. */
export async function loadReservations(businessId: string): Promise<Reservation[] | null> {
  const { data, error } = await supabaseServer()
    .from("discover_campaign")
    .select("id, status, review_status, budget, spent, ends_at, listing:listing_id(item:item_id(name))")
    .eq("business_id", businessId)
    .neq("status", "ended")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return null;
  return ((data ?? []) as Array<Record<string, unknown>>)
    .filter((c) => c.status === "running" || c.review_status === "pending")
    .map((c) => {
      const left = Math.max(0, toCents(c.budget) - toCents(c.spent));
      const item = (c.listing as { item: { name: string } | null } | null)?.item?.name;
      return {
        id: c.id as string,
        name: item ? `Discover campaign: ${item}` : "Discover campaign",
        reserved: fromCents(left),
        used: fromCents(toCents(c.spent)),
        status: c.status === "running" ? "Running" : "Waiting for review",
        endsAt: (c.ends_at as string | null) ?? null,
        href: `/growth/campaigns/${c.id as string}`,
      };
    })
    .filter((r) => r.reserved > 0);
}

// ---------------------------------------------------------------------------
// Period
// ---------------------------------------------------------------------------

export type PeriodKey = "this_month" | "last_month" | "this_year" | "custom";

export interface Period {
  key: PeriodKey;
  label: string;
  /** Start-inclusive, end-exclusive, as Accra dates (YYYY-MM-DD). */
  from: string;
  to: string;
  /** The same bounds as instants. Accra keeps GMT all year (no daylight
   *  saving), so an Accra midnight is 00:00 UTC. */
  startIso: string;
  endIso: string;
}

const isDate = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const longDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short", year: "numeric" });

export function resolvePeriod(sp: { period?: string; from?: string; to?: string }, now = new Date()): Period {
  const today = now.toLocaleDateString("en-CA", { timeZone: ACCRA });
  const [y, m] = today.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  const monthStart = `${y}-${pad(m)}-01`;
  const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`;
  const lastMonth = m === 1 ? `${y - 1}-12-01` : `${y}-${pad(m - 1)}-01`;
  const make = (key: PeriodKey, label: string, from: string, to: string): Period => ({ key, label, from, to, startIso: `${from}T00:00:00Z`, endIso: `${to}T00:00:00Z` });
  if (sp.period === "last_month") return make("last_month", "Last month", lastMonth, monthStart);
  if (sp.period === "this_year") return make("this_year", "This year", `${y}-01-01`, `${y + 1}-01-01`);
  if (sp.period === "custom" && isDate(sp.from) && isDate(sp.to) && sp.from <= sp.to) {
    // The "to" a person picks is the last day they want counted.
    return make("custom", `${longDay(sp.from)} to ${longDay(sp.to)}`, sp.from, addDays(sp.to, 1));
  }
  return make("this_month", "This month", monthStart, nextMonth);
}

// ---------------------------------------------------------------------------
// Activity and the period summary
// ---------------------------------------------------------------------------

export type Tone = "ok" | "warn" | "info" | "mute" | "teal" | "bad";
export type ActivityType = "purchase" | "top_up" | "usage" | "refund" | "credit";
export type Filter = "all" | "purchases" | "top_ups" | "usage" | "refunds";

export interface Activity {
  id: string;
  at: string;
  type: ActivityType;
  title: string;
  /** How it was paid or what it was, in a few words. */
  method: string | null;
  amount: number;
  /** "+" adds to the Balance, "-" takes from it, "" for money paid directly. */
  sign: "+" | "-" | "";
  payment: { label: string; tone: Tone };
  delivery: { label: string; tone: Tone } | null;
  reference: string | null;
  fromBalance: boolean;
  /** Your money in the Balance right after this posting, when it changed it. */
  balanceAfter: number | null;
  receiptHref: string | null;
  serviceHref: string | null;
  /** Where to finish paying, for something not yet paid. */
  payHref: string | null;
  details: Array<[string, string]>;
}

export interface PeriodSummary {
  payments: number;
  purchases: number;
  balanceUsage: number;
  sponsoredUsage: number;
  refundsExternal: number;
  refundsToBalance: number;
}

export interface AccountActivity {
  ok: boolean;
  items: Activity[];
  pendingTopUp: { reference: string; amount: number } | null;
  summary: PeriodSummary;
}

const METHOD: Record<string, string> = {
  bank_transfer: "Bank transfer",
  momo: "MoMo to Ascend",
  cash: "Cash",
  card: "Card",
  momo_online: "MoMo, through Paystack",
  card_online: "Card, through Paystack",
  balance: "From your Ascend Balance",
  sponsor: "Paid by your sponsor",
  // 0225: a package Ascend gave, GHS 0.
  ascend_gift: "Given by Ascend, no charge",
};
const REFUND_WAY: Record<string, string> = { balance: "Back to your Ascend Balance", momo: "Sent back by MoMo", bank_transfer: "Sent back by bank transfer", card: "Sent back to the card" };
const DELIVERY: Record<string, { label: string; tone: Tone }> = {
  awaiting_approval: { label: "Waiting for your approval", tone: "warn" },
  preparing: { label: "Being prepared", tone: "info" },
  running: { label: "Running", tone: "ok" },
  delivered: { label: "Delivered", tone: "ok" },
};

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
/** Only the last four characters of a provider's reference. */
const masked = (s: string | null) => (s && s.length > 4 ? `ending ${s.slice(-4)}` : s);

const forPromotion = (allowed: string[] | null) => !allowed || allowed.some((a) => "discover.click".startsWith(a) || a.startsWith("discover"));

async function allEntries(businessId: string): Promise<Array<Record<string, unknown>> | null> {
  const db = supabaseServer();
  const out: Array<Record<string, unknown>> = [];
  // In pages of 1,000, oldest first, so the running split is right however long the history.
  for (let page = 0; page < 30; page++) {
    const { data, error } = await db
      .from("balance_entry")
      .select("id, kind, amount, service_key, created_at, restricted_to, sponsorship_id, source_entity_type, source_entity_id")
      .eq("business_id", businessId)
      .order("created_at")
      .order("id")
      .range(page * 1000, page * 1000 + 999);
    if (error) return null;
    out.push(...((data ?? []) as Array<Record<string, unknown>>));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

export async function loadAccountActivity(businessId: string, period: Period): Promise<AccountActivity> {
  const db = supabaseServer();
  const [ordersRes, entries, partsRes, linesRes] = await Promise.all([
    db
      .from("ascend_order")
      .select(
        "id, reference, kind, description, amount, status, requested_at, paid_with, payment_reference, recorded_at, online_status, provider_reference, delivery_status, refunded_amount, refunded_at, refund_way, refund_reference"
      )
      .eq("business_id", businessId)
      .order("requested_at", { ascending: false })
      .limit(1000),
    allEntries(businessId),
    db.from("package_line_refund").select("id, order_id, amount, way, reference, created_at").eq("business_id", businessId).limit(1000),
    db.from("package_line").select("order_id").eq("business_id", businessId).limit(2000),
  ]);
  const empty: PeriodSummary = { payments: 0, purchases: 0, balanceUsage: 0, sponsoredUsage: 0, refundsExternal: 0, refundsToBalance: 0 };
  if (ordersRes.error || !entries) return { ok: false, items: [], pendingTopUp: null, summary: empty };

  const orders = (ordersRes.data ?? []) as Array<Record<string, unknown>>;
  const parts = partsRes.error ? [] : ((partsRes.data ?? []) as Array<Record<string, unknown>>);
  const packaged = new Set(linesRes.error ? [] : ((linesRes.data ?? []) as Array<{ order_id: string }>).map((l) => l.order_id));
  const inPeriod = (iso: string | null | undefined) => !!iso && iso >= period.startIso && iso < period.endIso;

  const sum = { payments: 0, purchases: 0, balanceUsage: 0, sponsoredUsage: 0, refundsExternal: 0, refundsToBalance: 0 };
  const items: Activity[] = [];

  // ---- the ledger, oldest first: the running split, Balance usage and older top-ups
  let ownRun = 0;
  let sponRun = 0;
  const ownAfterOrder = new Map<string, number>();
  type Group = { key: string; day: string; at: string; title: string; cents: number; own: number; spon: number; count: number; after: number; type: "usage" | "refund" };
  const groups = new Map<string, Group>();
  for (const e of entries) {
    const cents = toCents(e.amount);
    const kind = e.kind as string;
    const key = (e.service_key as string | null) ?? "";
    const at = e.created_at as string;
    const fromOrder = e.source_entity_type === "ascend_order" ? (e.source_entity_id as string) : null;
    let spon = 0;
    if ((kind === "sponsor_credit" || kind === "promo_credit") && forPromotion(e.restricted_to as string[] | null)) spon = cents;
    else if (kind === "deduction" && key.startsWith("discover")) spon = -Math.min(Math.max(0, sponRun), -cents);
    else if (kind === "reversal" && e.sponsorship_id) spon = Math.max(cents, -Math.max(0, sponRun));
    const own = cents - spon;
    sponRun += spon;
    ownRun += own;
    if (fromOrder) ownAfterOrder.set(fromOrder, Math.max(0, ownRun));

    if (kind === "deduction") {
      if (inPeriod(at)) {
        sum.balanceUsage += -own;
        sum.sponsoredUsage += -spon;
        // A purchase from the Balance is counted once, from its order, below.
        if (!fromOrder) sum.purchases += -own;
      }
      if (fromOrder) continue;
      const day = new Date(at).toLocaleDateString("en-CA", { timeZone: ACCRA });
      const family = key.startsWith("discover") ? "Discover promotion" : key.startsWith("messaging") ? "Customer messages" : "Ascend service";
      const gk = `usage:${day}:${family}`;
      const g = groups.get(gk) ?? { key: gk, day, at, title: family, cents: 0, own: 0, spon: 0, count: 0, after: 0, type: "usage" as const };
      g.cents += cents;
      g.own += own;
      g.spon += spon;
      g.count += 1;
      g.at = at;
      g.after = Math.max(0, ownRun);
      groups.set(gk, g);
    } else if (kind === "reversal") {
      if (fromOrder) continue; // the order's own refund record shows it
      if (e.sponsorship_id) {
        items.push({
          id: `entry:${e.id as string}`,
          at,
          type: "credit",
          title: "Sponsored credit ended",
          method: "Unused sponsored credit returned to the programme",
          amount: fromCents(Math.abs(cents)),
          sign: "-",
          payment: { label: "Ended", tone: "mute" },
          delivery: null,
          reference: null,
          fromBalance: false,
          balanceAfter: null,
          receiptHref: null,
          serviceHref: null,
          payHref: null,
          details: [["Date", when(at)]],
        });
        continue;
      }
      if (inPeriod(at)) sum.refundsToBalance += cents;
      const day = new Date(at).toLocaleDateString("en-CA", { timeZone: ACCRA });
      const gk = `refund:${day}:${key}`;
      const g = groups.get(gk) ?? { key: gk, day, at, title: key.startsWith("messaging") ? "Messages that did not send" : "Refund to Balance", cents: 0, own: 0, spon: 0, count: 0, after: 0, type: "refund" as const };
      g.cents += cents;
      g.own += own;
      g.count += 1;
      g.at = at;
      g.after = Math.max(0, ownRun);
      groups.set(gk, g);
    } else if (kind === "top_up" && !fromOrder) {
      // A top-up from before Ascend orders (payment_intent, 0016 onwards).
      if (inPeriod(at)) sum.payments += cents;
      items.push({
        id: `entry:${e.id as string}`,
        at,
        type: "top_up",
        title: "Balance top-up",
        method: "Paid online",
        amount: fromCents(cents),
        sign: "+",
        payment: { label: "Top-up completed", tone: "ok" },
        delivery: null,
        reference: null,
        fromBalance: false,
        balanceAfter: fromCents(Math.max(0, ownRun)),
        receiptHref: null,
        serviceHref: null,
        payHref: null,
        details: [["Date", when(at)]],
      });
    } else if (kind === "sponsor_credit" || kind === "promo_credit") {
      items.push({
        id: `entry:${e.id as string}`,
        at,
        type: "credit",
        title: kind === "sponsor_credit" ? "Sponsored credit granted" : "Credit from Ascend",
        method: "For eligible Discover promotion. Not your own money.",
        amount: fromCents(cents),
        sign: "+",
        payment: { label: "Granted", tone: "teal" },
        delivery: null,
        reference: null,
        fromBalance: false,
        balanceAfter: null,
        receiptHref: null,
        serviceHref: null,
        payHref: null,
        details: [["Date", when(at)]],
      });
    }
  }
  for (const g of Array.from(groups.values())) {
    const usage = g.type === "usage";
    items.push({
      id: g.key,
      at: g.at,
      type: g.type,
      title: g.title,
      method: usage
        ? g.spon !== 0 && g.own !== 0
          ? `From your Balance and sponsored credit`
          : g.spon !== 0
            ? "From sponsored credit"
            : "From your Ascend Balance"
        : "Restored to your Ascend Balance",
      amount: fromCents(Math.abs(g.cents)),
      sign: usage ? "-" : "+",
      payment: usage ? { label: "Used", tone: "mute" } : { label: "Refunded", tone: "teal" },
      delivery: null,
      reference: null,
      fromBalance: true,
      balanceAfter: fromCents(g.after),
      receiptHref: null,
      serviceHref: g.title === "Discover promotion" ? "/growth/campaigns" : g.title === "Customer messages" || g.title === "Messages that did not send" ? "/customers" : null,
      payHref: null,
      details: [
        ["Day", longDay(g.day)],
        ...(usage && g.spon !== 0 ? ([["From sponsored credit", money(Math.abs(g.spon))], ["From your money", money(Math.abs(g.own))]] as Array<[string, string]>) : []),
        [usage ? "Charges that day" : "Refunds that day", String(g.count)],
      ],
    });
  }

  // ---- orders: purchases and top-ups, each one row
  let pendingTopUp: AccountActivity["pendingTopUp"] = null;
  for (const o of orders) {
    const status = o.status as string;
    if (status === "cancelled") continue;
    const id = o.id as string;
    const top = o.kind === "top_up";
    const cents = toCents(o.amount);
    const paidWith = (o.paid_with as string | null) ?? null;
    const recorded = (o.recorded_at as string | null) ?? null;
    const reference = o.reference as string;
    const description = top ? "Balance top-up" : (o.description as string);
    const refundedCents = toCents(o.refunded_amount) + parts.filter((r) => r.order_id === id).reduce((n, r) => n + toCents(r.amount), 0);
    const fromBalance = paidWith === "balance";

    if (status === "paid") {
      if (inPeriod(recorded) && paidWith !== "balance" && paidWith !== "sponsor") sum.payments += cents;
      if (!top && inPeriod(recorded) && paidWith !== "sponsor") sum.purchases += cents;
    } else if (top && !pendingTopUp) {
      pendingTopUp = { reference, amount: fromCents(cents) };
    }

    const online = o.online_status as string | null;
    const payment: { label: string; tone: Tone } =
      status === "paid"
        ? refundedCents >= cents
          ? { label: "Refunded", tone: "mute" }
          : refundedCents > 0
            ? { label: "Partially refunded", tone: "info" }
            : { label: top ? "Top-up completed" : "Paid", tone: "ok" }
        : online === "started"
          ? { label: "Waiting for payment confirmation", tone: "info" }
          : online === "needs_a_person"
            ? { label: "Payment under review", tone: "warn" }
            : online === "failed" || online === "abandoned"
              ? { label: "Payment not completed", tone: "bad" }
              : { label: "Payment required", tone: "warn" };
    const delivery = !top && status === "paid" ? DELIVERY[(o.delivery_status as string | null) ?? "running"] ?? null : null;
    const method = paidWith ? METHOD[paidWith] ?? paidWith : status === "waiting" ? "Not paid yet" : null;
    const details: Array<[string, string]> = [
      ["Reference", reference],
      ["Asked for", when(o.requested_at as string)],
      ...(recorded ? ([["Paid", when(recorded)]] as Array<[string, string]>) : []),
      ...(method ? ([["How it was paid", method]] as Array<[string, string]>) : []),
      ...(o.provider_reference && status === "paid" && paidWith?.endsWith("_online") ? ([["Paystack reference", masked(o.provider_reference as string) as string]] as Array<[string, string]>) : []),
      ...(refundedCents > 0 ? ([["Refunded", money(refundedCents)]] as Array<[string, string]>) : []),
    ];
    items.push({
      id: `order:${id}`,
      at: recorded ?? (o.requested_at as string),
      type: top ? "top_up" : "purchase",
      title: description,
      method,
      amount: fromCents(cents),
      sign: top && status === "paid" ? "+" : fromBalance ? "-" : "",
      payment,
      delivery,
      reference,
      fromBalance,
      balanceAfter: status === "paid" && (top || fromBalance) && ownAfterOrder.has(id) ? fromCents(ownAfterOrder.get(id) as number) : null,
      receiptHref: status === "paid" ? `/billing/receipt/${id}` : null,
      serviceHref: !top && status === "paid" ? (packaged.has(id) ? `/billing/package/${id}` : "/billing") : null,
      payHref: status === "waiting" ? (top ? "/billing/get/top-up" : null) : null,
      details,
    });

    // ---- refunds on this order, each its own row linked to the purchase
    const refunds: Array<{ id: string; at: string; cents: number; way: string; ref: string | null }> = [];
    if (o.refunded_at) refunds.push({ id: `refund:${id}`, at: o.refunded_at as string, cents: toCents(o.refunded_amount), way: (o.refund_way as string) ?? "balance", ref: (o.refund_reference as string | null) ?? null });
    for (const r of parts.filter((x) => x.order_id === id)) refunds.push({ id: `refund:${r.id as string}`, at: r.created_at as string, cents: toCents(r.amount), way: r.way as string, ref: (r.reference as string | null) ?? null });
    for (const r of refunds) {
      const toBalance = r.way === "balance";
      if (inPeriod(r.at)) {
        if (toBalance) sum.refundsToBalance += r.cents;
        else sum.refundsExternal += r.cents;
      }
      items.push({
        id: r.id,
        at: r.at,
        type: "refund",
        title: `Refund: ${description}`,
        method: REFUND_WAY[r.way] ?? r.way,
        amount: fromCents(r.cents),
        sign: toBalance ? "+" : "",
        payment: { label: toBalance ? "Restored to Balance" : "Refunded", tone: "teal" },
        delivery: null,
        reference,
        fromBalance: toBalance,
        balanceAfter: null,
        receiptHref: `/billing/receipt/${id}`,
        serviceHref: null,
        payHref: null,
        details: [
          ["Refund of", `${description}, ${reference}`],
          ["Date", when(r.at)],
          ["Amount", money(r.cents)],
          ["Where it went", REFUND_WAY[r.way] ?? r.way],
          ...(r.ref && !toBalance ? ([["Reference", masked(r.ref) as string]] as Array<[string, string]>) : []),
        ],
      });
    }
  }

  items.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1));
  return {
    ok: true,
    items,
    pendingTopUp,
    summary: {
      payments: fromCents(sum.payments),
      purchases: fromCents(sum.purchases),
      balanceUsage: fromCents(Math.max(0, sum.balanceUsage)),
      sponsoredUsage: fromCents(Math.max(0, sum.sponsoredUsage)),
      refundsExternal: fromCents(sum.refundsExternal),
      refundsToBalance: fromCents(sum.refundsToBalance),
    },
  };
}

function money(cents: number): string {
  const n = cents / 100;
  const whole = cents % 100 === 0;
  return `GHS ${n.toLocaleString("en-GB", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export function matches(a: Activity, f: Filter): boolean {
  if (f === "purchases") return a.type === "purchase";
  if (f === "top_ups") return a.type === "top_up";
  if (f === "refunds") return a.type === "refund";
  // Balance usage: charges from the Balance, and purchases paid from it
  // (the same purchase seen another way, never a second row in All).
  if (f === "usage") return a.type === "usage" || (a.type === "purchase" && a.fromBalance);
  return true;
}
