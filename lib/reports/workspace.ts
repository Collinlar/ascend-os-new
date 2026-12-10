import "server-only";

// What every Reports tab needs (Reports & Intelligence amendment): who is
// looking, which place, which period, which tabs this business has, and what
// it holds of Intelligence. The place is the one chosen in the top bar (the
// shared switcher), not the page's own chips; a member limited to some places
// is always filtered to them.

import { redirect } from "next/navigation";
import { currentWorkspace, type Workspace } from "@/lib/nav/workspace";
import { resolveAuthority } from "@/lib/authority/context";
import { loadAccess, loadCoverage, type Access, type AreaKey, type Coverage, areaHref } from "@/lib/reports/advanced";
import { loadUnsent, resolvePeriod, type Period } from "@/lib/reports/basic";

export type ReportsSearch = { period?: string; from?: string; to?: string };

export interface ReportsWorkspace {
  workspace: Workspace;
  /** Figures are filtered to this place, or null for the whole business. */
  placeId: string | null;
  placeName: string;
  /** Advanced reports are made for one place when there are several. */
  reportPlace: string | null;
  reportPlaceName: string;
  period: Period;
  href: (patch: Partial<ReportsSearch>) => string;
  /** Places a limited member is held to, else null. */
  scope: string[] | null;
  canExport: boolean;
  canBuy: boolean;
  sells: boolean;
  countsStock: boolean;
  tabs: { inventory: boolean; operations: boolean };
  access: Access;
  coverage: Coverage | null;
  unsent: Array<{ label: string; count: number }>;
}

/** Null when this person may not see reports. */
export async function openReports(area: AreaKey, q: ReportsSearch): Promise<ReportsWorkspace | null> {
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/signin");
  const ctx = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  if (!ctx || !ctx.permissions.has("reports.view")) return null;

  const places = workspace.places;
  const placeId = workspace.placeFilter;
  const nameOf = (id: string | null) => (id ? places.find((p) => p.id === id)?.name ?? "This place" : null);
  const placeName = nameOf(placeId) ?? (places.length > 1 ? "All places" : places[0]?.name ?? "Your business");
  const reportPlace = placeId ?? (places.length > 1 ? places[0]?.id ?? null : null);
  const reportPlaceName = nameOf(reportPlace) ?? places[0]?.name ?? "your business";

  const period = resolvePeriod(q);
  const base = areaHref(area);
  const href = (patch: Partial<ReportsSearch>) => {
    const p = new URLSearchParams();
    const next: ReportsSearch = { period: period.key === "month" ? undefined : period.key, from: period.key === "custom" ? period.from : undefined, to: period.key === "custom" ? period.to : undefined, ...patch };
    if (next.period) p.set("period", next.period);
    if (next.period === "custom" && next.from) p.set("from", next.from);
    if (next.period === "custom" && next.to) p.set("to", next.to);
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };

  const sells = workspace.capabilities.has("pos.sell");
  const countsStock = workspace.capabilities.has("inventory.basic") || workspace.capabilities.has("inventory.connection");
  const [access, coverage, unsent] = await Promise.all([
    loadAccess(workspace.businessId, reportPlace),
    loadCoverage(workspace.businessId, reportPlace).catch(() => null),
    loadUnsent(workspace.businessId, placeId).catch(() => []),
  ]);

  return {
    workspace,
    placeId,
    placeName,
    reportPlace,
    reportPlaceName,
    period,
    href,
    scope: ctx.locationScope && ctx.locationScope.length > 0 ? ctx.locationScope : null,
    canExport: ctx.permissions.has("data.export"),
    canBuy: ctx.permissions.has("business.settings"),
    sells,
    countsStock,
    tabs: { inventory: countsStock, operations: sells || places.length > 1 },
    access,
    coverage,
    unsent,
  };
}
