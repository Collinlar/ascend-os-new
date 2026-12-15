import Link from "next/link";
import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, secondaryAction } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import NewBooking, { type NewBookingService } from "@/components/services/NewBooking";
import { MODULES, servicesTabs } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { servicesAccess } from "@/lib/services/access";
import { supabaseServer } from "@/lib/supabase";
import { toServiceRow } from "@/lib/services/catalogue";

export const dynamic = "force-dynamic";

// New booking (Services spec v1.0, 6.2): a booking that came by WhatsApp, a
// call, a walk-in or a referral, entered by the team. Same booking core and
// customer record as the booking page; the customer never has to open it.

const ACCRA_DAY = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });

export default async function NewBookingPage({ searchParams }: { searchParams: { day?: string; service?: string } }) {
  await checkPageAccess("/bookings/new");
  const access = await servicesAccess();
  if (!access) redirect("/onboarding");
  const { workspace } = access;
  if (!workspace.capabilities.has("services.bookings")) redirect("/grow");
  const tabs = servicesTabs(workspace.capabilities, "/bookings", { waiting: access.waiting, catalogue: access.catalogue });

  if (!access.manageAll && !access.ownOnly) {
    return (
      <ModulePage identity={MODULES.services} title="New booking" tabs={tabs}>
        <EmptyState title="Ask the owner or a manager to add this booking." detail="Your role does not add bookings yet." />
      </ModulePage>
    );
  }

  const db = supabaseServer();
  const [items, members, hours] = await Promise.all([
    db.from("catalogue_item").select("id, name, description, base_price, active, service_attributes").eq("business_id", workspace.businessId).eq("kind", "service").order("name"),
    db.from("business_membership").select("id, person:person_id(full_name)").eq("business_id", workspace.businessId).eq("status", "active"),
    db.from("staff_availability").select("membership_id").eq("business_id", workspace.businessId),
  ]);

  // Live and paused services can be booked by hand; drafts, archived ones
  // and classes (booked from the class) cannot.
  const services: NewBookingService[] = ((items.data ?? []) as Array<Parameters<typeof toServiceRow>[0]>)
    .map(toServiceRow)
    .filter((s) => (s.publication === "live" || s.publication === "paused") && s.bookingModel !== "class_session")
    .map((s) => ({
      id: s.id,
      name: s.name,
      price: s.price,
      priceMode: s.priceMode,
      durationMinutes: s.durationMinutes,
      quotation: s.bookingModel === "quote_first",
      home: s.home.enabled,
      paused: s.publication === "paused",
    }));

  // Who can be given a time: anyone with working hours. Someone who handles
  // only their own bookings books only for themselves.
  const working = new Set(((hours.data ?? []) as Array<{ membership_id: string }>).map((h) => h.membership_id));
  const providers = ((members.data ?? []) as unknown as Array<{ id: string; person: { full_name: string } | null }>)
    .filter((m) => working.has(m.id) && (!access.ownOnly || m.id === access.ownOnly))
    .map((m) => ({ id: m.id, name: m.person?.full_name ?? "A team member" }));

  const today = ACCRA_DAY();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.day ?? "") && (searchParams.day as string) >= today ? (searchParams.day as string) : today;

  return (
    <ModulePage identity={MODULES.services} title="New booking" tabs={tabs}>
      <div className="flex flex-col gap-4">
        <Link href="/bookings" className={`${secondaryAction} min-h-[44px] self-start`}>
          <Icon name="back" size={15} />
          Back to bookings
        </Link>
        {services.length === 0 ? (
          <EmptyState
            title="There is nothing to book yet."
            detail="Add a service first. Classes are booked from the class itself."
            action={
              access.catalogue ? (
                <Link href="/services/catalogue?new=1" className={secondaryAction}>
                  Add a service
                </Link>
              ) : undefined
            }
          />
        ) : (
          <NewBooking
            businessId={workspace.businessId}
            locationId={workspace.placeFilter ?? workspace.locationId}
            services={services}
            providers={providers}
            initialDay={day}
            initialServiceId={services.some((s) => s.id === searchParams.service) ? (searchParams.service as string) : null}
            seeMoney={access.seeMoney}
            canSearchCustomers={access.manageAll}
            ownOnly={access.ownOnly}
          />
        )}
      </div>
    </ModulePage>
  );
}
