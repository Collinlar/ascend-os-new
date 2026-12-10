import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { chooseBusiness } from "@/lib/auth/current-business";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

// Claims a package Ascend prepared before the business was on Ascend (0194):
// the database makes the business, its setup request and the quote in one
// go, and only for the WhatsApp number it was prepared for.
async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number again to pick up where you left off." }, { status: 401 });
  }
  let body: { token?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }
  const token = typeof body.token === "string" && /^[0-9a-f]{64}$/.test(body.token) ? body.token : null;
  if (!token) return NextResponse.json({ error: "This link is not complete. Open it again from your WhatsApp." }, { status: 422 });

  const { data, error } = await supabaseServer().rpc("claim_package_prospect", { p: { token, person_id: personId } });
  if (error) {
    const m = error.message;
    const ends = /prospect_other_number: (\d{2})/.exec(m)?.[1];
    if (ends) return NextResponse.json({ error: `This was prepared for the WhatsApp number ending ${ends}. Sign in with that number to open it.`, otherNumber: true }, { status: 403 });
    if (/prospect_claimed/.test(m)) return NextResponse.json({ error: "This has been opened already. Sign in to see your business." }, { status: 409 });
    if (/prospect_withdrawn/.test(m)) return NextResponse.json({ error: "Ascend took this offer back. Ask your Ascend contact on WhatsApp for a new one." }, { status: 410 });
    if (/prospect_expired/.test(m)) return NextResponse.json({ error: "This offer has run out. Ask your Ascend contact on WhatsApp for a new link." }, { status: 410 });
    if (/prospect_not_found/.test(m)) return NextResponse.json({ error: "We could not find this offer. Open the link again from your WhatsApp." }, { status: 404 });
    if (/package_not_approved|package_below_floor|package_above_list|not_in_the_price_book|admin_only/.test(m)) {
      return NextResponse.json({ error: "Ascend needs to refresh this offer before you can open it. Nothing was created. Ask your Ascend contact on WhatsApp." }, { status: 409 });
    }
    return NextResponse.json({ error: "We could not set up your business just now. Nothing was created. Tap again in a moment." }, { status: 500 });
  }
  const r = data as { business_id: string; setup_sku: string };
  chooseBusiness(r.business_id);
  return NextResponse.json({ businessId: r.business_id, href: `/billing/ask/${r.setup_sku}` });
}

export const POST = withAuthority("claim", "POST", handlePOST);
