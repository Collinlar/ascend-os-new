// Reporting a field partner (round 7, F5), from the verify page.
//
// Public: no account needed. Signed in, the report carries the person and,
// if they belong to it, their current business; a serious report from them
// pauses the partner at once (the database decides). Signed out, an
// anonymous cookie (kept only as a hash) and an optional number limit it to
// 3 a day, and a serious report waits for Ascend to pause.

import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "crypto";
import { supabaseServer } from "@/lib/supabase";
import { normalizePhone } from "@/lib/auth/phone";
import { currentPersonId } from "@/lib/auth/session";
import { currentBusinessChoice } from "@/lib/auth/current-business";
import { withAuthority } from "@/lib/authority/with-authority";
import { COMPLAINT_KINDS, PARTNER_REPORTER_COOKIE } from "@/lib/partners/complaints";

export const dynamic = "force-dynamic";

interface Body {
  agentCode?: string;
  category?: string;
  detail?: string;
  phone?: string;
}

const KINDS = new Set<string>(COMPLAINT_KINDS.map((k) => k.key));

async function handlePOST(request: NextRequest) {
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap send again." }, { status: 400 });
  }
  if (!body.category || !KINDS.has(body.category)) return NextResponse.json({ error: "Pick what happened, then send." }, { status: 422 });
  const detail = (body.detail ?? "").trim();
  if (detail.length < 10) return NextResponse.json({ error: "Tell us what happened in a sentence or two." }, { status: 422 });
  if (detail.length > 1000) return NextResponse.json({ error: "Keep it under 1,000 characters. The main points are enough." }, { status: 422 });
  let phone: string | null = null;
  if ((body.phone ?? "").trim()) {
    const p = normalizePhone(body.phone as string);
    if (!p.ok || !p.e164) return NextResponse.json({ error: p.error }, { status: 422 });
    phone = p.e164;
  }

  const personId = await currentPersonId();
  const existing = request.cookies.get(PARTNER_REPORTER_COOKIE)?.value;
  const raw = existing && /^[a-f0-9]{32}$/.test(existing) ? existing : randomBytes(16).toString("hex");
  const reporterKey = createHash("sha256").update("partner-report:" + raw).digest("hex");

  const { data, error } = await supabaseServer().rpc("report_field_partner", {
    p: {
      agent_code: (body.agentCode ?? "").trim().toUpperCase().slice(0, 12),
      category: body.category,
      detail,
      reporter_person_id: personId ?? "",
      business_id: personId ? currentBusinessChoice() ?? "" : "",
      reporter_key: personId ? "" : reporterKey,
      reporter_phone: phone ?? "",
    },
  });
  if (error) {
    const said: Array<[RegExp, string, number]> = [
      [/agent_not_found/, "No Ascend partner has this Agent ID. Tell Ascend on WhatsApp instead.", 404],
      [/cannot_report_yourself/, "You cannot report yourself.", 422],
      [/say_what_happened/, "Tell us what happened in a sentence or two.", 422],
      [/function .* does not exist|Could not find the function/i, "Reporting here switches on after this week's update. Tell Ascend on WhatsApp for now.", 503],
    ];
    const hit = said.find(([re]) => re.test(error.message));
    return NextResponse.json({ error: hit?.[1] ?? "Your report did not go through. Nothing was sent. Tap send again." }, { status: hit?.[2] ?? 500 });
  }
  const out = data as { status: string; serious?: boolean; paused?: boolean };
  const response =
    out.status === "limited"
      ? NextResponse.json({ error: "You have sent 3 reports today. We have all of them, and a person at Ascend will read each one." }, { status: 429 })
      : NextResponse.json({ ok: true, serious: !!out.serious, paused: !!out.paused });
  if (!personId && raw !== existing) {
    response.cookies.set(PARTNER_REPORTER_COOKIE, raw, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/api/partners/report",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return response;
}

export const POST = withAuthority("partners/report", "POST", handlePOST);
