// On Home in a business's first 14 days (round 7, F2): if an Ascend field
// partner helped the owner set up, the owner credits them here. Shown only
// to whoever manages the business's settings, and only until someone is
// credited or the 14 days pass. Once credited, nothing shows.
//
// It adapts to who actually set the business up (Collins, 21 Dec):
// - a field partner did the setup through Ascend's operator access (0166):
//   it names them and the owner credits them with one tap, nothing to type;
// - Ascend's own team did it, or Ascend arranged it (a package Ascend gave,
//   0225, or a sales link the owner claimed, 0194): it names the person and
//   says no Agent ID is needed, with "A partner helped too?" for the rare
//   case one did;
// - nobody on record: it asks, as before.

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

    const who = await whoSetUp(businessId);
    const first = (name: string) => name.trim().split(/\s+/)[0] || name;

    if (who.kind === "partner") {
      return (
        <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-4 sm:px-5">
          <h2 className="font-heading text-base font-bold text-ink-heading">
            {who.name} set up your business. Credit {first(who.name)}?
          </h2>
          <p className="mb-3 mt-1 text-[13.5px] text-neutral-700">
            {who.name} is an Ascend partner, Agent ID <span className="font-mono">{who.code}</span>. Crediting them changes nothing in your business, and you never pay a partner personally.
          </p>
          <HelpedByForm businessId={businessId} preset={{ code: who.code, name: first(who.name) }} />
        </section>
      );
    }
    if (who.kind === "team") {
      return (
        <section className="flex flex-col gap-1 rounded-[20px] border border-line-brand bg-white px-[18px] py-4 sm:px-5">
          <h2 className="font-heading text-base font-bold text-ink-heading">
            {who.name ? `${who.name} from Ascend's team ${who.did}.` : `Ascend's team ${who.did}.`}
          </h2>
          <p className="text-[13.5px] text-neutral-700">No Agent ID is needed for that.</p>
          <HelpedByForm businessId={businessId} collapsed />
        </section>
      );
    }
    return (
      <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-4 sm:px-5">
        <h2 className="font-heading text-base font-bold text-ink-heading">Did an Ascend partner help you set up?</h2>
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

export type SetUpBy =
  | { kind: "partner"; name: string; code: string }
  | { kind: "team"; name: string | null; did: string }
  | { kind: "nobody" };

/** Who set this business up, from what Ascend recorded. Each source may be missing before its migration. */
export async function whoSetUp(businessId: string): Promise<SetUpBy> {
  const db = supabaseServer();
  const [ops, given, prospect] = await Promise.all([
    db
      .from("setup_assignment")
      .select("status, partner_id, operator:operator_person_id(full_name), partner:partner_id(display_name, agent_code, status)")
      .eq("business_id", businessId)
      .in("status", ["active", "ended"])
      .order("proposed_at", { ascending: false })
      .limit(1),
    db
      .from("package_assignment_business")
      .select("assignment:assignment_id(person:created_by(full_name))")
      .eq("business_id", businessId)
      .neq("status", "refused")
      .order("created_at", { ascending: false })
      .limit(1),
    db.from("package_prospect").select("person:created_by(full_name)").eq("business_id", businessId).eq("status", "claimed").limit(1),
  ]);
  const op = ((ops.error ? [] : ops.data) ?? [])[0] as unknown as
    | { partner_id: string | null; operator: { full_name: string } | null; partner: { display_name: string; agent_code: string; status: string } | null }
    | undefined;
  if (op?.partner && op.partner.status === "active") return { kind: "partner", name: op.partner.display_name, code: op.partner.agent_code };
  if (op && !op.partner_id) return { kind: "team", name: op.operator?.full_name ?? null, did: "set up your business" };
  const g = ((given.error ? [] : given.data) ?? [])[0] as unknown as { assignment: { person: { full_name: string } | null } | null } | undefined;
  if (g) return { kind: "team", name: g.assignment?.person?.full_name ?? null, did: "arranged your setup" };
  const pr = ((prospect.error ? [] : prospect.data) ?? [])[0] as unknown as { person: { full_name: string } | null } | undefined;
  if (pr) return { kind: "team", name: pr.person?.full_name ?? null, did: "arranged your setup" };
  return { kind: "nobody" };
}
