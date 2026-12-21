// The offer rules (round 5, K3): one engine decides when a paid offer may
// show, the same on every surface. The registry (offer_rule, 0155) says
// which rules are live and where; each live rule's evaluator here reads
// the business's own records; record_offer_shown is the cap (at most two
// different offers a day per business). A dismissal hides an offer for 14
// days on every device. Only people who manage the business's settings see
// offers, and never on a till, a receipt, a customer page, a refund or a
// payment check: those surfaces never call this.

import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { currentPersonId } from "@/lib/auth/session";
import { currentWorkspace } from "@/lib/nav/workspace";
import { resolveAuthority } from "@/lib/authority/context";
import { ascendWhatsApp, ghs, loadBilling, type BillingData } from "@/lib/billing/load";
import { smartSetupLeft } from "@/lib/billing/packs";
import { expiryRows, expirySummary } from "@/lib/domains/inventory";
import { bestSeller, repeatedLows, slowStock } from "@/lib/offers/signals";
import { loadRuleJobs } from "@/lib/commercial/presentation";

/** Where the need shows up. Billing is not one: it manages what was
 *  bought and never suggests (Commercial Simplification, section 5.4). */
export type Surface = "shop" | "documents" | "inventory" | "team" | "products" | "customers" | "devices" | "reports";

export interface OfferCardData {
  rule: string;
  /** The merchant job it serves (0179): one card per job on a screen. */
  job?: string;
  dismissKey: string;
  /** One benefit-led title and one short line (PRD 7.1, section 6 copy). */
  title: string;
  line: string;
  /** The evidence and the full detail open on "Why this?". */
  evidence: string;
  what: string;
  price?: string;
  priceNote?: string;
  /** A link inside Ascend (a quote, a campaign). */
  action?: { label: string; href: string };
  /** A WhatsApp link to the Account Manager, for what is arranged by quote. */
  ask?: { label: string; href: string };
  free: { label: string; href: string };
  why: string;
}

interface Ctx {
  businessId: string;
  d: BillingData;
}

type Evaluator = (c: Ctx) => Promise<OfferCardData | null>;

// Held now, or paid for in a package and starting with the setup: never offered again.
const held = (o: { active: boolean; inPackage?: unknown }) => o.active || !!o.inPackage;

const DAY = 864e5;
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short" });
const HIDE = "Hidden for 14 days on every device if you dismiss it.";

