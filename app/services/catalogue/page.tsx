import { ModulePage } from "@/components/shell/Module";
import { MODULES, servicesTabs } from "@/lib/nav/modules";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase";
import { originFromRequest } from "@/lib/origin";

import ServiceManager from "@/components/services/ServiceManager";
import ClassSchedule, { type ClassRow } from "@/components/services/ClassSchedule";
import { toServiceRow, type ServiceRow } from "@/lib/services/catalogue";
import { checkPageAccess } from "@/lib/authority/page";
import { servicesAccess } from "@/lib/services/access";

export const dynamic = "force-dynamic";

// Services, the catalogue (Services spec v1.0, 5.4): what customers can book
// or ask for. A searchable list with each service's price, how it is booked,
// how long it takes and whether it is live, and the three-choice creation.
// It lived at /services until the Overview took that address; the setup
// path and the Overview link here.

async function load(businessId: string): Promise<{ slug: string | null; services: ServiceRow[]; team: Array<{ membershipId: string; name: string }>; hoursSet: boolean }> {
  const db = supabaseServer();
  const [slugRow, items, members, hours] = await Promise.all([
    db.from("business").select("shop_slug").eq("id", businessId).maybeSingle(),
    db
      .from("catalogue_item")
      .select("id, name, description, base_price, active, service_attributes")
      .eq("business_id", businessId)
      .eq("kind", "service")
      .order("name"),
    db.from("business_membership").select("id, person:person_id(full_name)").eq("business_id", businessId).eq("status", "active"),
    // Customers pick a time only from someone's working hours.
    db.from("staff_availability").select("membership_id", { count: "exact", head: true }).eq("business_id", businessId),
  ]);
  return {
    hoursSet: hours.error ? true : (hours.count ?? 0) > 0,
    team: ((members.data ?? []) as unknown as Array<{ id: string; person: { full_name: string } | null }>)
      .map((m) => ({ membershipId: m.id, name: m.person?.full_name ?? "Team member" }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    slug: (slugRow.data?.shop_slug as string | null) ?? null,
    services: ((items.data ?? []) as Array<Parameters<typeof toServiceRow>[0]>).map(toServiceRow),
  };
}

export default async function ServiceCatalogue({ searchParams }: { searchParams: { show?: string; new?: string; q?: string } }) {
  await checkPageAccess("/services/catalogue");
  const access = await servicesAccess();
  if (!access) redirect("/onboarding");
  const { workspace } = access;
  if (!workspace.capabilities.has("services.bookings")) redirect("/grow");

  const state = await load(workspace.businessId).catch(() => ({ slug: null, services: [] as ServiceRow[], team: [], hoursSet: true }));
  const url = state.slug ? `${originFromRequest()}/b/${state.slug}` : null;
  const show = ["live", "draft", "paused", "archived"].includes(searchParams.show ?? "") ? (searchParams.show as "live" | "draft" | "paused" | "archived") : "all";

  return (
    <ModulePage
      identity={MODULES.services}
      title="Your services"
      tabs={servicesTabs(workspace.capabilities, "/services/catalogue", { waiting: access.waiting, catalogue: access.catalogue })}
    >
      <div className="flex flex-col gap-6">
        <ServiceManager
          businessId={workspace.businessId}
          services={state.services}
          businessName={workspace.businessName}
          placeNames={workspace.places.map((p) => p.name)}
          bookingUrl={url}
          initialShow={show}
          initialQuery={searchParams.q ?? ""}
          startNew={searchParams.new === "1"}
          team={state.team}
          hoursSet={state.hoursSet}
        />
        {/* Round 4, S3: classes for the services booked as a class. */}
        {state.services.some((s) => s.bookingModel === "class_session" && s.publication === "live") &&
          (await (async () => {
            const db = supabaseServer();
            const classServices = state.services.filter((s) => s.bookingModel === "class_session" && s.publication === "live");
            const [lists, team] = await Promise.all([
              Promise.all(
                classServices.map((s) =>
                  db.rpc("class_sessions", { p_business: workspace.businessId, p_item: s.id }).then(
                    (r) =>
                      ((r.data ?? []) as Array<Record<string, unknown>>).map(
                        (c): ClassRow => ({
                          id: c.id as string,
                          itemId: s.id,
                          startsAt: c.starts_at as string,
                          seats: Number(c.seats),
                          seatsLeft: Number(c.seats_left),
                          place: (c.place as string) ?? null,
                          teacher: (c.teacher as string) ?? null,
                        })
                      ),
                    () => [] as ClassRow[]
                  )
                )
              ),
              db.from("business_membership").select("id, person:person_id(full_name)").eq("business_id", workspace.businessId).eq("status", "active"),
            ]);
            return (
              <ClassSchedule
                businessId={workspace.businessId}
                services={classServices.map((s) => ({ id: s.id, name: s.name }))}
                classes={lists.flat().sort((a, b) => a.startsAt.localeCompare(b.startsAt))}
                places={workspace.places.map((p) => ({ id: p.id, name: p.name }))}
                team={((team.data ?? []) as Array<Record<string, unknown>>).map((m) => ({ id: m.id as string, name: (m.person as { full_name: string } | null)?.full_name ?? "Someone on your team" }))}
              />
            );
          })())}

      </div>
    </ModulePage>
  );
}
