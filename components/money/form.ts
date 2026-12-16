// The pieces Money's forms share (Record expense, money in, bills): the
// same chips, fields and buttons, so every form reads as one product.

export type Method = "cash" | "mobile_money" | "bank_transfer" | "card" | "other";

export const METHODS: [Method, string][] = [
  ["cash", "Cash"],
  ["mobile_money", "MoMo"],
  ["bank_transfer", "Bank"],
  ["card", "Card"],
  ["other", "Other"],
];

export const METHOD_WORDS: Record<Method, string> = { cash: "cash", mobile_money: "MoMo", bank_transfer: "bank transfer", card: "card", other: "another method" };

export function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export const AMOUNT_OK = (s: string) => /^\d{1,9}(\.\d{1,2})?$/.test(s.trim()) && Number(s) > 0;

export const chip = (on: boolean) =>
  `tap min-h-[44px] rounded-chip px-3.5 text-[14px] font-semibold ${on ? "bg-teal text-white" : "border-[1.5px] border-line-brand bg-white text-ink hover:border-teal-brand"}`;

export const input =
  "h-12 w-full rounded-control border border-neutral-300 bg-white px-3 text-[16px] text-ink focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/30";

export const textarea =
  "w-full rounded-control border border-neutral-300 bg-white px-3 py-2.5 text-[16px] text-ink focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/30";

export const primaryBtn =
  "tap inline-flex min-h-[44px] items-center rounded-control bg-teal px-4 text-[14px] font-bold text-white hover:bg-teal-hover disabled:opacity-60";

export const secondaryBtn =
  "tap inline-flex min-h-[44px] items-center rounded-control border-[1.5px] border-line-brand bg-white px-4 text-[14px] font-bold text-teal-800 hover:border-teal-brand disabled:opacity-60";

export const errorBox = "rounded-control bg-danger-tint px-3 py-2 text-[13.5px] text-danger-ink";

export function longDay(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
