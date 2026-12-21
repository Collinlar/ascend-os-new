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

/**
 * Why one business in a package assignment (0225) was not done, in words.
 * The database keeps its own short reason; this is what Control Center shows.
 */
export function refusalText(code: string | null | undefined): string {
  const c = code ?? "";
  const n = (re: RegExp) => Number(c.match(re)?.[1] ?? 0).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (/part_payment_too_much/.test(c)) return `the payment is more than the price, GHS ${n(/part_payment_too_much: ([\d.]+)/)}`;
  if (/reference_already_used/.test(c)) return "that payment reference is already used on another payment";
  if (/package_below_floor/.test(c)) return `the price is below this package's lowest, GHS ${n(/package_below_floor: ([\d.]+)/)}`;
  if (/package_above_list/.test(c)) return `the price is above the list price for what they do not have yet, GHS ${n(/package_above_list: ([\d.]+)/)}`;
  if (/package_needs_approval/.test(c)) return "the discount is bigger than the limit, so it needs another person's approval first";
  if (/package_nothing_left/.test(c)) return "they already hold every part of this package";
  if (/package_other_country/.test(c)) return "the package is priced for another country";
  if (/package_not_approved|package_version_not_approved/.test(c)) return "this version is no longer the approved one";
  if (/request_not_open/.test(c)) return "their setup request has moved on; open it on the setup desk";
  if (/quote_scope_invalid/.test(c)) return "the estimate is missing or too long";
  return "it did not go through; try this business again";
}

export const ghsText = (n: number) => `GHS ${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
