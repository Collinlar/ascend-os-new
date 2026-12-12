"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { formatGHS } from "@/lib/money";
import { EmptyState } from "@/components/shell/Page";
import { StatusPill } from "@/components/shell/Parts";
import {
  DECISION,
  ageText,
  fulfilmentLabel,
  isStale,
  nextStep,
  paymentOf,
  shortRef,
} from "@/lib/shop/order-state";

// The Orders workspace (Shop spec v1.0, 8). Cards for a shop with a few
// orders, a table for one with many; the same fields and the same one next
// step in both. Order, payment and fulfilment are three separate labels,
// because a customer can pay before collecting and collect before paying.

export interface OwnerOrder {
  id: string;
  status: string;
  fulfilment: string;
  total: number;
  placedAt: string;
  customerName: string;
  customerPhone: string | null;
  deliveryAddress: string | null;
  /** The place it is fulfilled from. */
  place?: string | null;
  lines: Array<{ description: string; quantity: number }>;
  /** Paid against it so far, by pay link or on the day (0141), less refunds. */
  paid: number;
}

export interface OrdersQuery {
  view: "new" | "progress" | "ready" | "completed" | "due" | "closed" | "all";
  q: string;
  how: "" | "pickup" | "delivery";
  /** A place's id, or "" for every place. */
  place: string;
  sort: "" | "oldest" | "newest";
  page: number;
}

interface Counts {
  new: number;
  progress: number;
  ready: number;
  paymentDue: number;
  paymentDueAmount: number;
  stale: number;
}

const QUEUES: Array<{ view: OrdersQuery["view"]; label: string; count?: keyof Counts }> = [
  { view: "new", label: "New", count: "new" },
  { view: "progress", label: "In progress", count: "progress" },
  { view: "ready", label: "Ready", count: "ready" },
  { view: "completed", label: "Completed" },
  { view: "all", label: "All" },
  { view: "due", label: "Payment due", count: "paymentDue" },
  { view: "closed", label: "Cancelled" },
];

const EMPTY: Record<OrdersQuery["view"], string> = {
  new: "No orders are waiting for your confirmation.",
  progress: "Nothing is being prepared right now.",
  ready: "Nothing is waiting to be collected or delivered.",
  completed: "No orders have been handed over yet.",
  due: "Every order you handed over is paid.",
  closed: "No cancelled orders.",
  all: "No orders match.",
};

function href(q: OrdersQuery, change: Partial<OrdersQuery>): string {
  const n = { ...q, page: 1, ...change };
  const out = new URLSearchParams();
  out.set("view", n.view);
  if (n.q) out.set("q", n.q);
  if (n.how) out.set("how", n.how);
  if (n.place) out.set("place", n.place);
  if (n.sort) out.set("sort", n.sort);
  if (n.page > 1) out.set("page", String(n.page));
  return `/orders?${out.toString()}`;
}

type Layout = "cards" | "table";
const LAYOUT_KEY = "ascend.orders.layout";

