// A paired till reports how it prints and scans, and the last test
// (Devices spec v1.0, 8.4 and 12.1; migration 0215).
//
// The till is where a printer is plugged in or paired, so the till is where
// it is set up. This only records what the till says, for the device's page
// in Devices. It never claims a printer is connected now, and it touches no
// sale, stock or money.

import { NextRequest, NextResponse } from "next/server";
import { authenticateDevice } from "@/lib/pos/device-auth";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { EQUIPMENT_METHODS, TEST_SOURCES, type EquipmentKind, type EquipmentReport } from "@/lib/devices/equipment";

export const dynamic = "force-dynamic";

const KINDS: EquipmentKind[] = ["printer", "scanner"];

function clean(kind: EquipmentKind, raw: unknown): EquipmentReport | string {
  if (!raw || typeof raw !== "object") return "Say how this till prints and scans.";
  const r = raw as Record<string, unknown>;
  const method = String(r.method ?? "");
  if (!(EQUIPMENT_METHODS[kind] as readonly string[]).includes(method)) return `That is not a ${kind} setting Ascend knows.`;
  const out: EquipmentReport = { method: method as EquipmentReport["method"] };
  if (typeof r.label === "string" && r.label.trim()) out.label = r.label.trim().slice(0, 80);
  if (kind === "printer") {
    if (r.paperWidthMm !== undefined && r.paperWidthMm !== null) {
      if (r.paperWidthMm !== 58 && r.paperWidthMm !== 80) return "Paper is 58mm or 80mm.";
      out.paperWidthMm = r.paperWidthMm;
    }
    if (typeof r.printAfterSale === "boolean") out.printAfterSale = r.printAfterSale;
  }
  if (r.test !== undefined && r.test !== null) {
    const t = r.test as Record<string, unknown>;
    const at = typeof t.at === "string" ? new Date(t.at) : null;
    if (!at || Number.isNaN(at.getTime())) return "The test has no time on it.";
    // A test from the future is a wrong clock, not a test. Allow a little drift.
    if (at.getTime() > Date.now() + 5 * 60_000) return "This till's clock is ahead. Check its date and time.";
    if (typeof t.ok !== "boolean") return "Say whether the test worked.";
    const source = String(t.source ?? "");
    if (!(TEST_SOURCES as readonly string[]).includes(source)) return "Say how the test was checked.";
    out.test = {
      at: at.toISOString(),
      ok: t.ok,
      source: source as NonNullable<EquipmentReport["test"]>["source"],
      detail: typeof t.detail === "string" && t.detail.trim() ? t.detail.trim().slice(0, 120) : undefined,
    };
  }
  return out;
}

async function handlePOST(request: NextRequest) {
  const device = await authenticateDevice(request);
  if (!device) {
    return NextResponse.json({ error: "This till is not set up. Ask the owner for a pairing code." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }

  const reports: Array<[EquipmentKind, EquipmentReport]> = [];
  for (const kind of KINDS) {
    if (body[kind] === undefined) continue;
    const c = clean(kind, body[kind]);
    if (typeof c === "string") return NextResponse.json({ error: c }, { status: 422 });
    reports.push([kind, c]);
  }
  if (reports.length === 0) return NextResponse.json({ error: "Say how this till prints and scans." }, { status: 422 });

  const db = supabaseServer();
  // What is recorded now, so a test is written to history once, not on
  // every resend from a till that was offline.
  const { data: before, error: readError } = await db
    .from("device_equipment")
    .select("kind, method, last_test_at")
    .eq("device_id", device.deviceId);
  if (readError) {
    // Before 0215 the table is not there. The till keeps its own setup and
    // sends it again later; nothing on the till depends on this answer.
    return NextResponse.json({ error: "Ascend cannot record this yet. The till keeps it and sends it later." }, { status: 503 });
  }
  const lastTest = new Map((before ?? []).map((r) => [r.kind as string, r.last_test_at as string | null]));
  const lastMethod = new Map((before ?? []).map((r) => [r.kind as string, r.method as string]));

  for (const [kind, r] of reports) {
    const row: Record<string, unknown> = {
      business_id: device.businessId,
      device_id: device.deviceId,
      kind,
      method: r.method,
      label: r.label ?? null,
      paper_width_mm: kind === "printer" ? r.paperWidthMm ?? null : null,
      print_after_sale: kind === "printer" ? r.printAfterSale ?? null : null,
      reported_at: new Date().toISOString(),
    };
    // A report without a test keeps the last test on record, unless the way
    // of printing or scanning changed: a test of the old way says nothing
    // about the new one.
    if (r.test) {
      row.last_test_at = r.test.at;
      row.last_test_ok = r.test.ok;
      row.last_test_source = r.test.source;
      row.last_test_detail = r.test.detail ?? null;
    } else if (lastMethod.has(kind) && lastMethod.get(kind) !== r.method) {
      row.last_test_at = null;
      row.last_test_ok = null;
      row.last_test_source = null;
      row.last_test_detail = null;
    }
    const { error } = await db.from("device_equipment").upsert(row, { onConflict: "device_id,kind" });
    if (error) {
      return NextResponse.json({ error: "We could not record that just now. The till keeps it and sends it later." }, { status: 500 });
    }

    const previous = lastTest.get(kind);
    if (r.test && (!previous || new Date(previous).getTime() !== new Date(r.test.at).getTime())) {
      await db
        .from("audit_log")
        .insert({
          business_id: device.businessId,
          action: "device.equipment.tested",
          entity_type: "device_registration",
          entity_id: device.deviceId,
          detail: { kind, method: r.method, ok: r.test.ok, source: r.test.source, at: r.test.at },
        })
        .then(undefined, () => undefined);
    }
  }

  return NextResponse.json({ recorded: true });
}

export const POST = withAuthority("pos/equipment", "POST", handlePOST);
