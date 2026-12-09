import "server-only";

// The free Customers tab (Reports amendment): who bought in a period, how
// many were new or came back, who has gone quiet, and how many sales had a
// customer attached at all. Read through customer_report_figures (0181).
// Null before 0181 runs, or when the records cannot be read just now.

import { supabaseServer } from "@/lib/supabase";
import type { Period } from "@/lib/reports/basic";

export interface CustomerReport {
  sales: number;
  salesWithCustomer: number;
  buying: number;
  fresh: number;
  returning: number;
  inactive90: number;
  onRecord: number;
  top: Array<{ name: string; amount: number; count: number }>;
}

const num = (v: unknown) => Number(v ?? 0) || 0;

export async function loadCustomerReport(businessId: string, period: Period, placeId: string | null): Promise<CustomerReport | null> {
  const { data, error } = await supabaseServer().rpc("customer_report_figures", {
    p: { business_id: businessId, from: period.from, to: period.to, location_id: placeId },
  });
  if (error || !data) return null;
  const r = data as Record<string, unknown>;
  return {
    sales: num(r.sales),
    salesWithCustomer: num(r.sales_with_customer),
    buying: num(r.buying),
    fresh: num(r.new),
    returning: num(r.returning),
    inactive90: num(r.inactive_90),
    onRecord: num(r.on_record),
    top: (Array.isArray(r.top) ? (r.top as Array<Record<string, unknown>>) : []).map((t) => ({ name: String(t.name), amount: num(t.amount), count: num(t.count) })),
  };
}
