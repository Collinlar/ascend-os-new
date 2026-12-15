// Correcting a customer's name, phone or email (Customers spec v1.0, E2; 0212).
//
// Owners and managers (customers.manage), the same people who add customers
// by hand. The change goes in the audit log with what it was before, and
// invoices, quotations and receipts already issued keep the details they
// were issued with: the database freezes them the first time they change.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { normalizePhone } from "@/lib/auth/phone";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { deniedByDatabase } from "@/lib/authority/denied";

export const dynamic = "force-dynamic";

async function handlePOST(request: NextRequest, { params }: { params: { id: string } }) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Sign in again to save their details." }, { status: 401 });
  let body: { name?: string; phone?: string; email?: string; expectedUpdatedAt?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap save again." }, { status: 400 });
  }

  const name = (body.name ?? "").trim();
  if (name.length < 2) return NextResponse.json({ error: "What is their name? Their first name is enough.", field: "name" }, { status: 422 });
  let phone = "";
  if ((body.phone ?? "").trim()) {
    const p = normalizePhone(body.phone as string);
    if (!p.ok || !p.e164) return NextResponse.json({ error: p.error, field: "phone" }, { status: 422 });
    phone = p.e164;
  }
  const email = (body.email ?? "").trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "That email address looks incomplete. Check it, or leave it empty.", field: "email" }, { status: 422 });
  }

  const membership = await activeMembership<{ id: string; business_id: string }>(personId, "id, business_id");
  if (!membership) return NextResponse.json({ error: "You do not have access to a business yet." }, { status: 403 });

  const db = supabaseServer();
  const { data, error } = await db.rpc("update_customer_details", {
    p: {
      business_id: membership.business_id,
      actor_membership_id: membership.id,
      customer_id: params.id,
      expected_updated_at: body.expectedUpdatedAt ?? "",
      display_name: name,
      phone_e164: phone,
      email,
    },
  });
  if (error) {
    const denied = deniedByDatabase(error);
    if (denied) return denied;
    if (error.message.includes("phone_in_use")) {
      const otherId = (error.details ?? "").trim();
      const { data: other } = otherId
        ? await db.from("customer").select("id, display_name").eq("id", otherId).eq("business_id", membership.business_id).maybeSingle()
        : { data: null };
      return NextResponse.json(
        {
          error: other
            ? `That number is already on ${other.display_name as string}'s record. If they are the same person, keep one record and add the other's details to it.`
            : "That number is already on another customer's record.",
          field: "phone",
          other: other ? { id: other.id as string, name: other.display_name as string } : null,
        },
        { status: 409 }
      );
    }
    const said: Record<string, [string, number, string?]> = {
      not_allowed: ["Only an owner or a manager can change a customer's details.", 403],
      customer_not_found: ["We could not find this customer.", 404],
      customer_changed: ["Someone changed this customer a moment ago. We have loaded the latest. Check it and save again.", 409],
      name_needed: ["What is their name? Their first name is enough.", 422, "name"],
      name_too_long: ["Keep the name under 120 characters.", 422, "name"],
      email_incomplete: ["That email address looks incomplete. Check it, or leave it empty.", 422, "email"],
    };
    const key = Object.keys(said).find((k) => error.message.includes(k));
    if (key) return NextResponse.json({ error: said[key][0], field: said[key][2] }, { status: said[key][1] });
    if (/update_customer_details|does not exist|schema cache/.test(error.message)) {
      return NextResponse.json({ error: "Changing details switches on once this week's database update has run." }, { status: 503 });
    }
    console.error("update_customer_details failed:", error.message);
    return NextResponse.json({ error: "We could not save their details just now. Nothing was changed. Tap save again." }, { status: 500 });
  }
  return NextResponse.json(data);
}

export const POST = withAuthority("customers/[id]/details", "POST", handlePOST);
