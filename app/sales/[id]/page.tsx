import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, primaryAction, secondaryAction } from "@/components/shell/Page";
import { StatusPill, Timeline } from "@/components/shell/Parts";
import { Icon } from "@/components/shell/icons";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { formatGHS, formatMoney } from "@/lib/money";
import { loadSaleDetail, type SaleDetail } from "@/lib/sales/detail";

export const dynamic = "force-dynamic";

// One sale (Sales spec v1.0, 7): the amount, what it is, how it was paid and
// what is still owed first; then the lines as sold, the money, what came off
// it, the records it is tied to, and what happened in order. No Edit button:
// a posted sale is never changed here. Each action opens the product that
// owns it.

const ACCRA = "Africa/Accra";

function when(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short", year: "numeric" })}, ${d.toLocaleTimeString("en-GB", { timeZone: ACCRA, hour: "2-digit", minute: "2-digit" })}`;
}

function Card({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  const id = `card-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-4">
      <div className="flex items-center justify-between gap-3">
        <h2 id={id} className="font-heading text-base font-bold text-ink-heading">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Line({ k, v, sub, strong = false }: { k: string; v: string; sub?: string | null; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-t border-neutral-100 py-2 first:border-t-0">
      <span className="flex min-w-0 flex-col">
        <span className={`text-[13.5px] ${strong ? "font-semibold text-ink" : "text-neutral-700"}`}>{k}</span>
        {sub && <span className="text-[12.5px] text-neutral-600">{sub}</span>}
      </span>
      <span className={`num flex-none text-[13.5px] ${strong ? "font-bold text-ink" : "text-ink"}`}>{v}</span>
    </div>
  );
}

export default async function SaleDetailPage({ params, searchParams }: { params: { id: string }; searchParams: { from?: string } }) {
  await checkPageAccess("/sales");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/signin");
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) notFound();

  // Back to the list exactly as it was left: scope, filters and page.
  const back = searchParams.from && searchParams.from.startsWith("?") ? `/sales${searchParams.from}` : "/sales";

  let sale: SaleDetail | null;
  try {
    sale = await loadSaleDetail(workspace.businessId, params.id, workspace.placeFilter);
  } catch {
    return (
      <ModulePage identity={MODULES.sales} title="Sale">
        <EmptyState
          title="We could not open this sale just now."
          detail="Nothing has changed on it. Try again in a moment."
          action={
            <Link href={`/sales/${params.id}`} className={secondaryAction}>
              Try again
            </Link>
          }
        />
      </ModulePage>
    );
  }
  if (!sale) notFound();

  const money = (n: number) => (sale!.currency === "GHS" ? formatGHS(n) : formatMoney(n, sale!.currency));
  const [primary, ...more] = sale.actions;
  const reversed = sale.status === "reversed";

  return (
    <ModulePage identity={MODULES.sales} title={sale.reference}>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Link href={back} className={`${secondaryAction} min-h-[40px] self-start`}>
            <Icon name="back" size={15} />
            All sales
          </Link>

          <section aria-labelledby="sale-head" className="flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-4">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-neutral-600">
                {sale.channelLabel}
                {sale.device ? ` · ${sale.device}` : ""}
              </span>
              <h2 id="sale-head" className={`num font-heading text-[30px] font-extrabold leading-[1.15] ${reversed ? "text-neutral-600 line-through" : "text-ink-heading"}`}>
                {money(sale.total)}
              </h2>
              <p className="text-[13.5px] text-neutral-700">
                {when(sale.earnedAt ?? sale.occurredAt)}
                {sale.place ? ` · ${sale.place}` : ""}
                {sale.soldBy ? ` · ${sale.soldBy}` : ""}
              </p>
              <p className="text-[13.5px] text-neutral-700">{sale.customer ? sale.customer.name : "Walk-in / not recorded"}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <StatusPill tone={sale.statusLabel.tone}>{sale.statusLabel.text}</StatusPill>
              <StatusPill tone={sale.pay.tone}>{sale.pay.text}</StatusPill>
              {!sale.earnedAt && <StatusPill tone="mute">Not counted as a sale yet</StatusPill>}
            </div>
            {sale.money.hasObligation && sale.money.outstanding > 0.004 && !reversed && (
              <p className="flex items-start gap-2 rounded-[12px] bg-gold-100 px-3.5 py-2.5 text-[13px] text-gold-700">
                <Icon name="money" size={16} />
                <span>
                  Amount still to collect: <strong className="num">{money(sale.money.outstanding)}</strong>
                </span>
              </p>
            )}
            {sale.pay.text === "MoMo recorded externally" && (
              <p className="flex items-start gap-2 rounded-[12px] bg-gold-100 px-3.5 py-2.5 text-[13px] text-gold-700">
                <Icon name="alert" size={16} />
                <span>This MoMo was recorded by the business, not confirmed by a provider. Check it against your MoMo statement before you rely on it.</span>
              </p>
            )}
          </section>

          <Card title="Items">
            {sale.lines.length === 0 ? (
              <p className="text-[13.5px] text-neutral-600">No item lines were recorded on this sale.</p>
            ) : (
              <div className="flex flex-col">
                {sale.lines.map((l, i) => (
                  <Line
                    key={i}
                    k={`${l.name}${l.quantity !== 1 ? ` × ${l.quantity % 1 === 0 ? l.quantity : l.quantity.toFixed(3)}` : ""}`}
                    sub={[l.quantity !== 1 ? `${money(l.unitPrice)} each` : null, l.discount > 0 ? `${money(l.discount)} off` : null, l.tax > 0 ? `${money(l.tax)} tax` : null, l.priceNote].filter(Boolean).join(" · ") || null}
                    v={money(l.total)}
                  />
                ))}
              </div>
            )}
            <div className="flex flex-col border-t border-neutral-200 pt-1">
              {(sale.discount > 0 || sale.tax > 0 || sale.charges > 0) && <Line k="Subtotal" v={money(sale.subtotal)} />}
              {sale.discount > 0 && <Line k="Discounts" v={`−${money(sale.discount)}`} />}
              {sale.tax > 0 && <Line k="Tax" v={money(sale.tax)} />}
              {sale.charges > 0 && <Line k="Delivery and other charges" v={money(sale.charges)} />}
              <Line k="Sale total" v={money(sale.total)} strong />
            </div>
          </Card>

          <Card title="Money">
            <div className="flex flex-col">
              <Line k="Sale total" v={money(sale.total)} />
              {sale.money.hasObligation ? (
                <>
                  <Line k="Paid" v={money(sale.money.paid)} sub={sale.money.refunded > 0 ? `After ${money(sale.money.refunded)} given back` : null} />
                  {sale.money.credited > 0 && <Line k="Credited" v={money(sale.money.credited)} sub="Taken off what is owed. No money moved." />}
                  <Line k="Amount still to collect" v={money(sale.money.outstanding)} strong />
                </>
              ) : (
                <Line k="What is owed" v="Not recorded" sub="This sale has no amount owed on record." />
              )}
            </div>
            {sale.payments.length > 0 && (
              <ul className="flex flex-col gap-2">
                {sale.payments.map((p) => (
                  <li key={p.id} className="flex flex-col gap-1 rounded-[12px] bg-neutral-50 px-3.5 py-2.5">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="text-[13.5px] font-semibold text-ink">
                        {p.reversed ? "Given back" : p.method}
                        {p.reference && <span className="mono ml-1.5 text-xs font-normal text-neutral-600">Ref {p.reference}</span>}
                      </span>
                      <span className={`num text-[13.5px] font-bold ${p.reversed ? "text-neutral-600" : "text-ink"}`}>
                        {p.reversed ? "−" : ""}
                        {money(p.amount)}
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-neutral-600">
                      <StatusPill tone={p.tone}>{p.proof}</StatusPill>
                      {when(p.at)}
                      {p.by ? ` · ${p.by}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {sale.adjustments.length > 0 && (
            <Card title="Taken off this sale">
              <div className="flex flex-col">
                {sale.adjustments.map((a, i) => (
                  <Line key={i} k={a.label} sub={`${a.reason} · ${when(a.at)}${a.by ? ` · ${a.by}` : ""}`} v={`−${money(a.amount)}`} />
                ))}
              </div>
              <p className="text-[12.5px] text-neutral-600">The original sale stays on record. Money handed back shows under Money.</p>
            </Card>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {primary ? (
            <Card title="Next step">
              <p className="text-[13px] text-neutral-700">{primary.why}</p>
              <Link href={primary.href} className={`${primaryAction} justify-center`}>
                {primary.label}
              </Link>
              {more.map((a) => (
                <Link key={a.href + a.label} href={a.href} className={`${secondaryAction} justify-center`}>
                  {a.label}
                </Link>
              ))}
            </Card>
          ) : null}

          {sale.links.length > 0 && (
            <Card title="Related records">
              <ul className="flex flex-col">
                {sale.links.map((l, i) => (
                  <li key={i} className="border-t border-neutral-100 first:border-t-0">
                    {l.href ? (
                      <Link href={l.href} className="tap flex min-h-[44px] items-center justify-between gap-3 py-2 hover:text-teal-800">
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate text-[13.5px] font-semibold text-ink">{l.label}</span>
                          <span className="text-[12.5px] text-neutral-600">{l.detail}</span>
                        </span>
                        <Icon name="chev" size={15} />
                      </Link>
                    ) : (
                      <span className="flex min-h-[44px] flex-col justify-center py-2">
                        <span className="text-[13.5px] font-semibold text-ink">{l.label}</span>
                        <span className="text-[12.5px] text-neutral-600">{l.detail}</span>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card title="Activity">
            <Timeline entries={sale.activity.map((a) => ({ id: a.id, title: a.title, detail: when(a.at), tone: a.tone }))} />
          </Card>
        </div>
      </div>
    </ModulePage>
  );
}
