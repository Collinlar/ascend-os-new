import Link from "next/link";
import { notFound } from "next/navigation";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { FigureRow, PageHeader, PageShell, Panel } from "@/components/shell/Page";
import { undeliveredCampaigns } from "@/lib/growth/delivery";
import { COMING } from "@/lib/billing/services";
import { withQuotes } from "@/lib/billing/setup";

export const dynamic = "force-dynamic";

// The platform's own desk.
//
// Deliberately thin. Everything here is something Ascend does to a
// business rather than for one, so each of them should be easy to find,
// easy to explain, and hard to do by accident.

// The Overview's figures (0124). Null until that migration is applied, and
// the page then simply leaves the figures out.
async function figures(): Promise<{
  businesses: number;
  new_7d: number;
  with_products: number;
  first_sale: number;
  sold_7d: number;
  /** After 0228: businesses that sold this week, by where they sold. */
  sold_7d_by_channel?: Record<string, number>;
  by_product: Record<string, number>;
} | null> {
  const { data, error } = await supabaseServer().rpc("control_center_figures");
  if (error || !data) return null;
  return data;
}

const PRODUCT: Record<string, string> = {
  pos: "POS",
  shop: "Shop",
  services: "Services",
  documents: "Documents",
  discover: "Discover",
  office: "Office",
};

async function counts() {
  const db = supabaseServer();
  const [appeals, suspended, listed] = await Promise.all([
    // Since round 3 P3 an appeal or a resubmission waits as pending_review.
    db
      .from("discover_listing")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending_review"),
    db
      .from("discover_listing")
      .select("id", { count: "exact", head: true })
      .eq("status", "suspended"),
    db
      .from("discover_listing")
      .select("id", { count: "exact", head: true })
      .eq("status", "eligible"),
  ]);
  return {
    appeals: appeals.count ?? 0,
    suspended: suspended.count ?? 0,
    listed: listed.count ?? 0,
  };
}

// What the messaging desk is waiting on: deletion requests and flags.
async function messagingCounts() {
  const db = supabaseServer();
  const [requests, flags] = await Promise.all([db.rpc("open_deletion_requests"), db.rpc("messaging_flags")]);
  return {
    deletions: Array.isArray(requests.data) ? requests.data.length : 0,
    flags: Array.isArray(flags.data) ? flags.data.length : 0,
  };
}

// Work that waits on Ascend beyond the older desks (Collins, 21 Dec): codes
// to send by hand (0227), setups to quote or finish, orders paid in part
// (0226), partner complaints and payouts. Each count is 0 when its table is
// not there yet.
async function deskCounts() {
  const db = supabaseServer();
  const n = (x: { count: number | null; error: unknown }) => (x.error ? 0 : x.count ?? 0);
  const now = new Date().toISOString();
  const [codes, toQuote, toFinish, complaints, payouts, parts, verify] = await Promise.all([
    db.from("otp_challenge").select("id", { count: "exact", head: true }).not("relay_code", "is", null).is("consumed_at", null).is("relayed_at", null).gt("expires_at", now),
    db.from("setup_request").select("id", { count: "exact", head: true }).eq("status", "new"),
    // Accepted and not yet marked ready; the Setup desk's own rule (paid, still being prepared) is applied below.
    db.from("setup_request").select("*").eq("status", "accepted").is("ready_at", null).is("delivered_at", null).limit(500),
    db.from("partner_complaint").select("id", { count: "exact", head: true }).eq("status", "open"),
    db.from("commission_payout").select("id", { count: "exact", head: true }).in("status", ["prepared", "approved"]),
    db.from("ascend_order_part_payment").select("order_id").limit(5000),
    db.from("verification_request").select("id", { count: "exact", head: true }).eq("status", "submitted"),
  ]);
  const partIds = Array.from(new Set(((parts.data ?? []) as Array<{ order_id: string }>).map((p) => p.order_id)));
  const partPaid = partIds.length
    ? n(await db.from("ascend_order").select("id", { count: "exact", head: true }).in("id", partIds).eq("status", "waiting"))
    : 0;
  const finishing = toFinish.error ? [] : await withQuotes((toFinish.data ?? []) as Array<Record<string, unknown>>).catch(() => []);
  const inWork = finishing.filter((r) => r.order?.status === "paid" && r.order.deliveryStatus === "preparing").length;
  return { codes: n(codes), toQuote: n(toQuote), toFinish: inWork, complaints: n(complaints), payouts: n(payouts), partPaid, verify: n(verify) };
}

