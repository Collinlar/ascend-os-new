import Link from "next/link";
import { notFound } from "next/navigation";
import { currentAdmin } from "@/lib/auth/admin";
import { EmptyState, PageHeader, PageShell, Panel } from "@/components/shell/Page";
import { DecideComplaint } from "@/components/admin/PayoutDesk";
import { loadPartners } from "@/lib/partners/load";
import { complaintLabel } from "@/lib/partners/complaints";
import { loadComplaints } from "@/lib/partners/payouts";

export const dynamic = "force-dynamic";

// Complaints about field partners (round 7, F5), serious and open first. A
// serious one from a signed-in owner has already paused the partner; one
// from someone not signed in waits for Ascend to pause. The outcome is
// kept on the partner's record.

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default async function AdminComplaints() {
  const admin = await currentAdmin();
  if (!admin) notFound();
  const [partners, complaints] = await Promise.all([loadPartners(), loadComplaints()]);
  if (partners === null || complaints === null) {
    return (
      <PageShell>
        <PageHeader title="Complaints about partners" intro="What merchants report about field partners." />
        <EmptyState title="This needs this week's update (0168)." detail="Complaints start once it has run." />
      </PageShell>
    );
  }
  const who = new Map(partners.map((p) => [p.id, p]));
  const open = complaints.filter((c) => c.status === "open");
  const decided = complaints.filter((c) => c.status !== "open").slice(0, 50);

  return (
    <PageShell>
      <PageHeader
        title="Complaints about partners"
        intro="Merchants report a partner from the verify page. Asking for personal payment, getting in without approval and fraud are serious: from a signed-in owner they pause the partner at once."
      />
      <div className="flex flex-col gap-4">
        <Link href="/admin/partners" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-semibold text-teal-700">
          Back to field partners
        </Link>
        <Panel>
          <h2 className="px-5 pb-2 pt-4 font-sans text-base font-semibold text-ink-heading">
            To review {open.length > 0 && <span className="text-neutral-500">({open.length})</span>}
          </h2>
          {open.length === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">Nothing to review.</p>
          ) : (
            open.map((c) => {
              const p = who.get(c.partnerId);
              return (
                <div key={c.id} className="flex flex-col gap-2 border-t border-neutral-100 px-5 py-3">
                  <span className="flex flex-wrap items-center gap-2">
                    {c.serious && <span className="inline-flex h-[22px] items-center rounded-full bg-danger-tint px-2.5 text-[11.5px] font-bold text-danger-ink">Serious</span>}
                    <span className="text-[14px] font-bold text-ink">{complaintLabel(c.category)}</span>
                  </span>
                  <span className="text-[13px] text-neutral-700">
                    About {p?.fullName ?? "a partner"} <span className="font-mono">{p?.agentCode}</span> ({p?.status === "paused" ? "paused" : p?.status === "active" ? "active" : "not active"}) · {when(c.createdAt)} ·{" "}
                    {c.fromAccount ? `from ${c.businessName ? `the owner of ${c.businessName}` : "someone signed in, no business attached"}` : `not signed in${c.reporterPhone ? `, call back on ${c.reporterPhone}` : ", no number left"}`}
                  </span>
                  <p className="rounded-control bg-neutral-50 px-3 py-2 text-[13.5px] text-ink">{c.detail}</p>
                  {c.pausedPartner && <p className="text-[12.5px] text-gold-ink">This complaint paused {p?.displayName ?? "the partner"} when it arrived.</p>}
                  {admin.role === "admin" && <DecideComplaint complaintId={c.id} partnerId={c.partnerId} name={p?.displayName ?? "the partner"} canPause={c.serious && p?.status === "active"} />}
                </div>
              );
            })
          )}
        </Panel>
        <Panel>
          <h2 className="px-5 pb-2 pt-4 font-sans text-base font-semibold text-ink-heading">Decided</h2>
          {decided.length === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">Nothing decided yet.</p>
          ) : (
            decided.map((c) => (
              <div key={c.id} className="flex flex-col border-t border-neutral-100 px-5 py-2.5 text-[13px]">
                <span className="text-ink">
                  <span className="font-semibold">{who.get(c.partnerId)?.fullName ?? "A partner"}</span> · {complaintLabel(c.category)} ·{" "}
                  <span className={c.status === "upheld" ? "font-semibold text-danger-ink" : "text-neutral-700"}>{c.status === "upheld" ? "upheld" : "not upheld"}</span>
                </span>
                <span className="text-neutral-600">
                  {when(c.decidedAt as string)}: {c.outcomeNote}
                </span>
              </div>
            ))
          )}
        </Panel>
      </div>
    </PageShell>
  );
}
