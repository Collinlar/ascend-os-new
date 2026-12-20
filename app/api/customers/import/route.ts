// Bringing customers in from a spreadsheet (20 December 2026). Free, no cap.
//
//   check  every row against the file and the customers already here;
//          nothing is saved.
//   save   one batch of rows (up to SAVE_BATCH), checked again, each
//          through find_or_create_customer (0064): the same door the till,
//          Shop, bookings and documents use, so a customer who already
//          bought at the counter stays one record. A match fills empty
//          details and never overwrites. created_via is "import".
//
// Nobody is marked as agreeing to marketing (lib/customers/import.ts).

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { normalizePhone } from "@/lib/auth/phone";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { resolveAuthority } from "@/lib/authority/context";
import { MAX_CUSTOMER_ROWS, SAVE_BATCH, checkCustomers, type CustomerRow } from "@/lib/customers/import";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function cleanRows(raw: unknown, max: number): CustomerRow[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > max) return null;
  return raw.map((r, k) => {
    const o = (r ?? {}) as Record<string, unknown>;
    return { line: Number.isInteger(o.line) ? (o.line as number) : k + 2, name: str(o.name, 200), phone: str(o.phone, 40), email: str(o.email, 200) };
  });
}

async function existingFor(businessId: string) {
  const { data } = await supabaseServer().from("customer").select("phone_e164, email").eq("business_id", businessId).limit(100000);
  const phones = new Set<string>();
  const emails = new Set<string>();
  for (const c of (data ?? []) as Array<{ phone_e164: string | null; email: string | null }>) {
    if (c.phone_e164) {
      const p = normalizePhone(c.phone_e164);
      phones.add(p.ok && p.e164 ? p.e164 : c.phone_e164);
    }
    if (c.email) emails.add(c.email.toLowerCase());
  }
  return { phones, emails };
}

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Sign in again to bring your customers in." }, { status: 401 });
  let body: { action?: "check" | "save"; rows?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That list did not reach us. Choose the file again." }, { status: 400 });
  }
  const membership = await activeMembership<{ business_id: string }>(personId);
  if (!membership) return NextResponse.json({ error: "You do not have access to a business yet." }, { status: 403 });
  const business = membership.business_id;
  // Checked here as well as in the policy: most policies still run in
  // shadow mode, and a whole list is the owner's or a manager's to bring in.
  const ctx = await resolveAuthority(personId, business).catch(() => null);
  if (!ctx?.active || !ctx.permissions.has("customers.manage")) {
    return NextResponse.json({ error: "Bringing customers in is for whoever manages your customers. Ask the owner or a manager." }, { status: 403 });
  }

  if (body.action === "check") {
    const rows = cleanRows(body.rows, MAX_CUSTOMER_ROWS);
    if (!rows) return NextResponse.json({ error: `A list needs a header row and 1 to ${MAX_CUSTOMER_ROWS.toLocaleString("en-GB")} customers.` }, { status: 422 });
    const checked = checkCustomers(rows, await existingFor(business));
    const counts = { new: 0, here: 0, problem: 0, repeat: 0 };
    for (const c of checked) counts[c.verdict] += 1;
    return NextResponse.json({ counts, rows: checked });
  }

  if (body.action === "save") {
    const rows = cleanRows(body.rows, SAVE_BATCH);
    if (!rows) return NextResponse.json({ error: `Send up to ${SAVE_BATCH} customers at a time.` }, { status: 422 });
    // Checked again here: the browser's check is a preview, not a promise.
    // Repeats are judged within this batch only; the browser sends each
    // row once, and find_or_create_customer matches across batches anyway.
    const checked = checkCustomers(rows, await existingFor(business)).filter((c) => c.verdict === "new" || c.verdict === "here");
    const db = supabaseServer();
    let created = 0;
    let updated = 0;
    const failed: number[] = [];
    // Five at a time: quick enough for a few thousand, gentle on the database.
    for (let i = 0; i < checked.length; i += 5) {
      await Promise.all(
        checked.slice(i, i + 5).map(async (c) => {
          const { data, error } = await db.rpc("find_or_create_customer", {
            // A row with no name is named by its email or number, not "Customer".
            p: { business_id: business, name: c.name || c.email || c.phone, phone: c.phone, email: c.email, created_via: "import" },
          });
          if (error) {
            console.error("find_or_create_customer (import) failed:", error.message);
            failed.push(c.line);
            return;
          }
          if ((data as { created?: boolean })?.created) created += 1;
          else updated += 1;
        })
      );
    }
    return NextResponse.json({ created, updated, failed: failed.sort((a, b) => a - b), skipped: rows.length - checked.length });
  }

  return NextResponse.json({ error: "Choose your file again." }, { status: 400 });
}

export const POST = withAuthority("customers/import", "POST", handlePOST);