export default function OrderList({
  orders,
  total,
  pageSize,
  counts,
  query,
  places = [],
}: {
  orders: OwnerOrder[];
  total: number;
  pageSize: number;
  counts: Counts;
  query: OrdersQuery;
  /** The business's open places; the filter shows only with two or more. */
  places?: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Saved per person on this device; a busy shop starts on the table.
  const [layout, setLayout] = useState<Layout>("cards");
  useEffect(() => {
    const saved = window.localStorage.getItem(LAYOUT_KEY);
    if (saved === "cards" || saved === "table") setLayout(saved);
    else if (counts.new + counts.progress + counts.ready > 12) setLayout("table");
  }, [counts.new, counts.progress, counts.ready]);
  const pick = (l: Layout) => {
    setLayout(l);
    window.localStorage.setItem(LAYOUT_KEY, l);
  };

  async function act(orderId: string, toStatus: string, reason?: string) {
    setBusy(orderId);
    setError(null);
    try {
      const res = await fetch(`/api/shop/orders/${orderId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toStatus, reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "We could not update this order. Tap again.");
        return false;
      }
      router.refresh();
      return true;
    } catch {
      setError("We could not reach Ascend just now. Check your connection and tap again.");
      return false;
    } finally {
      setBusy(null);
    }
  }

  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="flex flex-col gap-3.5">
      {counts.stale > 0 && query.view !== "new" && (
        <Link href={href(query, { view: "new", sort: "oldest" })} className="tap flex flex-wrap items-center gap-2 rounded-panel bg-gold-100 px-4 py-3 text-[13.5px] font-semibold text-gold-700">
          {counts.stale} order{counts.stale === 1 ? " has" : "s have"} waited three days or more for your answer. Review {counts.stale === 1 ? "it" : "them"}.
        </Link>
      )}

      <nav aria-label="Order queues" className="scr -mx-1 flex gap-2 overflow-x-auto px-1">
        {QUEUES.map((t) => {
          const on = t.view === query.view;
          const n = t.count ? counts[t.count] : 0;
          return (
            <Link
              key={t.view}
              href={href(query, { view: t.view, sort: "" })}
              aria-current={on ? "page" : undefined}
              className={`tap flex min-h-[40px] flex-none items-center gap-2 whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
                on ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
              }`}
            >
              {t.label}
              {n > 0 && (
                <span className={`num text-[11.5px] font-bold ${t.view === "due" ? "text-danger-ink" : "text-neutral-600"}`} aria-label={`${n} ${t.view === "due" ? "with payment due" : "orders"}`}>
                  {n}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <form action="/orders" className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="view" value={query.view} />
        <label className="flex min-h-[44px] min-w-[200px] flex-1 items-center rounded-control border border-neutral-200 bg-white px-3 focus-within:border-teal">
          <span className="sr-only">Search orders by customer name or phone</span>
          <input
            name="q"
            defaultValue={query.q}
            placeholder="Who ordered? Name or phone"
            className="min-w-0 flex-1 bg-transparent text-base text-ink placeholder:text-neutral-500 focus:outline-none sm:text-[13.5px]"
          />
        </label>
        <label className="sr-only" htmlFor="how">
          Pickup or delivery
        </label>
        <select id="how" name="how" defaultValue={query.how} className="min-h-[44px] rounded-control border border-neutral-200 bg-white px-3 text-base text-ink sm:text-[13.5px]">
          <option value="">Pickup and delivery</option>
          <option value="pickup">Pickup only</option>
          <option value="delivery">Delivery only</option>
        </select>
        {places.length > 1 && (
          <>
            <label className="sr-only" htmlFor="place">
              Which place
            </label>
            <select id="place" name="place" defaultValue={query.place} className="min-h-[44px] rounded-control border border-neutral-200 bg-white px-3 text-base text-ink sm:text-[13.5px]">
              <option value="">Every place</option>
              {places.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </>
        )}
        <label className="sr-only" htmlFor="sort">
          Order by age
        </label>
        <select id="sort" name="sort" defaultValue={query.sort} className="min-h-[44px] rounded-control border border-neutral-200 bg-white px-3 text-base text-ink sm:text-[13.5px]">
          <option value="">Longest waiting first</option>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
        <button type="submit" className="tap min-h-[44px] rounded-control border-[1.5px] border-line-brand bg-white px-4 text-[13.5px] font-bold text-teal-800">
          Find orders
        </button>
        <span className="flex-1" />
        <span role="group" aria-label="Show orders as" className="flex rounded-control border border-neutral-200 bg-white p-0.5">
          {(["cards", "table"] as const).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => pick(l)}
              aria-pressed={layout === l}
              className={`tap min-h-[40px] rounded-[9px] px-3 text-[13px] font-semibold ${layout === l ? "bg-teal-50 text-teal-800" : "text-neutral-600"}`}
            >
              {l === "cards" ? "Cards" : "Table"}
            </button>
          ))}
        </span>
      </form>

      {error && (
        <p role="alert" className="rounded-panel bg-gold-100 px-4 py-3 text-sm font-semibold text-gold-700">
          {error}
        </p>
      )}

      {query.view === "due" && counts.paymentDue > 0 && (
        <p className="text-[13px] text-neutral-700">
          {formatGHS(counts.paymentDueAmount)} owed on {counts.paymentDue} order{counts.paymentDue === 1 ? "" : "s"} you have already handed over. Open one to record what the customer paid.
        </p>
      )}

      {orders.length === 0 ? (
        <EmptyState title={query.q || query.how || query.place ? "No orders match that search." : EMPTY[query.view]} detail={query.q || query.how || query.place ? "Clear the search or pick another queue." : "Other queues may still have orders."} />
      ) : layout === "table" ? (
        <OrderTable orders={orders} busy={busy} onAct={act} />
      ) : (
        <div className="flex flex-col gap-3.5">
          {orders.map((o) => (
            <OrderCard key={o.id} order={o} busy={busy === o.id} onAct={act} />
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-neutral-600">
        <span>
          {total} order{total === 1 ? "" : "s"}
          {pages > 1 ? `, page ${query.page} of ${pages}` : ""}
        </span>
        {pages > 1 && (
          <span className="flex gap-2">
            {query.page > 1 && (
              <Link href={href(query, { page: query.page - 1 })} className="tap flex min-h-[40px] items-center rounded-control border border-neutral-200 bg-white px-3 font-semibold text-teal-800">
                Previous page
              </Link>
            )}
            {query.page < pages && (
              <Link href={href(query, { page: query.page + 1 })} className="tap flex min-h-[40px] items-center rounded-control border border-neutral-200 bg-white px-3 font-semibold text-teal-800">
                Next page
              </Link>
            )}
          </span>
        )}
      </div>
    </div>
  );
}

type Act = (id: string, to: string, reason?: string) => Promise<boolean>;

/** The next-step button, with a fresh check before an old order is
 *  confirmed and a second tap before one is cancelled (spec 8.3, 9.1). */
function Actions({ order, busy, onAct, compact }: { order: OwnerOrder; busy: boolean; onAct: Act; compact?: boolean }) {
  const [checking, setChecking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const next = nextStep(order.status, order.fulfilment);
  const stale = isStale(order);
  const btn = `tap flex min-h-[40px] items-center rounded-control bg-teal px-4 text-[13.5px] font-bold text-white hover:bg-teal-hover disabled:opacity-60`;
  const open = ["pending", "confirmed", "preparing", "ready", "out_for_delivery"].includes(order.status);

  if (checking) {
    return (
      <div className="flex w-full flex-col gap-2 rounded-panel bg-gold-100 px-3.5 py-3 text-[13px] text-gold-700">
        <strong>This order needs a fresh availability and price check.</strong>
        <span>
          {order.customerName} ordered {ageText(order.placedAt)} ago. Before you confirm, check you still have the items at {formatGHS(order.total)}, and ask whether they still want it.
        </span>
        <span className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => onAct(order.id, "confirmed")} className={btn}>
            {busy ? "Saving..." : "I checked, confirm it"}
          </button>
          {order.customerPhone && (
            <a href={waLink(order)} target="_blank" rel="noreferrer" className="tap flex min-h-[40px] items-center rounded-control border border-gold-700/30 bg-white px-3 font-bold text-teal-800">
              Ask on WhatsApp
            </a>
          )}
          <button type="button" onClick={() => setChecking(false)} className="tap min-h-[40px] px-2 font-semibold">
            Not yet
          </button>
        </span>
      </div>
    );
  }
  if (cancelling) {
    return (
      <span className="flex w-full flex-wrap items-center gap-2 rounded-panel bg-danger-tint px-3 py-2 text-[13px] text-danger-ink">
        {order.paid > 0.005
          ? `Cancel it? ${formatGHS(order.paid)} was paid, so a refund is needed separately.`
          : "Cancel it? Any stock it holds goes back on sale."}
        <button type="button" disabled={busy} onClick={() => onAct(order.id, "cancelled", stale ? "Waited too long for confirmation; cancelled after review" : undefined).then((ok) => ok && setCancelling(false))} className="tap min-h-[40px] font-bold underline">
          {busy ? "Cancelling..." : "Yes, cancel"}
        </button>
        <button type="button" onClick={() => setCancelling(false)} className="tap min-h-[40px] font-bold">
          Keep it
        </button>
      </span>
    );
  }
  return (
    <>
      {next && (
        <button type="button" disabled={busy} onClick={() => (next.to === "confirmed" && stale ? setChecking(true) : onAct(order.id, next.to))} className={btn}>
          {busy ? "Saving..." : next.label}
        </button>
      )}
      {!compact && order.customerPhone && (
        <a href={waLink(order)} target="_blank" rel="noreferrer" className="tap flex min-h-[40px] items-center gap-2 rounded-control border border-teal-pale px-4 text-[13.5px] font-bold text-teal-dark hover:bg-teal-light">
          <span aria-hidden className="h-2 w-2 rounded-full bg-[#25D366]" />
          Message on WhatsApp
        </a>
      )}
      {!compact && (
        <Link href={`/orders/${order.id}`} className="tap flex min-h-[40px] items-center px-2 text-[13px] font-bold text-teal-dark underline">
          Open the order
        </Link>
      )}
      {open && !compact && (
        <>
          <span className="flex-1" />
          <button type="button" onClick={() => setCancelling(true)} className="tap min-h-[40px] px-2 text-[13px] font-semibold text-neutral-600 hover:text-danger-ink">
            Cancel order
          </button>
        </>
      )}
    </>
  );
}

/** "Just now", "3 hr ago", "15 days ago". */
const ago = (iso: string) => (ageText(iso) === "Just now" ? "Just now" : `${ageText(iso)} ago`);

function waLink(o: OwnerOrder): string {
  const text = `Hello ${o.customerName.split(/\s+/)[0]}, about your order ${shortRef(o.id)} (${formatGHS(o.total)}).`;
  return `https://wa.me/${(o.customerPhone ?? "").replace("+", "")}?text=${encodeURIComponent(text)}`;
}

function States({ order }: { order: OwnerOrder }) {
  const pay = paymentOf(order);
  return (
    <>
      <StatusPill tone={order.status === "pending" ? "warn" : ["cancelled", "refunded"].includes(order.status) ? "mute" : "teal"}>{DECISION[order.status] ?? order.status}</StatusPill>
      {order.status !== "pending" && !["cancelled"].includes(order.status) && <StatusPill tone="info">{fulfilmentLabel(order.status, order.fulfilment)}</StatusPill>}
      <StatusPill tone={pay.tone}>{pay.text}</StatusPill>
    </>
  );
}

// An order with everything needed to decide on it, because deciding from a
// list and then opening a page to act is two screens for one thought.
function OrderCard({ order, busy, onAct }: { order: OwnerOrder; busy: boolean; onAct: Act }) {
  const stale = isStale(order);
  return (
    <article className={`overflow-hidden rounded-[18px] border border-line-soft bg-white shadow-lift ${order.status === "pending" ? "border-l-4 border-l-gold-rule" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-4 px-5 pb-3 pt-4">
        <div className="min-w-0">
          <p className="text-base font-extrabold tracking-[-0.02em] text-ink">{order.customerName}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <States order={order} />
          </div>
          <p className="mt-1.5 text-[12.5px] text-neutral-600">
            <span className="num font-semibold">{shortRef(order.id)}</span> · {ago(order.placedAt)} ·{" "}
            {order.fulfilment === "pickup" ? `Pickup${order.place ? ` at ${order.place}` : ""}` : `Delivery to ${order.deliveryAddress ?? "an address they did not give"}`}
          </p>
        </div>
        <div className="text-right">
          <p className="num text-[22px] font-extrabold tracking-[-0.025em] text-ink">{formatGHS(order.total)}</p>
          <p className="text-xs text-neutral-600">
            {order.lines.length} {order.lines.length === 1 ? "item" : "items"}
          </p>
        </div>
      </div>
      {stale && (
        <p className="mx-5 mb-2 rounded-[11px] bg-gold-100 px-3 py-2 text-[12.5px] font-semibold text-gold-700">
          Waiting {ageText(order.placedAt)}. This order needs a fresh availability and price check, and any stock it holds is off sale until you answer.
        </p>
      )}
      <ul className="mx-5 flex flex-col gap-1 rounded-[13px] bg-surface px-4 py-3">
        {order.lines.map((line, i) => (
          <li key={i} className="text-[13.5px] text-ink-slate">
            <span className="num font-bold text-ink">{line.quantity} ×</span> {line.description}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2 px-5 pb-4 pt-3.5">
        <Actions order={order} busy={busy} onAct={onAct} />
      </div>
    </article>
  );
}

// Many orders at once: a row each, the same fields, the next step at the end.
function OrderTable({ orders, busy, onAct }: { orders: OwnerOrder[]; busy: string | null; onAct: Act }) {
  return (
    <div className="overflow-hidden rounded-[18px] border border-line-soft bg-white">
      <table className="hidden w-full text-left text-[13px] lg:table">
        <thead className="border-b border-line-soft bg-surface text-[11.5px] uppercase tracking-[0.08em] text-neutral-600">
          <tr>
            <th className="px-4 py-2.5 font-semibold">Order</th>
            <th className="px-3 py-2.5 font-semibold">Customer</th>
            <th className="px-3 py-2.5 font-semibold">Placed</th>
            <th className="px-3 py-2.5 font-semibold">How</th>
            <th className="px-3 py-2.5 text-right font-semibold">Value</th>
            <th className="px-3 py-2.5 font-semibold">Payment</th>
            <th className="px-3 py-2.5 font-semibold">Fulfilment</th>
            <th className="px-4 py-2.5 font-semibold">
              <span className="sr-only">Next step</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => {
            const pay = paymentOf(o);
            return (
              <tr key={o.id} className="border-b border-line-soft last:border-0 align-middle">
                <td className="px-4 py-2.5">
                  <Link href={`/orders/${o.id}`} className="num font-bold text-teal-800 underline">
                    {shortRef(o.id)}
                  </Link>
                </td>
                <td className="px-3 py-2.5 font-semibold text-ink">{o.customerName}</td>
                <td className={`px-3 py-2.5 ${isStale(o) ? "font-bold text-gold-700" : "text-neutral-700"}`}>{ago(o.placedAt)}</td>
                <td className="px-3 py-2.5 text-neutral-700">
                  {o.fulfilment === "pickup" ? "Pickup" : "Delivery"}
                  {o.place ? <span className="block text-[11.5px] text-neutral-600">{o.place}</span> : null}
                </td>
                <td className="num px-3 py-2.5 text-right font-bold text-ink">{formatGHS(o.total)}</td>
                <td className="px-3 py-2.5">
                  <StatusPill tone={pay.tone}>{pay.text}</StatusPill>
                </td>
                <td className="px-3 py-2.5 text-neutral-700">{o.status === "pending" ? DECISION.pending : fulfilmentLabel(o.status, o.fulfilment)}</td>
                <td className="px-4 py-2">
                  <span className="flex flex-wrap justify-end gap-2">
                    <Actions order={o} busy={busy === o.id} onAct={onAct} compact />
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {/* Phones: the same fields, stacked, most important first. */}
      <ul className="lg:hidden">
        {orders.map((o) => {
          const pay = paymentOf(o);
          return (
            <li key={o.id} className="flex flex-col gap-2 border-b border-line-soft px-4 py-3 last:border-0">
              <span className="flex items-baseline justify-between gap-3">
                <Link href={`/orders/${o.id}`} className="font-bold text-ink underline decoration-neutral-300">
                  {o.customerName}
                </Link>
                <span className="num font-bold text-ink">{formatGHS(o.total)}</span>
              </span>
              <span className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-neutral-600">
                <span className={isStale(o) ? "font-bold text-gold-700" : ""}>{ago(o.placedAt)}</span> · {o.fulfilment === "pickup" ? "Pickup" : "Delivery"} ·
                <StatusPill tone={pay.tone}>{pay.text}</StatusPill>
              </span>
              <span className="flex flex-wrap gap-2">
                <Actions order={o} busy={busy === o.id} onAct={onAct} compact />
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
