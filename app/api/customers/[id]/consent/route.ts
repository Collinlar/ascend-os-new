// Recording that a customer agreed to marketing, or changed their mind.
//
// The record is the point. customer.marketing_consent is a boolean and a
// boolean cannot answer "were you allowed to message them in March": flip it
// back and the evidence is gone. Under the Ghana Data Protection Act a
// business has to be able to show that consent was given, so every change
// leaves a row behind (SEC-011).

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

export const dynamic = "force-dynamic";

async function handlePOST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json(
      { error: "Your session timed out. Verify your WhatsApp number to continue." },
      { status: 401 }
    );
  }

  let body: { granted?: boolean; channel?: string; method?: string; note?: string; attested?: boolean };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }

  const db = supabaseServer();
  // A preference is recorded with how it was given (Customers spec v1.0,
  // 11.2): the channel it covers, how the customer told the business, and
  // the team member who says so. A bare "they agreed" is not evidence.
  const CHANNELS = ["whatsapp", "sms", "email"];
  const METHODS = ["in_person", "whatsapp_message", "phone_call", "paper_form"];
  const channel = body.channel ?? "";
  const method = body.method ?? "";
  if (!CHANNELS.includes(channel)) {
    return NextResponse.json({ error: "Pick the channel this covers: WhatsApp, SMS or email." }, { status: 422 });
  }
  if (!METHODS.includes(method)) {
    return NextResponse.json({ error: "Say how they told you: in person, on WhatsApp, on a call or on a paper form." }, { status: 422 });
  }
  if (body.granted !== false && body.attested !== true) {
    return NextResponse.json({ error: "Confirm that the customer told you this themselves." }, { status: 422 });
  }
  const note = (body.note ?? "").trim().slice(0, 300);

  const membership = await activeMembership<{ id: string; business_id: string }>(personId, "id, business_id");
  if (!membership) {
    return NextResponse.json(
      { error: "You do not have access to a business yet." },
      { status: 403 }
    );
  }

  const { data: customer } = await db
    .from("customer")
    .select("id")
    .eq("id", params.id)
    .eq("business_id", membership.business_id)
    .maybeSingle();
  if (!customer) {
    return NextResponse.json({ error: "We could not find them." }, { status: 404 });
  }

  // A standing agreement recorded without how it was given (the old button,
  // or carried over from the flag) is closed and replaced by this one, so
  // the history shows both rather than this one being silently ignored.
  let replaces: string | null = null;
  if (body.granted !== false) {
    const { data: standing } = await db
      .from("consent_record")
      .select("id, source, evidence")
      .eq("business_id", membership.business_id)
      .eq("customer_id", params.id)
      .eq("purpose", "marketing")
      .is("withdrawn_at", null)
      .maybeSingle();
    const ev = (standing?.evidence ?? {}) as Record<string, unknown>;
    if (standing && standing.source !== "shop_checkout" && !("method" in ev)) {
      const { error: closeError } = await db.rpc("record_consent", {
        p: { business_id: membership.business_id, customer_id: params.id, purpose: "marketing", granted: false, source: "replaced_by_new_record" },
      });
      if (closeError) {
        console.error("consent replace failed:", closeError.message);
        return NextResponse.json({ error: "We could not save that just now. Nothing was changed. Tap again in a moment." }, { status: 500 });
      }
      replaces = standing.id as string;
    }
  }

  const { data, error } = await db.rpc("record_consent", {
    p: {
      business_id: membership.business_id,
      customer_id: params.id,
      purpose: "marketing",
      granted: body.granted !== false,
      channel,
      // Who said so, how and when. A merchant recording a customer's choice
      // is a different kind of evidence from the customer ticking it
      // themselves, and the record should not pretend otherwise.
      source: "merchant_recorded",
      evidence: {
        method,
        note: note || null,
        attested_by_membership: membership.id,
        recorded_by_person: personId,
        notice: "customers-preferences-v1",
        ...(replaces ? { replaces } : {}),
        at: new Date().toISOString(),
      },
    },
  });

  if (error) {
    console.error("consent failed:", error.message);
    return NextResponse.json(
      { error: "We could not save that just now. Tap again in a moment." },
      { status: 500 }
    );
  }

  return NextResponse.json({ granted: data.granted });
}

export const POST = withAuthority("customers/[id]/consent", "POST", handlePOST);
