// The sales cashiers leave when they lock the till.
//
// Lock is stepping away for a moment: the basket, its customer and its
// discount wait for the same person and nobody else. They used to wait in
// memory only, so a reload while the till was locked (a power blip, a tab
// that crashed, a phone that restarted) threw the basket away, and so did
// anyone else signing in to ring a quick sale meanwhile. Each person's
// basket is kept on the device now, beside the parked sales, until they sign
// in again, are removed from the team, or the shift is closed.

import { getMeta, setMeta, type LocalItem } from "./db";
import type { TillCustomer } from "./customers";
import type { TillDiscount } from "./sale";

const KEY = "lockedSales";

export interface LockedSale {
  membershipId: string;
  displayName: string;
  lines: Array<{ item: LocalItem; quantity: number }>;
  customer: TillCustomer | null;
  discount: TillDiscount | null;
  lockedAt: string;
}

export async function lockedSales(): Promise<LockedSale[]> {
  return (await getMeta<LockedSale[]>(KEY)) ?? [];
}

/** Keeps this person's sale, replacing any they kept before. An empty one is not kept. */
export async function keepLockedSale(sale: LockedSale): Promise<void> {
  const others = (await lockedSales()).filter((s) => s.membershipId !== sale.membershipId);
  const worthKeeping = sale.lines.length > 0 || sale.customer !== null || sale.discount !== null;
  await setMeta(KEY, worthKeeping ? [...others, sale] : others);
}

/** Hands this person their kept sale and stops keeping it. */
export async function takeLockedSale(membershipId: string): Promise<LockedSale | undefined> {
  const all = await lockedSales();
  const mine = all.find((s) => s.membershipId === membershipId);
  if (mine) await setMeta(KEY, all.filter((s) => s.membershipId !== membershipId));
  return mine;
}

export async function forgetAllLockedSales(): Promise<void> {
  await setMeta(KEY, undefined);
}

/** What the PIN pad says while sales wait for their people. */
export function keptNote(sales: LockedSale[]): string | null {
  const names = sales.map((s) => s.displayName);
  if (names.length === 0) return null;
  if (names.length === 1) return `${names[0]} locked the till. Their sale is kept for them.`;
  const list = `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Sales are kept for ${list}. Each gets theirs back with their own PIN.`;
}

/** Drops the kept sales of people who are no longer on the team. Returns what is left. */
export async function keepOnlyFor(team: Set<string>): Promise<LockedSale[]> {
  const all = await lockedSales();
  const left = all.filter((s) => team.has(s.membershipId));
  if (left.length !== all.length) await setMeta(KEY, left.length > 0 ? left : undefined);
  return left;
}
