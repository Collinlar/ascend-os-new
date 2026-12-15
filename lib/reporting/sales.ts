import "server-only";

// The till's shifts with what each drawer was expected to hold and what was
// counted. Reads only. (The sales list itself moved to lib/sales, Sales spec
// v1.0.)

import { supabaseServer } from "@/lib/supabase";

export interface ShiftRow {
  id: string;
  openedAt: string;
  closedAt: string | null;
  status: string;
  till: string | null;
  cashier: string | null;
  expected: number | null;
  counted: number | null;
  difference: number | null;
  note: string | null;
}

type Db = ReturnType<typeof supabaseServer>;

async function names(db: Db, membershipIds: string[]): Promise<Map<string, string>> {
  if (membershipIds.length === 0) return new Map();
  const { data } = await db
    .from("business_membership")
    .select("id, person:person_id(full_name)")
    .in("id", membershipIds);
  return new Map(
    (data ?? []).map((m) => [
      m.id as string,
      ((m.person as unknown as { full_name: string | null } | null)?.full_name ?? "").split(/\s+/)[0] || "Staff",
    ])
  );
}

async function deviceLabels(db: Db, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data } = await db.from("device_registration").select("id, label").in("id", ids);
  return new Map((data ?? []).map((d) => [d.id as string, (d.label as string | null) ?? "Till"]));
}

const unique = <T,>(xs: Array<T | null | undefined>) => Array.from(new Set(xs.filter((x): x is T => x != null)));

/** The till's shifts, newest first, or null if they could not be read. With
 *  a place, only the shifts of that place's tills. */
export async function loadShifts(businessId: string, placeId: string | null = null): Promise<ShiftRow[] | null> {
  const db = supabaseServer();
  let query = db
    .from("pos_shift")
    .select("id, opened_at, closed_at, status, device_id, cashier_membership_id, expected_cash, declared_cash, cash_difference, difference_note")
    .eq("business_id", businessId);
  if (placeId) query = query.eq("location_id", placeId);
  const { data, error } = await query
    .order("opened_at", { ascending: false })
    .limit(60);
  if (error) return null;
  const rows = data ?? [];
  const [people, tills] = await Promise.all([
    names(db, unique(rows.map((s) => s.cashier_membership_id as string | null))),
    deviceLabels(db, unique(rows.map((s) => s.device_id as string | null))),
  ]);
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return rows.map((s) => ({
    id: s.id as string,
    openedAt: s.opened_at as string,
    closedAt: (s.closed_at as string | null) ?? null,
    status: String(s.status),
    till: s.device_id ? tills.get(s.device_id as string) ?? "Till" : null,
    cashier: people.get(s.cashier_membership_id as string) ?? null,
    expected: num(s.expected_cash),
    counted: num(s.declared_cash),
    difference: num(s.cash_difference),
    note: (s.difference_note as string | null) ?? null,
  }));
}
