import { formatGHS } from "@/lib/money";
import type { ShiftRow } from "@/lib/reporting/sales";
import { EmptyState, Panel } from "@/components/shell/Page";

// The till's shifts (moved from the old Sales page unchanged): what each
// drawer was expected to hold, what was counted, and the difference.

const ACCRA = "Africa/Accra";

// ----------------------------------------------------------------- shifts --

const SHIFT_COLS = "lg:grid lg:grid-cols-[minmax(0,1fr)_130px_120px_120px_110px_130px] lg:items-center lg:gap-4";

export default function ShiftsTable({ shifts }: { shifts: ShiftRow[] | null }) {
  if (shifts === null) {
    return <EmptyState title="We could not load your shifts just now." detail="Nothing is lost. Refresh in a moment." />;
  }
  if (shifts.length === 0) {
    return <EmptyState title="No shifts yet." detail="A shift starts when someone opens the till, and closes when they count the drawer." />;
  }
  return (
    <Panel>
      <div
        aria-hidden
        className={`hidden bg-neutral-50 px-5 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-neutral-500 ${SHIFT_COLS}`}
      >
        <span>Shift</span>
        <span>Till</span>
        <span>Cashier</span>
        <span className="text-right">Expected cash</span>
        <span className="text-right">Counted</span>
        <span>Difference</span>
      </div>
      {shifts.map((s, i) => {
        const open = s.status === "open";
        const diff = s.difference ?? 0;
        const explained = !!s.note?.trim();
        const chip = open
          ? { text: "Open now", cls: "bg-teal-50 text-teal-800" }
          : diff === 0
            ? { text: "Balanced", cls: "bg-success-tint text-success-ink" }
            : {
                text: `${diff > 0 ? "Over" : "Short"} ${formatGHS(Math.abs(diff))}`,
                cls: explained ? "bg-gold-100 text-gold-700" : "bg-danger-tint text-danger-ink",
              };
        return (
          <div
            key={s.id}
            className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-[13.5px] ${SHIFT_COLS} ${
              i > 0 ? "border-t border-neutral-100" : "lg:border-t lg:border-neutral-100"
            }`}
          >
            <span className="min-w-0 flex-1 text-ink">
              <span className="font-semibold">{shiftSpan(s)}</span>
              <span className="block text-xs text-neutral-500 lg:hidden">
                {[s.till, s.cashier].filter(Boolean).join(" · ")}
              </span>
              {s.note && <span className="block text-xs text-neutral-600">&ldquo;{s.note}&rdquo;</span>}
            </span>
            <span className="hidden truncate text-neutral-600 lg:block">
              <span className="sr-only">Till: </span>
              {s.till ?? "None"}
            </span>
            <span className="hidden truncate text-neutral-600 lg:block">
              <span className="sr-only">Cashier: </span>
              {s.cashier ?? "None"}
            </span>
            <span className="num hidden text-right text-ink lg:block">
              <span className="sr-only">Expected cash: </span>
              {s.expected === null ? (open ? "Not yet" : "None") : formatGHS(s.expected)}
            </span>
            <span className="num hidden text-right text-ink lg:block">
              <span className="sr-only">Counted: </span>
              {s.counted === null ? (open ? "Not yet" : "None") : formatGHS(s.counted)}
            </span>
            <span className="flex-none">
              <span className="sr-only">Difference: </span>
              <span className={`whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11.5px] font-bold ${chip.cls}`}>{chip.text}</span>
            </span>
          </div>
        );
      })}
    </Panel>
  );
}

// ---------------------------------------------------------------- helpers --

function when(iso: string): string {
  const d = new Date(iso).toLocaleDateString("en-CA", { timeZone: ACCRA });
  const time = new Date(iso).toLocaleTimeString("en-GB", { timeZone: ACCRA, hour: "2-digit", minute: "2-digit" });
  if (d === new Date().toLocaleDateString("en-CA", { timeZone: ACCRA })) return `Today ${time}`;
  return `${new Date(iso).toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short" })} ${time}`;
}

function shiftSpan(s: ShiftRow): string {
  const start = when(s.openedAt);
  if (!s.closedAt) return `${start} to now`;
  const end = new Date(s.closedAt).toLocaleTimeString("en-GB", { timeZone: ACCRA, hour: "2-digit", minute: "2-digit" });
  return `${start} to ${end}`;
}
