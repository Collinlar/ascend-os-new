import "server-only";

// Till sales by how they were served (0230): In shop, Delivery, Phone or
// WhatsApp order, as the cashier chose on the charge screen. Sales from
// before the till kept it, and from a till still on the old version, are
// "Not recorded". Completed till sales only, before refunds.

import { supabaseServer } from "@/lib/supabase";
import { SALE_TYPE_LABEL, type SaleType } from "@/lib/pos/sale";
import type { Period } from "@/lib/reports/basic";

export interface SaleTypeRow {
  key: SaleType | "not_recorded";
  label: string;
  sales: number;
  amount: number;
}

export async function loadSaleTypes(businessId: string, period: Period, placeId: string | null): Promise<SaleTypeRow[] | null> {
  const { data, error } = await supabaseServer().rpc("sale_type_figures", {
    p: { business_id: businessId, from: period.from, to: period.to, location_id: placeId },
  });
  // Before 0230 has run there is nothing to show; the section stays away.
  if (error || !Array.isArray(data)) return null;
  return (data as Array<{ sale_type: string; sales: number; amount: number }>).map((r) => ({
    key: r.sale_type as SaleTypeRow["key"],
    label: r.sale_type === "not_recorded" ? "Not recorded" : SALE_TYPE_LABEL[r.sale_type as SaleType] ?? r.sale_type,
    sales: Number(r.sales),
    amount: Number(r.amount),
  }));
}
