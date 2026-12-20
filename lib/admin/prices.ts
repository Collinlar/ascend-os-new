// The price book and free allowances, for the Control Center's Prices page
// (0223). Read with the service role; changed only through
// set_price_book_entry and set_free_allowance, which check the admin again.

import { supabaseServer } from "@/lib/supabase";

export interface PriceRow {
  id: string;
  sku: string;
  name: string;
  blurb: string | null;
  amount: number;
  active: boolean;
  offerMode: string;
  kind: string;
  section: string | null;
  durationDays: number | null;
  units: number | null;
  unitKind: string | null;
  visibility: string | null;
}

export interface PriceChange {
  id: string;
  sku: string;
  by: string;
  reason: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  at: string;
}

export interface Allowance {
  key: "free_smart_setup" | "free_barcode_codes";
  label: string;
  value: number | null;
  changedBy: string | null;
  changedAt: string | null;
  reason: string | null;
}

const PACK_KINDS = ["smart_setup", "whatsapp_sends", "sms_sends", "report_run", "review_run", "bulk_setup", "win_back_sends", "barcode_codes"];

export async function loadPrices(): Promise<{ ready: boolean; rows: PriceRow[]; history: PriceChange[]; allowances: Allowance[] }> {
  const db = supabaseServer();
  const [entries, changes, settings] = await Promise.all([
    db
      .from("price_book_entry")
      .select("id, sku, name, blurb, amount, active, offer_mode, kind, section, duration_days, capacity, visibility_mode, sort")
      .eq("country_code", "GH")
      .order("sort", { ascending: true, nullsFirst: false })
      .order("sku"),
    db.from("price_book_change").select("id, sku, reason, before, after, at, person:changed_by(full_name)").order("at", { ascending: false }).limit(40),
    db.from("platform_setting").select("key, value, reason, changed_by, changed_at").in("key", ["free_smart_setup", "free_barcode_codes"]),
  ]);
  const rows: PriceRow[] = (entries.data ?? []).map((e) => {
    const cap = (e.capacity ?? null) as Record<string, number> | null;
    const unitKind = cap ? Object.keys(cap).find((k) => PACK_KINDS.includes(k)) ?? null : null;
    return {
      id: e.id as string,
      sku: e.sku as string,
      name: e.name as string,
      blurb: (e.blurb as string | null) ?? null,
      amount: Number(e.amount),
      active: Boolean(e.active),
      offerMode: (e.offer_mode as string) ?? "buy",
      kind: e.kind as string,
      section: (e.section as string | null) ?? null,
      durationDays: (e.duration_days as number | null) ?? null,
      units: unitKind && cap ? Number(cap[unitKind]) : null,
      unitKind,
      visibility: (e.visibility_mode as string | null) ?? null,
    };
  });
  const history: PriceChange[] = (changes.data ?? []).map((c) => ({
    id: c.id as string,
    sku: c.sku as string,
    by: (c.person as unknown as { full_name: string } | null)?.full_name ?? "An admin",
    reason: c.reason as string,
    before: c.before as Record<string, unknown>,
    after: c.after as Record<string, unknown>,
    at: c.at as string,
  }));
  const s = new Map((settings.data ?? []).map((x) => [x.key as string, x]));
  const allowance = (key: Allowance["key"], label: string): Allowance => {
    const x = s.get(key);
    return {
      key,
      label,
      value: x && typeof x.value === "number" ? (x.value as number) : null,
      changedBy: (x?.changed_by as string) ?? null,
      changedAt: (x?.changed_at as string) ?? null,
      reason: (x?.reason as string) ?? null,
    };
  };
  return {
    ready: !changes.error,
    rows,
    history,
    allowances: [allowance("free_smart_setup", "Free photo products, once per business"), allowance("free_barcode_codes", "Free generated barcodes, once per business")],
  };
}
