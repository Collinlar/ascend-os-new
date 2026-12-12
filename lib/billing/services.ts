// Add to your business, by the job it does (round 8, R7a; Ascend Plans
// Web, "What do you want help with?"). Each service names the price book
// entries it sells, so every price on the page is the live one; a service
// whose entries are not in the price book yet is not shown. What a service
// opens (its quote, its request, or the page that owns it) is set here.

import type { IconName } from "@/components/shell/icons";

export type Job = "setup" | "sell" | "team" | "numbers" | "equip";

export const JOBS: Array<{ key: Job; title: string; detail: string; icon: IconName; free: string }> = [
  { key: "setup", title: "Get set up", detail: "Move products and records into Ascend, or have us do it.", icon: "download", free: "Setting up yourself is always free." },
  { key: "sell", title: "Sell more", detail: "Reach customers on Discover and by message.", icon: "target", free: "Your Shop link and Discover listing stay free." },
  { key: "team", title: "Run your team", detail: "Invoices, staff and branches.", icon: "users", free: "Roles, permissions and approvals stay free." },
  { key: "numbers", title: "Know your numbers", detail: "Weekly summaries and reviews.", icon: "chart", free: "Your reports, exports and security alerts stay free." },
  { key: "equip", title: "Equip your counter", detail: "Devices for busier checkouts.", icon: "monitor", free: "Mobile POS on any phone stays free." },
];

/** How the service's button works. */
export type Cta =
  | { kind: "quote" } // /billing/get/{sku of the chosen option}
  | { kind: "ask"; rule?: string } // /billing/ask/{sku}
  | { kind: "page"; href: string } // the page that owns it
  | { kind: "notify"; key: string; note: string }; // arrives later: Tell me when

export interface Service {
  key: string;
  job: Job;
  icon: IconName;
  name: string;
  detail: string;
  /** Price book entries, in the order shown as options. Empty: priced elsewhere. */
  skus: string[];
  optionLabel?: string;
  /** Shown when there is no price book entry to read (a budget you set, by quote). */
  priceText?: string;
  how: string;
  includes: string[];
  free: string;
  cta: Cta;
  ctaLabel: string;
  /** The product set that means the business has it already. */
  productSet?: string;
  /** Shown before its price book entry exists, with this button instead. */
  ifMissing?: { cta: Cta; label: string; priceText: string };
}

