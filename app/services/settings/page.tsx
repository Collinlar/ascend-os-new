import Link from "next/link";
import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { secondaryAction } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import ChangeWindow from "@/components/services/ChangeWindow";
import ShareBookingPage from "@/components/services/ShareBookingPage";
import { MODULES, servicesTabs } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { servicesAccess } from "@/lib/services/access";
import { supabaseServer } from "@/lib/supabase";
import { originFromRequest } from "@/lib/origin";
import { shopQrSvg } from "@/lib/shop/qr";

export const dynamic = "force-dynamic";

// Services settings (Services spec v1.0, 3.1): an action from the Overview,
// not a fifth tab. The public page, the booking policy customers agree to,
// and the reminder. Payments live in Money; the page's look is the Shop's.

export default async function ServicesSettings() {
  await checkPageAccess("/services/settings");
  const access = await servicesAccess();
  if (!access) redirect("/onboarding");
  const { workspace } = access;
  if (!workspace.capabilities.has("services.bookings")) redirect("/grow");

  const db = supabaseServer();
  const [slugRow, hours] = await Promise.all([
    db.from("business").select("shop_slug").eq("id", workspace.businessId).maybeSingle(),
    db.rpc("booking_change_window", { p_business: workspace.businessId }).then(
      (r) => (r.error ? null : Number(r.data)),
      () => null
    ),
  ]);
  const slug = (slugRow.data?.shop_slug as string | null) ?? null;
  const url = slug ? `${originFromRequest()}/b/${slug}` : null;
  const qr = url ? await shopQrSvg(url).catch(() => null) : null;

  return (
    <ModulePage identity={MODULES.services} title="Services settings" tabs={servicesTabs(workspace.capabilities, null, { waiting: access.waiting, catalogue: access.catalogue })}>
      <div className="flex max-w-[760px] flex-col gap-4">
        <Link href="/services" className={`${secondaryAction} min-h-[44px] self-start`}>
          <Icon name="back" size={15} />
          Back to Overview
        </Link>

        <section className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-5 py-5">
          <h2 className="font-heading text-base font-bold text-ink-heading">Public booking page</h2>
          {url ? (
            <>
              <p className="num break-all rounded-[12px] bg-light-grey px-3 py-2 text-[13px] text-ink">{url}</p>
              <ShareBookingPage url={url} businessName={workspace.businessName} qrSvg={qr} />
              <p className="text-[12.5px] leading-relaxed text-neutral-600">
                Your booking page shares its address with your Shop, so one link carries your business. Each service also has its own link in Your services.
              </p>
            </>
          ) : (
            <p className="text-[13.5px] text-neutral-700">Your booking address is being prepared. Check back in a moment.</p>
          )}
        </section>

        <ChangeWindow businessId={workspace.businessId} hours={hours} />

        <section className="flex flex-col gap-2.5 rounded-[20px] border border-line-brand bg-white px-5 py-4">
          <h2 className="font-heading text-base font-bold text-ink-heading">Booking reminders</h2>
          <p className="text-[13.5px] leading-relaxed text-neutral-700">
            Booking reminders send one message before each confirmed booking, free once you approve them. A cancelled or moved booking gets no reminder for the old time.
          </p>
          <Link href="/automation" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-800 hover:underline">
            Manage in Automation
          </Link>
        </section>

        <section className="flex flex-col gap-2.5 rounded-[20px] border border-line-brand bg-white px-5 py-4">
          <h2 className="font-heading text-base font-bold text-ink-heading">Deposits and payments</h2>
          <p className="text-[13.5px] leading-relaxed text-neutral-700">
            Set a deposit on each service in Your services. Money you take in cash, MoMo or by bank is recorded on the booking. Customers paying online needs Payments, in Money.
          </p>
          <span className="flex flex-wrap gap-x-4">
            {access.catalogue && (
              <Link href="/services/catalogue" className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-800 hover:underline">
                Your services
              </Link>
            )}
            <Link href="/money" className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-800 hover:underline">
              Open Money
            </Link>
          </span>
        </section>
      </div>
    </ModulePage>
  );
}
