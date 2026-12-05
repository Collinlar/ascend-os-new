// Field partners, for Ascend (round 7, F1): create a partner from a WhatsApp
// number, record the identity check (the document type, never the number),
// training and a photo, and activate, pause or switch them off. Platform
// admins only; the database checks it again (0164). Commission rates (F4,
// 0167) are set here too, a new version from now on, and payouts and
// complaints (F5, 0168).

import { NextRequest, NextResponse } from "next/server";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { handOffEnded } from "@/lib/partners/handoff";

export const dynamic = "force-dynamic";

interface Body {
  action?: "create" | "update" | "photo" | "status" | "set_rule" | "prepare_payout" | "approve_payout" | "record_paid" | "cancel_payout" | "decide_complaint" | "hand_off";
  /** Payouts and complaints (F5). */
  payoutId?: string;
  payTo?: string;
  momoReference?: string;
  complaintId?: string;
  outcome?: "upheld" | "not_upheld";
  /** set_rule (F4): a new version of an offer's commission rate. */
  sku?: string;
  acquisitionKind?: "percent" | "fixed" | "";
  acquisitionValue?: number | string;
  activationKind?: "percent" | "fixed" | "";
  activationValue?: number | string;
  cap?: number | string;
  note?: string;
  partnerId?: string;
  phone?: string;
  fullName?: string;
  displayName?: string;
  territory?: string;
  identityDocument?: string;
  trained?: boolean;
  /** photo: a JPEG as a data URL, already made small in the browser. */
  photo?: string;
  status?: "active" | "paused" | "inactive";
  reason?: string;
}

const MAX_PHOTO = 1_500_000;

