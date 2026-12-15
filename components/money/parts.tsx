import { formatGHS } from "@/lib/money";
import { METHOD_LABEL } from "@/lib/reporting/home";
import type { MoneyMovement } from "@/lib/reporting/money";
import { ACCRA } from "@/lib/reporting/money-period";

// Small pieces Money's pages share: what a movement was in plain words, how
// sure we are of it, and when it happened.

const METHOD_IN: Record<string, string> = {
  cash: "Cash received",
  mobile_money: "MoMo received",
  card: "Card payment received",
  bank_transfer: "Bank transfer received",
  payment_link: "Pay link payment received",
};

export function movementLabel(r: MoneyMovement, categories: Map<string, string>): string {
  const cat = r.category ? categories.get(r.category) ?? r.category : null;
  let what: string;
  switch (r.kind) {
    case "money_received":
      what = (r.method && METHOD_IN[r.method]) || "Money received";
      break;
    case "expense":
      what = r.sourceType === "stock_receipt" ? "Paid a supplier for stock" : r.sourceType === "bill_payment" ? `Paid a bill${cat ? `, ${cat.toLowerCase()}` : ""}` : cat ?? "Expense";
      break;
    case "other_money_in":
      // Money the owner put in, a loan, other income: never a sale (0216).
      what = cat ?? "Money in, not a sale";
      break;
    case "till_expense":
      what = cat && r.category !== "uncategorised" ? `Paid out from the till, ${cat.toLowerCase()}` : "Paid out from the till";
      break;
    case "refund_paid":
      what = "Refund paid";
      break;
    case "provider_fee":
      what = "Payment provider fee";
      break;
    case "payment_reversed":
      what = "Payment reversed";
      break;
    default:
      what = r.kind;
  }
  const who = r.customerName ?? r.counterparty;
  return who ? `${what} · ${who}` : what;
}

/** Recorded by the business, or confirmed by a provider: never blurred. */
export function sureness(r: MoneyMovement): { text: string; cls: string } {
  const method = r.method ? METHOD_LABEL[r.method] ?? (r.method === "mixed" ? "Mixed" : r.method) : null;
  if (r.verification === "payment_verified" || r.verification === "institution_verified") {
    return { text: method ? `${method}, confirmed` : "Confirmed", cls: "bg-success-tint text-success-ink" };
  }
  if (r.method && r.method !== "cash") return { text: `${method}, recorded by you`, cls: "bg-gold-100 text-gold-700" };
  return { text: method ? `${method}, recorded` : "Recorded by you", cls: "bg-neutral-100 text-neutral-700" };
}

export function signed(r: MoneyMovement): string {
  return `${r.direction === "out" ? "-" : "+"}${formatGHS(r.amount)}`;
}

export function whenShort(iso: string): string {
  const day = new Date(iso).toLocaleDateString("en-CA", { timeZone: ACCRA });
  const time = new Date(iso).toLocaleTimeString("en-GB", { timeZone: ACCRA, hour: "2-digit", minute: "2-digit" });
  if (day === new Date().toLocaleDateString("en-CA", { timeZone: ACCRA })) return `Today ${time}`;
  return `${new Date(iso).toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short" })} ${time}`;
}

export function Eyebrow({ children }: { children: React.ReactNode }) {
  return <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-500">{children}</span>;
}

/** A line of a breakdown under a figure. Zero lines are left out by the caller. */
export function BreakdownLine({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1 text-[13px]">
      <span className="min-w-0 text-neutral-600">
        {label}
        {hint && <span className="block text-[11.5px] text-neutral-500">{hint}</span>}
      </span>
      <span className="num flex-none font-semibold text-ink">{formatGHS(value)}</span>
    </div>
  );
}
