// The setup desk, for Ascend (round 6, S1): write the quote for a request
// (lines, what is and is not included, what the owner provides, an
// estimate for this job), or decline it with a reason the owner reads.
// Only a platform admin (not a moderator) sets a price; the database checks
// it again (write_setup_quote, decline_setup_request, 0159).

import { NextRequest, NextResponse } from "next/server";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

export const dynamic = "force-dynamic";

interface Body {
  action?: "write_quote" | "decline";
  requestId?: string;
  title?: string;
  lines?: Array<{ label?: string; amount?: number | string; detail?: string }>;
  included?: string[];
  excluded?: string[];
  ownerProvides?: string[];
  estimate?: string;
  heldDays?: number;
  reason?: string;
}

const strings = (x: unknown, max: number) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string").map((s) => s.trim()).filter(Boolean).slice(0, max) : []);

async function handlePOST(request: NextRequest) {
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (admin.role !== "admin") return NextResponse.json({ error: "Only a platform admin can quote or decline." }, { status: 403 });
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through." }, { status: 400 });
  }
  if (!body.requestId) return NextResponse.json({ error: "We could not tell which request." }, { status: 422 });
  const db = supabaseServer();

  if (body.action === "write_quote") {
    const lines = (Array.isArray(body.lines) ? body.lines : []).slice(0, 8).map((l) => ({
      label: String(l.label ?? "").trim(),
      amount: String(Number(l.amount)),
      detail: String(l.detail ?? "").trim(),
    }));
    const { data, error } = await db.rpc("write_setup_quote", {
      p: {
        admin_person_id: admin.personId,
        request_id: body.requestId,
        title: (body.title ?? "").trim().slice(0, 80),
        lines,
        included: strings(body.included, 12),
        excluded: strings(body.excluded, 12),
        owner_provides: strings(body.ownerProvides, 8),
        estimate: (body.estimate ?? "").trim().slice(0, 120),
        held_days: String(Number.isInteger(body.heldDays) ? body.heldDays : 7),
      },
    });
    if (error) {
      const said: Array<[RegExp, string, number]> = [
        [/quote_needs_lines/, "Add at least one line, and no more than eight.", 422],
        [/quote_line_invalid/, "Each line needs a name of 2 to 80 letters and an amount of zero or more.", 422],
        [/quote_total_zero/, "The total must be more than zero.", 422],
        [/quote_scope_invalid/, "Say what is included (1 to 12 lines), an estimate for this job, and hold it 1 to 14 days.", 422],
        [/request_not_open/, "This request has moved on. Refresh the page.", 409],
        [/request_not_found/, "We could not find that request.", 404],
        [/admin_only/, "Only a platform admin can quote.", 403],
      ];
      const hit = said.find(([re]) => re.test(error.message));
      return NextResponse.json({ error: hit?.[1] ?? "That did not go through." }, { status: hit?.[2] ?? 500 });
    }
    return NextResponse.json({ quote: (data as { reference: string }).reference });
  }

  if (body.action === "decline") {
    const { error } = await db.rpc("decline_setup_request", {
      p: { admin_person_id: admin.personId, request_id: body.requestId, reason: (body.reason ?? "").trim().slice(0, 300) },
    });
    if (error) {
      if (/say_why/.test(error.message)) return NextResponse.json({ error: "Tell the owner why in 10 to 300 letters. They read it." }, { status: 422 });
      if (/request_not_open/.test(error.message)) return NextResponse.json({ error: "This request has moved on. Refresh the page." }, { status: 409 });
      if (/admin_only/.test(error.message)) return NextResponse.json({ error: "Only a platform admin can decline." }, { status: 403 });
      return NextResponse.json({ error: "That did not go through." }, { status: 500 });
    }
    return NextResponse.json({ declined: true });
  }

  return NextResponse.json({ error: "We could not tell what to do." }, { status: 422 });
}

export const POST = withAuthority("admin/setup", "POST", handlePOST);
