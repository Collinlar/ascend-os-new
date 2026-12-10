// The Pricing Playbook (Package Builder build order item 10): from what
// delivering a package has cost (0192) and the margins Collins sets (0197),
// a list price and a floor to consider for its next version. It suggests;
// a person drafts, prices and approves the version as before.
//
// Margin is on the price: at the list price, (list - cost) / list is the
// target margin, so list = cost / (1 - target). The same for the floor with
// the lowest margin accepted. Only packages the owner has accepted as
// delivered count, since costs on one still under way are not all in yet;
// a package refunded whole does not count. Prices round up to the next GHS 10.

export interface PlaybookPackage {
  /** Recorded delivery cost, voided costs left out. */
  cost: number;
  delivered: boolean;
  refundedWhole: boolean;
}

export interface PlaybookParts {
  /** List price of the work parts, which a version's author sets. */
  workList: number;
  /** List price of the passes and packs, which come from the price book. */
  otherList: number;
  floor: number;
}

export interface PlaybookSuggestion {
  /** Delivered packages with costs recorded, which the suggestion is from. */
  sample: number;
  /** Delivered packages with no cost recorded, left out. */
  withoutCosts: number;
  /** Packages still being delivered, left out until accepted. */
  underWay: number;
  averageCost: number;
  highestCost: number;
  list: number;
  floor: number;
  /** What the work parts would be listed at to reach the suggested list, with passes and packs as they are; null with no work part. */
  workAt: number | null;
  currentList: number;
  currentFloor: number;
  /** The current floor's margin on the average cost, as a fraction; negative is a loss. */
  currentFloorMargin: number;
  /** Fewer than three delivered packages: a rough guide only. */
  thin: boolean;
}

const up10 = (x: number) => Math.ceil(x / 10) * 10;

export function suggestPrices(
  packages: PlaybookPackage[],
  parts: PlaybookParts,
  targetMarginPct: number | null,
  floorMarginPct: number | null,
): PlaybookSuggestion | null {
  if (targetMarginPct === null || floorMarginPct === null) return null;
  const live = packages.filter((p) => !p.refundedWhole);
  const done = live.filter((p) => p.delivered);
  const costed = done.filter((p) => p.cost > 0);
  if (costed.length === 0) return null;
  const averageCost = Math.round((costed.reduce((n, p) => n + p.cost, 0) / costed.length) * 100) / 100;
  const list = up10(averageCost / (1 - targetMarginPct / 100));
  const floor = up10(averageCost / (1 - floorMarginPct / 100));
  const currentList = parts.workList + parts.otherList;
  return {
    sample: costed.length,
    withoutCosts: done.length - costed.length,
    underWay: live.length - done.length,
    averageCost,
    highestCost: Math.max(...costed.map((p) => p.cost)),
    list,
    floor,
    workAt: parts.workList > 0 ? Math.max(0, list - parts.otherList) : null,
    currentList,
    currentFloor: parts.floor,
    currentFloorMargin: parts.floor > 0 ? (parts.floor - averageCost) / parts.floor : 0,
    thin: costed.length < 3,
  };
}