async function handlePOST(request: NextRequest) {
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (admin.role !== "admin") return NextResponse.json({ error: "Only a platform admin can manage field partners." }, { status: 403 });
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through." }, { status: 400 });
  }
  const db = supabaseServer();
  const said = (message: string, map: Array<[RegExp, string, number]>) => {
    const hit = map.find(([re]) => re.test(message));
    return NextResponse.json({ error: hit?.[1] ?? "That did not go through." }, { status: hit?.[2] ?? 500 });
  };

  if (body.action === "create") {
    const { data, error } = await db.rpc("create_field_partner", {
      p: {
        admin_person_id: admin.personId,
        phone: (body.phone ?? "").replace(/\s/g, ""),
        full_name: (body.fullName ?? "").trim().slice(0, 80),
        display_name: (body.displayName ?? "").trim().slice(0, 60),
        territory: (body.territory ?? "").trim().slice(0, 80),
      },
    });
    if (error) {
      return said(error.message, [
        [/phone_invalid/, "The WhatsApp number needs its country code, like +233 24 123 4567.", 422],
        [/name_invalid/, "Their full name, 2 to 80 letters.", 422],
        [/already_a_partner/, "This person is already a partner.", 409],
        [/field_partner_territory_check/, "Say where they work, like Kumasi, Adum.", 422],
        [/field_partner_name_check/, "The name merchants see, 2 to 60 letters.", 422],
        [/function .* does not exist|Could not find the function/, "This needs this week's update (0164).", 503],
      ]);
    }
    return NextResponse.json({ agentCode: (data as { agent_code: string }).agent_code });
  }

  // Round 7, F4: a new commission rate for an offer, from now on (0167).
  if (body.action === "set_rule") {
    const v = (x: unknown) => (x === undefined || x === null || x === "" ? "" : String(Number(x)));
    const { data, error } = await db.rpc("set_commission_rule", {
      p: {
        admin_person_id: admin.personId,
        sku: (body.sku ?? "").trim(),
        acquisition_kind: body.acquisitionKind ?? "",
        acquisition_value: body.acquisitionKind ? v(body.acquisitionValue) : "",
        activation_kind: body.activationKind ?? "",
        activation_value: body.activationKind ? v(body.activationValue) : "",
        cap: v(body.cap),
        note: (body.note ?? "").trim().slice(0, 300),
      },
    });
    if (error) {
      return said(error.message, [
        [/admin_only/, "Only a platform admin can change a rate.", 403],
        [/offer_not_found/, "Pick an offer from the price book.", 422],
        [/say_why/, "Say why the rate changes, at least 8 characters. It is kept with the rate.", 422],
        [/rate_out_of_range|invalid input syntax/, "A percent from 0.01 to 50, or an amount up to GHS 5,000. A cap above nothing.", 422],
        [/function .* does not exist|Could not find the function/, "Rates switch on after this week's update (0167).", 503],
      ]);
    }
    return NextResponse.json({ version: (data as { version: number }).version });
  }

  // Round 7, F5: payouts with two people (0168). One admin prepares, a
  // different admin approves, then whoever paid by MoMo records it.
  const PAYOUT_ERRORS: Array<[RegExp, string, number]> = [
    [/admin_only/, "Only a platform admin can handle payouts.", 403],
    [/partner_not_found/, "We could not find that partner.", 404],
    [/payout_not_found/, "We could not find that payout.", 404],
    [/partner_paused/, "This partner is paused. Nothing is paid until Ascend reactivates them.", 409],
    [/payout_already_open/, "This partner already has a payout being prepared or approved. Finish or cancel it first.", 409],
    [/pay_to_invalid|pay_to_check/, "The MoMo number needs its country code, like +233 24 123 4567.", 422],
    [/nothing_payable/, "Nothing is ready to pay yet. Amounts are held 14 days, and refunds come off first.", 409],
    [/same_person/, "Someone else must approve a payout you prepared.", 403],
    [/payout_not_prepared/, "This payout is not waiting for approval.", 409],
    [/payout_not_approved/, "Record the payment only after a second admin approves it.", 409],
    [/payout_not_open/, "This payout is already paid or cancelled.", 409],
    [/reference_needed/, "Type the MoMo reference, at least 4 characters.", 422],
    [/reference_already_used/, "That MoMo reference is already on another payout. Check it against the statement.", 409],
    [/say_why/, "Say why, at least 8 characters. It is kept on the record.", 422],
    [/function .* does not exist|Could not find the function/i, "Payouts switch on after this week's update (0168).", 503],
  ];
  if (body.action === "prepare_payout" || body.action === "approve_payout" || body.action === "record_paid" || body.action === "cancel_payout") {
    const fnName = {
      prepare_payout: "prepare_commission_payout",
      approve_payout: "approve_commission_payout",
      record_paid: "record_commission_paid",
      cancel_payout: "cancel_commission_payout",
    }[body.action];
    const p =
      body.action === "prepare_payout"
        ? { admin_person_id: admin.personId, partner_id: body.partnerId ?? "", pay_to: (body.payTo ?? "").replace(/[\s-]/g, "").replace(/^0/, "+233") }
        : { admin_person_id: admin.personId, payout_id: body.payoutId ?? "", momo_reference: (body.momoReference ?? "").trim().slice(0, 60), reason: (body.reason ?? "").trim().slice(0, 300) };
    const { data, error } = await db.rpc(fnName, { p });
    if (error) return said(error.message, PAYOUT_ERRORS);
    return NextResponse.json({ status: (data as { status: string }).status, reference: (data as { reference: string }).reference });
  }

  // Round 7, F6: hand businesses whose 30 days ended to Merchant Success now
  // (the relay does it every tick).
  if (body.action === "hand_off") {
    return NextResponse.json(await handOffEnded(200));
  }

  if (body.action === "decide_complaint") {
    const { data, error } = await db.rpc("decide_partner_complaint", {
      p: { admin_person_id: admin.personId, complaint_id: body.complaintId ?? "", outcome: body.outcome ?? "", note: (body.note ?? "").trim().slice(0, 600) },
    });
    if (error) {
      return said(error.message, [
        [/admin_only/, "Only a platform admin can decide a complaint.", 403],
        [/complaint_not_found/, "We could not find that complaint.", 404],
        [/already_decided/, "This complaint is already decided.", 409],
        [/outcome_unknown/, "Pick upheld or not upheld.", 422],
        [/say_why/, "Say what you found, at least 8 characters. It is kept on the partner's record.", 422],
        [/function .* does not exist|Could not find the function/i, "Complaints switch on after this week's update (0168).", 503],
      ]);
    }
    return NextResponse.json({ status: (data as { status: string }).status });
  }

  if (!body.partnerId) return NextResponse.json({ error: "We could not tell which partner." }, { status: 422 });

  if (body.action === "photo") {
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(body.photo ?? "");
    if (!m) return NextResponse.json({ error: "Choose a photo of their face." }, { status: 422 });
    const bytes = Buffer.from(m[1], "base64");
    if (bytes.byteLength > MAX_PHOTO || bytes[0] !== 0xff || bytes[1] !== 0xd8) return NextResponse.json({ error: "That photo could not be used. Choose another." }, { status: 422 });
    const path = `partners/${body.partnerId}/photo-${crypto.randomUUID()}.jpg`;
    const { error: up } = await db.storage.from("reports").upload(path, bytes, { contentType: "image/jpeg", upsert: false });
    if (up) return NextResponse.json({ error: "The photo did not upload. Try again in a moment." }, { status: 502 });
    const { error } = await db.rpc("update_field_partner", { p: { admin_person_id: admin.personId, partner_id: body.partnerId, photo_path: path } });
    if (error) {
      await db.storage.from("reports").remove([path]);
      return said(error.message, [[/partner_not_found/, "We could not find that partner.", 404]]);
    }
    return NextResponse.json({ photo: true });
  }

  if (body.action === "update") {
    const p: Record<string, unknown> = { admin_person_id: admin.personId, partner_id: body.partnerId };
    if (body.displayName !== undefined) p.display_name = body.displayName.trim().slice(0, 60);
    if (body.territory !== undefined) p.territory = body.territory.trim().slice(0, 80);
    if (body.identityDocument) p.identity_document = body.identityDocument;
    if (body.trained) p.trained = true;
    const { error } = await db.rpc("update_field_partner", { p });
    if (error) {
      return said(error.message, [
        [/field_partner_document_check/, "Choose the document you checked.", 422],
        [/field_partner_territory_check/, "Say where they work, like Kumasi, Adum.", 422],
        [/field_partner_name_check/, "The name merchants see, 2 to 60 letters.", 422],
        [/partner_not_found/, "We could not find that partner.", 404],
      ]);
    }
    return NextResponse.json({ updated: true });
  }

  if (body.action === "status") {
    const { error } = await db.rpc("set_field_partner_status", {
      p: { admin_person_id: admin.personId, partner_id: body.partnerId, status: body.status ?? "", reason: (body.reason ?? "").trim().slice(0, 300) },
    });
    if (error) {
      return said(error.message, [
        [/needs_identity_check/, "Record the identity check first.", 422],
        [/needs_training/, "Record their training first.", 422],
        [/needs_photo/, "Add their photo first. Merchants check it before letting them in.", 422],
        [/say_why/, "Say why, in a few words. It is kept on their record.", 422],
        [/partner_not_found/, "We could not find that partner.", 404],
      ]);
    }
    return NextResponse.json({ status: body.status });
  }

  return NextResponse.json({ error: "We could not tell what to do." }, { status: 422 });
}

export const POST = withAuthority("admin/partners", "POST", handlePOST);
