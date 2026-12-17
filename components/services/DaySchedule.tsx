import Link from "next/link";
import { formatGHS } from "@/lib/money";
import type { DayBooking, DayColumn } from "@/lib/services/day";
import { bookingState, deliveryState, paymentState } from "@/lib/services/states";
import { Avatar } from "@/components/shell/Parts";

// The day, person by person (Modules M4). On a desktop a column each, the
// bookings placed at their hour; on a phone the same day as one list in
// time order, because seven columns on a 375px screen are seven slivers.
//
// Services spec v1.0, 6.1: a block's colour says where the booking itself
// stands (request, confirmed, in progress, done, did not come). Money is a
// separate small mark, never a colour of its own, so "Deposit paid" and
// "Done" are no longer two points on one line. Every state is also written.

const HOUR = 60; // pixels for an hour

type StateKey = "request" | "quoted" | "not_started" | "in_progress" | "completed" | "no_show";

const BOX: Record<StateKey, string> = {
  request: "border-l-neutral-400 border-dashed bg-white text-neutral-700",
  quoted: "border-l-neutral-400 border-dashed bg-white text-neutral-700",
  not_started: "border-l-teal bg-teal-50 text-teal-800",
  in_progress: "border-l-info bg-info-light text-info-ink",
  completed: "border-l-neutral-400 bg-neutral-100 text-neutral-600",
  no_show: "border-l-danger bg-danger-tint text-danger-ink",
};

function stateOf(b: DayBooking): { key: StateKey; text: string } {
  const d = deliveryState(b);
  if (d) return { key: d.key as StateKey, text: d.key === "not_started" ? "Confirmed" : d.text };
  const r = bookingState({ status: b.status, start: b.start });
  return { key: r.key === "quoted" ? "quoted" : "request", text: r.key === "quoted" ? "Price sent" : "Request" };
}

/** The money mark: only when there is something to say. */
function payMark(b: DayBooking): { text: string; owed: boolean } | null {
  const p = paymentState({ status: b.status, start: b.start, price: b.price, depositRequired: b.depositRequired, depositPaid: b.depositPaid });
  if (p.key === "deposit_due") return { text: "Deposit not in", owed: true };
  if (p.key === "deposit_in") return { text: "Deposit in", owed: false };
  if (p.key === "paid") return { text: "Paid", owed: false };
  return null;
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" });
const hourOf = (iso: string) => {
  const d = new Date(iso);
  return d.getUTCHours() + d.getUTCMinutes() / 60;
};

function PayMark({ b }: { b: DayBooking }) {
  const m = payMark(b);
  if (!m) return null;
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${m.owed ? "text-gold-700" : "text-neutral-600"}`}>
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${m.owed ? "bg-gold" : "bg-teal"}`} />
      {m.text}
    </span>
  );
}

function Block({ b, top, height }: { b: DayBooking; top: number; height: number }) {
  const st = stateOf(b);
  return (
    <Link
      href={`/bookings/${b.id}`}
      className={`tap absolute inset-x-1 flex flex-col gap-px overflow-hidden rounded-[10px] border border-l-4 border-transparent px-2.5 py-1.5 text-left hover:brightness-[0.98] ${BOX[st.key]}`}
      style={{ top, height: Math.max(height, 40) }}
    >
      <span className="truncate text-[11.5px] font-bold">
        {clock(b.start)} · {st.text}
      </span>
      <span className="truncate text-[13px] font-semibold text-ink">{b.customer}</span>
      {height >= 58 && <span className="truncate text-xs">{b.service}</span>}
      {height >= 76 && <PayMark b={b} />}
    </Link>
  );
}