// "Tell me when" (0175): owners asking for a service that is coming. Not yet told.
async function askedToBeTold() {
  const { data, error } = await supabaseServer()
    .from("service_interest")
    .select("service_key, created_at, business:business_id(id, name)")
    .is("notified_at", null)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return [];
  const one = <T,>(x: T | T[] | null) => (Array.isArray(x) ? x[0] ?? null : x);
  const by = new Map<string, Array<{ id: string; name: string; at: string }>>();
  for (const r of (data ?? []) as Array<{ service_key: string; created_at: string; business: { id: string; name: string } | Array<{ id: string; name: string }> | null }>) {
    const b = one(r.business);
    if (!b) continue;
    const list = by.get(r.service_key) ?? [];
    list.push({ id: b.id, name: b.name, at: r.created_at });
    by.set(r.service_key, list);
  }
  return Array.from(by.entries())
    .map(([key, list]) => ({ key, name: COMING.find((c) => c.key === key)?.name ?? key.replace(/_/g, " "), list }))
    .sort((a, b) => b.list.length - a.list.length);
}

const CHANNEL: Record<string, string> = { till: "Till", shop: "Shop", services: "Bookings", documents: "Invoices" };

// What the risk page is waiting on: customer reports and signals.
async function riskCounts() {
  const db = supabaseServer();
  const [appeals, reports, signals] = await Promise.all([
    db.rpc("open_risk_appeals"),
    db.rpc("open_customer_reports"),
    db.rpc("risk_signals"),
  ]);
  return {
    riskAppeals: Array.isArray(appeals.data) ? appeals.data.length : 0,
    reports: Array.isArray(reports.data) ? reports.data.length : 0,
    signals: Array.isArray(signals.data) ? signals.data.length : 0,
  };
}

