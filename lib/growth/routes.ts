import { supabaseServer } from "@/lib/supabase";
import { loadWinBack } from "@/lib/workflows/winback";

// The two ways to grow on the Growth overview (Growth spec v1.0, 5.1;
// Commercial Simplification PRD 4.1, E4): "How would you like to grow?",
// over the two campaign kinds Ascend can deliver today. They are shortcuts,
// not packages. New customers: a Discover campaign for something already
// listed. Existing customers: Customer Return, to regulars who agreed to
// hear from you. A route is eligible only when Ascend can deliver it; when
// it is not, the free step that would make it possible is shown instead,
// never a sale. Customer Return not yet on sale is left out altogether.

export type RouteKey = "new" | "existing";

/** Why a route is not available, carried to the other route's page when
 *  Growth goes straight there. Keys only, never anything about a person. */
export type Why = "no_shop" | "nothing_listed" | "cannot_send" | "no_consent" | "pilot";

export const WHY: Record<Why, string> = {
  pilot: "New paid placements are on hold while we check audience reach. Eligible listings can still appear for free.",
  no_shop: "Your Shop is not switched on yet, so there is nothing new customers can find.",
  nothing_listed: "Nothing of yours is showing on Discover yet, so a campaign for new customers has nothing to show.",
  cannot_send: "Your role cannot start campaigns for new customers. The owner can.",
  no_consent: "Nobody on your customer list has agreed to hear from you yet, so there is nobody to bring back.",
};

export interface GrowthRoute {
  key: RouteKey;
  eligible: boolean;
  title: string;
  line: string;
  action: { label: string; href: string };
  why?: Why;
  /** The free step that would make it possible. */
  prerequisite?: { label: string; href: string };
}

export async function growthRoutes(businessId: string, capabilities: Set<string>, permissions: Set<string>): Promise<GrowthRoute[]> {
  const db = supabaseServer();
  const hasDiscover = capabilities.has("discover.listing");
  const [listed, wb] = await Promise.all([
    hasDiscover
      ? db.from("discover_listing").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("status", "eligible")
      : Promise.resolve({ count: 0 }),
    loadWinBack(businessId).catch(() => null),
  ]);
  const routes: GrowthRoute[] = [];

  const items = listed.count ?? 0;
  const fresh: GrowthRoute = {
    key: "new",
    eligible: false,
    title: "Reach new customers",
    line: "Get your products, services or business in front of people looking on Ascend Discover. You set the budget and approve the spend.",
    action: { label: "Find new customers", href: "/growth/campaigns/new" },
  };
  if (process.env.DISCOVER_PAID_ENABLED !== "true") Object.assign(fresh, { why: "pilot" });
  else if (!hasDiscover) Object.assign(fresh, { why: "no_shop", prerequisite: { label: "Add your Shop", href: "/grow" } });
  else if (!permissions.has("campaigns.send")) Object.assign(fresh, { why: "cannot_send" });
  else if (items === 0) Object.assign(fresh, { why: "nothing_listed", prerequisite: { label: "Open my Shop", href: "/shop" } });
  else fresh.eligible = true;
  routes.push(fresh);

  // Customer Return: only when it is released (on sale) or one is running.
  const running = wb?.workflow && wb.workflow.status !== "stopped" ? wb.workflow : null;
  if (wb?.ready && (wb.entry || running)) {
    const reachable = Math.max(wb.audience[30].reachable, wb.audience[60].reachable, wb.audience[90].reachable);
    const back: GrowthRoute = {
      key: "existing",
      eligible: false,
      title: "Bring customers back",
      line: "Reconnect with regulars who have not bought for a while and agreed to hear from you. Nothing is sent until you approve it.",
      action: { label: "Choose who to bring back", href: "/billing/customer-return" },
    };
    if (running) Object.assign(back, { eligible: true, line: running.status === "draft" ? "Your Customer Return is paid and waits for your approval." : "Your Customer Return is running.", action: { label: running.status === "draft" ? "Review and approve it" : "Open Customer Return", href: "/billing/customer-return" } });
    else if (reachable === 0) Object.assign(back, { why: "no_consent", prerequisite: { label: "Open Customers", href: "/customers" } });
    else Object.assign(back, { eligible: true, line: `${reachable.toLocaleString("en-GB")} regular${reachable === 1 ? "" : "s"} who agreed to hear from you ${reachable === 1 ? "has" : "have"} not bought for a while. Nothing is sent until you approve it.` });
    routes.push(back);
  }
  return routes;
}

/** The note a campaign page shows when Growth sent the merchant straight
 *  there because the other route is not available. */
export function growthNote(from: string | undefined, why: string | undefined): string | null {
  if (from !== "growth" || !why || !(why in WHY)) return null;
  return `${WHY[why as Why]} This is the campaign you can run today.`;
}
