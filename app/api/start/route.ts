// A field partner's sign-up link (round 7, F2): /start?agent=AG-XXXXX keeps
// the Agent ID in a cookie for 14 days and opens sign-up. When the merchant
// creates their business, the partner is credited (attribute_business,
// 0165), once and only if the partner is active. The cookie holds nothing
// but the Agent ID.

import { NextRequest, NextResponse } from "next/server";
import { withAuthority } from "@/lib/authority/with-authority";
import { AGENT_COOKIE } from "@/lib/partners/attribution";

export const dynamic = "force-dynamic";

async function handleGET(request: NextRequest) {
  const url = new URL(request.url);
  const code = (url.searchParams.get("agent") ?? "").trim().toUpperCase();
  const res = NextResponse.redirect(new URL("/onboarding", url.origin));
  if (/^AG-[A-HJ-NP-Z2-9]{5}$/.test(code)) {
    res.cookies.set(AGENT_COOKIE, code, { httpOnly: true, sameSite: "lax", secure: url.protocol === "https:", maxAge: 14 * 86400, path: "/" });
  }
  return res;
}

export const GET = withAuthority("start", "GET", handleGET);
