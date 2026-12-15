import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { MODULES } from "@/lib/nav/modules";
import { EmptyState } from "@/components/shell/Page";
import TillServices from "@/components/pos/TillServices";
import { checkPageAccess } from "@/lib/authority/page";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { resolveAuthority } from "@/lib/authority/context";
import { loadTillServices } from "@/lib/devices/checkout";

export const dynamic = "force-dynamic";

// Checkout settings (Devices spec v1.0, 13), reached from Devices and from
// Business settings. One policy for the whole business: every till follows
// it, so nobody sets the same thing device by device. Only settings that
// exist today are shown; payment, receipt and cashier rules join here as
// they are built, not as empty promises.

async function load() {
  const personId = await currentPersonId();
  if (!personId) return null;
  const membership = await activeMembership<{ business_id: string }>(personId);
  if (!membership) return null;
  const authority = await resolveAuthority(personId, membership.business_id).catch(() => null);
  const state = await loadTillServices(membership.business_id, !!authority?.permissions.has("catalogue.manage"));
  return { businessId: membership.business_id, state };
}

export default async function CheckoutSettings() {
  await checkPageAccess("/settings/checkout");
  const data = await load().catch(() => null);

  return (
    <ModulePage
      identity={{ ...MODULES.settings, tagline: "What your tills offer. Every till follows it, and picks up a change when it next syncs." }}
      title="Checkout settings"
    >
      {data === null ? (
        <EmptyState title="Sign in to see your checkout settings." detail="We send a code to the WhatsApp number your business is set up with." />
      ) : data.state === null ? (
        <EmptyState title="We could not load your checkout settings just now." detail="Refresh the page in a moment." />
      ) : (
        <div className="rounded-[18px] border border-line-brand bg-white px-5 py-5 sm:px-6">
          <TillServices businessId={data.businessId} {...data.state} />
        </div>
      )}
      <p className="mt-5 text-[13px] text-neutral-600">
        Looking for your tills themselves?{" "}
        <Link href="/devices" className="font-bold text-teal-dark underline">
          Open Devices
        </Link>
      </p>
    </ModulePage>
  );
}
