import "server-only";

import { resolveAuthority } from "@/lib/authority/context";
import { currentWorkspace, type Workspace } from "@/lib/nav/workspace";

// Who sees what in Documents (Documents spec v1.0, 3.2 and 16.1). A cashier
// can find and reprint receipts and make documents, but the business-wide
// invoice figures are money figures, so they follow Money's permission
// (payments.view), and exports follow data.export as every export does.

export interface DocumentsAccess {
  workspace: Workspace;
  canCreate: boolean;
  /** Business-wide invoice totals and balances. */
  canSeeFigures: boolean;
  canSettings: boolean;
  canExport: boolean;
}

export async function documentsAccess(): Promise<DocumentsAccess | null> {
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) return null;
  const ctx = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  const perms = ctx?.permissions ?? new Set<string>();
  const has = (p: string) => perms.has(p) || perms.has("*");
  return {
    workspace,
    canCreate: has("documents.create"),
    canSeeFigures: has("payments.view"),
    canSettings: has("business.settings"),
    canExport: has("data.export"),
  };
}
