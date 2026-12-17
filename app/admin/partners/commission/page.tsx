import Link from "next/link";
import { notFound } from "next/navigation";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { EmptyState, PageHeader, PageShell, Panel } from "@/components/shell/Page";
import { NewRate } from "@/components/admin/CommissionDesk";
import { loadPartners } from "@/lib/partners/load";
import { cedis, loadCommission, loadRules, rateText, totalsOf } from "@/lib/partners/commission";

export const dynamic = "force-dynamic";

// Commission (round 7, F4): the rate for each offer, what each partner has
// earned, and the ledger. Entries are never edited; a refund adds a
// negative entry. Payouts (F5) take what is payable.

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });

export default async function AdminCommission() {
  const admin = await currentAdmin();
  if (!admin) notFound();
  const [rules, entries, partners] = await Promise.all([loadRules(), loadCommission({}, 2000), loadPartners()]);
  if (rules === null || entries === null) {
    return (
      <PageShell>
        <PageHeader title="Commission" intro="What field partners earn for businesses that pay and are set up." />
        <EmptyState title="This needs this week's update (0167)." detail="Commission starts once it has run." />
      </PageShell>
    );
  }
  const { data: offers } = await supabaseServer()
    .from("price_book_entry")
    .select("sku, name, kind")
    .eq("active", true)
    .in("kind", ["one_time", "hardware", "capacity"])
    .order("name");
  const current = rules.filter((r) => !r.activeTo);
  const past = rules.filter((r) => r.activeTo);
  const byPartner = new Map<string, typeof entries>();
  for (const e of entries) byPartner.set(e.partnerId, [...(byPartner.get(e.partnerId) ?? []), e]);
  const who = new Map((partners ?? []).map((p) => [p.id, p]));
  const all = totalsOf(entries);

  return (
    <PageShell>
      <PageHeader
        title="Commission"
        intro="A partner earns when a business they brought pays Ascend in its first 30 days, and again when the work is delivered. Each amount is held 14 days. A refund takes back its share with a new entry; nothing is ever edited."
      />
      <div className="flex flex-col gap-4">
        <Link href="/admin/partners" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-semibold text-teal-700">
          Back to field partners
        </Link>

        <Panel>
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pb-2 pt-4">
            <h2 className="font-sans text-base font-semibold text-ink-heading">Rates now</h2>
            <span className="text-[12.5px] text-neutral-600">Offers not listed earn nothing</span>
          </div>
          {current.length === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">No offer earns commission.</p>
          ) : (
            current.map((r) => (
              <div key={r.id} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-neutral-100 px-5 py-2.5 text-[13.5px]">
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold text-ink">{r.offer}</span>
                  <span className="text-[12.5px] text-neutral-600">
                    Version {r.version} since {day(r.activeFrom)}
                    {r.note ? ` · ${r.note}` : ""}
                  </span>
                </span>
                <span className="text-right text-ink">
                  {rateText(r.acquisitionKind, r.acquisitionValue)} when paid · {rateText(r.activationKind, r.activationValue)} when delivered
                  {r.cap !== null && <span className="block text-[12.5px] text-neutral-600">at most {cedis(r.cap)} an order</span>}
                </span>
              </div>
            ))
          )}
          {admin.role === "admin" && (
            <div className="border-t border-neutral-100 px-5 py-4">
              <NewRate offers={((offers ?? []) as Array<{ sku: string; name: string }>).map((o) => ({ sku: o.sku, name: o.name }))} />
            </div>
          )}
          {past.length > 0 && (
            <details className="border-t border-neutral-100 px-5 py-3">
              <summary className="tap flex min-h-[44px] cursor-pointer items-center text-[13px] font-semibold text-teal-700">Earlier rates ({past.length})</summary>
              {past.map((r) => (
                <p key={r.id} className="py-1 text-[12.5px] text-neutral-600">
                  {r.offer}, version {r.version}: {rateText(r.acquisitionKind, r.acquisitionValue)} when paid, {rateText(r.activationKind, r.activationValue)} when delivered
                  {r.cap !== null ? `, at most ${cedis(r.cap)}` : ""}. {day(r.activeFrom)} to {day(r.activeTo as string)}.
                </p>
              ))}
            </details>
          )}
        </Panel>

        <Panel>
          <h2 className="px-5 pb-1 pt-4 font-sans text-base font-semibold text-ink-heading">By partner</h2>
          <p className="px-5 pb-2 text-[12.5px] text-neutral-600">
            All partners: {cedis(all.held)} on hold, {cedis(all.payable)} payable, {cedis(all.paid)} paid, {cedis(all.clawedBack)} taken back after refunds.
          </p>
          {byPartner.size === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">No partner has earned anything yet.</p>
          ) : (
            Array.from(byPartner.entries()).map(([pid, rows]) => {
              const t = totalsOf(rows);
              const p = who.get(pid);
              return (
                <div key={pid} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-neutral-100 px-5 py-2.5 text-[13.5px]">
                  <span className="flex flex-col">
                    <span className="font-semibold text-ink">{p?.fullName ?? "A partner"}</span>
                    <span className="num font-mono text-[12.5px] text-neutral-600">{p?.agentCode ?? ""}</span>
                  </span>
                  <span className="num text-right text-ink">
                    {cedis(t.payable)} payable
                    <span className="block text-[12.5px] text-neutral-600">
                      {cedis(t.held)} on hold · {cedis(t.paid)} paid{t.clawedBack > 0 ? ` · ${cedis(t.clawedBack)} taken back` : ""}
                    </span>
                  </span>
                </div>
              );
            })
          )}
        </Panel>

        <Panel>
          <h2 className="px-5 pb-2 pt-4 font-sans text-base font-semibold text-ink-heading">Ledger</h2>
          {entries.length === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">Nothing earned yet.</p>
          ) : (
            entries.slice(0, 100).map((e) => (
              <div key={e.id} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-neutral-100 px-5 py-2 text-[13px]">
                <span className="flex min-w-0 flex-col">
                  <span className="text-ink">
                    <span className="font-semibold">{e.businessName}</span> · {e.offer} ·{" "}
                    {e.reversal ? "taken back" : e.component === "acquisition" ? "paid" : "delivered"}
                  </span>
                  <span className="text-[12px] text-neutral-600">
                    {who.get(e.partnerId)?.agentCode ?? ""} · {day(e.qualifiedAt)} · <span className="font-mono">{e.orderReference}</span>
                    {e.reason ? ` · ${e.reason}` : ""}
                    {e.status !== "qualified" ? ` · ${e.status}` : !e.reversal && new Date(e.holdUntil).getTime() > Date.now() ? ` · held until ${day(e.holdUntil)}` : ""}
                  </span>
                </span>
                <span className={`num font-bold ${e.amount < 0 ? "text-danger-ink" : "text-ink"}`}>{cedis(e.amount)}</span>
              </div>
            ))
          )}
        </Panel>
      </div>
    </PageShell>
  );
}
