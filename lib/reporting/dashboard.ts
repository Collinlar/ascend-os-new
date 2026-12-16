import "server-only";
import { supabaseServer } from "@/lib/supabase";
import { resolveAuthority } from "@/lib/authority/context";
import { stockPage, expirySummary } from "@/lib/domains/inventory";
import { loadDevices } from "@/lib/devices/load";
import { issuesOf, needsReview } from "@/lib/devices/states";
import { loadAttention as salesAttention } from "@/lib/sales/workspace";
import { coreDashboardFigures } from "./core-readers";
import { loadOwed } from "./money";
import { CHANNEL_LABEL, loadHomeFigures } from "./home";
import { homeAccess, shortcuts } from "./home-rules";
import { priorities } from "./attention";
import { formatGHS } from "@/lib/money";
import type { Workspace } from "@/lib/nav/workspace";
import type { AttentionRow } from "@/components/shell/AttentionList";

type Activity = { at: string; label: string; detail: string; href: string };
type Metric = { label: string; value: string; sub: string; href: string };

export async function loadDashboard(w: Workspace, period: 7 | 14 | 30 | "bell") {
  const { businessId, placeFilter: place } = w;
  const ctx = await resolveAuthority(w.personId, businessId).catch(() => null);
  if (!ctx || ctx.businessId !== businessId) return null;
  const a = homeAccess(ctx, place);
  if (!a) return null;
  const home = period !== "bell";
  const db = supabaseServer();
  const now = new Date();
  const day = now.toISOString().slice(0, 10); // Accra is UTC year-round
  const start = day + "T00:00:00Z";
  const end = new Date(Date.parse(start) + 86400000).toISOString();
  const scope = place ? w.locationName ?? "Selected location" : "Whole business";
  const missing = new Set<string>();
  async function read<T>(enabled: boolean, label: string, query: () => PromiseLike<T | null>) {
    if (!enabled) return null;
    try {
      const result = await query();
      if (result != null) return result;
    } catch { /* Other domains remain usable. */ }
    missing.add(label);
    return null;
  }
  const count = { count: "exact", head: true } as const;
  async function exact(q: PromiseLike<{ count: number | null; error: unknown }>) {
    const r = await q;
    return r.error ? null : r.count;
  }
  const bookings = (mode: "count" | "recent" | "trend" = "count") => {
    const options = mode === "count" ? count : mode === "trend" ? { count: "exact" as const } : {};
    let q = db.from("service_booking").select("created_at,status,scheduled_start", options).eq("business_id", businessId);
    if (place) q = q.eq("location_id", place);
    if (a.own) q = q.eq("assigned_membership_id", a.own);
    return q;
  };
  const orders = () => db.from("shop_order").select("id", count).eq("business_id", businessId);
  const docs = () => db.from("document").select("issued_at,number").eq("business_id", businessId).eq("type", "invoice").not("issued_at", "is", null);
  const money = a.money && a.reports;
  const scheduledIn = (from: string, mode: "count" | "trend") => bookings(mode)
    .gte("scheduled_start", from).lt("scheduled_start", end).in("status", ["confirmed", "in_progress", "completed"]);
  const bookingTrend = a.bookings && (!a.sales || (!a.orders && !a.pos && !a.docs));
  const [core, aging, figures, stock, expiry, devices, sales, pending, ready, progress, requests, scheduled, messages, recentOrders, recentBookings, invoices, schedule] = await Promise.all([
    read(home && (money || a.sales), "Daily totals", () => coreDashboardFigures(businessId, day, place)),
    read(money, "Receivables", () => loadOwed(businessId, a.docs ? null : place)),
    read(period !== "bell" && a.sales, "Sales history", () => loadHomeFigures(businessId, day, place, period === "bell" ? 14 : period)),
    read(a.inventory, "Stock", async () => {
      const placeIds = place ? [place] : w.places.map(p => p.id);
      if (!placeIds.length) return null;
      return stockPage({ businessId, placeIds, placeMarks: ctx.capabilities.has("inventory.purchasing"), limit: 1 });
    }),
    read(a.expiry, "Expiry", () => expirySummary(businessId)),
    read(a.devices, "Devices", () => loadDevices({ businessId, placeFilter: place, locationScope: ctx.locationScope?.length ? ctx.locationScope : null })),
    read(a.sales && a.money, "Payment reviews", () => salesAttention(businessId, place)),
    read(a.orders, "Orders", () => exact(orders().eq("status", "pending"))),
    read(a.orders, "Orders", () => exact(orders().eq("status", "ready"))),
    read(a.orders, "Orders", () => exact(orders().in("status", ["confirmed", "preparing"]))),
    read(a.bookings, "Booking requests", () => exact(bookings().eq("status", "requested"))),
    read(home && a.bookings, "Schedule", () => exact(scheduledIn(start, "count"))),
    read(a.settings, "Messages", () => exact(db.from("message").select("id", count).eq("business_id", businessId).eq("status", "blocked_no_balance"))),
    read(home && a.orders, "Order activity", async () => (await db.from("shop_order").select("placed_at,status").eq("business_id", businessId).order("placed_at", { ascending: false }).limit(5)).data),
    read(home && a.bookings, "Booking activity", async () => (await bookings("recent").order("created_at", { ascending: false }).limit(5)).data),
    read(home && a.docs, "Invoices", async () => (await docs().order("issued_at", { ascending: false }).limit(5)).data),
    read(home && bookingTrend, "Booking trend", async () => {
      if (period === "bell") return null;
      const first = Date.parse(end) - period * 86400000;
      const result = await scheduledIn(new Date(first).toISOString(), "trend");
      // Never plot a partial page as a complete schedule.
      if (!result.data || result.count !== result.data.length) return null;
      const buckets = Array.from({ length: period }, (_, i) => ({
        day: new Date(first + i * 86400000).toISOString().slice(0, 10), count: 0,
      }));
      for (const r of result.data) buckets[Math.floor((Date.parse(r.scheduled_start) - first) / 86400000)].count++;
      return buckets;
    }),
  ]);

  const rows: AttentionRow[] = [];
  function add(id: string, title: string, action: string, href: string, icon: AttentionRow["icon"], critical = false) {
    rows.push({ id, title, action, href, icon, tone: critical ? "red" : "gold" });
  }
  const wide = place ? " · Whole business" : "";
  const bookingScope = a.own ? "Your bookings" : scope;
  if (pending) add("orders", `Awaiting confirmation · ${pending} Shop ${pending === 1 ? "order" : "orders"}${wide}`, "Review orders", "/orders", "inbox");
  if (ready) add("ready", `Ready for handover · ${ready}${wide}`, "Check orders", "/orders", "inbox");
  if (progress) add("fulfil", `Orders in preparation · ${progress}${wide}`, "Manage orders", "/orders", "inbox");
  if (requests) add("requests", `Booking requests · ${requests}${a.own ? " assigned to you" : ""}`, "Review requests", "/bookings?view=requests", "calendar");
  // Match Money for place totals. Invoices without a location still need
  // a business-wide route to Documents without repeating them in Money.
  const local = aging?.filter(r => !place || r.locationId === place);
  const sum = (items: NonNullable<typeof aging>) => items.reduce((n,r) => n + Math.round(r.outstanding * 100), 0) / 100;
  const pastDue = (items: NonNullable<typeof aging>) => sum(items.filter(r => (r.daysOverdue ?? 0) > 0));
  const overdue = local ? pastDue(local) : 0;
  if (overdue) add("overdue", `${formatGHS(overdue)} past due`, "Review receivables", "/money/owed", "money");
  if (a.docs && place && aging) {
    const invoicesDue = pastDue(aging.filter(r => !r.locationId && r.origin === "document" && r.document));
    if (invoicesDue) add("invoice-due", `${formatGHS(invoicesDue)} past due on business-wide invoices`, "Review invoices", "/documents", "file");
  }
  if (messages) add("messages", "Customer messages blocked by insufficient funds" + wide, "Review balance", "/billing/payments", "money");
  for (const item of sales?.items ?? []) {
    if (item.key === "momo" || item.key === "refund_unpaid") add(item.key, item.title, item.action, item.href, "money");
  }
  const review = devices?.devices.filter(d => needsReview(d)) ?? [];
  if (review.length) add("devices", `Devices needing review · ${review.length}`, "Check device status", "/devices", "device", review.some(d => issuesOf(d).some(i => i.tone === "bad")));
  const counts = stock?.counts;
  if (counts?.out) add("out", `Out of stock · ${counts.out}`, "View inventory", "/inventory?show=out", "box");
  else if (counts?.low) add("low", `Low stock · ${counts.low}`, "Review inventory", "/inventory?show=low", "box");
  if (expiry?.expiredBatches) add("expired", `Expired batches · ${expiry.expiredBatches}${wide}`, "Check expiry", "/inventory?tab=stock&view=expiry", "box", true);
  else if (expiry?.soonBatches) add("expiry-soon", `Expiring soon · ${expiry.soonBatches}${wide}`, "Check expiry", "/inventory?tab=stock&view=expiry", "box");

  const recent: Activity[] = [];
  for (const r of figures?.recent ?? []) recent.push({ at: r.at, label: r.items || "Recorded sale", detail: (CHANNEL_LABEL[r.channel] ?? "Sale") + " · " + formatGHS(r.total), href: "/sales" });
  for (const r of recentOrders ?? []) recent.push({ at: r.placed_at, label: "Shop order placed" + wide, detail: String(r.status).replaceAll("_", " "), href: "/orders" });
  for (const r of recentBookings ?? []) recent.push({ at: r.created_at, label: "Booking added", detail: String(r.status).replaceAll("_", " "), href: "/bookings" });
  for (const r of invoices ?? []) recent.push({ at: r.issued_at, label: "Invoice issued" + wide, detail: r.number ?? "", href: "/documents" });
  recent.sort((x,y) => Date.parse(y.at) - Date.parse(x.at));

  const metrics: (Metric & { rank: number })[] = [];
  function card(rank: number, label: string, value: string, sub: string, href: string) {
    metrics.push({ rank, label, value, sub, href });
  }
  if (a.sales && core) card(95, "Net sales today", formatGHS(core.salesToday), `${core.saleCount} recorded · ${scope}`, "/sales");
  if (money && core) card(94, "Money received today", formatGHS(core.receivedToday), "After refunds · " + scope +
    (core.verifiedReceived ? ` · ${formatGHS(core.verifiedReceived)} provider-confirmed before refunds` : ""), "/money");
  if (local) card(sum(local) || invoices?.length ? 78 : 40, "Owed to you", formatGHS(sum(local)), "Outstanding · " + scope, "/money/owed");
  if (counts?.counted) card(counts.low || counts.out ? 86 : 60, "Stock needs attention", String(counts.low + counts.out), `${counts.low} low · ${counts.out} out · ${scope}`, "/inventory");
  if (scheduled !== null) card(scheduled || recentBookings?.length ? 89 : 55, "Bookings today", String(scheduled), "Scheduled · " + bookingScope, "/bookings");
  if (requests !== null) card(requests ? 82 : 35, "Booking requests", String(requests), bookingScope, "/bookings?view=requests");
  if (pending !== null) card(pending || recentOrders?.length ? 88 : 54, "Orders to confirm", String(pending), "Shop · Whole business", "/orders");
  if (progress !== null && ready !== null) card(progress + ready ? 81 : 34, "Preparing or ready", String(progress + ready), `${ready} ready · Whole business`, "/orders");
  if (a.docs && local) card(65, "Past due", formatGHS(overdue), "Part of outstanding · " + scope, "/money/owed");
  const quick = shortcuts(a, (pending ?? 0) + (ready ?? 0) + (progress ?? 0), (scheduled ?? 0) + (requests ?? 0), invoices?.length ?? 0, !!figures?.recent.some(r => r.channel === "pos"));
  return {
    a, scope, schedule, figures, quick, rows: priorities(rows), missing: Array.from(missing),
    metrics: metrics.sort((x,y) => y.rank - x.rank).slice(0,4), recent: recent.slice(0,5),
  };
}
