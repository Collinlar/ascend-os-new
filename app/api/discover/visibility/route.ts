import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

async function handlePOST(request: NextRequest) {
  const person = await currentPersonId();
  const body = await request.json().catch(() => null);
  const member =
    person &&
    (await activeMembership<{ id: string; business_id: string; role: { key: string } | null }>(
      person,
      "id, business_id, role:role_id(key)",
    ));
  if (!member || member.business_id !== body?.businessId || !["owner", "manager"].includes(member.role?.key ?? "")) {
    return NextResponse.json({ error: "Only the owner or a manager can change Discover visibility." }, { status: 403 });
  }
  if (typeof body.products !== "boolean" || typeof body.services !== "boolean") {
    return NextResponse.json({ error: "Choose which offerings to include." }, { status: 422 });
  }
  const { error } = await supabaseServer().from("discover_preferences").upsert({
    business_id: member.business_id,
    changed_by: member.id,
    changed_at: new Date().toISOString(),
    products: body.products,
    services: body.services,
  });
  return error
    ? NextResponse.json({ error: "Visibility could not be saved." }, { status: 503 })
    : NextResponse.json({ ok: true });
}
export const POST = withAuthority("discover/visibility", "POST", handlePOST);
