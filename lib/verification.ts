// Business verification (0229, Collins 21 Dec 2026): verified means Ascend
// has checked the owner's Ghana Card (front, back, and a selfie holding it)
// and the business TIN. Free, once. A Registrar-General certificate, when the
// business has one, is checked too and marks the business as registered.
//
// Ghana Card numbers and photos are personal data (Data Protection Act 2012):
// they live in verification_request and the private 'verification' bucket,
// read only on the server, and shown only to the owner who sent them (as a
// masked number) and to Ascend's admins.

import { supabaseServer } from "@/lib/supabase";

export const VERIFY_BUCKET = "verification";
export const PHOTO_ROLES = ["card_front", "card_back", "selfie", "certificate"] as const;
export type PhotoRole = (typeof PHOTO_ROLES)[number];

export const PHOTO_LABEL: Record<PhotoRole, string> = {
  card_front: "Ghana Card, front",
  card_back: "Ghana Card, back",
  selfie: "You holding the card",
  certificate: "Registration certificate",
};

/** GHA-123456789-0, the form printed on every Ghana Card. Spaces and a missing dash are forgiven. */
export function normaliseCard(raw: string): string | null {
  const d = raw.toUpperCase().replace(/[^0-9A-Z]/g, "");
  const m = d.match(/^(?:GHA)?(\d{9})(\d)$/);
  return m ? `GHA-${m[1]}-${m[2]}` : null;
}

/** A GRA TIN for a company or sole trader (a letter and ten digits), or a Ghana Card PIN. */
export function normaliseTin(raw: string): string | null {
  const t = raw.toUpperCase().replace(/[\s-]/g, "");
  if (/^[CPGEQV]\d{10}$/.test(t)) return t;
  return normaliseCard(raw);
}

/** GHA-•••••6789-0: enough for the owner to recognise, not enough to copy. */
export function maskCard(card: string): string {
  return card.replace(/^GHA-(\d{5})(\d{4})-(\d)$/, "GHA-•••••$2-$3");
}

export type VerifyStatus = "submitted" | "verified" | "sent_back" | "revoked";

export interface OwnerVerification {
  /** business.identity_verification */
  identity: string;
  registration: string;
  latest: {
    status: VerifyStatus;
    submittedAt: string;
    reviewedAt: string | null;
    reason: string | null;
    card: string;
    registrationNumber: string | null;
    registrationVerified: boolean | null;
  } | null;
  /** False until 0229 has run. */
  ready: boolean;
}

export async function loadOwnerVerification(businessId: string): Promise<OwnerVerification> {
  const db = supabaseServer();
  const [biz, req] = await Promise.all([
    db.from("business").select("identity_verification, legal_registration_status").eq("id", businessId).maybeSingle(),
    db.from("verification_request")
      .select("status, submitted_at, reviewed_at, reason, ghana_card_number, registration_number, registration_verified")
      .eq("business_id", businessId)
      .order("submitted_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const r = req.data as Record<string, unknown> | null;
  return {
    identity: String(biz.data?.identity_verification ?? "unverified"),
    registration: String(biz.data?.legal_registration_status ?? "unverified"),
    ready: !req.error,
    latest: r
      ? {
          status: r.status as VerifyStatus,
          submittedAt: String(r.submitted_at),
          reviewedAt: (r.reviewed_at as string | null) ?? null,
          reason: (r.reason as string | null) ?? null,
          card: maskCard(String(r.ghana_card_number)),
          registrationNumber: (r.registration_number as string | null) ?? null,
          registrationVerified: (r.registration_verified as boolean | null) ?? null,
        }
      : null,
  };
}

/** What a database refusal means, in words for the person who tapped. */
export function verifyError(message: string): [string, number] {
  const m = message || "";
  if (m.includes("already_verified")) return ["Your business is already verified.", 409];
  if (m.includes("already_waiting")) return ["We already have your documents. We are checking them now.", 409];
  if (m.includes("card_number_invalid")) return ["A Ghana Card number looks like GHA-123456789-0.", 422];
  if (m.includes("tin_invalid")) return ["A TIN is a letter and ten numbers, like C0012345678, or your Ghana Card number.", 422];
  if (m.includes("card_name_needed")) return ["Write your name as it is on the card.", 422];
  if (m.includes("photo_missing: certificate")) return ["Add a photo of the registration certificate, or leave the registration number empty.", 422];
  if (m.includes("photo_missing")) return ["Add all three photos: the front of the card, the back, and you holding it.", 422];
  if (m.includes("files_invalid")) return ["One of the photos did not upload properly. Take it again.", 422];
  if (m.includes("permission") || m.includes("not_authorized") || m.includes("denied")) return ["Only the owner can send verification documents.", 403];
  if (m.includes("verification_request") || m.includes("submit_business_verification") || m.includes("does not exist")) return ["Verification switches on after this week's update.", 503];
  return ["That did not go through. Tap again.", 500];
}
