import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { marketplace, verify } from "@/lib/discover/marketplace";

export const dynamic = "force-dynamic";

async function handleGET(request: NextRequest) {
  try {
    const { shelves, ...response } = await marketplace(Object.fromEntries(request.nextUrl.searchParams));
    return NextResponse.json(response, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Search is temporarily unavailable." }, { status: 503 });
  }
}

async function handlePOST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const event = verify(body?.ticket);
  if (!event) return NextResponse.json({ recorded: false }, { status: 400 });
  const db = supabaseServer();
  if (event.intent && body.action === "search") {
    const { id, intent, has_query, has_area, results } = event;
    const { error } = await db.from("discover_search_event").insert({ id, intent, has_query, has_area, results });
    return NextResponse.json({ recorded: !error });
  }
  if (
    !event.listing ||
    !["click", "impression"].includes(body.action) ||
    (event.campaign && process.env.DISCOVER_PAID_ENABLED !== "true")
  )
    return NextResponse.json({ recorded: false });
  const ref = randomBytes(16).toString("hex");
  const { data } = await db.rpc("discover_interact", {
    p_card: event.id,
    p_listing: event.listing,
    p_campaign: event.campaign,
    p_action: body.action,
    p_ref: ref,
  });
  return NextResponse.json({ recorded: data === true, ref: data && body.action === "click" ? ref : undefined });
}

export const GET = withAuthority("discover", "GET", handleGET);
export const POST = withAuthority("discover", "POST", handlePOST);
