import { notFound } from "next/navigation";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { EmptyState, PageHeader, PageShell } from "@/components/shell/Page";
import VerificationDesk, { type DeskRequest } from "@/components/admin/VerificationDesk";
import type { PhotoRole } from "@/lib/verification";

export const dynamic = "force-dynamic";

// Verification desk (0229, Collins 21 Dec). Verified means Ascend has checked
// the owner's Ghana Card and the business TIN; a Registrar-General
// certificate, when sent, marks it a registered business too. Verifying adds
// 40 to Trust and shows the verified mark on the shop, shared documents and
// campaigns. Moderators can look; only admins decide (the database checks).

type Raw = Record<string, unknown>;
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

function toRow(r: Raw): DeskRequest {
  const member = one(r.member as { person: { full_name: string | null; phone_e164: string | null } | Array<{ full_name: string | null; phone_e164: string | null }> | null } | null);
  const person = one(member?.person ?? null);
  const reviewer = one(r.reviewer as { full_name: string | null } | null);
  const business = one(r.business as { name: string } | null);
  return {
    id: String(r.id),
    businessId: String(r.business_id),
    businessName: business?.name ?? "A business",
    status: r.status as DeskRequest["status"],
    cardName: String(r.card_name),
    card: String(r.ghana_card_number),
    tin: String(r.tin),
    registrationNumber: (r.registration_number as string | null) ?? null,
    registrationVerified: (r.registration_verified as boolean | null) ?? null,
    roles: ((r.files ?? []) as Array<{ role: PhotoRole }>).map((f) => f.role),
    sentBy: person?.full_name ?? null,
    sentByPhone: person?.phone_e164 ?? null,
    submittedAt: String(r.submitted_at),
    reviewedAt: (r.reviewed_at as string | null) ?? null,
    reviewedBy: reviewer?.full_name ?? null,
    reason: (r.reason as string | null) ?? null,
  };
}

export default async function VerifyDeskPage() {
  const admin = await currentAdmin();
  if (!admin) notFound();
  const db = supabaseServer();
  const cols = "id, business_id, status, card_name, ghana_card_number, tin, registration_number, registration_verified, files, submitted_at, reviewed_at, reason, business:business_id(name), member:submitted_by(person:person_id(full_name, phone_e164)), reviewer:reviewed_by(full_name)";
  const [waiting, decided] = await Promise.all([
    db.from("verification_request").select(cols).eq("status", "submitted").order("submitted_at", { ascending: true }).limit(100),
    db.from("verification_request").select(cols).neq("status", "submitted").order("reviewed_at", { ascending: false }).limit(30),
  ]);
  const intro = "Owners send their Ghana Card, a selfie holding it, and the business TIN. Check them here. Verifying adds 40 to Trust and shows the verified mark on their shop and documents.";
  if (waiting.error) {
    return (
      <PageShell>
        <PageHeader title="Verification" intro={intro} />
        <EmptyState title="This needs this week's update (0229)." detail="Owners can send documents once it has run." />
      </PageShell>
    );
  }
  return (
    <PageShell>
      <PageHeader title="Verification" intro={intro} />
      <VerificationDesk
        waiting={((waiting.data ?? []) as Raw[]).map(toRow)}
        decided={((decided.data ?? []) as Raw[]).map(toRow)}
        canDecide={admin.role === "admin"}
      />
    </PageShell>
  );
}