const EVALUATORS: Record<string, Evaluator> = {
  // Recorded expiry dates inside the next 14 days, and no Stock Watch.
  T11: async ({ businessId, d }) => {
    const sw = d.offers.find((o) => o.sku === "stock_watch_30d");
    if (!sw || held(sw) || sw.mode !== "buy") return null;
    const rows = (await expiryRows(businessId, 14)).filter((r) => r.daysLeft >= 0);
    if (rows.length === 0) return null;
    const s = await expirySummary(businessId);
    return {
      rule: "T11",
      dismissKey: "t11",
      title: "Know what to restock and what needs attention.",
      line: `${rows.length} batch${rows.length === 1 ? "" : "es"} expire in the next 14 days. Stock Watch sends you a weekly summary of what is close to its date, low or not moving.`,
      evidence: s && s.unknownQuantity > 0
        ? `From the expiry dates you recorded. ${s.unknownQuantity} units have no expiry date, so they are not counted as safe.`
        : "From the expiry dates you recorded on your stock.",
      what: "A weekly summary of what is close to its date, low or not moving. Expired-stock warnings stay free.",
      price: ghs(sw.amount),
      priceNote: "30 days, does not renew",
      action: { label: "Review Stock Watch", href: `/billing/get/${sw.sku}?from=T11` },
      free: { label: "Review my expiry dates first", href: "/inventory?tab=stock&view=expiry" },
      why: `expiry dates you recorded on your stock. ${HIDE}`,
    };
  },

  // Sales or money opened on 3 different days this week, and no Pulse.
  T16: async ({ businessId, d }) => {
    const bp = d.offers.find((o) => o.sku === "business_pulse_30d");
    if (!bp || held(bp) || bp.mode !== "buy") return null;
    const db = supabaseServer();
    const { data } = await db
      .from("authority_decision")
      .select("at")
      .eq("business_id", businessId)
      .eq("surface", "page")
      .in("route", ["/sales", "/money"])
      .gte("at", new Date(Date.now() - 7 * DAY).toISOString())
      .limit(500);
    const days = new Set(((data ?? []) as Array<{ at: string }>).map((x) => new Date(x.at).toLocaleDateString("en-CA", { timeZone: "Africa/Accra" })));
    if (days.size < 3) return null;
    return {
      rule: "T16",
      dismissKey: "t16",
      title: "Get your business summary without opening every report.",
      line: "Business Pulse sends you one summary a week: sales against the week before, money received and what is owed.",
      evidence: `You opened your sales or money reports on ${days.size} different days this week.`,
      what: "A weekly owner summary: recorded sales against the week before, money received, what is owed and what is on its way. Today on Home stays free.",
      price: ghs(bp.amount),
      priceNote: "30 days, does not renew",
      action: { label: "Review Business Pulse", href: `/billing/get/${bp.sku}?from=T16` },
      free: { label: "Keep viewing my reports", href: "/reports" },
      why: `the reports you opened this week. ${HIDE}`,
    };
  },

  // Still adding products one by one: three or more typed in by hand in the
  // last 24 hours (products made from a photo suggestion do not count).
  T01: async ({ businessId, d }) => {
    const db = supabaseServer();
    const { count } = await db
      .from("catalogue_item")
      .select("id", { count: "exact", head: true })
      .eq("business_id", businessId)
      .is("ai_suggestion", null)
      .gte("created_at", new Date(Date.now() - DAY).toISOString());
    const typed = count ?? 0;
    if (typed < 3) return null;
    const left = await smartSetupLeft(businessId);
    if (left === null) return null;
    const starter = d.offers.find((o) => o.sku === "smart_setup_10" && o.mode === "buy");
    if (left <= 0 && !starter) return null;
    return {
      rule: "T01",
      dismissKey: "t01",
      title: "Still adding products? Let Ascend prepare your product details from photos.",
      line: left > 0
        ? `You have ${left} product${left === 1 ? "" : "s"} from photos free. You check every name and set every price.`
        : "Upload product photos and Ascend prepares names and descriptions for you to check. You set every price.",
      evidence: `You typed in ${typed} products by hand in the last day.`,
      what: "Upload your product photos and Ascend prepares the names and descriptions for you to review. You set every price.",
      // The line already says how many are free; a price shows only when it is paid.
      price: left > 0 ? undefined : starter ? ghs(starter.amount) : undefined,
      priceNote: left > 0 ? undefined : "for 10 products",
      action: left > 0 ? { label: "Add products from photos", href: "/products/add/photos" } : { label: "Explore faster setup", href: `/billing/get/${starter!.sku}?from=T01` },
      free: { label: "Keep adding them myself", href: "/products" },
      why: `products you added in the last day. ${HIDE}`,
    };
  },

  // A checkout problem the team reported. Never because sales are high.
  T07: async ({ businessId, d }) => {
    const db = supabaseServer();
    const { data } = await db
      .from("offer_signal")
      .select("note, created_at, location:location_id(name)")
      .eq("business_id", businessId)
      .eq("kind", "checkout_friction")
      .gte("created_at", new Date(Date.now() - 60 * DAY).toISOString())
      .order("created_at", { ascending: false })
      .limit(1);
    const s = (data ?? [])[0] as unknown as { note: string; created_at: string; location: { name: string } | null } | undefined;
    if (!s) return null;
    const pos = d.offers.find((o) => o.sku === "smart_pos");
    const link = ascendWhatsApp(d.manager, `Hello, this is ${d.businessName}. We reported a checkout problem${s.location ? ` at ${s.location.name}` : ""}. Can we compare a Smart POS or Counter setup?`);
    if (!link) return null; // nobody to arrange it with: nothing to offer
    return {
      rule: "T07",
      dismissKey: "T07",
      title: "Need a more reliable checkout setup?",
      line: `Your team reported a checkout problem${s.location ? ` at ${s.location.name}` : ""}. Compare a Smart POS or Counter setup with ${d.manager ? d.manager.name : "Ascend"}.`,
      evidence: `Reported ${dayLabel(s.created_at)}: "${s.note}"`,
      what: `Compare a Smart POS or Counter setup with ${d.manager ? d.manager.name : "Ascend"}. Your catalogue, customers and history move with you.`,
      price: pos ? `From ${ghs(pos.amount)}` : undefined,
      priceNote: pos ? "Smart POS, by quote" : undefined,
      ask: { label: "Review compatible equipment", href: link },
      free: { label: "Keep using Mobile POS", href: "/pos" },
      why: `a checkout problem your team reported. Never because sales are high. ${HIDE}`,
    };
  },

  // The Shop is live on Discover, and nothing is promoting it.
  T04: async ({ businessId }) => {
    const db = supabaseServer();
    const [listings, campaigns] = await Promise.all([
      db.from("discover_listing").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("status", "eligible"),
      db.from("discover_campaign").select("id, status, review_status").eq("business_id", businessId).in("status", ["running", "draft"]).limit(20),
    ]);
    const live = listings.count ?? 0;
    if (live === 0) return null;
    const busy = ((campaigns.data ?? []) as Array<{ status: string; review_status: string | null }>).some((c) => c.status === "running" || c.review_status === "pending");
    if (busy) return null;
    return {
      rule: "T04",
      dismissKey: "T04",
      title: "Your Shop is live. Now get it seen.",
      line: "A Discover campaign shows it to people near the places you choose. You set the budget and approve it before it runs.",
      evidence: `${live} of your listing${live === 1 ? " is" : "s are"} on Ascend Discover, with no promotion running.`,
      what: "A campaign shows them near the places you choose, always labelled Sponsored. You set the daily budget, and only days that run are charged.",
      priceNote: "Your daily budget, from your Balance",
      action: { label: "Reach more customers", href: "/growth/campaigns/new?from=T04" },
      free: { label: "Keep sharing my Shop", href: "/shop" },
      why: `your listings on Discover and your campaigns. ${HIDE}`,
    };
  },

  // Round 6, S6. T09: a best seller with enough recorded sales, stock to
  // sell and a Discover listing nothing is promoting. Never a promise of
  // more sales.
  T09: async ({ businessId }) => {
    const b = await bestSeller(businessId);
    if (!b) return null;
    return {
      rule: "T09",
      dismissKey: "t09",
      title: `Give ${b.name} more visibility.`,
      line: "It has been selling well. A campaign you set and approve shows it to more people. More sales are not guaranteed.",
      evidence: `${b.units.toLocaleString("en-GB")} sold on ${b.days} different days in the last 30 days, in your recorded sales${b.available !== null ? `, with ${b.available.toLocaleString("en-GB")} in stock` : ""}.`,
      what: "A Discover campaign shows it to people near the places you choose, labelled Sponsored. You set the daily budget and review it before it runs. More sales are not guaranteed.",
      priceNote: "Your daily budget, from your Balance",
      action: { label: "Review campaign", href: `/growth/campaigns/new?listing=${b.listingId}&from=T09` },
      free: { label: "View product performance", href: "/sales" },
      why: `your recorded sales from the last 30 days. ${HIDE}`,
    };
  },

  // T10: stock on hand that has not sold in 60 days, in a business with
  // enough sales history to say so. Never expired or expiring stock, and no
  // custody or commission: an ordinary campaign, or just the stock page.
  T10: async ({ businessId }) => {
    const slow = await slowStock(businessId);
    const first = slow.find((x) => x.listingId) ?? null;
    if (!first) return null;
    return {
      rule: "T10",
      dismissKey: "t10",
      title: "Give slow-moving products another chance to sell.",
      line: `${slow.length === 1 ? `${first.name} has` : `${slow.length} products have`} not sold in 60 days. A campaign you set; your stock stays with you and Ascend takes no share.`,
      evidence: `${first.name}: ${first.available.toLocaleString("en-GB")} in stock, no sale recorded in 60 days. Products near their expiry date are left out.`,
      what: "A Discover campaign for it, labelled Sponsored, with a budget you set. Your stock stays with you, and Ascend takes no share of sales.",
      priceNote: "Your daily budget, from your Balance",
      action: { label: "Review clearance campaign", href: `/growth/campaigns/new?listing=${first.listingId}&from=T10` },
      free: { label: "Review my stock and sell it myself", href: "/inventory" },
      why: `your stock and your recorded sales from the last 60 days. ${HIDE}`,
    };
  },

  // T12: products that ran low at least twice in 30 days, and no Stock
  // Watch (which now lists them each week). No forecast, no auto order.
  T12: async ({ businessId, d }) => {
    const sw = d.offers.find((o) => o.sku === "stock_watch_30d");
    if (!sw || held(sw) || sw.mode !== "buy") return null;
    const lows = await repeatedLows(businessId, 30);
    if (lows.length === 0) return null;
    const top = lows[0];
    return {
      rule: "T12",
      dismissKey: "t12",
      title: "Know what to restock and what needs attention.",
      line: `${lows.length === 1 ? `${top.name} keeps` : `${lows.length} products keep`} running low. Stock Watch lists them each week so you reorder in time. You still place every order.`,
      evidence: `${top.name} dropped to its low mark of ${top.lowAt.toLocaleString("en-GB")} ${top.times} times in the last 30 days, in your stock history.`,
      what: "A weekly summary of what keeps running low, what is close to its date and what is not moving, so you reorder in time. You still place every order yourself.",
      price: ghs(sw.amount),
      priceNote: "30 days, does not renew",
      action: { label: "Review Stock Watch", href: `/billing/get/${sw.sku}?from=T12` },
      free: { label: "Review my stock first", href: "/inventory" },
      why: `your stock history from the last 30 days. ${HIDE}`,
    };
  },

  A01: async ({ businessId, d }) => {
    const plus = d.offers.find((o) => o.sku === "documents_plus_12m");
    if (!plus || held(plus) || plus.mode !== "buy") return null;
    const db = supabaseServer();
    const { count } = await db
      .from("document")
      .select("id", { count: "exact", head: true })
      .eq("business_id", businessId)
      .in("type", ["invoice", "quotation", "proforma"])
      .gte("issued_at", new Date(Date.now() - 30 * DAY).toISOString());
    const issued = count ?? 0;
    if (issued < 5) return null;
    return {
      rule: "A01",
      dismissKey: "documents_plus",
      title: "Put your logo and colour on every invoice.",
      line: `You sent ${issued} quotes and invoices in the last 30 days with the standard look. Documents Plus adds your logo, colour and numbering.`,
      evidence: `You issued ${issued} quotes and invoices in the last 30 days, all with the standard look.`,
      what: "Your logo, your colour, the Modern or Compact template and your own numbering, on everything you send.",
      price: ghs(plus.amount),
      priceNote: "for 12 months",
      action: { label: "Review Documents Plus", href: `/billing/get/${plus.sku}?from=A01` },
      free: { label: "Keep the Classic look", href: "/documents/settings/appearance" },
      why: `your documents from the last 30 days. ${HIDE}`,
    };
  },

  A02: async ({ d }) => {
    const inv = d.offers.find((o) => o.sku === "advanced_inventory_12m");
    if (!inv || held(inv) || inv.mode !== "buy" || d.counts.places < 2) return null;
    return {
      rule: "A02",
      dismissKey: "multi_location",
      title: "Move stock between your places.",
      line: `You have ${d.counts.places} places, each counting its own stock. Send from one and receive at another.`,
      evidence: `You have ${d.counts.places} places, each with its own stock.`,
      what: "Send stock from one place and receive it at another, and see what each place holds.",
      price: ghs(inv.amount),
      priceNote: "for 12 months",
      action: { label: "Review stock transfers", href: `/billing/get/${inv.sku}?from=A02` },
      free: { label: "Keep counting at each place", href: "/inventory" },
      why: `your places on Ascend. ${HIDE}`,
    };
  },

  A03: async ({ d }) => {
    const team = d.offers.filter((o) => o.productSet === "office" && o.mode === "buy").sort((a, b) => a.amount - b.amount);
    if (!team.length || team.some((t) => held(t)) || d.counts.people < 3) return null;
    const band = d.counts.people <= 5 ? team[0] : d.counts.people <= 15 ? (team[1] ?? team[0]) : team[team.length - 1];
    return {
      rule: "A03",
      dismissKey: "office_pass",
      title: "Make repeated team activities easier.",
      line: `Approvals, attendance and leave in one place for the ${d.counts.people} people on your team. Basic roles and approvals stay free.`,
      evidence: `${d.counts.people} people work in your business on Ascend.`,
      what: "Give work out, approve requests, and see who is in, all from Office.",
      price: ghs(band.amount),
      priceNote: "for 12 months",
      action: { label: "Review the Team Pass", href: `/billing/get/${band.sku}?from=A03` },
      free: { label: "Keep the free roles", href: "/team" },
      why: `the people on your team. ${HIDE}`,
    };
  },
};

