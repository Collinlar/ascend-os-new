// How long verification photos are kept (Collins, 22 Dec 2026), Ghana Data
// Protection Act 2012: keep no personal data longer than its purpose needs.
//
//   Sent back:      photos deleted 90 days after the decision. The owner sends
//                   new ones when they try again.
//   Verified:       kept while the business is verified, so Ascend can check
//                   again or take the verification away.
//   Taken away:     kept, as the record of why.
//   Never sent:     a photo picked but never sent with a request is deleted
//                   after 7 days.
//
// A request whose photos are gone keeps its row (what was typed, who decided,
// why) with files set to []. Runs on the relay, once an hour.

import { supabaseServer } from "@/lib/supabase";
import { VERIFY_BUCKET } from "@/lib/verification";

export const SENT_BACK_DAYS = 90;
export const UNSENT_DAYS = 7;

export interface CleanupResult {
  sentBack: number;
  unsent: number;
}

export async function clearOldVerificationPhotos(now = new Date(), limit = 50): Promise<CleanupResult> {
  const db = supabaseServer();
  const storage = db.storage.from(VERIFY_BUCKET);
  const result: CleanupResult = { sentBack: 0, unsent: 0 };

  // 1. Sent back more than 90 days ago.
  const cutoff = new Date(now.getTime() - SENT_BACK_DAYS * 864e5).toISOString();
  const { data: old, error } = await db
    .from("verification_request")
    .select("id, business_id, files")
    .eq("status", "sent_back")
    .lt("reviewed_at", cutoff)
    .neq("files", "[]")
    .limit(limit);
  if (error) return result; // before 0229, or the database could not answer
  for (const r of (old ?? []) as Array<{ id: string; business_id: string; files: Array<{ path: string }> }>) {
    const paths = (r.files ?? []).map((f) => f.path).filter(Boolean);
    if (paths.length) {
      const { error: rm } = await storage.remove(paths);
      if (rm) continue; // try again next hour; never forget a photo that is still there
    }
    await db.from("verification_request").update({ files: [] }).eq("id", r.id);
    await db.from("audit_log").insert({
      business_id: r.business_id,
      action: "verification.photos_deleted",
      entity_type: "verification_request",
      entity_id: r.id,
      detail: { photos: paths.length, rule: `sent back over ${SENT_BACK_DAYS} days ago` },
    });
    result.sentBack += 1;
  }

  // 2. Photos picked but never sent. Every file a request names is kept; any
  //    other file older than 7 days goes.
  const { data: folders } = await storage.list("", { limit: 1000 });
  const unsentCutoff = now.getTime() - UNSENT_DAYS * 864e5;
  for (const folder of (folders ?? []).slice(0, limit)) {
    if (!/^[0-9a-f-]{36}$/i.test(folder.name)) continue;
    const { data: files } = await storage.list(folder.name, { limit: 100 });
    const old = (files ?? []).filter((f) => f.created_at && new Date(f.created_at).getTime() < unsentCutoff);
    if (old.length === 0) continue;
    const { data: reqs } = await db.from("verification_request").select("files").eq("business_id", folder.name);
    const named = new Set(((reqs ?? []) as Array<{ files: Array<{ path: string }> }>).flatMap((x) => (x.files ?? []).map((f) => f.path)));
    const orphans = old.map((f) => `${folder.name}/${f.name}`).filter((p) => !named.has(p));
    if (orphans.length === 0) continue;
    const { error: rm } = await storage.remove(orphans);
    if (!rm) result.unsent += orphans.length;
  }
  return result;
}
