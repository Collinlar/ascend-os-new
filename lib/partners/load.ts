// Field partners (round 7, F1): Ascend's controlled activation network.
// The Control Center reads every partner; the public verify page reads only
// what field_partner_public (0164) returns. Photos sit in the private
// reports bucket and are shown through short-lived signed links.

import "server-only";

import { supabaseServer } from "@/lib/supabase";

export const DOCUMENTS: Array<{ key: string; label: string }> = [
  { key: "ghana_card", label: "Ghana Card" },
  { key: "passport", label: "Passport" },
  { key: "drivers_licence", label: "Driver's licence" },
  { key: "voters_id", label: "Voter's ID" },
];

export type PartnerStatus = "inactive" | "active" | "paused";

export interface Partner {
  id: string;
  agentCode: string;
  fullName: string;
  phone: string | null;
  displayName: string;
  territory: string;
  photoUrl: string | null;
  identityDocument: string | null;
  identityCheckedAt: string | null;
  trainedAt: string | null;
  status: PartnerStatus;
  statusReason: string | null;
  createdAt: string;
}

export async function signedPhotos(paths: string[], seconds = 600): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const { data } = await supabaseServer().storage.from("reports").createSignedUrls(paths, seconds);
  return new Map((data ?? []).filter((x) => x.signedUrl && x.path).map((x) => [x.path as string, x.signedUrl as string]));
}

/** Every partner, newest first. Null before 0164. */
export async function loadPartners(): Promise<Partner[] | null> {
  const { data, error } = await supabaseServer()
    .from("field_partner")
    .select("id, agent_code, display_name, territory, photo_path, identity_document, identity_checked_at, trained_at, status, status_reason, created_at, person:person_id(full_name, phone_e164)")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) return null;
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const photos = await signedPhotos(rows.map((r) => r.photo_path as string | null).filter((x): x is string => !!x));
  return rows.map((r) => {
    const p = r.person as { full_name: string; phone_e164: string | null } | null;
    return {
      id: r.id as string,
      agentCode: r.agent_code as string,
      fullName: p?.full_name ?? "",
      phone: p?.phone_e164 ?? null,
      displayName: r.display_name as string,
      territory: r.territory as string,
      photoUrl: r.photo_path ? photos.get(r.photo_path as string) ?? null : null,
      identityDocument: (r.identity_document as string) ?? null,
      identityCheckedAt: (r.identity_checked_at as string) ?? null,
      trainedAt: (r.trained_at as string) ?? null,
      status: r.status as PartnerStatus,
      statusReason: (r.status_reason as string) ?? null,
      createdAt: r.created_at as string,
    };
  });
}

export interface PublicPartner {
  agentCode: string;
  displayName: string;
  territory: string;
  photoUrl: string | null;
  status: PartnerStatus;
  identityChecked: boolean;
  trained: boolean;
}

/** What the verify page shows for an Agent ID. Null when nobody has it;
 *  "unavailable" before 0164 or when it cannot be read. */
export async function publicPartner(code: string): Promise<PublicPartner | null | "unavailable"> {
  if (!/^AG-[A-HJ-NP-Z2-9]{5}$/i.test(code)) return null;
  const { data, error } = await supabaseServer().rpc("field_partner_public", { p_code: code });
  if (error) return "unavailable";
  if (!data) return null;
  const r = data as Record<string, unknown>;
  const photos = r.photo_path ? await signedPhotos([r.photo_path as string], 300) : new Map<string, string>();
  return {
    agentCode: r.agent_code as string,
    displayName: r.display_name as string,
    territory: r.territory as string,
    photoUrl: r.photo_path ? photos.get(r.photo_path as string) ?? null : null,
    status: r.status as PartnerStatus,
    identityChecked: r.identity_checked === true,
    trained: r.trained === true,
  };
}
