import Link from "next/link";
import { notFound } from "next/navigation";
import { currentAdmin } from "@/lib/auth/admin";
import { EmptyState, PageHeader, PageShell, Panel } from "@/components/shell/Page";
import { NewPartner, PartnerControls } from "@/components/admin/PartnerDesk";
import { DOCUMENTS, loadPartners } from "@/lib/partners/load";
import { PartnerQr } from "@/components/partners/PartnerQr";
import { originFromRequest } from "@/lib/origin";
import { loadComplaints } from "@/lib/partners/payouts";

export const dynamic = "force-dynamic";

// Field partners (round 7, F1): Ascend creates each one after training,
// checks their identity in person (keeping the document type, never the
// number), adds their photo, and activates them. Merchants check a partner
// at /verify/AG-XXXXX. Pausing stops their new work and shows on the
// verify page at once.

const STATUS: Record<string, { label: string; tone: string }> = {
  active: { label: "Active", tone: "bg-success-tint text-success-ink" },
  paused: { label: "Paused", tone: "bg-gold-light text-gold-ink" },
  inactive: { label: "Not active", tone: "bg-neutral-100 text-neutral-700" },
};
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });

export default async function AdminPartners() {
  const admin = await currentAdmin();
  if (!admin) notFound();
  const partners = await loadPartners();
  const canChange = admin.role === "admin";
  if (partners === null) {
    return (
      <PageShell>
        <PageHeader title="Field partners" intro="Ascend's partners in the field, and how merchants check them." />
        <EmptyState title="This needs this week's update (0164)." detail="Partners start once it has run." />
      </PageShell>
    );
  }
  const origin = originFromRequest();
  const complaints = (await loadComplaints()) ?? [];
  const openComplaints = complaints.filter((c) => c.status === "open").length;
  const complaintsFor = (id: string) => complaints.filter((c) => c.partnerId === id);
  const docLabel = (k: string | null) => DOCUMENTS.find((d) => d.key === k)?.label ?? k;
  return (
    <PageShell>
      <PageHeader
        title="Field partners"
        intro="Create a partner after their training. Check their ID in person, add a clear photo of their face, then activate them. Merchants check them by scanning their code or opening ascendsme.africa/verify with their Agent ID. A partner never collects a merchant's money."
      />
      <div className="flex flex-col gap-4">
        <nav className="flex flex-wrap gap-x-5" aria-label="Partner money and complaints">
          <Link href="/admin/partners/commission" className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-700">
            Commission: the rates, and what each partner has earned
          </Link>
          <Link href="/admin/partners/field" className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-700">
            Field results
          </Link>
          <Link href="/admin/partners/payouts" className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-700">
            Payouts
          </Link>
          <Link href="/admin/partners/complaints" className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-700">
            Complaints{openComplaints > 0 ? ` (${openComplaints} to review)` : ""}
          </Link>
        </nav>
        {canChange && (
          <Panel>
            <div className="px-5 py-4">
              <h2 className="mb-3 font-sans text-base font-semibold text-ink-heading">Add a partner</h2>
              <NewPartner />
            </div>
          </Panel>
        )}
        <Panel>
          <h2 className="px-5 pb-2 pt-4 font-sans text-base font-semibold text-ink-heading">
            Partners {partners.length > 0 && <span className="text-neutral-500">({partners.length})</span>}
          </h2>
          {partners.length === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">No partners yet.</p>
          ) : (
            partners.map((p) => (
              <div key={p.id} className="flex flex-col gap-3 border-t border-neutral-100 px-5 py-4 sm:flex-row">
                <div className="flex h-[88px] w-[72px] flex-none items-center justify-center overflow-hidden rounded-[12px] bg-neutral-100">
                  {p.photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.photoUrl} alt={`${p.displayName}, ${p.agentCode}`} width={72} height={88} className="h-full w-full object-cover" />
                  ) : (
                    <span className="px-1 text-center text-[11px] text-neutral-500">No photo</span>
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-bold text-ink">{p.fullName}</span>
                    <span className="num font-mono text-[13px] text-neutral-600">{p.agentCode}</span>
                    <span className={`inline-flex h-[22px] items-center rounded-full px-2.5 text-[11.5px] font-bold ${STATUS[p.status].tone}`}>{STATUS[p.status].label}</span>
                  </span>
                  <span className="text-[12.5px] text-neutral-600">
                    Merchants see {p.displayName} · {p.territory} · {p.phone ?? "no number"}
                  </span>
                  <span className="text-[12.5px] text-neutral-600">
                    {p.identityCheckedAt ? `${docLabel(p.identityDocument)} checked ${day(p.identityCheckedAt)}` : "Identity not checked yet"} ·{" "}
                    {p.trainedAt ? `trained ${day(p.trainedAt)}` : "not trained yet"}
                  </span>
                  {p.statusReason && <span className="text-[12.5px] text-gold-ink">{p.statusReason}</span>}
                  {complaintsFor(p.id).length > 0 && (
                    <span className="text-[12.5px] text-neutral-600">
                      Complaints: {complaintsFor(p.id).length}, {complaintsFor(p.id).filter((c) => c.status === "open").length} open,{" "}
                      {complaintsFor(p.id).filter((c) => c.status === "upheld").length} upheld
                    </span>
                  )}
                  <span className="flex flex-wrap items-center gap-3">
                    <PartnerQr url={`${origin}/verify/${p.agentCode}`} size={96} label={`QR code that opens the verify page for ${p.agentCode}`} />
                    <span className="flex flex-col">
                      <span className="text-[12.5px] text-neutral-600">Print this on their card. It opens {origin.replace(/^https?:\/\//, "")}/verify/{p.agentCode}</span>
                      <Link href={`/verify/${p.agentCode}`} className="tap inline-flex min-h-[44px] items-center self-start text-[13px] font-semibold text-teal-700">
                        See what merchants see
                      </Link>
                    </span>
                  </span>
                  {canChange && (
                    <PartnerControls partnerId={p.id} status={p.status} hasPhoto={!!p.photoUrl} checked={!!p.identityCheckedAt} trained={!!p.trainedAt} documents={DOCUMENTS} />
                  )}
                </div>
              </div>
            ))
          )}
        </Panel>
      </div>
    </PageShell>
  );
}
