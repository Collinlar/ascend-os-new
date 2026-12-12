import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import ShopSettingsForm from "@/components/shop/ShopSettingsForm";
import { MODULES, shopTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { supabaseServer } from "@/lib/supabase";
import { waitingCount } from "@/lib/shop/queue";
import { shopUrlFor } from "@/lib/shop/public-url";
import { SETTINGS_COLUMNS, loadDeliveryPlace, settingsFromRow } from "@/lib/shop/settings";
import { shopPublicOrigin } from "@/lib/shop/public-url";
import { loadAppearance } from "@/lib/shop/appearance";
import { AddressEditor, PauseControl, UnansweredRule } from "@/components/shop/ShopControls";

export const dynamic = "force-dynamic";

// Shop settings (Shop spec v1.0, 11): Shop details, Orders and payments,
// Pickup and delivery, Policies. The promotion moved to Storefront.

export default async function ShopSettingsPage() {
  await checkPageAccess("/shop");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.shop}>
        <EmptyState title="Sign in to set up your shop." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const db = supabaseServer();
  const [settings, places, biz, deliveryPlaceId, waiting] = await Promise.all([
    db.from("shop_settings").select(SETTINGS_COLUMNS).eq("business_id", workspace.businessId).maybeSingle(),
    db.from("location").select("id, name, city").eq("business_id", workspace.businessId).eq("active", true).order("created_at"),
    db.from("business").select("shop_slug").eq("id", workspace.businessId).maybeSingle(),
    loadDeliveryPlace(db, workspace.businessId).catch(() => null),
    waitingCount(workspace.businessId).catch(() => 0),
  ]);
  const appearance = await loadAppearance(db, workspace.businessId);
  const slug = (biz.data?.shop_slug as string | null) ?? null;
  const runsIt = workspace.roleName === "Owner" || workspace.roleName === "Manager";

  return (
    <ModulePage identity={MODULES.shop} tabs={shopTabs(workspace.capabilities, "/shop/settings", waiting)}>
      <ShopSettingsForm
        businessId={workspace.businessId}
        // Before 0143 the table is not there yet; the form says so.
        ready={!settings.error}
        initial={{ ...settingsFromRow((settings.data ?? null) as Record<string, unknown> | null), deliveryPlaceId }}
        places={(places.data ?? []).map((p) => p.name as string)}
        placeOptions={(places.data ?? []).map((p) => ({ id: p.id as string, name: p.name as string }))}
        shopUrl={shopUrlFor(slug)}
        addressSlot={appearance.available ? <AddressEditor businessId={workspace.businessId} slug={slug} origin={shopPublicOrigin()} canChange={runsIt} /> : undefined}
        ordersSlot={
          appearance.available ? (
            <div className="flex flex-col gap-2.5 pt-1">
              <PauseControl businessId={workspace.businessId} paused={appearance.paused} note={appearance.pausedNote} />
              <UnansweredRule businessId={workspace.businessId} days={appearance.unansweredDays} from={appearance.unansweredFrom} />
            </div>
          ) : undefined
        }
      />
    </ModulePage>
  );
}
