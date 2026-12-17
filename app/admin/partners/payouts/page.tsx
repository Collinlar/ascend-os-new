import Link from "next/link";
import { notFound } from "next/navigation";
import { currentAdmin } from "@/lib/auth/admin";
import { EmptyState, PageHeader, PageShell, Panel } from "@/components/shell/Page";
import { PayoutSteps, PreparePayout } from "@/components/admin/PayoutDesk";
import { loadPartners } from "@/lib/partners/load";
import { cedis } from "@/lib/partners/commission";
import { loadPayouts, payableNow } from "@/lib/partners/payouts";

export const dynamic = "force-dynamic";

// Paying partners (round 7, F5). One admin prepares a payout from what is
// payable, a different admin approves it, then whoever sent the MoMo
// records its reference. Ascend never sends the money itself.

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });

export default async function AdminPayouts() {
  const admin = await currentAdmin();
  if (!admin) notFound();
  const [partners, payouts] = await Promise.all([loadPartners(), loadPayouts()]);
  if (partners === null || payouts === null) {
    return (
      <PageShell>
        <PageHeader title="Partner payouts" intro="Paying field partners what they have earned." />
        <EmptyState title="This needs this week's update (0168)." detail="Payouts start once it has run." />
      </PageShell>
    );
  }
  const canAct = admin.role === "admin";
  const who = new Map(partners.map((p) => [p.id, p]));
  const open = payouts.filter((p) => p.status === "prepared" || p.status === "approved");
  const openFor = new Set(open.map((p) => p.partnerId));
  const ready = await payableNow(partners.filter((p) => p.status !== "paused" && !openFor.has(p.id)).map((p) => p.id));
  const done = payouts.filter((p) => p.status === "paid" || p.status === "cancelled").slice(0, 50);
  const paused = partners.filter((p) => p.status === "paused");

  return (
    <PageShell>
      <PageHeader
        title="Partner payouts"
        intro="Prepare a payout from what a partner has ready to pay. A different admin approves it, then send the MoMo and record its reference. Refunds come off before anything is paid."
      />
      <div className="flex flex-col gap-4">
        <Link href="/admin/partners" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-semibold text-teal-700">
          Back to field partners
        </Link>

        <Panel>
          <h2 className="px-5 pb-2 pt-4 font-sans text-base font-semibold text-ink-heading">
            Waiting for a step {open.length > 0 && <span className="text-neutral-500">({open.length})</span>}
          </h2>
          {open.length === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">No payout is being prepared or approved.</p>
          ) : (
            open.map((p) => (
              <div key={p.id} className="flex flex-col gap-2 border-t border-neutral-100 px-5 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="flex flex-col">
                    <span className="text-[14px] font-bold text-ink">{who.get(p.partnerId)?.fullName ?? "A partner"}</span>
                    <span className="text-[12.5px] text-neutral-600">
                      <span className="font-mono">{p.reference}</span> · {p.entries} entries · prepared {day(p.preparedAt)}
                      {p.status === "approved" && p.approvedAt ? ` · approved ${day(p.approvedAt)}` : ""}
                    </span>
                  </span>
                  <span className="num text-[15px] font-bold text-ink">{cedis(p.amount)}</span>
                </div>
                {canAct && <PayoutSteps payoutId={p.id} status={p.status as "prepared" | "approved"} preparedByMe={p.preparedBy === admin.personId} amount={cedis(p.amount)} payTo={p.payTo} />}
              </div>
            ))
          )}
        </Panel>

        <Panel>
          <h2 className="px-5 pb-2 pt-4 font-sans text-base font-semibold text-ink-heading">Ready to pay</h2>
          {ready.size === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">Nobody has anything ready to pay. Amounts are held 14 days after they are earned.</p>
          ) : (
            Array.from(ready.entries()).map(([pid, r]) => {
              const p = who.get(pid);
              return (
                <div key={pid} className="flex flex-col gap-2 border-t border-neutral-100 px-5 py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="flex flex-col">
                      <span className="text-[14px] font-bold text-ink">{p?.fullName ?? "A partner"}</span>
                      <span className="num font-mono text-[12.5px] text-neutral-600">{p?.agentCode}</span>
                    </span>
                    <span className="num text-[15px] font-bold text-ink">{cedis(r.amount)}</span>
                  </div>
                  {canAct && <PreparePayout partnerId={pid} name={p?.displayName ?? "them"} amount={cedis(r.amount)} payTo={p?.phone ?? ""} />}
                </div>
              );
            })
          )}
          {paused.length > 0 && (
            <p className="border-t border-neutral-100 px-5 py-3 text-[12.5px] text-gold-ink">
              Not paid while paused: {paused.map((p) => p.fullName).join(", ")}.
            </p>
          )}
        </Panel>

        <Panel>
          <h2 className="px-5 pb-2 pt-4 font-sans text-base font-semibold text-ink-heading">Paid and cancelled</h2>
          {done.length === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">Nothing yet.</p>
          ) : (
            done.map((p) => (
              <div key={p.id} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-neutral-100 px-5 py-2.5 text-[13px]">
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold text-ink">{who.get(p.partnerId)?.fullName ?? "A partner"}</span>
                  <span className="text-neutral-600">
                    <span className="font-mono">{p.reference}</span> ·{" "}
                    {p.status === "paid" ? `paid ${day(p.paidAt as string)} to ${p.payTo}, MoMo ${p.momoReference}` : `cancelled ${day(p.cancelledAt as string)}: ${p.cancelReason}`}
                  </span>
                </span>
                <span className={`num font-bold ${p.status === "paid" ? "text-ink" : "text-neutral-500 line-through"}`}>{cedis(p.amount)}</span>
              </div>
            ))
          )}
        </Panel>
      </div>
    </PageShell>
  );
}
