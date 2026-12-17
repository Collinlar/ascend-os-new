// On Home in a business's first 14 days (round 7, F2): if an Ascend field
// partner helped the owner set up, the owner credits them here. Shown only
// to whoever manages the business's settings, and only until someone is
// credited or the 14 days pass. Once credited, nothing shows.

import { supabaseServer } from "@/lib/supabase";
import { currentPersonId } from "@/lib/auth/session";
import { resolveAuthority } from "@/lib/authority/context";
import { HelpedByForm } from "@/components/partners/HelpedByForm";

export async function HelpedBy({ businessId }: { businessId: string }) {
  try {
    const db = supabaseServer();
    const [{ data: biz }, attribution] = await Promise.all([
      db.from("business").select("created_at").eq("id", businessId).maybeSingle(),
      db.from("business_attribution").select("business_id").eq("business_id", businessId).maybeSingle(),
    ]);
    if (attribution.error || attribution.data) return null; // before 0165, or already credited
    if (!biz || new Date(biz.created_at as string).getTime() < Date.now() - 14 * 864e5) return null;
    const personId = await currentPersonId();
    const ctx = personId ? await resolveAuthority(personId, businessId) : null;
    if (!ctx?.active || !ctx.permissions.has("business.settings")) return null;
    return (
      <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-4 sm:px-5">
        <h2 className="font-sans text-base font-semibold text-ink-heading">Did an Ascend partner help you set up?</h2>
        <p className="mb-3 mt-1 text-[13.5px] text-neutral-700">
          Type the Agent ID on their card so they are credited. You can do this once, in your first 14 days. Nothing changes in your business, and you never pay a partner
          personally.
        </p>
        <HelpedByForm businessId={businessId} />
      </section>
    );
  } catch {
    return null;
  }
}
