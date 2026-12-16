import "server-only";

import { supabaseServer } from "@/lib/supabase";

export interface HomeDay {
  day: string;
  sales: number;
  count: number;
}

export interface HomeRecentSale {
  at: string;
  channel: string;
  items: string | null;
  total: number;
  status: string;
  method: string | null;
  verified: boolean;
}


// Only use the trend and recent sales. Inventory's stock_page has the
// disjoint availability buckets that commerce_home_figures lacks.
export async function loadHomeFigures(businessId: string, day: string, placeId: string | null, days: number) {
  const { data, error } = await supabaseServer().rpc("commerce_home_figures", {
    p_business: businessId, p_day: day, p_days: days,
    ...(placeId ? { p_location: placeId } : {}),
  });
  if (error || !data || data.days?.length !== days) return null;
  return {
    days: data.days.map((d: HomeDay) => ({ ...d, sales: Number(d.sales) })) as HomeDay[],
    recent: data.recent.map((r: HomeRecentSale) => ({ ...r, total: Number(r.total) })) as HomeRecentSale[],
  };
}

/** How a payment method reads on Home. */
export const METHOD_LABEL: Record<string, string> = {
  cash: "Cash",
  mobile_money: "MoMo",
  card: "Card",
  bank_transfer: "Bank transfer",
  payment_link: "Pay link",
  credit: "On credit",
  balance: "Ascend Balance",
};

export const CHANNEL_LABEL: Record<string, string> = {
  pos: "Till",
  shop: "Shop",
  services: "Booking",
  documents: "Invoice",
  manual: "Recorded",
};
