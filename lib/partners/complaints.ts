// Complaints about a field partner (round 7, F5). The seven kinds in the
// GTM strategy, section 13. Three are serious: from someone signed in to a
// business they pause the partner at once (0168).

export const COMPLAINT_KINDS = [
  { key: "personal_payment", label: "Asked me to pay them personally", serious: true },
  { key: "unauthorized_access", label: "Got into my business without my approval", serious: true },
  { key: "fraud", label: "Cheated me or lied about who they are", serious: true },
  { key: "misleading_pricing", label: "Told me a wrong price", serious: false },
  { key: "false_promises", label: "Promised something Ascend does not do", serious: false },
  { key: "poor_setup", label: "Did a poor setup", serious: false },
  { key: "rude_conduct", label: "Was rude", serious: false },
] as const;

export type ComplaintKind = (typeof COMPLAINT_KINDS)[number]["key"];

export const complaintLabel = (k: string) => COMPLAINT_KINDS.find((c) => c.key === k)?.label ?? k;

/** The anonymous key cookie for people reporting without signing in. */
export const PARTNER_REPORTER_COOKIE = "ascend_prk";
