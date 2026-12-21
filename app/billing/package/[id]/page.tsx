import Link from "next/link";
import { notFound } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, secondaryAction } from "@/components/shell/Page";
import { Card, Pill } from "@/components/billing/Parts";
import { SetupChecklist } from "@/components/billing/SetupChecklist";
import { ghsExact } from "@/components/commercial/Kit";
import { MODULES, billingTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { loadPackages, packageSummary } from "@/lib/billing/package";
import { PACK_USE, USE } from "@/lib/billing/my-services";
import { setupChecklist } from "@/lib/billing/setup-check";
import { QuoteSheet } from "@/components/commercial/QuoteSheet";
import { bankDetails, loadBilling } from "@/lib/billing/load";
import { CancelOrder, PayOnline } from "@/components/billing/BillingActions";
import { onlinePaymentsReady } from "@/lib/billing/pay-online";
import { markPackageSeen } from "@/lib/billing/ascend-switched-on";

export const dynamic = "force-dynamic";

// My Package (Package Builder, Phase 3): one business solution, each part
// with where it stands today (on until a date, waiting for the setup, units
// left, Ascend's work), the setup checklist while Ascend is working, and
// what was agreed: the quote's lines, terms and the receipt. Each part that
// is on opens the product that runs it.

const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });

export default async function MyPackagePage({ params }: { params: { id: string } }) {
  await checkPageAccess("/billing");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.billing}>
        <EmptyState title="Sign in to see this." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  if (!/^[0-9a-f-]{36}$/.test(params.id)) notFound();
  const [p] = await loadPackages(workspace.businessId, params.id);
  if (!p) notFound();
  // Opened once: Home stops saying Ascend switched it on.
  await markPackageSeen(workspace.businessId, params.id).catch(() => undefined);
  const sum = packageSummary(p);
  const checks = p.settingUp && p.request ? await setupChecklist(workspace.businessId, p.request.wants, p.request.sku).catch(() => []) : [];
  // An addition waiting for the owner is paid here, the way any quote is.
  const toPay = p.pending.filter((x) => !x.paying);
  const d = toPay.length ? await loadBilling(workspace.businessId) : null;

  return (
    <ModulePage identity={MODULES.billing} tabs={billingTabs("/billing")}>
      <div className="flex max-w-[780px] flex-col gap-4">
        <Link href="/billing" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
          Back to My Services
        </Link>

        <header className="flex flex-col gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Your business solution</span>
          <h2 className="font-heading text-[26px] font-extrabold leading-[1.15] text-ink-heading sm:text-[30px]">{p.name}</h2>
          <span className="flex flex-wrap items-center gap-2">
            <Pill tone={sum.tone}>{sum.chip}</Pill>
            <span className="text-[13.5px] text-neutral-600">{sum.line}</span>
          </span>
          {p.places && (
            <span className="text-[13.5px] text-ink">
              Reports for {p.places.join(" and ")} only. Everything else covers your whole business.
            </span>
          )}
        </header>

        {p.waiting.length > 0 && (
          <Card className="!border-gold !bg-gold-light">
            <h3 className="font-heading text-[16px] font-bold text-ink-heading">Ascend is waiting for this from you</h3>
            <ul className="mt-2 flex flex-col gap-2">
              {p.waiting.map((w, i) => (
                <li key={i} className="flex flex-col">
                  <span className="text-[14.5px] font-semibold text-ink">{w.says}</span>
                  <span className="text-[12.5px] text-gold-ink">
                    Since {dayLabel(w.since)}
                    {w.part ? `, for ${w.part}` : ""}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[13px] text-ink">Send it to your Ascend contact on WhatsApp. The work goes on as soon as it arrives.</p>
          </Card>
        )}

        {p.settingUp && !p.refunded && !p.request?.readyAt && p.parts.some((x) => x.chip === "Starts with your setup") && (
          <Card>
            <h3 className="font-heading text-[16px] font-bold text-ink-heading">How your setup finishes</h3>
            <ol className="mt-2 flex flex-col gap-2 text-[13.5px] text-ink">
              <li>
                <span className="font-bold">1. Ascend&apos;s team does the work.</span>{" "}
                {p.parts
                  .filter((x) => x.kind === "work" && x.chip !== "Done")
                  .map((x) => x.label)
                  .join(", ") || "Your setup"}
                . Everything marked On you can use now.
              </li>
              <li>
                <span className="font-bold">2. Ascend marks it ready.</span> A notice shows on your Home and on this page.
              </li>
              <li>
                <span className="font-bold">3. You check it and accept it.</span> The button to accept appears on this page then. The{" "}
                {p.parts.filter((x) => x.chip === "Starts with your setup").length} parts marked Starts with your setup begin that day.
              </li>
            </ol>
            {(() => {
              const latest = p.parts.map((x) => /on (\d{1,2} \w{3} \d{4}) at the latest/.exec(x.line)?.[1]).find(Boolean);
              return latest ? (
                <p className="mt-2 text-[13px] text-neutral-600">
                  If the setup is not accepted by {latest}, they start that day anyway, so none of their time is lost waiting.
                </p>
              ) : null;
            })()}
          </Card>
        )}

        {p.request?.readyAt && !p.request.deliveredAt && (
          <Card className="!border-gold !bg-gold-light">
            <h3 className="font-heading text-[16px] font-bold text-ink-heading">Ascend has finished your setup</h3>
            <p className="mt-1 text-[13.5px] text-ink">Check what was done. When you accept it, the parts that wait for your setup start that day.</p>
            <Link href={`/billing/ask/${p.request.sku}`} className={`${secondaryAction} mt-3`}>
              Check and accept my setup
            </Link>
          </Card>
        )}

        {toPay.map((a) => (
          <div key={a.id} className="flex flex-col gap-2">
            <h3 className="font-heading text-[17px] font-bold text-ink-heading">Ascend added to your package</h3>
            {a.note && <p className="rounded-[14px] bg-teal-light px-4 py-3 text-[13.5px] text-ink">{a.note}</p>}
            <QuoteSheet
              businessId={workspace.businessId}
              quote={{ id: a.id, reference: a.reference, title: a.title, lines: a.lines, amount: a.amount, heldUntil: a.heldUntil, terms: a.terms, freeAlternative: null, freeAlternativeHref: null, scope: a.scope }}
              ownAvailable={d?.balance.ownAvailable ?? 0}
              sponsored={d?.balance.sponsored ?? 0}
              online={onlinePaymentsReady()}
              returnPath={`/billing/package/${p.orderId}`}
            />
          </div>
        ))}
        {p.pending
          .filter((x) => x.paying)
          .map((a) => (
            <Card key={a.id}>
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-[14.5px] font-bold text-ink">{a.title}</span>
                <Pill tone="info">Payment pending</Pill>
              </span>
              {a.order?.onlineStatus === "needs_a_person" ? (
                <p className="mt-2 rounded-[12px] bg-gold-light px-3 py-2 text-[13px] text-ink">Paystack took a payment for this addition that Ascend is checking. You do not need to pay again.</p>
              ) : (
                <>
                  {a.order && onlinePaymentsReady() && (
                    <div className="mt-2">
                      <PayOnline businessId={workspace.businessId} orderId={a.order.id} returnPath={`/billing/package/${p.orderId}`} label={`Pay ${ghsExact(a.amount)} by MoMo or card`} />
                    </div>
                  )}
                  {a.order && (
                    <div className="mt-3 flex flex-col gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Your transfer reference</span>
                      <p className="num font-mono text-[20px] font-bold text-ink-heading">{a.order.reference}</p>
                      <p className="text-[13.5px] leading-relaxed text-ink">
                        Pay <strong>{ghsExact(a.amount)}</strong> to Ascend and put <strong>{a.order.reference}</strong> as the reference.{" "}
                        {bankDetails() ? "" : "Ascend sends you the account details on WhatsApp the same working day."}
                      </p>
                      {bankDetails() && <p className="whitespace-pre-line rounded-[12px] bg-neutral-50 px-3 py-2 text-[13px] text-ink">{bankDetails()}</p>}
                    </div>
                  )}
                </>
              )}
              <p className="mt-2 text-[12.5px] text-neutral-600">Its parts switch on as soon as Ascend records the money. Quote {a.reference}.</p>
              {a.order && a.order.onlineStatus !== "needs_a_person" && <CancelOrder businessId={workspace.businessId} orderId={a.order.id} />}
            </Card>
          ))}

        <Card className="!px-0 !py-0 overflow-hidden">
          <h3 className="px-[18px] pb-3 pt-4 font-heading text-[17px] font-bold text-ink-heading sm:px-5">What is in it</h3>
          {p.parts.map((x, k) => {
            const use = x.on ? (x.kind === "pass" && x.productSetKey ? USE[x.productSetKey] : x.kind === "pack" && x.capability ? PACK_USE[x.capability] : null) ?? null : null;
            return (
              <div key={k} className="flex flex-col gap-2 border-t border-neutral-100 px-[18px] py-3.5 sm:flex-row sm:items-center sm:gap-4 sm:px-5">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[14.5px] font-bold text-ink">{x.label}</span>
                    <Pill tone={x.tone}>{x.chip}</Pill>
                  </span>
                  <span className="text-[13px] leading-snug text-neutral-600">
                    {x.line}
                    {x.where ? `. For ${x.where} only` : ""}
                    {x.addedAt ? `. Added on ${dayLabel(x.addedAt)}` : ""}
                  </span>
                  {x.refund && <span className="text-[13px] leading-snug text-ink">{x.refund}</span>}
                  {x.steps.length > 0 && (
                    <span className="mt-1 flex flex-col gap-0.5">
                      <span className="text-[12px] font-semibold text-neutral-600">
                        {x.steps.filter((s) => s.done).length} of {x.steps.length} steps done
                      </span>
                      <ul className="flex flex-col gap-0.5">
                        {x.steps.map((s, i) => (
                          <li key={i} className={`flex items-center gap-2 text-[13px] ${s.done ? "text-ink" : "text-neutral-600"}`}>
                            <span aria-hidden="true" className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${s.done ? "bg-teal-700 text-white" : "border border-neutral-300"}`}>
                              {s.done ? "✓" : ""}
                            </span>
                            <span>
                              {s.name}
                              <span className="sr-only">{s.done ? ", done" : ", not yet"}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </span>
                  )}
                </span>
                {use && (
                  <Link href={use.href} className="tap inline-flex min-h-[44px] flex-none items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800 sm:self-center">
                    Use now
                  </Link>
                )}
              </div>
            );
          })}
        </Card>

        {checks.length > 0 && (
          <Card>
            <h3 className="font-heading text-[16px] font-bold text-ink-heading">Your setup so far</h3>
            <p className="mb-3 mt-1 text-[13px] text-neutral-600">Read from your business as it is now.</p>
            <SetupChecklist items={checks} />
            {p.request && (
              <Link href={`/billing/ask/${p.request.sku}`} className="tap mt-2 inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                Open your setup request {p.request.reference}
              </Link>
            )}
          </Card>
        )}

        {p.quote && (
          <details className="group rounded-[20px] border border-line-brand bg-white">
            <summary className="tap flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-[18px] text-[14px] font-bold text-ink sm:px-5">
              <span>What you agreed to, quote {p.quote.reference}</span>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-none transition-transform group-open:rotate-90 motion-reduce:transition-none">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </summary>
            <div className="flex flex-col gap-3 border-t border-neutral-100 px-[18px] py-4 sm:px-5">
              <ul className="flex flex-col gap-1.5">
                {p.quote.lines.map((l, k) => (
                  <li key={k} className="flex items-baseline justify-between gap-3 text-[13.5px]">
                    <span className="min-w-0">
                      <span className="text-ink">{l.label}</span>
                      {l.detail && <span className="block text-[12.5px] text-neutral-600">{l.detail}</span>}
                    </span>
                    <span className="num flex-none text-ink">{ghsExact(l.amount)}</span>
                  </li>
                ))}
                <li className="flex items-baseline justify-between gap-3 border-t border-neutral-100 pt-2 text-[14px] font-bold">
                  <span className="text-ink">Paid{p.paidAt ? ` on ${dayLabel(p.paidAt)}` : ""}</span>
                  <span className="num text-ink">{ghsExact(p.amount)}</span>
                </li>
              </ul>
              {p.quote.estimate && <p className="text-[13px] text-neutral-600">Estimate: {p.quote.estimate}</p>}
              {p.quote.excluded.length > 0 && <p className="text-[13px] text-neutral-600">Not included: {p.quote.excluded.join(", ")}.</p>}
              {p.quote.ownerProvides.length > 0 && <p className="text-[13px] text-neutral-600">You provide: {p.quote.ownerProvides.join(", ")}.</p>}
              {p.quote.terms.length > 0 && (
                <ul className="flex list-disc flex-col gap-1 pl-5 text-[12.5px] text-neutral-600">
                  {p.quote.terms.map((t, k) => (
                    <li key={k}>{t}</li>
                  ))}
                </ul>
              )}
              <Link href={`/billing/receipt/${p.orderId}`} className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
                See the receipt {p.orderReference}
              </Link>
              {p.refunds.length > 0 && (
                <ul className="flex flex-col gap-1 border-t border-neutral-100 pt-3">
                  <li className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Money back</li>
                  {p.refunds.map((r, i) => (
                    <li key={i} className="flex flex-col text-[13.5px]">
                      <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="text-ink">{r.label}</span>
                        <span className="num text-ink">{ghsExact(r.amount)}</span>
                      </span>
                      <span className="text-[12.5px] text-neutral-600">
                        {r.how} on {dayLabel(r.at)}. {r.reason}{/[.!?]$/.test(r.reason) ? "" : "."}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {p.additions.length > 0 && (
                <ul className="flex flex-col gap-1 border-t border-neutral-100 pt-3">
                  <li className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Added since</li>
                  {p.additions.map((a) => (
                    <li key={a.orderId} className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13.5px]">
                      <span className="text-ink">
                        {a.title}
                        {a.paidAt ? <span className="text-neutral-600">, paid on {dayLabel(a.paidAt)}</span> : null}
                      </span>
                      <span className="flex items-baseline gap-3">
                        <span className="num text-ink">{ghsExact(a.amount)}</span>
                        <Link href={`/billing/receipt/${a.orderId}`} className="tap inline-flex min-h-[44px] items-center font-bold text-teal-700 hover:text-teal-800">
                          Receipt
                        </Link>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        )}
      </div>
    </ModulePage>
  );
}
