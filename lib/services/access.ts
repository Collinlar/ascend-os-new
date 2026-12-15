import "server-only";

import { currentWorkspace, type Workspace } from "@/lib/nav/workspace";
import { resolveAuthority } from "@/lib/authority/context";
import { waitingRequests } from "./overview";

// Who is looking at Services, and what they may see and do (Services spec
// v1.0, 3.2 and 16.1). Roles and paid capabilities are kept apart: a
// capability says the business has Services, a permission says this person
// may act. Asked once per page.

export interface ServicesAccess {
  workspace: Workspace;
  membershipId: string | null;
  /** Handles every booking. */
  manageAll: boolean;
  /** Handles only the bookings given to them. Their screens show only those. */
  ownOnly: string | null;
  /** May change what is offered and its prices. */
  catalogue: boolean;
  /** May see agreed prices and money received. */
  seeMoney: boolean;
  /** May change booking policies and the public page. */
  settings: boolean;
  /** Requests waiting for this person's answer. */
  waiting: number;
}

export async function servicesAccess(): Promise<ServicesAccess | null> {
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) return null;
  const ctx = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  const has = (k: string) => ctx?.permissions.has(k) ?? false;
  const manageAll = has("bookings.manage");
  const ownOnly = !manageAll && has("bookings.manage_assigned") ? ctx?.membershipId ?? null : null;
  const waiting = manageAll || ownOnly ? await waitingRequests(workspace.businessId, ownOnly).catch(() => 0) : 0;
  return {
    workspace,
    membershipId: ctx?.membershipId ?? null,
    manageAll,
    ownOnly,
    catalogue: has("catalogue.manage"),
    seeMoney: manageAll || has("payments.view"),
    settings: manageAll || has("business.settings"),
    waiting,
  };
}
