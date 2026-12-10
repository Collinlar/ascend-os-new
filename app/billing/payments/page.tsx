import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Card, Pill, day } from "@/components/billing/Parts";
import { BalanceCard, ghsExact } from "@/components/commercial/Kit";
import { MODULES, billingTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { supabaseServer } from "@/lib/supabase";
import { ghs, loadBilling } from "@/lib/billing/load";
import { onlinePaymentsReady } from "@/lib/billing/pay-online";

export const dynamic = "force-dynamic";

// Balance & Payments (Commercial Simplification PRD, section 5.3; first
// drawn as Balance and receipts in round 5, K2): your payments to Ascend.
// Merchant sales and settlements stay in Money, never here. The Balance,
// how it is used (your money and sponsored credit in their own columns,
// sponsored credit used first for promotion), what live campaigns hold,
// and every purchase with payment and delivery shown apart. A receipt
// shows payment, never delivery.

const PAID_WITH: Record<string, string> = { bank_transfer: "Bank transfer", momo: "MoMo", cash: "Cash", card: "Card", momo_online: "MoMo, in the app", card_online: "Card, in the app", balance: "Ascend Balance", sponsor: "Paid by your sponsor" };
const DELIVERY: Record<string, { label: string; tone: "ok" | "warn" | "info" | "teal" }> = {
  running: { label: "Running", tone: "ok" },
  awaiting_approval: { label: "Waiting for your approval", tone: "warn" },
  preparing: { label: "Being prepared", tone: "info" },
  delivered: { label: "Delivered", tone: "ok" },
};

function signed(n: number): string {
  if (n === 0) return "";
  return `${n > 0 ? "+" : "-"}${ghsExact(Math.abs(n))}`;
}

export default async function BalanceAndPaymentsPage() {
  await checkPageAccess("/billing");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.billing}>
        <EmptyState title="Sign in to see this." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const d = await loadBilling(workspace.businessId);
  const db = supabaseServer();
  const monthStart = `${new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" }).slice(0, 7)}-01T00:00:00Z`;
  const [spend, look] = await Promise.all([
    db.from("balance_entry").select("amount, service_key").eq("business_id", workspace.businessId).in("kind", ["deduction", "reversal"]).gte("created_at", monthStart).limit(5000),
    db.from("document_branding").select("trading_name, tin, email").eq("business_id", workspace.businessId).maybeSingle(),
  ]);
  const rows = (spend.data ?? []) as Array<{ amount: number; service_key: string | null }>;
  // "|| 0" turns minus zero (nothing spent) into 0, so it never reads "GHS -0".
  const sum = (re: RegExp) => -rows.filter((r) => re.test(r.service_key ?? "")).reduce((n, r) => n + Number(r.amount), 0) || 0;
  const promotion = sum(/^discover\./);
  const messages = sum(/^messaging\./);
  const services = sum(/^billing\./);
  const total = Math.max(0, promotion + messages + services);
  const purchases = d.orders.filter((o) => o.status !== "cancelled");
  const history = d.balance.entries.slice(0, 60);
  const online = onlinePaymentsReady();

  return (
    <ModulePage identity={MODULES.billing} tabs={billingTabs("/billing/payments")}>
      <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-heading text-[20px] font-extrabold text-ink-heading">Your payments to Ascend.</h2>
          <p className="mt-1 text-[13.5px] text-neutral-600">Your sales money and settlements are in Money, never here.</p>
        </div>
        <div className="flex flex-col sm:items-end">
          <span className="text-[12px] text-neutral-500">Paid to Ascend this year</span>
          <span className="num font-heading text-[22px] font-extrabold text-ink-heading">{ghs(d.paidThisYear)}</span>
        </div>
      </div>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card className="!px-0 !py-0 overflow-hidden">
            <div className="px-[18px] pb-2 pt-4 sm:px-5">
              <h2 className="font-heading text-base font-bold text-ink-heading">How your Balance is used</h2>
              <p className="text-[12.5px] text-neutral-500">Sponsored credit pays for Discover promotion first. Your own money pays for everything else.</p>
            </div>
            {d.balance.reserved > 0 && (
              <div className="flex items-center justify-between gap-3 border-t border-neutral-100 bg-neutral-50 px-[18px] py-2.5 text-[13px] sm:px-5">
                <span className="text-ink">Reserved for live campaigns, until they spend it or end</span>
                <span className="num font-semibold text-ink">{ghsExact(d.balance.reserved)}</span>
              </div>
            )}
            {history.length === 0 ? (
              <p className="border-t border-neutral-100 px-[18px] py-4 text-[13.5px] text-neutral-600 sm:px-5">Nothing yet. A top-up or sponsored credit shows here.</p>
            ) : (
              <div className="overflow-x-auto border-t border-neutral-100">
                <table className="w-full min-w-[560px] border-collapse text-[13px]">
                  <thead>
                    <tr className="text-left text-[11.5px] text-neutral-500">
                      <th scope="col" className="px-5 py-2.5 font-semibold">Date</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">What</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-semibold">Your money</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-semibold">Sponsored</th>
                      <th scope="col" className="px-5 py-2.5 text-right font-semibold">Your money after</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((e) => (
                      <tr key={e.id} className="border-t border-neutral-100">
                        <td className="whitespace-nowrap px-5 py-2.5 text-neutral-600">{day(e.at)}</td>
                        <td className="px-3 py-2.5 text-ink">{e.what}</td>
                        <td className={`num px-3 py-2.5 text-right font-semibold ${e.ownDelta > 0 ? "text-success-ink" : "text-ink"}`}>{signed(e.ownDelta)}</td>
                        <td className={`num px-3 py-2.5 text-right font-semibold ${e.sponsoredDelta > 0 ? "text-success-ink" : "text-ink"}`}>{signed(e.sponsoredDelta)}</td>
                        <td className="num px-5 py-2.5 text-right text-ink">{ghsExact(e.ownAfter)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="!px-0 !py-0 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-[18px] pb-2 pt-4 sm:px-5">
              <h2 className="font-heading text-base font-bold text-ink-heading">Purchases and receipts</h2>
              <span className="text-[12.5px] text-neutral-500">Payment and delivery shown separately</span>
            </div>
            {purchases.length === 0 ? (
              <p className="border-t border-neutral-100 px-[18px] py-4 text-[13.5px] text-neutral-600 sm:px-5">Nothing bought from Ascend yet.</p>
            ) : (
              purchases.map((o) => {
                const del = o.kind === "purchase" && o.status === "paid" && o.deliveryStatus ? DELIVERY[o.deliveryStatus] : null;
                return (
                  <div key={o.id} className="flex flex-col gap-1.5 border-t border-neutral-100 px-[18px] py-3 sm:flex-row sm:items-center sm:gap-3 sm:px-5">
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-[14px] font-semibold text-ink">{o.kind === "top_up" ? "Ascend Balance top-up" : o.description}</span>
                      <span className="text-[12.5px] text-neutral-500">
                        {day(o.recordedAt ?? o.requestedAt)} · <span className="font-mono">{o.reference}</span>
                        {o.paidWith ? ` · ${PAID_WITH[o.paidWith] ?? o.paidWith}` : ""}
                      </span>
                    </span>
                    <span className="flex flex-none flex-wrap items-center justify-between gap-2 sm:justify-end">
                      <span className="num text-[14px] font-bold text-ink">{ghs(o.amount)}</span>
                      {o.status === "paid" ? (
                        <>
                          <Pill tone="ok">Paid</Pill>
                          {del && <Pill tone={del.tone}>{del.label}</Pill>}
                          <Link href={`/billing/receipt/${o.id}`} className="tap flex min-h-[44px] items-center px-1 text-[13px] font-bold text-teal-700 hover:text-teal-800">
                            Receipt
                          </Link>
                        </>
                      ) : (
                        <Link href={o.kind === "top_up" ? "/billing/get/top-up" : `/billing/get/${o.sku}`} className="tap flex min-h-[44px] items-center gap-2 text-[13px] font-bold text-teal-700">
                          <Pill tone="warn">Waiting for payment</Pill> See how to pay
                        </Link>
                      )}
                    </span>
                  </div>
                );
              })
            )}
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <BalanceCard
            b={{ available: d.balance.available, own: d.balance.own, sponsored: d.balance.sponsored, reserved: d.balance.reserved, sponsorUntil: d.balance.sponsor?.until ?? null }}
            historyHref="/billing/payments"
            showHistory={false}
          />

          <Card>
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-heading text-base font-bold text-ink-heading">Spent this month</h2>
              <span className="num font-heading text-[20px] font-extrabold text-ink-heading">{ghs(total)}</span>
            </div>
            <div className="mt-2 flex flex-col gap-1.5 text-[13px]">
              <span className="flex justify-between gap-3"><span className="text-neutral-600">Discover promotion</span><span className="num font-semibold text-ink">{ghs(promotion)}</span></span>
              <span className="flex justify-between gap-3"><span className="text-neutral-600">Customer messages</span><span className="num font-semibold text-ink">{ghs(messages)}</span></span>
              <span className="flex justify-between gap-3"><span className="text-neutral-600">Ascend services from your Balance</span><span className="num font-semibold text-ink">{ghs(services)}</span></span>
            </div>
          </Card>

          <Card>
            <h2 className="font-heading text-base font-bold text-ink-heading">How you pay Ascend</h2>
            <div className="mt-2 flex flex-col gap-2 text-[13px]">
              <span className="flex items-center justify-between gap-3"><span className="text-ink">From your Ascend Balance</span><Pill tone="teal">Now</Pill></span>
              <span className="flex items-center justify-between gap-3"><span className={online ? "text-ink" : "text-neutral-600"}>MoMo or card in the app</span><Pill tone={online ? "teal" : "mute"}>{online ? "Now" : "Coming"}</Pill></span>
              <span className="flex items-center justify-between gap-3"><span className="text-ink">Bank transfer or MoMo to Ascend</span><Pill tone="teal">Now</Pill></span>
            </div>
            <p className="mt-2 text-[12.5px] text-neutral-500">Paying directly gives the same rights as paying from your Balance. Ascend never takes money from your sales or settlements.</p>
          </Card>

          <Card>
            <h2 className="font-heading text-base font-bold text-ink-heading">Details on your receipts</h2>
            <div className="mt-2 flex flex-col gap-1.5 text-[13px]">
              <span className="flex justify-between gap-3"><span className="text-neutral-600">Business</span><span className="text-right text-ink">{(look.data?.trading_name as string) || d.businessName}</span></span>
              <span className="flex justify-between gap-3"><span className="text-neutral-600">TIN</span><span className="text-right text-ink">{(look.data?.tin as string) || "Not added"}</span></span>
              <span className="flex justify-between gap-3"><span className="text-neutral-600">Email on receipts</span><span className="break-all text-right text-ink">{(look.data?.email as string) || "Not added"}</span></span>
            </div>
            <Link href="/documents/look" className="tap mt-1 inline-flex min-h-[44px] items-center text-[13px] font-bold text-teal-700 hover:text-teal-800">Change these details</Link>
          </Card>
        </div>
      </div>
    </ModulePage>
  );
}