export default function DaySchedule({ columns, day, closed = false }: { columns: DayColumn[]; day: string; closed?: boolean }) {
  const all = columns.flatMap((c) => c.bookings).filter((b) => b.status !== "cancelled");
  // The hours worth drawing: 8 to 18, stretched to fit what is booked.
  const first = Math.min(8, ...all.map((b) => Math.floor(hourOf(b.start))));
  const last = Math.max(18, ...all.map((b) => Math.ceil(b.end ? hourOf(b.end) : hourOf(b.start) + 1)));
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const dayStart = new Date(`${day}T00:00:00Z`).getTime();
  const pos = (iso: string) => Math.max(0, ((new Date(iso).getTime() - dayStart) / 3600e3 - first) * HOUR);

  if (columns.length === 0 || (all.length === 0 && closed)) {
    return (
      <div className="rounded-[20px] border border-line-brand bg-white px-6 py-12 text-center">
        <p className="font-sans text-base font-semibold text-ink-heading">{closed ? "You are not accepting appointments for this day." : "No bookings scheduled this day."}</p>
        <p className="mx-auto mt-2 max-w-sm text-sm text-neutral-600">
          {closed ? "Nobody works this day, or the time is blocked." : "Share your booking page, or add a booking that came by WhatsApp, a call or a walk-in."}
        </p>
      </div>
    );
  }

  return (
    <>
      {/* Desktop: a column a person. */}
      <div className="hidden overflow-hidden rounded-[20px] border border-line-brand bg-white lg:block">
        <div className="flex border-b border-neutral-100">
          <span className="w-14 flex-none" />
          {columns.map((c) => (
            <div key={c.membershipId ?? "nobody"} className="flex min-w-0 flex-1 items-center gap-2 border-l border-neutral-100 px-3 py-2.5">
              {c.membershipId ? <Avatar name={c.name} size={28} /> : <span className="h-7 w-7 flex-none rounded-full border-2 border-dashed border-neutral-300" />}
              <span className="flex min-w-0 flex-col">
                <strong className="truncate text-[13px] text-ink">{c.name}</strong>
                <span className="text-xs text-neutral-600">
                  {c.bookings.filter((b) => b.status !== "cancelled").length} booking{c.bookings.filter((b) => b.status !== "cancelled").length === 1 ? "" : "s"}
                </span>
              </span>
            </div>
          ))}
        </div>
        <div className="max-h-[640px] overflow-y-auto">
          <div className="relative mt-2.5 flex" style={{ height: hours.length * HOUR }}>
            <div className="w-14 flex-none">
              {hours.map((h) => (
                <div key={h} className="relative border-t border-neutral-100" style={{ height: HOUR }}>
                  <span className="absolute -top-2 right-2 bg-white px-0.5 text-[11px] text-neutral-600">{String(h).padStart(2, "0")}:00</span>
                </div>
              ))}
            </div>
            {columns.map((c) => (
              <div key={c.membershipId ?? "nobody"} className="relative min-w-0 flex-1 border-l border-neutral-100">
                {hours.map((h) => (
                  <div key={h} className="border-t border-neutral-100" style={{ height: HOUR }} />
                ))}
                {c.away.map((a, i) => {
                  const top = pos(a.from < `${day}T00:00:00Z` ? `${day}T00:00:00Z` : a.from);
                  const bottom = Math.min(hours.length * HOUR, pos(a.to));
                  return (
                    <div
                      key={i}
                      className="absolute inset-x-1 flex items-start rounded-[10px] bg-[repeating-linear-gradient(135deg,#F3F4F6_0_8px,#ffffff_8px_16px)] px-2.5 py-1.5 text-[11.5px] font-semibold text-neutral-600"
                      style={{ top, height: Math.max(bottom - top, 24) }}
                    >
                      Blocked
                    </div>
                  );
                })}
                {c.bookings
                  .filter((b) => b.status !== "cancelled")
                  .map((b) => {
                    const top = pos(b.start);
                    const end = b.end ? pos(b.end) : top + HOUR;
                    return <Block key={b.id} b={b} top={top} height={end - top - 2} />;
                  })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Phone: the day as one list. */}
      <div className="flex flex-col gap-2 lg:hidden">
        {all.length === 0 && (
          <p className="rounded-[18px] border border-line-brand bg-white px-4 py-5 text-sm text-neutral-600">Nothing booked this day.</p>
        )}
        {all
          .slice()
          .sort((a, b) => (a.start < b.start ? -1 : 1))
          .map((b) => {
            const st = stateOf(b);
            const who = columns.find((c) => c.membershipId === b.providerId);
            return (
              <Link key={b.id} href={`/bookings/${b.id}`} className={`tap flex items-center gap-3 rounded-[14px] border border-l-4 border-transparent px-3.5 py-3 ${BOX[st.key]}`}>
                <strong className="num w-12 flex-none text-[13px] text-ink">{clock(b.start)}</strong>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[13.5px] font-semibold text-ink">{b.customer}</span>
                  <span className="truncate text-xs">
                    {b.service}
                    {who ? ` · ${who.name}` : ""}
                  </span>
                </span>
                <span className="flex flex-none flex-col items-end gap-0.5">
                  <span className="text-[11.5px] font-bold">{st.text}</span>
                  {b.price !== null && <span className="num text-xs text-ink">{formatGHS(b.price)}</span>}
                  <PayMark b={b} />
                </span>
              </Link>
            );
          })}
      </div>
    </>
  );
}

/** Two short keys, one for each dimension (spec 6.1). */
export function Legend() {
  const states: Array<[StateKey, string]> = [
    ["request", "Request"],
    ["not_started", "Confirmed"],
    ["in_progress", "In progress"],
    ["completed", "Done"],
    ["no_show", "Did not come"],
  ];
  return (
    <div className="flex flex-col gap-1.5 text-xs text-neutral-600">
      <span className="flex flex-wrap gap-x-4 gap-y-1.5">
        {states.map(([k, label]) => (
          <span key={k} className="flex items-center gap-1.5">
            <span aria-hidden className={`h-3 w-3 rounded-[3px] border border-l-4 border-transparent ${BOX[k]}`} />
            {label}
          </span>
        ))}
      </span>
      <span className="flex flex-wrap gap-x-4 gap-y-1.5">
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-gold" />
          Deposit not in
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-teal" />
          Deposit in or paid
        </span>
      </span>
    </div>
  );
}
