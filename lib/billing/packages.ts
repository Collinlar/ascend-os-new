// Business solutions (Package Builder, 0186): the shapes Control Center
// reads, and the same checks the database makes when a quote is written,
// so the screen shows what the quote will hold before it is sent. The
// database stays the judge (write_package_quote).

export interface PackagePart {
  kind: "pass" | "pack" | "work";
  sku: string | null;
  label: string;
  detail: string | null;
  starts: "payment" | "go_live";
  quantity: number;
  productSetKey: string | null;
  durationDays: number | null;
  units: number | null;
  listAmount: number;
  /** Named steps on a work part (0191). */
  milestones: string[];
}

export interface PackageVersion {
  id: string;
  templateKey: string;
  name: string;
  version: number;
  status: "draft" | "approved" | "retired";
  parts: PackagePart[];
  listAmount: number;
  floorAmount: number;
  startWithinDays: number;
  terms: string[];
  draftedBy: string | null;
  approvedAt: string | null;
}

export function toVersion(r: Record<string, unknown>, name: string): PackageVersion {
  const raw = Array.isArray(r.components) ? (r.components as Array<Record<string, unknown>>) : [];
  return {
    id: r.id as string,
    templateKey: r.template_key as string,
    name,
    version: Number(r.version),
    status: r.status as PackageVersion["status"],
    parts: raw.map((c) => ({
      kind: c.kind as PackagePart["kind"],
      sku: (c.sku as string) ?? null,
      label: String(c.label ?? ""),
      detail: (c.detail as string) ?? null,
      starts: c.starts === "go_live" ? "go_live" : "payment",
      quantity: Number(c.quantity ?? 1),
      productSetKey: (c.product_set_key as string) ?? null,
      durationDays: c.duration_days == null ? null : Number(c.duration_days),
      units: c.units == null ? null : Number(c.units),
      listAmount: Number(c.list_amount ?? 0),
      milestones: Array.isArray(c.milestones) ? (c.milestones as unknown[]).map(String) : [],
    })),
    listAmount: Number(r.list_amount),
    floorAmount: Number(r.floor_amount),
    startWithinDays: Number(r.start_within_days ?? 60),
    terms: (r.terms as string[]) ?? [],
    draftedBy: (r.drafted_by as string) ?? null,
    approvedAt: (r.approved_at as string) ?? null,
  };
}

/** What a business holds: each product set, until when (null: no end). */
export type Holding = Record<string, string | null>;

/** A pass the business holds for its whole term is left out by itself. */
export function coveredUntil(part: PackagePart, held: Holding, now = Date.now()): string | null | false {
  if (part.kind !== "pass" || !part.productSetKey || !(part.productSetKey in held)) return false;
  const until = held[part.productSetKey];
  if (until === null) return null;
  return new Date(until).getTime() >= now + (part.durationDays ?? 0) * 864e5 ? until : false;
}

/** The lowest price for what is left, as write_package_quote works it out. */
export function floorFor(v: PackageVersion, includedList: number): number {
  return Math.round((v.floorAmount * includedList * 100) / v.listAmount) / 100;
}

export function partSummary(p: PackagePart): string {
  if (p.kind === "work") return p.milestones.length ? `Work Ascend does, in ${p.milestones.length} steps` : "Work Ascend does";
  if (p.kind === "pack") return `${(p.units ?? 0).toLocaleString("en-GB")} units${p.durationDays ? `, use within ${p.durationDays} days` : ""}, from payment`;
  const term = p.durationDays === 365 ? "12 months" : `${p.durationDays} days`;
  return p.starts === "go_live" ? `${term} from the day the owner accepts the setup` : `${term} from payment`;
}

export const ghsText = (n: number) => `GHS ${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
