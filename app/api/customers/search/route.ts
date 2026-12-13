// Finding a customer to write a follow-up about (Customers spec v1.0, 8.2).
// Names and the last digits of a number only; the same search as the
// directory, inside this business.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { withAuthority } from "@/lib/authority/with-authority";
import { loadDirectory } from "@/lib/customers/directory";

export const dynamic = "force-dynamic";

async function handleGET(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Sign in again." }, { status: 401 });
  const membership = await activeMembership<{ business_id: string }>(personId);
  if (!membership) return NextResponse.json({ error: "You do not have access to a business yet." }, { status: 403 });
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 60);
  if (q.length < 2) return NextResponse.json({ customers: [] });
  try {
    const found = await loadDirectory(membership.business_id, { query: q, filter: "everyone", page: 1, pageSize: 8 });
    return NextResponse.json({
      customers: found.rows.map((c) => ({ id: c.id, name: c.name, hint: c.phone ? `ends ${c.phone.slice(-4)}` : c.email ? "email only" : "no number" })),
    });
  } catch {
    return NextResponse.json({ error: "We could not search your customers just now. Try again in a moment." }, { status: 503 });
  }
}

export const GET = withAuthority("customers/search", "GET", handleGET);
