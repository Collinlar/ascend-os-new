import "server-only";

import { currentPersonId } from "@/lib/auth/session";
import { currentWorkspace } from "@/lib/nav/workspace";
import { supabaseServer } from "@/lib/supabase";

// Who is looking at Customers, and what they may do there (spec v1.0, 14).
// Read once per page from the same sources the server checks use, so nobody
// is offered a button the server will refuse.

export interface CustomersContext {
  businessId: string;
  businessName: string;
  membershipId: string;
  personName: string;
  roleKey: string | null;
  /** Owner or manager: gives follow-ups to others, sees the team's. */
  runsThePlace: boolean;
  /** customers.manage (0088): add customers, record preferences. */
  canManage: boolean;
  /** documents.view: sees records from the older Ascend on a customer (0233). */
  canSeeDocuments: boolean;
  capabilities: Set<string>;
  /** The place chosen in the top bar, or null for every place. The list is
   *  business-wide either way; the page says so (4.2). */
  placeName: string | null;
  allPlaces: boolean;
  placeCount: number;
}

export async function customersContext(): Promise<CustomersContext | null> {
  const personId = await currentPersonId();
  if (!personId) return null;
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) return null;
  const db = supabaseServer();
  const { data: me } = await db
    .from("business_membership")
    .select("id, role:role_id(key)")
    .eq("person_id", personId)
    .eq("business_id", workspace.businessId)
    .eq("status", "active")
    .maybeSingle();
  if (!me) return null;
  const roleKey = (me.role as unknown as { key: string } | null)?.key ?? null;
  const { data: authority } = await db.rpc("membership_authority", { p_membership: me.id });
  const permissions = new Set<string>(((authority as { permissions?: string[] } | null)?.permissions) ?? []);
  return {
    businessId: workspace.businessId,
    businessName: workspace.businessName,
    membershipId: me.id as string,
    personName: workspace.personName,
    roleKey,
    runsThePlace: roleKey === "owner" || roleKey === "manager",
    canManage: permissions.has("customers.manage"),
    canSeeDocuments: (permissions.has("documents.view") || permissions.has("*")) && workspace.capabilities.has("documents.issue"),
    capabilities: workspace.capabilities,
    placeName: workspace.placeFilter ? workspace.locationName : null,
    allPlaces: workspace.allPlaces,
    placeCount: workspace.places.length,
  };
}