/** Most specific first: what the business told us, then the rest. */
const ORDER = ["T07", "T11", "T12", "T01", "T04", "T09", "T10", "T16", "A01", "A02", "A03"];

/** Before 0155 there is no registry: the three round 3 offers, each where its need shows. */
const BEFORE_0155: Array<{ id: string; surfaces: string[]; dismiss_key: string; cooldown_days?: number }> = [
  { id: "A01", surfaces: ["documents"], dismiss_key: "documents_plus" },
  { id: "A02", surfaces: ["inventory"], dismiss_key: "multi_location" },
  { id: "A03", surfaces: ["team"], dismiss_key: "office_pass" },
];

/** Where each rule belongs (0180). Until 0180 runs, a rule the registry
 *  places only on Billing is shown here instead, so moving off Billing does
 *  not silence it. */
const HOME_SURFACE: Record<string, Surface> = { T07: "devices", T09: "products", T10: "inventory", T16: "reports" };

export async function offersFor(surface: Surface, max = 1): Promise<{ businessId: string; cards: OfferCardData[] } | null> {
  try {
    const workspace = await currentWorkspace().catch(() => null);
    const personId = await currentPersonId();
    if (!workspace || !personId) return null;
    const ctx = await resolveAuthority(personId, workspace.businessId);
    // Owners and whoever manages the business's settings; never a cashier.
    if (!ctx.active || !ctx.permissions.has("business.settings")) return null;

    const db = supabaseServer();
    const registry = await db.from("offer_rule").select("id, surfaces, dismiss_key, cooldown_days").eq("status", "live");
    const ready = !registry.error;
    // The registry's dismissal key is the one that counts, in lowercase: the
    // dismissal table (0149) only takes lowercase keys.
    const rules = (ready ? ((registry.data ?? []) as Array<{ id: string; surfaces: string[]; dismiss_key: string; cooldown_days?: number }>) : BEFORE_0155)
      .map((r) => ({ ...r, surfaces: r.surfaces.includes(HOME_SURFACE[r.id] ?? "") ? r.surfaces : [...r.surfaces, HOME_SURFACE[r.id]].filter(Boolean) }))
      .filter((r) => r.surfaces.includes(surface) && EVALUATORS[r.id])
      .map((r) => ({ ...r, dismiss_key: r.dismiss_key.toLowerCase() }));
    if (rules.length === 0) return { businessId: workspace.businessId, cards: [] };

    const { data: dismissed } = await db.from("billing_suggestion_dismissal").select("suggestion_key, dismissed_at").eq("business_id", workspace.businessId);
    const hidden = new Set(
      ((dismissed ?? []) as Array<{ suggestion_key: string; dismissed_at: string }>)
        .filter((x) => {
          const rule = rules.find((r) => r.dismiss_key === x.suggestion_key);
          const days = rule?.cooldown_days ?? 14;
          return Date.now() - new Date(x.dismissed_at).getTime() < days * DAY;
        })
        .map((x) => x.suggestion_key)
    );

    const [d, jobs] = await Promise.all([loadBilling(workspace.businessId), loadRuleJobs()]);
    if (!d.ready) return { businessId: workspace.businessId, cards: [] };
    const cards: OfferCardData[] = [];
    // Two offers for the same need never sit side by side (PRD 8.1, step 5):
    // the first that applies, in ORDER, speaks for its job.
    const jobsShown = new Set<string>();
    for (const id of ORDER) {
      if (cards.length >= max) break;
      const rule = rules.find((r) => r.id === id);
      if (!rule || hidden.has(rule.dismiss_key)) continue;
      const job = jobs[id];
      if (job && jobsShown.has(job)) continue;
      const card = await EVALUATORS[id]({ businessId: workspace.businessId, d }).catch(() => null);
      if (!card) continue;
      if (ready) {
        const { data: allowed, error } = await db.rpc("record_offer_shown", { p: { business_id: workspace.businessId, rule_id: id, surface } });
        if (error || allowed !== true) continue;
      }
      cards.push({ ...card, dismissKey: rule.dismiss_key, job });
      if (job) jobsShown.add(job);
    }
    return { businessId: workspace.businessId, cards };
  } catch {
    // An offer is never worth breaking the page it sits on.
    return null;
  }
}
