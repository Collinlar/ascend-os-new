import "server-only";

import { supabaseServer } from "@/lib/supabase";

// The booking terms in force (0212), or the change window alone before
// 0212 runs. `ready` says whether the deposit rules and note exist yet.

export interface BookingTermsView {
  ready: boolean;
  version: number;
  changeWindowHours: number;
  lateCancel: "return" | "keep" | "decide";
  noShow: "return" | "keep" | "decide";
  note: string;
}

type Rule = BookingTermsView["lateCancel"];
const rule = (v: unknown): Rule => (v === "return" || v === "keep" ? v : "decide");

export async function loadBookingTerms(businessId: string): Promise<BookingTermsView> {
  const db = supabaseServer();
  const full = await db.rpc("booking_terms", { p_business: businessId });
  if (!full.error && full.data) {
    const t = full.data as Record<string, unknown>;
    return {
      ready: true,
      version: Number(t.version ?? 0),
      changeWindowHours: Number(t.change_window_hours ?? 24),
      lateCancel: rule(t.late_cancel_deposit),
      noShow: rule(t.no_show_deposit),
      note: (t.terms_note as string | null) ?? "",
    };
  }
  const w = await db.rpc("booking_change_window", { p_business: businessId });
  return { ready: false, version: 0, changeWindowHours: w.error ? 24 : Number(w.data), lateCancel: "decide", noShow: "decide", note: "" };
}

/** The terms in the words a customer reads. */
export function termsLines(t: { changeWindowHours: number; lateCancel: Rule; noShow: Rule; note?: string | null }, hasDeposit: boolean): string[] {
  const when =
    t.changeWindowHours === 0
      ? "up to the start time"
      : t.changeWindowHours % 24 === 0
        ? `up to ${t.changeWindowHours / 24} day${t.changeWindowHours === 24 ? "" : "s"} before`
        : `up to ${t.changeWindowHours} hours before`;
  const lines = [`You can move or cancel from your booking link ${when}. Anything you paid comes back in full.`];
  if (hasDeposit) {
    if (t.lateCancel === "keep") lines.push("Cancel later than that and the business keeps your deposit.");
    if (t.lateCancel === "return") lines.push("Cancel later than that and your deposit still comes back.");
    if (t.noShow === "keep") lines.push("If you do not come, the business keeps your deposit.");
    if (t.noShow === "return") lines.push("If you do not come, your deposit comes back.");
  }
  if (t.note?.trim()) lines.push(t.note.trim());
  return lines;
}
