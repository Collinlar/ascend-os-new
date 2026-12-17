import Link from "next/link";
import { notFound } from "next/navigation";
import { currentAdmin } from "@/lib/auth/admin";
import { EmptyState, PageHeader, PageShell, Panel } from "@/components/shell/Page";
import { HandOffNow } from "@/components/admin/FieldDesk";
import { loadPartners } from "@/lib/partners/load";
import { cedis } from "@/lib/partners/commission";
import { loadFieldResults, share, type FieldNumbers } from "@/lib/partners/metrics";

export const dynamic = "force-dynamic";

// Field results (round 7, F6): what the businesses partners brought went on
// to do, from Ascend's own records. Activation means a real completed sale.
// After 30 days a business is handed to Merchant Success; those without an
// Account Manager are listed so someone takes them.

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });
const monthName = (ym: string) => new Date(`${ym}-01T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "Africa/Accra" });

function Numbers({ n }: { n: FieldNumbers }) {
  const items: Array<[string, string]> = [
    ["Brought", String(n.brought)],
    ["Paid Ascend in 30 days", share(n.paid, n.brought)],
    ["Setup accepted", share(n.setupAccepted, n.brought)],
    ["First real sale in 30 days", share(n.firstSale, n.brought)],
    ["Still selling in week 4", share(n.stillSelling, n.ended)],
    ["Refunds", String(n.refunds)],
    ["Complaints", n.complaints ? `${n.complaints}, ${n.upheld} upheld` : "0"],
    ["Commission", `${cedis(n.commission.held + n.commission.payable + n.commission.approved + n.commission.paid)} earned, ${cedis(n.commission.paid)} paid`],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
      {items.map(([k, v]) => (
        <div key={k} className="flex min-w-0 flex-col">
          <dt className="text-[12px] text-neutral-600">{k}</dt>
          <dd className="num text-[14px] font-semibold text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export default async function AdminFieldResults() {
  const admin = await currentAdmin();
  if (!admin) notFound();
  const [results, partners] = await Promise.all([loadFieldResults(), loadPartners()]);
  if (!results) {
    return (
      <PageShell>
        <PageHeader title="Field results" intro="What the businesses partners brought went on to do." />
        <EmptyState title="This needs this week's update (0165)." detail="Results start once businesses are credited to partners." />
      </PageShell>
    );
  }
  const who = new Map((partners ?? []).map((p) => [p.id, p]));
  const handedNoManager = results.businesses.filter((b) => b.handedOffAt && !b.manager);
  const inWindow = results.businesses.filter((b) => !b.handedOffAt && new Date(b.windowEndsAt).getTime() >= Date.now());

  return (
    <PageShell>
      <PageHeader
        title="Field results"
        intro="From Ascend's own records, never from what a partner logs. A business counts as activated only when it makes a real sale. Still selling in week 4 is counted once a business's 30 days are over."
      />
      <div className="flex flex-col gap-4">
        <Link href="/admin/partners" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-semibold text-teal-700">
          Back to field partners
        </Link>

        <Panel className="px-5 py-4">
          <h2 className="mb-3 font-sans text-base font-semibold text-ink-heading">All partners</h2>
          <Numbers n={results.all} />
        </Panel>

        <Panel>
          <h2 className="px-5 pb-2 pt-4 font-sans text-base font-semibold text-ink-heading">Handed to Merchant Success</h2>
          <p className="px-5 pb-3 text-[13px] text-neutral-700">
            After 30 days a business is Ascend&apos;s to look after; the partner stays its originator. {inWindow.length} still with their partner,{" "}
            {results.businesses.length - inWindow.length - results.waitingHandoff} handed over.
          </p>
          {results.waitingHandoff > 0 && admin.role === "admin" && (
            <div className="border-t border-neutral-100 px-5 py-3">
              <HandOffNow count={results.waitingHandoff} />
            </div>
          )}
          {handedNoManager.length > 0 ? (
            <>
              <p className="border-t border-neutral-100 px-5 pt-3 text-[13px] font-semibold text-gold-ink">Handed over with no Account Manager yet ({handedNoManager.length})</p>
              {handedNoManager.slice(0, 50).map((b) => (
                <div key={b.businessId} className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-2 text-[13px]">
                  <Link href={`/admin/businesses/${b.businessId}`} className="tap inline-flex min-h-[44px] items-center font-semibold text-teal-700">
                    {b.name}
                  </Link>
                  <span className="text-neutral-600">
                    brought by {who.get(b.partnerId)?.agentCode ?? "a partner"} · handed over {day(b.handedOffAt as string)}
                  </span>
                </div>
              ))}
            </>
          ) : (
            <p className="border-t border-neutral-100 px-5 py-3 text-[13px] text-neutral-600">Every business handed over has an Account Manager.</p>
          )}
        </Panel>

        <Panel>
          <h2 className="px-5 pb-2 pt-4 font-sans text-base font-semibold text-ink-heading">By partner</h2>
          {results.byPartner.size === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">No business has been credited to a partner yet.</p>
          ) : (
            Array.from(results.byPartner.entries())
              .sort((a, b) => b[1].brought - a[1].brought)
              .map(([pid, n]) => {
                const p = who.get(pid);
                return (
                  <div key={pid} className="flex flex-col gap-2 border-t border-neutral-100 px-5 py-3">
                    <span className="flex flex-wrap items-baseline gap-2">
                      <span className="text-[14px] font-bold text-ink">{p?.fullName ?? "A partner"}</span>
                      <span className="num font-mono text-[12.5px] text-neutral-600">{p?.agentCode}</span>
                      <span className="text-[12.5px] text-neutral-600">{p?.territory}</span>
                      {p && p.status !== "active" && <span className="text-[12.5px] font-semibold text-gold-ink">{p.status === "paused" ? "paused" : "not active"}</span>}
                    </span>
                    <Numbers n={n} />
                  </div>
                );
              })
          )}
        </Panel>

        <Panel>
          <h2 className="px-5 pb-1 pt-4 font-sans text-base font-semibold text-ink-heading">By month brought</h2>
          <p className="px-5 pb-2 text-[12.5px] text-neutral-600">Each group is the businesses credited that month, followed through their 30 days.</p>
          {results.byMonth.length === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">Nothing yet.</p>
          ) : (
            results.byMonth.map(({ month, numbers }) => (
              <div key={month} className="flex flex-col gap-2 border-t border-neutral-100 px-5 py-3">
                <span className="text-[14px] font-bold text-ink">{monthName(month)}</span>
                <Numbers n={numbers} />
              </div>
            ))
          )}
        </Panel>
      </div>
    </PageShell>
  );
}
