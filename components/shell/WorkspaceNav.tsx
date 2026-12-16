import NavBar, { type NavBadge } from "./NavBar";
import { ALL_PLACES } from "@/lib/auth/current-place";
import { currentWorkspace } from "@/lib/nav/workspace";
import { waitingCount } from "@/lib/shop/queue";
import { waitingRequests } from "@/lib/services/overview";
import { resolveAuthority } from "@/lib/authority/context";
import { canSeeBalance } from "@/lib/billing/account";

// Work that is waiting, counted once for the tab that owns it. The design
// puts a number beside Orders, and a number nobody has to go looking for is
// the whole reason a tab bar beats a menu.
async function waitingWork(
  businessId: string,
  capabilities: Set<string>,
  personId: string
): Promise<NavBadge[]> {
  const [shop, services] = await Promise.all([
    capabilities.has("shop.orders")
      ? // One definition with Shop Overview and Orders (lib/shop/queue.ts).
        waitingCount(businessId).then(
          (count) => [
            { href: "/orders", count: count ?? 0 },
            // The same count on Shop, which holds Orders once it folds them in.
            { href: "/shop", count: count ?? 0 },
          ],
          // A badge is a nicety. Losing it must never cost somebody their nav.
          () => [] as NavBadge[]
        )
      : Promise.resolve([] as NavBadge[]),
    // Services (spec v1.0, 3.1): requests waiting for an answer, not every
    // booking or payment. The same count as the Overview and Bookings tab.
    capabilities.has("services.bookings")
      ? servicesScope(personId, businessId).then((scope) => (scope === false ? 0 : waitingRequests(businessId, scope))).then(
          (count) => [{ href: "/services", count }],
          () => [] as NavBadge[]
        )
      : Promise.resolve([] as NavBadge[]),
  ]);
  return [...shop, ...services];
}

// Whose requests count: everyone's for whoever handles every booking, their
// own for someone given only theirs, none for anyone else (spec 3.1).
async function servicesScope(personId: string, businessId: string): Promise<string | null | false> {
  const ctx = await resolveAuthority(personId, businessId);
  if (ctx.permissions.has("bookings.manage")) return null;
  if (ctx.permissions.has("bookings.manage_assigned") && ctx.membershipId) return ctx.membershipId;
  return false;
}

export default async function WorkspaceNav({ children }: { children: React.ReactNode }) {
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) return <>{children}</>;

  const [badges, balance] = await Promise.all([
    waitingWork(workspace.businessId, workspace.capabilities, workspace.personId),
    canSeeBalance(workspace.personId, workspace.businessId),
  ]);

  return (
    <NavBar
      key={workspace.businessId}
      items={workspace.items}
      businessName={workspace.businessName}
      locationName={workspace.allPlaces ? "All places" : workspace.locationName}
      personName={workspace.personName}
      roleName={workspace.roleName}
      businessCount={workspace.businessCount}
      badges={badges}
      // "All places" heads the switcher for whoever reaches every place
      // (lib/nav/workspace placeFilter); picking it adds the places together.
      places={workspace.canSeeAll ? [{ id: ALL_PLACES, name: "All places" }, ...workspace.places] : workspace.places}
      locationId={workspace.allPlaces ? ALL_PLACES : workspace.locationId}
      balanceFor={balance ? workspace.businessId : null}
    >
      {children}
    </NavBar>
  );
}
