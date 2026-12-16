import type { AttentionRow } from "@/components/shell/AttentionList";

// Same order for Home and the bell. Time-sensitive customer decisions
// precede routine reviews. Never merge counts from different domains.
const order = ["refund_unpaid", "orders", "requests", "overdue", "invoice-due", "ready", "devices", "out", "momo", "fulfil", "messages", "expiry-soon", "low"];

export function priorities(rows: AttentionRow[]) {
  const rank = (row: AttentionRow) => {
    if (row.tone === "red") return -1;
    const index = order.indexOf(row.id);
    return index < 0 ? order.length : index;
  };
  const sorted = [...rows].sort((a, b) => rank(a) - rank(b));
  return sorted.filter((row, i) => sorted.findIndex(other => other.id === row.id) === i);
}

export function visibleCount(rows: AttentionRow[]) {
  return Math.max(3, rows.filter(row => row.tone === "red").length);
}