export const SERVICES: Service[] = [
  {
    key: "ai_setup", job: "setup", icon: "plus", name: "AI Smart Setup",
    detail: "Turn product photos into products you review.",
    skus: ["smart_setup_10", "smart_setup_100"], optionLabel: "Pack size", how: "Pay once",
    includes: ["Names, categories and descriptions drafted from your photos", "You review every product before it is saved", "Only accepted products use the pack"],
    free: "Add products by hand, always free.", cta: { kind: "quote" }, ctaLabel: "See the quote",
  },
  {
    key: "bulk_setup", job: "setup", icon: "download", name: "Bulk Setup",
    detail: "Move a big product list from a spreadsheet or another POS.",
    skus: ["bulk_setup_250", "bulk_setup_1000", "bulk_setup_2500", "bulk_setup_5000"], optionLabel: "Capacity, for 90 days", how: "Pay once, after the free check",
    includes: ["Columns matched and duplicates found for you", "Missing prices flagged, never guessed", "Opening stock reconciled before anything goes live"],
    free: "Check any file free, and use the standard import template.", cta: { kind: "page", href: "/products/add/list" }, ctaLabel: "Upload a product list",
  },
  {
    key: "assisted_setup", job: "setup", icon: "users", name: "Done-for-you setup",
    detail: "Ascend sets you up with you, remotely or with a visit.",
    skus: ["setup_starter", "setup_multi"], optionLabel: "Where", how: "Quote after a short call",
    includes: ["Products, staff and tills set up for you", "Training for you and your team", "Checked with you before anything is saved"],
    free: "Set up yourself with the guided steps.", cta: { kind: "ask", rule: "T03" }, ctaLabel: "Ask for a quote",
  },
  {
    key: "move_records", job: "setup", icon: "swap", name: "Move your records",
    detail: "Bring customers, stock and history from Excel or another system.",
    skus: ["setup_migration"], how: "Quote after a short call",
    includes: ["Your files reviewed before we quote", "Everything checked with you before it is saved", "A report of what moved"],
    free: "Import the standard templates yourself.", cta: { kind: "ask", rule: "T02" }, ctaLabel: "Ask for a quote",
  },
  {
    key: "discover", job: "sell", icon: "target", name: "Discover campaign",
    detail: "Promote a product or service on Discover. Always labelled Sponsored.",
    skus: [], priceText: "A daily budget you set", how: "From your Balance",
    includes: ["Pick a product, a daily budget and how long it runs", "Results shown honestly, with what we can and cannot measure", "Stop any time. Unused budget stays in your Balance"],
    free: "Your Shop link and Discover listing stay free.", cta: { kind: "page", href: "/growth/campaigns/new" }, ctaLabel: "Plan a campaign",
  },
  {
    key: "customer_messages", job: "sell", icon: "send", name: "Customer Return",
    detail: "Win back regulars with WhatsApp messages you approve, only to customers who agreed to hear from you.",
    skus: ["customer_return_90d"], how: "Pay once, 90 days from your approval", productSet: "customer_return",
    includes: ["One win-back campaign, prepared for your approval", "A follow-up 14 days later to anyone not back", "300 WhatsApp messages, never more than you paid"],
    free: "Message customers one by one from your phone.",
    cta: { kind: "page", href: "/billing/customer-return" }, ctaLabel: "See Customer Return",
    ifMissing: { cta: { kind: "notify", key: "customer_messages", note: "Arrives with the Customer Return package in the next update." }, label: "Tell me when", priceText: "Arrives with Customer Return" },
  },
  {
    key: "get_paid_faster", job: "team", icon: "file", name: "Get Paid Faster",
    detail: "Branded invoices, and reminders on the timing you choose.",
    skus: ["documents_plus_12m"], how: "12 months", productSet: "documents_plus",
    includes: ["Your logo, colours and numbering", "Choose when reminders go and how many", "Modern and Compact templates"],
    free: "Invoices, receipts and the due-date notice stay free.", cta: { kind: "quote" }, ctaLabel: "See the quote",
  },
  {
    key: "automation", job: "team", icon: "clock", name: "Ascend Automation",
    detail: "Routine jobs Ascend repeats for you, each running only the settings you approved.",
    skus: ["automation_30d"], how: "30 days", productSet: "automation",
    includes: ["Recurring invoice drafts you check and send", "Up to three running at once", "Pause or stop any of them whenever you like"],
    free: "Invoice and booking reminders stay free.", cta: { kind: "quote" }, ctaLabel: "See the quote",
  },
  {
    key: "office_pass", job: "team", icon: "briefcase", name: "Office Team Pass",
    detail: "Attendance, leave and team scheduling.",
    skus: ["team_ops_5", "team_ops_15", "team_ops_30"], optionLabel: "Team size", how: "12 months", productSet: "office",
    includes: ["Attendance and leave for your team", "Shift schedules and handovers", "Approvals for refunds and discounts stay free"],
    free: "Roles, permissions and approvals stay free.", cta: { kind: "quote" }, ctaLabel: "See the quote",
  },
  {
    key: "multi_location", job: "team", icon: "pin", name: "Multi-location inventory",
    detail: "Move stock between branches and see it all in one place.",
    skus: ["advanced_inventory_12m"], how: "12 months", productSet: "advanced_inventory",
    includes: ["Transfers between branches", "Stock by location", "One catalogue for every branch"],
    free: "Track stock for one location, free.", cta: { kind: "quote" }, ctaLabel: "See the quote",
  },
  {
    key: "stock_watch", job: "numbers", icon: "box", name: "Stock Watch",
    detail: "A weekly summary of expiry dates, low stock and slow stock.",
    skus: ["stock_watch_30d"], how: "30 days", productSet: "stock_watch",
    includes: ["Expiry and low stock every week", "Slow movers flagged", "In your summaries under Reports"],
    free: "Your stock list and low stock view stay free.", cta: { kind: "quote" }, ctaLabel: "See the quote",
  },
  {
    key: "business_pulse", job: "numbers", icon: "chart", name: "Business Pulse",
    detail: "Your owner summary each week: sales, money and what is owed.",
    skus: ["business_pulse_30d"], how: "30 days", productSet: "business_pulse",
    includes: ["A one-page summary every week", "Sales, money in and money owed", "What changed since last week"],
    free: "Today on Home and your reports stay free any time you open them.", cta: { kind: "quote" }, ctaLabel: "See the quote",
  },
  {
    key: "intelligence", job: "numbers", icon: "chart", name: "Ascend Intelligence",
    detail: "Why your numbers move and what to do next: every released report, Stock Watch and Business Pulse.",
    skus: ["intelligence_30d"], how: "30 days", productSet: "intelligence",
    includes: ["Restock, slow stock, money tied up, sales, products and who owes you", "Your Business Decision Review", "Stock Watch and Business Pulse each week"],
    free: "Your reports, records and exports stay free.", cta: { kind: "quote" }, ctaLabel: "See the quote",
  },
  {
    // Single reports are bought from the report itself (Reports amendment):
    // here only as a way into Reports.
    key: "advanced_reports", job: "numbers", icon: "clipboard", name: "One report at a time",
    detail: "Answers to one business question each: what to restock, what is not selling, who owes you.",
    skus: ["report_single", "review_single"], optionLabel: "Choose", how: "Once",
    includes: ["Each report shows the records it used and what it leaves out", "Clear next steps you can take yourself", "Reports stay readable after you get them"],
    free: "Your reports, raw exports and safety alerts stay free.", cta: { kind: "page", href: "/reports" }, ctaLabel: "Open Reports",
  },
  {
    key: "protect", job: "numbers", icon: "shield", name: "Protect My Business",
    detail: "A weekly review of unusual refunds, reversed sales, stock changes and cash differences.",
    skus: ["protect_30d"], how: "30 days", productSet: "protect",
    includes: ["Refunds, reversed sales and stock written off, with who and when", "Cash short or over at the close of each shift", "What stands out, in plain sentences"],
    free: "Needs attention on Home, approvals and security alerts stay free.", cta: { kind: "quote" }, ctaLabel: "See the quote",
  },
  {
    key: "smart_pos", job: "equip", icon: "phone", name: "Smart POS",
    detail: "Card, MoMo and a printer in one device.",
    skus: ["smart_pos"], how: "Pay once, by quote",
    includes: ["Your catalogue and history move with you", "Set up and ready to sell", "Checked with you before it ships"],
    free: "Keep selling on Mobile POS, free.", cta: { kind: "ask" }, ctaLabel: "Ask about Smart POS",
  },
  {
    key: "counter_pos", job: "equip", icon: "monitor", name: "Counter POS",
    detail: "A full till with drawer and scanner for busy counters.",
    skus: ["counter_register"], how: "Pay once, by quote",
    includes: ["Several cashiers at one counter", "Drawer, scanner and printer", "Or run Counter on equipment you already own"],
    free: "Run Counter on your own computer and scanner.", cta: { kind: "ask" }, ctaLabel: "Ask about Counter POS",
  },
  {
    key: "receipt_printer", job: "equip", icon: "file", name: "Receipt printer, 58mm",
    detail: "Bluetooth printing for receipts from a phone till.",
    skus: ["printer_58mm"], how: "Pay once",
    includes: ["Pairs with Mobile POS", "Prints receipts at the counter", "Paper rolls available"],
    free: "Send receipts on WhatsApp, free.", cta: { kind: "ask", rule: "T06" }, ctaLabel: "Ask about printers",
  },
];

/** Coming soon, with Tell me when (service_interest, 0175). */
export const COMING: Array<{ key: string; name: string; detail: string }> = [
  { key: "crm_automation", name: "CRM automation", detail: "Win-back, birthday and follow-up messages." },
  { key: "enhanced_verification", name: "Enhanced verification", detail: "A stronger trust check on your business." },
  { key: "verified_reports", name: "Verified reports", detail: "Reports for lenders and partners." },
  { key: "sms_packs", name: "SMS packs", detail: "Messages for customers without WhatsApp." },
];

export const ALL_SKUS = SERVICES.flatMap((s) => s.skus);

/** Plain matching for the search box: name, description and what it includes. */
export function matchesSearch(s: Service, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  if (words.length === 0) return true;
  const hay = `${s.name} ${s.detail} ${s.includes.join(" ")} ${JOBS.find((j) => j.key === s.job)?.title ?? ""}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}
