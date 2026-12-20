// Payments to Ascend (round 3, P4): an admin records money that arrived
// for an order or as a plain top-up, and sets a business's Account
// Manager (decision 8), and records refunds (round 7, F4). Each is checked
// again in the database.

import { NextRequest, NextResponse } from "next/server";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

export const dynamic = "force-dynamic";

interface Body {
  action?: "record_payment" | "record_refund" | "set_manager" | "remove_manager" | "give_units";
  capability?: string;
  units?: number;
  way?: string;
  reason?: string;
  orderId?: string;
  businessId?: string;
  amount?: number;
  paidWith?: string;
  reference?: string;
  name?: string;
  whatsapp?: string;
}

async function handlePOST(request: NextRequest) {
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: "Not found." }, { status: 404 });
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through." }, { status: 400 });
  }
  const db = supabaseServer();

  if (body.action === "record_payment") {
    const { data, error } = await db.rpc("record_ascend_payment", {
      p: {
        admin_person_id: admin.personId,
        order_id: body.orderId ?? "",
        business_id: body.businessId ?? "",
        top_up_amount: body.orderId ? "" : String(Number(body.amount) || ""),
        paid_with: body.paidWith ?? "bank_transfer",
        payment_reference: body.reference ?? "",
      },
    });
    if (error) {
      const said: Array<[RegExp, string, number]> = [
        [/admin_only/, "Only a platform admin can record money.", 403],
        [/reference_needed/, "Type the bank or MoMo reference, at least 4 characters.", 422],
        [/reference_already_used/, "That reference is already on another payment. Check it against the statement.", 409],
        [/order_not_waiting/, "This order is already paid or cancelled.", 409],
        [/order_not_found/, "We could not find that order.", 404],
        [/top_up_out_of_range/, "Pick a business and an amount up to GHS 50,000.", 422],
        [/paid_with_unknown/, "Pick how they paid.", 422],
      ];
      const hit = said.find(([re]) => re.test(error.message));
      return NextResponse.json({ error: hit?.[1] ?? "That did not go through." }, { status: hit?.[2] ?? 500 });
    }
    return NextResponse.json(data);
  }

  // Round 7, F4: money going back on a paid order, with any partner
  // commission on it taken back in proportion (0167).
  if (body.action === "record_refund") {
    const { data, error } = await db.rpc("record_ascend_refund", {
      p: {
        admin_person_id: admin.personId,
        order_id: body.orderId ?? "",
        amount: String(Number(body.amount) || ""),
        way: body.way ?? "",
        reference: (body.reference ?? "").trim().slice(0, 80),
        reason: (body.reason ?? "").trim().slice(0, 300),
      },
    });
    if (error) {
      const said: Array<[RegExp, string, number]> = [
        [/admin_only/, "Only a platform admin can record a refund.", 403],
        [/order_not_found/, "We could not find that order.", 404],
        [/order_not_paid/, "Only a paid order can be refunded. A top-up goes back as its own transfer.", 409],
        [/already_refunded/, "This order already has a refund recorded.", 409],
        [/order_has_part_refunds/, "Parts of this package were refunded already. Refund what is left part by part on the Packages page.", 409],
        [/refund_out_of_range/, "The amount must be more than nothing and no more than they paid.", 422],
        [/refund_way_unknown/, "Pick how the money goes back.", 422],
        [/reference_needed/, "Type the MoMo or bank reference, at least 4 characters.", 422],
        [/say_why/, "Say why it is going back, at least 8 characters.", 422],
        [/function .* does not exist|Could not find the function/, "Refunds switch on after this week's update.", 503],
      ];
      const hit = said.find(([re]) => re.test(error.message));
      return NextResponse.json({ error: hit?.[1] ?? "That did not go through." }, { status: hit?.[2] ?? 500 });
    }
    return NextResponse.json(data);
  }

  // Setup units given by hand (0221): Smart Setup (photos) or Bulk Setup
  // (lists), with a reason, audited in the database.
  if (body.action === "give_units") {
    const { data, error } = await db.rpc("give_pack_units", {
      p: { admin_person_id: admin.personId, business_id: body.businessId ?? "", capability: body.capability ?? "", units: String(Math.trunc(Number(body.units)) || ""), reason: body.reason ?? "" },
    });
    if (error) {
      const said: Array<[RegExp, string, number]> = [
        [/admin_only/, "Only a platform admin can give units.", 403],
        [/business_not_found/, "We could not find that business.", 404],
        [/capability_not_giftable/, "Pick photo products or Bulk Setup products.", 422],
        [/units_out_of_range/, "Give between 1 and 5,000 units.", 422],
        [/reason_needed/, "Say why, in a few words. The business's audit log keeps it.", 422],
        [/give_pack_units|function .* does not exist|PGRST202/, "Giving units switches on after migration 0221 is run.", 503],
      ];
      const hit = said.find(([re]) => re.test(error.message) || re.test(String((error as { code?: string }).code ?? "")));
      return NextResponse.json({ error: hit?.[1] ?? "That did not go through." }, { status: hit?.[2] ?? 500 });
    }
    return NextResponse.json(data);
  }

  if (body.action === "set_manager" || body.action === "remove_manager") {
    if (!body.businessId) return NextResponse.json({ error: "Pick a business." }, { status: 422 });
    if (body.action === "remove_manager") {
      const { error } = await db.from("account_manager").delete().eq("business_id", body.businessId);
      if (error) return NextResponse.json({ error: "That did not go through." }, { status: 500 });
    } else {
      const name = (body.name ?? "").trim();
      const whatsapp = (body.whatsapp ?? "").replace(/[\s-]/g, "").replace(/^0/, "+233");
      if (name.length < 2 || name.length > 60) return NextResponse.json({ error: "Their name, as the business will see it, like Ama K." }, { status: 422 });
      if (!/^\+[1-9][0-9]{7,14}$/.test(whatsapp)) return NextResponse.json({ error: "Their WhatsApp number with the country code, like +233 24 000 0000." }, { status: 422 });
      const { error } = await db
        .from("account_manager")
        .upsert({ business_id: body.businessId, name, whatsapp, assigned_by: admin.personId, assigned_at: new Date().toISOString() }, { onConflict: "business_id" });
      if (error) return NextResponse.json({ error: "That did not go through." }, { status: 500 });
    }
    await db.from("audit_log").insert({ business_id: body.businessId, actor_person_id: admin.personId, action: `account_manager.${body.action === "set_manager" ? "set" : "removed"}`, entity_type: "business", entity_id: body.businessId, detail: { name: body.name ?? null } });
    return NextResponse.json({ done: true });
  }

  return NextResponse.json({ error: "We could not tell what to do." }, { status: 422 });
}

export const POST = withAuthority("admin/billing", "POST", handlePOST);
