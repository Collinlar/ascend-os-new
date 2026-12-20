// Bringing customers in from a spreadsheet (20 December 2026). Free, with
// no cap (Collins): the records are worth more in Ascend than the import is
// worth charging for. Shared by the browser (reading the file, matching
// columns) and the server (checking every row again before saving).
//
// What an import never does: mark anyone as agreeing to marketing. A list
// from another system says nothing reliable about consent, so every
// imported customer starts with none (Data Protection Act 2012, and
// WhatsApp's own rules); they agree through Ascend later or not at all.

import { normalizePhone } from "@/lib/auth/phone";

export const CUSTOMER_FIELDS = ["name", "first", "last", "phone", "email"] as const;
export type CustomerField = (typeof CUSTOMER_FIELDS)[number];

export const CUSTOMER_FIELD_LABEL: Record<CustomerField, string> = {
  name: "Full name",
  first: "First name",
  last: "Last name",
  phone: "Phone or WhatsApp",
  email: "Email",
};

export const MAX_CUSTOMER_ROWS = 10000;
export const MAX_CUSTOMER_BYTES = 4_000_000;
/** Rows saved per request, so a long list shows progress and survives a dropped connection. */
export const SAVE_BATCH = 200;

const PATTERNS: Record<CustomerField, RegExp> = {
  name: /^(name|full name|customer|customer name|client|client name|contact|contact name|display name)$/i,
  first: /^(first name|firstname|given name|first)$/i,
  last: /^(last name|lastname|surname|family name|last)$/i,
  phone: /^(phone|phone number|mobile|mobile number|cell|telephone|tel|whatsapp|whatsapp number|contact number|momo number|number)$/i,
  email: /^(email|e-mail|email address|mail)$/i,
};

export function guessCustomerColumns(headers: string[]): Partial<Record<CustomerField, number>> {
  const out: Partial<Record<CustomerField, number>> = {};
  headers.forEach((h, i) => {
    const t = (h ?? "").trim();
    for (const f of CUSTOMER_FIELDS) {
      if (out[f] === undefined && PATTERNS[f].test(t)) {
        out[f] = i;
        break;
      }
    }
  });
  return out;
}

export interface CustomerRow {
  line: number;
  name: string;
  phone: string;
  email: string;
}

export function mapCustomerRows(rows: string[][], columns: Partial<Record<CustomerField, number>>): CustomerRow[] {
  const cell = (r: string[], f: CustomerField) => (columns[f] === undefined ? "" : String(r[columns[f]!] ?? "").trim());
  return rows
    .map((r, k) => {
      const full = cell(r, "name");
      const joined = [cell(r, "first"), cell(r, "last")].filter(Boolean).join(" ");
      return { line: k + 2, name: (full || joined).replace(/\s+/g, " "), phone: cell(r, "phone"), email: cell(r, "email") };
    })
    .filter((r) => r.name || r.phone || r.email);
}

export type CustomerVerdict = "new" | "here" | "problem" | "repeat";

export interface CheckedCustomer {
  line: number;
  name: string;
  phone: string | null;
  email: string | null;
  verdict: CustomerVerdict;
  why: string | null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Every row against itself, the rest of the file and the customers already here. */
export function checkCustomers(rows: CustomerRow[], existing: { phones: Set<string>; emails: Set<string> }): CheckedCustomer[] {
  const seenPhone = new Set<string>();
  const seenEmail = new Set<string>();
  return rows.map((r) => {
    let phone: string | null = null;
    const problems: string[] = [];
    if (r.phone) {
      // Excel drops the leading zero of 024..., which leaves nine digits;
      // normalizePhone reads those as Ghanaian.
      const p = normalizePhone(r.phone.replace(/^'/, ""));
      if (p.ok && p.e164) phone = p.e164;
      else problems.push(`The number "${r.phone}" is not a phone number we can read`);
    }
    const email = r.email ? r.email.toLowerCase() : null;
    if (email && !EMAIL.test(email)) problems.push(`The email "${r.email}" looks incomplete`);
    if (!r.name && !phone && !email) problems.push("No name, number or email");
    if (r.name.length > 120) problems.push("The name is longer than 120 characters");
    const base = { line: r.line, name: r.name, phone, email: email && EMAIL.test(email) ? email : null };
    if (problems.length) return { ...base, verdict: "problem" as const, why: problems.join(". ") };
    if ((phone && seenPhone.has(phone)) || (!phone && email && seenEmail.has(email))) {
      return { ...base, verdict: "repeat" as const, why: phone ? `${phone} is earlier in this file` : `${email} is earlier in this file` };
    }
    if (phone) seenPhone.add(phone);
    if (email) seenEmail.add(email);
    if ((phone && existing.phones.has(phone)) || (!phone && email && existing.emails.has(email))) {
      return { ...base, verdict: "here" as const, why: "Already one of your customers. Empty details are filled in, nothing is overwritten" };
    }
    return { ...base, verdict: "new" as const, why: null };
  });
}
