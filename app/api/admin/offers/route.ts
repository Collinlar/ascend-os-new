// Offers and delivery, for Ascend (round 5, K7): pause or resume an offer
// rule without a deploy, and mark a service Ascend prepared as delivered.
// Pausing stops new showings at once; what was bought is kept. Only a
// platform admin (not a moderator) may pause or resume. Every change is in
// the audit log.

import { NextRequest, NextResponse } from "next/server";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

export const dynamic = "force-dynamic";

interface Body {
  action?: "pause_rule" | "resume_rule" | "mark_delivered";
  ruleId?: string;
  orderId?: string;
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

  if (body.action === "pause_rule" || body.action === "resume_rule") {
    if (admin.role !== "admin") return NextResponse.json({ error: "Only a platform admin can pause or resume an offer." }, { status: 403 });
    if (!/^[TA][0-9]{2}$/.test(body.ruleId ?? "")) return NextResponse.json({ error: "We could not tell which offer." }, { status: 422 });
    const from = body.action === "pause_rule" ? "live" : "paused";
    const to = body.action === "pause_rule" ? "paused" : "live";
    // Only between live and paused: an offer waiting for its service is
    // never switched on from here.
    const { data, error } = await db
      .from("offer_rule")
      .update({ status: to, updated_at: new Date().toISOString() })
      .eq("id", body.ruleId as string)
      .eq("status", from)
      .select("id, status");
    if (error) return NextResponse.json({ error: "That did not go through." }, { status: 500 });
    if (!data || data.length === 0) {
      return NextResponse.json({ error: to === "live" ? "Only a paused offer can be resumed here." : "Only a live offer can be paused." }, { status: 409 });
    }
    await db.from("audit_log").insert({
      actor_person_id: admin.personId,
      action: `offer_rule.${to === "paused" ? "paused" : "resumed"}`,
      entity_type: "offer_rule",
      detail: { rule: body.ruleId, from, to, by: admin.name },
    });
    return NextResponse.json({ rule: body.ruleId, status: to });
  }

  if (body.action === "mark_delivered") {
    if (!body.orderId) return NextResponse.json({ error: "We could not tell which order." }, { status: 422 });
    const { data, error } = await db.rpc("record_ascend_delivery", { p: { admin_person_id: admin.personId, order_id: body.orderId } });
    if (error) {
      if (/package_needs_owner_acceptance/.test(error.message)) return NextResponse.json({ error: "This is accepted by the owner with their package's setup. It cannot be marked delivered before." }, { status: 409 });
      if (/order_not_preparing/.test(error.message)) return NextResponse.json({ error: "This order is not being prepared any more. Refresh the page." }, { status: 409 });
      if (/admin_only/.test(error.message)) return NextResponse.json({ error: "Only a platform admin can mark a delivery." }, { status: 403 });
      return NextResponse.json({ error: "That did not go through." }, { status: 500 });
    }
    return NextResponse.json(data);
  }

  return NextResponse.json({ error: "We could not tell what to do." }, { status: 422 });
}

export const POST = withAuthority("admin/offers", "POST", handlePOST);
