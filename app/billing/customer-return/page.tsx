import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Card, day } from "@/components/billing/Parts";
import { EntitlementChip, PurchaseStatus, purchaseSteps } from "@/components/commercial/Kit";
import { StopWinBack, WinBackDraft } from "@/components/workflows/WinBack";
import { MODULES, billingTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { ghs } from "@/lib/billing/load";
import { loadWinBack } from "@/lib/workflows/winback";
import { growthNote } from "@/lib/growth/routes";

export const dynamic = "force-dynamic";

// Customer Return (round 8, R7b; Ascend Plans Web, checkout): quote, paid,
// your approval, running. Paying makes a draft that sends nothing; the
// owner chooses who it reaches and the offer, sees what will happen and
// what it can cost, and approves it. Running shows what went out, who came
// back and the messages left, with stop.

const btn = "tap inline-flex min-h-[48px] items-center justify-center rounded-control bg-teal-700 px-5 text-[14.5px] font-bold text-white hover:bg-teal-800";
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Accra", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const n = (v: number) => v.toLocaleString("en-GB");

export default async function CustomerReturnPage({ searchParams = {} }: { searchParams?: { from?: string; why?: string } }) {
  await checkPageAccess("/billing");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.billing}>
        <EmptyState title="Sign in to see this." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const d = await loadWinBack(workspace.businessId);
  const note = growthNote(searchParams.from, searchParams.why);
  const w = d.workflow && d.workflow.status !== "stopped" ? d.workflow : null;
  const ended = d.workflow?.status === "stopped" ? d.workflow : null;
  const a60 = d.audience[60];

  const flow = purchaseSteps({
    delivery: "needs_approval",
    paid: Boolean(w),
    paidDetail: w?.orderPaidAt ? `Paid ${day(w.orderPaidAt)}` : undefined,
    deliveryStatus: w ? (w.status === "draft" ? "awaiting_approval" : "running") : null,
    approvedAt: w?.approvedAt ?? null,
  });

  return (
    <ModulePage identity={MODULES.billing} tabs={billingTabs("/billing")}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <Link href="/billing" className="tap inline-flex min-h-[44px] items-center self-start text-[13px] font-semibold text-teal-700 hover:text-teal-800">
            My Services
          </Link>
          <h2 className="font-heading text-[22px] font-extrabold leading-tight text-ink-heading sm:text-[26px]">Customer Return</h2>
          <p className="max-w-[640px] text-[14px] text-neutral-600">Bring regulars back with follow-ups you approve. Only customers who agreed to hear from you, and nothing is sent until you say so.</p>
        </div>
        {note && <p className="rounded-[14px] bg-teal-50 px-4 py-3 text-[13.5px] text-teal-900">{note}</p>}

        {!d.ready || !d.entry ? (
          <EmptyState title="Customer Return switches on after this week's update." detail="Your customer list and WhatsApp links stay free in Customers." />
        ) : (
          <>
            <Card>
              <PurchaseStatus steps={flow.steps} current={flow.current} label="Where your Customer Return is" />
            </Card>

            {!w && (
              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
                <Card className="flex flex-col gap-3">
                  <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Who it could reach today</span>
                  <p className="font-heading text-[30px] font-extrabold leading-none text-ink-heading">
                    {n(a60.reachable)} <span className="text-[15px] font-semibold text-neutral-600">of {n(a60.inactive)} regulars</span>
                  </p>
                  <p className="text-[13.5px] text-neutral-700">
                    {a60.inactive === 0
                      ? "No regular has gone 60 days without buying. Customer Return helps when they do."
                      : `${n(a60.inactive)} regulars have not bought in over 60 days. ${n(a60.reachable)} of them agreed to hear from you and have a phone number.`}
                  </p>
                  <p className="text-[12.5px] text-neutral-600">Regulars have bought from you twice or more. You choose 30, 60 or 90 days before you approve anything.</p>
                  {ended && (
                    <p className="rounded-[12px] bg-neutral-50 px-3 py-2 text-[12.5px] text-neutral-700">
                      Your last Customer Return ended. It sent {n(d.sent.first + d.sent.followUps)} messages and {n(d.sent.back)} customer{d.sent.back === 1 ? "" : "s"} came back.
                    </p>
                  )}
                </Card>
                <Card className="flex flex-col gap-3">
                  <h3 className="font-heading text-[16px] font-bold text-ink-heading">What is in it</h3>
                  <ul className="flex flex-col divide-y divide-neutral-100">
                    {d.entry.lines.map((l) => (
                      <li key={l.label} className="flex items-start justify-between gap-3 py-2">
                        <span className="flex flex-col">
                          <span className="text-[13.5px] font-semibold text-ink">{l.label}</span>
                          {l.detail && <span className="text-[12px] text-neutral-500">{l.detail}</span>}
                        </span>
                        <strong className="num text-[13.5px] text-ink">{ghs(Number(l.amount))}</strong>
                      </li>
                    ))}
                  </ul>
                  <p className="flex justify-between border-t border-neutral-200 pt-2 text-[14px]">
                    <span className="font-semibold text-ink">Total</span>
                    <strong className="num text-ink">{ghs(d.entry.amount)}</strong>
                  </p>
                  {d.waiting ? (
                    <Link href={`/billing/get/${d.entry.sku}`} className={btn}>Pay {d.waiting.reference}</Link>
                  ) : (
                    <Link href={`/billing/get/${d.entry.sku}?from=customer_return`} className={btn}>See the quote</Link>
                  )}
                  <Link href="/customers" className="tap inline-flex min-h-[44px] items-center text-[13px] font-semibold text-teal-700 hover:text-teal-800">
                    Keep following up with customers myself, free
                  </Link>
                </Card>
              </div>
            )}

            {w && w.status === "draft" && (
              <>
                <p className="rounded-[14px] bg-gold-100 px-4 py-3 text-[13.5px] text-gold-700">
                  Paid{w.orderReference ? `, receipt ${w.orderReference}` : ""}. Your workflow is a draft. Nothing is sent until you approve it below.
                </p>
                <WinBackDraft
                  businessId={workspace.businessId}
                  workflowId={w.id}
                  initial={w.config}
                  audience={d.audience}
                  messages={d.messagesLeft}
                  businessName={workspace.businessName}
                />
              </>
            )}

            {w && w.status !== "draft" && (
              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
                <Card className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-heading text-[17px] font-bold text-ink-heading">Running</h3>
                    <EntitlementChip state="active" label={w.endsAt ? `Until ${day(w.endsAt)}` : "Running"} />
                  </div>
                  {!d.templateApproved && (
                    <p className="rounded-[12px] bg-gold-100 px-3 py-2 text-[13px] text-gold-700">
                      Waiting for WhatsApp to approve the message. Nothing is sent and no messages are used until then.
                    </p>
                  )}
                  <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {(
                      [
                        ["First messages", d.sent.first],
                        ["Follow-ups", d.sent.followUps],
                        ["Came back", d.sent.back],
                        ["Messages left", d.messagesLeft],
                      ] as const
                    ).map(([k, v]) => (
                      <div key={k} className="flex flex-col rounded-[14px] bg-neutral-50 px-3 py-2.5">
                        <dt className="text-[12px] font-semibold text-neutral-500">{k}</dt>
                        <dd className="num font-heading text-[22px] font-extrabold text-ink-heading">{n(v)}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Recent runs</span>
                    {d.runs.length === 0 ? (
                      <p className="text-[12.5px] text-neutral-500">No runs yet. It checks every few minutes between 9am and 7pm.</p>
                    ) : (
                      <ul className="flex flex-col gap-1.5">
                        {d.runs.map((r, i) => (
                          <li key={i} className="flex flex-col text-[12.5px] sm:flex-row sm:gap-2">
                            <span className="whitespace-nowrap text-neutral-500">{when(r.at)}</span>
                            <span className="text-ink">
                              {r.outcome === "failed" ? "Did not run. " : ""}
                              {r.done > 0 ? `${r.done} sent. ` : ""}
                              {r.note ?? ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </Card>
                <Card className="flex flex-col gap-3">
                  <h3 className="font-heading text-[16px] font-bold text-ink-heading">What you approved</h3>
                  <dl className="flex flex-col gap-2.5 text-[13px]">
                    {(
                      [
                        ["Who receives it", `Regulars who agreed to hear from you, last purchase over ${w.config.inactive_days} days ago`],
                        ["Offer", w.config.offer || "No offer line"],
                        ["Follow-up", w.config.follow_up ? "One, 14 days later, to anyone not back" : "None"],
                        ["When", "Between 9am and 7pm. Nothing after 7pm."],
                        ["Approved by", w.approvedBy ? `${w.approvedBy}${w.approvedAt ? `, ${day(w.approvedAt)}` : ""}` : "You"],
                        ["Ends", w.endsAt ? `${day(w.endsAt)}, or when the messages run out` : "When the messages run out"],
                      ] as const
                    ).map(([k, v]) => (
                      <div key={k} className="flex flex-col">
                        <dt className="text-[12px] font-semibold text-neutral-500">{k}</dt>
                        <dd className="text-ink">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <StopWinBack businessId={workspace.businessId} workflowId={w.id} />
                </Card>
              </div>
            )}
          </>
        )}
      </div>
    </ModulePage>
  );
}