export default async function Admin() {
  const admin = await currentAdmin();
  if (!admin) notFound();

  const waitingPayments = await supabaseServer()
    .from("ascend_order")
    .select("id", { count: "exact", head: true })
    .eq("status", "waiting")
    .then((x) => x.count ?? 0, () => 0);
  const silent = await undeliveredCampaigns().then((x) => x.length, () => 0);
  const [f, d, m, r, w, told] = await Promise.all([
    figures().catch(() => null),
    counts().catch(() => ({ appeals: 0, suspended: 0, listed: 0 })),
    messagingCounts().catch(() => ({ deletions: 0, flags: 0 })),
    riskCounts().catch(() => ({ riskAppeals: 0, reports: 0, signals: 0 })),
    deskCounts().catch(() => ({ codes: 0, toQuote: 0, toFinish: 0, complaints: 0, payouts: 0, partPaid: 0, verify: 0 })),
    askedToBeTold().catch(() => []),
  ]);

  // What needs a person at Ascend, most pressing first. Each opens the desk
  // where it is decided.
  const needs = [
    { n: w.codes, one: "sign-in code to send on WhatsApp", many: "sign-in codes to send on WhatsApp", href: "/admin/codes" },
    { n: w.verify, one: "business waiting to be verified", many: "businesses waiting to be verified", href: "/admin/verify" },
    { n: w.toQuote, one: "setup request to quote", many: "setup requests to quote", href: "/admin/setup" },
    { n: w.toFinish, one: "paid setup to finish and mark ready", many: "paid setups to finish and mark ready", href: "/admin/setup" },
    { n: w.partPaid, one: "order paid in part, the rest to come", many: "orders paid in part, the rest to come", href: "/admin/billing" },
    { n: w.complaints, one: "complaint about a partner", many: "complaints about partners", href: "/admin/partners/complaints" },
    { n: w.payouts, one: "partner payout to approve or pay", many: "partner payouts to approve or pay", href: "/admin/partners/payouts" },
    { n: r.riskAppeals, one: "risk appeal to decide", many: "risk appeals to decide", href: "/admin/risk" },
    { n: r.reports, one: "customer report to review", many: "customer reports to review", href: "/admin/risk" },
    { n: m.deletions, one: "request to delete someone's data", many: "requests to delete people's data", href: "/admin/messaging" },
    { n: d.appeals, one: "Discover listing waiting for review", many: "Discover listings waiting for review", href: "/admin/discover" },
    { n: silent, one: "paid campaign showing to nobody", many: "paid campaigns showing to nobody", href: "/admin/discover#not-delivering" },
    { n: Math.max(0, waitingPayments - w.partPaid), one: "order waiting for its payment", many: "orders waiting for their payment", href: "/admin/billing" },
    { n: r.signals, one: "risk signal to look at", many: "risk signals to look at", href: "/admin/risk" },
    { n: m.flags, one: "messaging flag", many: "messaging flags", href: "/admin/messaging" },
  ].filter((x) => x.n > 0);

  const pct = (n: number) => (f && f.businesses > 0 ? `${Math.round((n / f.businesses) * 100)}% of all` : undefined);

  return (
    <PageShell>
      <PageHeader title="Overview" intro="What is happening across Ascend, and what needs one of us." />

      {f && (
        <FigureRow
          figures={[
            { label: "Businesses", value: f.businesses.toLocaleString("en-GH"), sub: `${f.new_7d} new this week` },
            { label: "Added products", value: f.with_products.toLocaleString("en-GH"), sub: pct(f.with_products) },
            { label: "Made a first sale", value: f.first_sale.toLocaleString("en-GH"), sub: pct(f.first_sale) },
            {
              label: "Sold this week",
              value: f.sold_7d.toLocaleString("en-GH"),
              // After 0228 a sale is a till sale, an accepted Shop order, a confirmed booking or an issued invoice.
              sub: f.sold_7d_by_channel && Object.keys(f.sold_7d_by_channel).length > 0
                ? Object.entries(f.sold_7d_by_channel).map(([k, v]) => `${CHANNEL[k] ?? k} ${v}`).join(" · ")
                : pct(f.sold_7d),
            },
          ]}
        />
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel>
          <h2 className="px-5 pb-2 pt-4 font-heading text-base font-bold text-ink-heading">Needs one of us</h2>
          {needs.length === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">Nothing is waiting. Every desk is clear.</p>
          ) : (
            needs.map((x) => (
              <Link
                key={x.one}
                href={x.href}
                className="tap flex items-center justify-between gap-3 border-t border-neutral-100 px-5 py-3 hover:bg-neutral-50"
              >
                <span className="text-[14px] text-ink">
                  <span className="num font-bold">{x.n}</span> {x.n === 1 ? x.one : x.many}
                </span>
                <span className="text-[13px] font-bold text-teal-800">Open</span>
              </Link>
            ))
          )}
        </Panel>

        <div className="flex flex-col gap-4">
          {f && Object.keys(f.by_product).length > 0 && (
            <Panel>
              <h2 className="px-5 pb-2 pt-4 font-heading text-base font-bold text-ink-heading">Businesses by product</h2>
              {Object.entries(f.by_product)
                .sort((a, b) => Number(b[1]) - Number(a[1]))
                .map(([k, n]) => (
                  <div key={k} className="flex justify-between border-t border-neutral-100 px-5 py-2.5 text-[14px]">
                    <span className="text-neutral-700">{PRODUCT[k] ?? k}</span>
                    <span className="num font-semibold text-ink">{Number(n).toLocaleString("en-GH")}</span>
                  </div>
                ))}
            </Panel>
          )}
          {told.length > 0 && (
            <Panel id="asked">
              <h2 className="px-5 pt-4 font-heading text-base font-bold text-ink-heading">Asked to be told</h2>
              <p className="px-5 pb-2 text-[13px] text-neutral-600">Owners who tapped Tell me when on a service that is coming.</p>
              {told.map((t) => (
                <div key={t.key} className="border-t border-neutral-100 px-5 py-2.5 text-[14px]">
                  <div className="flex justify-between gap-3">
                    <span className="font-semibold text-ink">{t.name}</span>
                    <span className="num font-semibold text-ink">{t.list.length}</span>
                  </div>
                  <p className="mt-0.5 text-[13px] text-neutral-600">
                    {t.list.slice(0, 6).map((b, i) => (
                      <span key={b.id + i}>
                        {i > 0 && ", "}
                        <Link href={`/admin/businesses/${b.id}`} className="text-teal-800 underline-offset-2 hover:underline">
                          {b.name}
                        </Link>
                      </span>
                    ))}
                    {t.list.length > 6 && ` and ${t.list.length - 6} more`}
                  </p>
                </div>
              ))}
            </Panel>
          )}
          <Panel>
            <h2 className="px-5 pb-2 pt-4 font-heading text-base font-bold text-ink-heading">Discover</h2>
            <div className="flex justify-between border-t border-neutral-100 px-5 py-2.5 text-[14px]">
              <span className="text-neutral-700">Listed</span>
              <span className="num font-semibold text-ink">{d.listed}</span>
            </div>
            <div className="flex justify-between border-t border-neutral-100 px-5 py-2.5 text-[14px]">
              <span className="text-neutral-700">Taken down</span>
              <span className="num font-semibold text-ink">{d.suspended}</span>
            </div>
          </Panel>
        </div>
      </div>
    </PageShell>
  );
}
