// Terms that name a fixed number of days (Documents spec v1.0, 6.2 and
// D13). "Payment due in 3 days" in a business's default terms disagrees
// with an invoice due in five weeks, and with a purchase order whose date is
// a delivery date. Shared by the editor, Settings and the server check, so
// all three find the same clash.

/**
 * The business's default terms are written for customers: they are printed
 * on quotations, proformas, invoices, receipts and credit notes. A purchase
 * order goes to a supplier and a delivery note travels with goods, so the
 * customer's payment terms are not printed on them (the screenshot's
 * PO-2026-0001 carried "payment due in 3 days" that way).
 */
export function defaultTermsApply(type: string): boolean {
  return type !== "purchase_order" && type !== "delivery_note";
}

const PAY_WORDS = /\b(pay|payment|paid|due|settle|balance)\b/i;

/** The number of days the terms name, or null when they name none. */
export function termsNameDays(text: string): number | null {
  const m = text.match(/\b(?:in|within)\s+(\d{1,3})\s+days?\b/i) ?? text.match(/\b(\d{1,3})\s+days?\b/i);
  return m ? Number(m[1]) : null;
}

/** The day count in payment wording, or null when there is none. */
export function paymentDaysInTerms(text: string): number | null {
  return PAY_WORDS.test(text) ? termsNameDays(text) : null;
}

/** Days from one ISO day to another. */
export function daysBetween(fromISO: string, toISO: string): number {
  return Math.round((new Date(`${toISO}T00:00:00Z`).getTime() - new Date(`${fromISO}T00:00:00Z`).getTime()) / 864e5);
}

export interface TermsClash {
  days: number;
  /** What the date on the document is: "due" for an invoice, "delivery" for a purchase order. */
  dateIs: "due" | "delivery";
  dateDays: number;
}

/**
 * A clash between payment wording in the terms and the document's own date.
 * An invoice clashes when the terms name a different number of days than
 * its due date is away. A purchase order's date is a delivery date, so any
 * payment wording with a day count is a clash to look at.
 */
export function termsClash(type: string, terms: string, todayISO: string, dateISO: string | null): TermsClash | null {
  if (!terms.trim() || !PAY_WORDS.test(terms)) return null;
  const days = termsNameDays(terms);
  if (days === null || !dateISO) return null;
  const dateDays = daysBetween(todayISO, dateISO);
  if (type === "invoice") return days === dateDays ? null : { days, dateIs: "due", dateDays };
  if (type === "purchase_order") return { days, dateIs: "delivery", dateDays };
  return null;
}
