import { notFound } from "next/navigation";
import { currentAdmin } from "@/lib/auth/admin";
import { codeDelivery } from "@/lib/auth/otp";
import { supabaseServer } from "@/lib/supabase";
import { EmptyState, PageHeader, PageShell } from "@/components/shell/Page";
import SignInCodes, { type WaitingCode } from "@/components/admin/SignInCodes";

export const dynamic = "force-dynamic";

// Sign-in codes (Collins, 21 Dec). Until the WhatsApp provider is connected,
// a code someone asks for waits here (otp_challenge.relay_code, 0227) and
// Ascend's team sends it on WhatsApp by hand. Admins and moderators only:
// a code opens the account it was asked for, so sales people do not see it.

export default async function SignInCodesPage() {
  const admin = await currentAdmin();
  if (!admin) notFound();
  const delivery = codeDelivery();
  const db = supabaseServer();
  const now = new Date().toISOString();

  const { data, error } = await db
    .from("otp_challenge")
    .select("id, phone_e164, relay_code, created_at, expires_at, relayed_at, relayer:relayed_by(full_name)")
    .not("relay_code", "is", null)
    .is("consumed_at", null)
    .gt("expires_at", now)
    .order("created_at", { ascending: false })
    .limit(100);

  const rows = (data ?? []) as Array<{
    id: string;
    phone_e164: string;
    relay_code: string;
    created_at: string;
    expires_at: string;
    relayed_at: string | null;
    relayer: { full_name: string | null } | Array<{ full_name: string | null }> | null;
  }>;

  // Whether the number already has an account, so the team knows who to expect.
  const phones = Array.from(new Set(rows.map((r) => r.phone_e164)));
  const people = phones.length
    ? ((await db.from("person").select("phone_e164, full_name").in("phone_e164", phones)).data ?? [])
    : [];
  const nameOf = new Map(people.map((p) => [p.phone_e164 as string, (p.full_name as string | null) ?? null]));

  // Only the newest code for a number works; older ones are shown as replaced.
  const newest = new Map<string, string>();
  for (const r of rows) if (!newest.has(r.phone_e164)) newest.set(r.phone_e164, r.id);

  const codes: WaitingCode[] = rows.map((r) => {
    const relayer = Array.isArray(r.relayer) ? r.relayer[0] : r.relayer;
    return {
      id: r.id,
      phone: r.phone_e164,
      code: r.relay_code,
      askedAt: r.created_at,
      expiresAt: r.expires_at,
      sentAt: r.relayed_at,
      sentBy: relayer?.full_name ?? null,
      person: nameOf.has(r.phone_e164) ? nameOf.get(r.phone_e164) ?? "Someone with no name yet" : null,
      replaced: newest.get(r.phone_e164) !== r.id,
    };
  });

  const intro =
    delivery === "manual"
      ? "Codes people asked for, waiting for Ascend to send them on WhatsApp. Send each one only to the number shown. The newest code for a number is the one that works."
      : delivery === "whatsapp"
        ? "WhatsApp now sends codes on its own. Codes asked for before the switch show here until they expire."
        : "This server shows codes on screen (development), so nothing waits here.";

  return (
    <PageShell>
      <PageHeader title="Sign-in codes" intro={intro} />
      {error && /relay_code/.test(error.message) ? (
        <EmptyState title="Migration 0227 has not been run yet." detail="Until it is, nobody can be sent a code by hand. Run 0227_manual_sign_in_codes.sql, then refresh." />
      ) : error ? (
        <EmptyState title="We could not read the codes just now." detail="Refresh the page in a moment." />
      ) : (
        <SignInCodes codes={codes} />
      )}
    </PageShell>
  );
}
