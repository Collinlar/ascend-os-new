// The Sustainability Score's parts in words, shared by the owner's Readiness
// page and Control Center, so both say the same thing.

export const DIMENSION_COPY: Record<string, { name: string; grows: string }> = {
  identity_stability: {
    name: "Business identity and stability",
    grows: "Grows as your business details and location history stay consistent.",
  },
  financial_activity: {
    name: "Financial activity and integrity",
    grows: "Grows with recorded sales, verified payments and collected invoices.",
  },
  operational_structure: {
    name: "Operational structure",
    grows: "Grows with staff attendance, shifts and consistent daily operations.",
  },
  customer_market: {
    name: "Customer and market activity",
    grows: "Grows with fulfilled orders, completed services and repeat customers.",
  },
  documentation_compliance: {
    name: "Documentation and compliance",
    grows: "Grows as you issue proper quotes, invoices and receipts.",
  },
  governance_control: {
    name: "Governance and control",
    grows: "Grows with reconciled shifts, approvals and separated duties.",
  },
  digital_presence: {
    name: "Digital presence",
    grows: "Grows as customers find and transact with you online.",
  },
  evidence_quality: {
    name: "Evidence quality and freshness",
    grows: "Grows as more of your records come from verified sources.",
  },
};

export const STATUS_COPY: Record<string, { label: string; tone: string }> = {
  strong: { label: "Well shown", tone: "text-teal-dark" },
  building: { label: "Building up", tone: "text-ink" },
  not_shown_yet: { label: "Not shown yet", tone: "text-ink-muted" },
  concerning: { label: "Needs a look", tone: "text-gold-dark" },
};
