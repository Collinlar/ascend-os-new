"use client";

// The quote and confirm sheet (round 5, K1). Three states as the design
// draws them: the Balance covers it, the Balance is short (top up, or pay
// directly), and paying directly. The Balance is chosen first only when it
// covers the whole price, so nobody is nudged into topping up. Nothing is
// charged until the button is pressed, and a held price cannot change.

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ghsExact } from "@/components/commercial/Kit";

export interface SheetQuote {
  id: string;
  reference: string;
  title: string;
  lines: Array<{ label: string; amount: number; detail: string | null }>;
  amount: number;
  heldUntil: string;
  terms: string[];
  freeAlternative: string | null;
  freeAlternativeHref: string | null;
  /** A quote Ascend wrote for this business (round 6, S1). */
  scope?: { included: string[]; excluded: string[]; ownerProvides: string[]; estimate: string } | null;
  /** A package a sponsor pays for (0195): accepted, never paid by the owner. */
  paidBySponsor?: boolean;
}

type Funding = "balance" | "online" | "transfer";

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const r = await fetch("/api/billing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: controller.signal });
    clearTimeout(timer);
    return { ok: r.ok, data: await r.json().catch(() => ({})) };
  } catch {
    return { ok: false, data: { error: "We could not reach Ascend just now. Check your connection and tap again." } };
  }
}

function heldLabel(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });
}

export function QuoteSheet({
  businessId,
  quote,
  ownAvailable,
  sponsored,
  online,
  returnPath,
}: {
  businessId: string;
  quote: SheetQuote;
  /** Own money spendable now, after what live campaigns have reserved. */
  ownAvailable: number;
  /** Sponsored credit on the Balance; it is for Discover, so it never pays here. */
  sponsored: number;
  online: boolean;
  returnPath: string;
}) {
  const router = useRouter();
  const covers = ownAvailable >= quote.amount;
  const [funding, setFunding] = useState<Funding>(covers ? "balance" : online ? "online" : "transfer");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const short = funding === "balance" && !covers;
  const topUpBy = Math.max(20, Math.ceil((quote.amount - ownAvailable) / 50) * 50);

  const options: Array<{ key: Funding; label: string; detail: string; tag?: string }> = [
    {
      key: "balance",
      label: "Ascend Balance",
      detail:
        sponsored > 0
          ? `${ghsExact(ownAvailable)} of your money can be used. Sponsored credit is for Discover only.`
          : `${ghsExact(ownAvailable)} can be used here.`,
      tag: covers ? "Covers it" : undefined,
    },
  ];
  if (online) options.push({ key: "online", label: "Pay directly, MoMo or card", detail: "Same rights as paying from your Balance. You approve it on your phone or card." });
  options.push({
    key: "transfer",
    label: "Bank transfer or MoMo to Ascend",
    detail: "You get a reference to pay with. It switches on when Ascend records the money.",
  });

  const cta =
    funding === "balance" ? `Pay ${ghsExact(quote.amount)} from my Balance` : funding === "online" ? `Pay ${ghsExact(quote.amount)} by MoMo or card` : "Get my transfer reference";

  // The sponsor's words ride on the quote's terms (allocate_sponsored_package).
  const sponsorLines = quote.paidBySponsor ? quote.terms.filter((t) => t.startsWith("Paid for by ") || t.startsWith("When it ends: ")) : [];
  const terms = quote.paidBySponsor ? quote.terms.filter((t) => !sponsorLines.includes(t)) : quote.terms;

  async function accept() {
    setBusy(true);
    setError(null);
    const r = await post({ action: "accept_sponsored", businessId, quoteId: quote.id });
    setBusy(false);
    if (!r.ok) return setError((r.data.error as string) ?? "That did not go through. Tap again.");
    router.refresh();
  }

  async function confirm() {
    if (short) {
      setError("Top up first, or choose to pay directly.");
      return;
    }
    setBusy(true);
    setError(null);
    const r = await post({ action: "pay_quote", businessId, quoteId: quote.id, funding: funding === "balance" ? "balance" : "direct" });
    if (!r.ok) {
      setBusy(false);
      return setError((r.data.error as string) ?? "That did not go through. Tap again.");
    }
    if (funding === "online" && typeof r.data.order_id === "string") {
      const p = await post({ action: "pay_online", businessId, orderId: r.data.order_id, returnPath });
      if (p.ok && typeof p.data.checkoutUrl === "string") {
        window.location.assign(p.data.checkoutUrl);
        return;
      }
      setError(`${(p.data.error as string) ?? "Paystack did not start the payment just now."} Your order ${r.data.reference ?? ""} is kept, so you can pay it from this page.`);
    }
    setBusy(false);
    router.refresh();
  }

  return (
    <section aria-label="Your quote" className="rounded-[20px] border border-line-brand bg-white px-[18px] py-4 sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="font-sans text-base font-semibold text-ink-heading">{quote.title}</h2>
        <span className="num font-mono text-[12px] text-neutral-500">{quote.reference}</span>
      </div>
      <p className="mt-1 flex items-center gap-1.5 text-[12.5px] font-semibold text-teal-800">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z" /><path d="M12 6v6l4 2" /></svg>
        Price held until {heldLabel(quote.heldUntil)}
      </p>

      <div className="mt-3 flex flex-col gap-2 text-[13.5px]">
        {quote.lines.map((l) => (
          <div key={l.label} className="flex justify-between gap-3">
            <span className="flex flex-col">
              <span className="text-ink">{l.label}</span>
              {l.detail && <span className="text-[12px] text-neutral-500">{l.detail}</span>}
            </span>
            <span className="num shrink-0 whitespace-nowrap font-semibold text-ink">{ghsExact(l.amount)}</span>
          </div>
        ))}
        <div className="flex justify-between gap-3 border-t border-neutral-100 pt-2 font-bold">
          <span className="text-ink">Total</span>
          <span className="num text-ink">{ghsExact(quote.amount)}</span>
        </div>
      </div>

      {quote.scope && (
        <div className="mt-4 flex flex-col gap-3 border-t border-neutral-100 pt-3 text-[13px]">
          {(
            [
              ["Included", quote.scope.included],
              ["Not included", quote.scope.excluded],
              ["What you provide", quote.scope.ownerProvides],
            ] as Array<[string, string[]]>
          )
            .filter(([, items]) => items.length > 0)
            .map(([title, items]) => (
              <div key={title}>
                <h3 className="text-[12px] font-semibold uppercase tracking-eyebrow text-neutral-500 font-sans">{title}</h3>
                <ul className="mt-1 flex flex-col gap-1">
                  {items.map((t) => (
                    <li key={t} className="flex gap-2 text-ink">
                      <span aria-hidden className={`mt-[7px] h-1.5 w-1.5 flex-none rounded-full ${title === "Not included" ? "bg-neutral-400" : "bg-teal"}`} />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          {quote.scope.estimate && (
            <p className="text-ink">
              <span className="font-bold">How long: </span>
              {quote.scope.estimate}
            </p>
          )}
        </div>
      )}

      {quote.paidBySponsor ? (
        <div className="mt-4 flex flex-col gap-1.5 rounded-[14px] bg-teal-50 px-3.5 py-3">
          {sponsorLines.map((t) => (
            <p key={t} className={t.startsWith("Paid for by ") ? "text-[13.5px] font-bold text-teal-900" : "text-[13px] text-ink"}>
              {t}
            </p>
          ))}
        </div>
      ) : (
      <fieldset className="mt-4">
        <legend className="text-[12px] font-bold uppercase tracking-eyebrow text-neutral-500">Pay with</legend>
        <div className="mt-2 flex flex-col gap-2">
          {options.map((o) => {
            const on = funding === o.key;
            return (
              <label
                key={o.key}
                className={`tap flex min-h-[52px] cursor-pointer items-start gap-3 rounded-[14px] border-[1.5px] px-3.5 py-3 ${on ? "border-teal-700 bg-teal-50" : "border-neutral-200 bg-white"}`}
              >
                <input type="radio" name={`funding-${quote.id}`} value={o.key} checked={on} onChange={() => setFunding(o.key)} className="mt-1 h-4 w-4 accent-teal-700" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[13.5px] font-bold text-ink">{o.label}</span>
                    {o.tag && <span className="inline-flex h-[20px] items-center rounded-full bg-teal-50 px-2 text-[11px] font-bold text-teal-800">{o.tag}</span>}
                  </span>
                  <span className="text-[12.5px] text-neutral-600">{o.detail}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      )}

      {!quote.paidBySponsor && funding === "balance" && covers && (
        <dl className="mt-3 flex flex-col gap-1 rounded-[12px] bg-neutral-50 px-3 py-2 text-[13px]">
          <div className="flex justify-between gap-3"><dt className="text-neutral-600">From your money</dt><dd className="num font-semibold text-ink">{ghsExact(quote.amount)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-neutral-600">Your money left after</dt><dd className="num font-semibold text-ink">{ghsExact(ownAvailable - quote.amount)}</dd></div>
        </dl>
      )}

      {!quote.paidBySponsor && short && (
        <div role="status" className="mt-3 flex flex-col gap-2 rounded-[12px] bg-gold-light px-3 py-2.5">
          <p className="text-[13px] text-ink">
            Your Balance covers {ghsExact(ownAvailable)} of {ghsExact(quote.amount)}. Top up, or pay the full amount directly.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href="/billing/get/top-up" className="tap inline-flex min-h-[44px] items-center rounded-[11px] border border-line-brand bg-white px-3 text-[13px] font-bold text-teal-800">
              Top up {ghsExact(topUpBy)}
            </Link>
            <button type="button" onClick={() => setFunding(online ? "online" : "transfer")} className="tap inline-flex min-h-[44px] items-center px-2 text-[13px] font-bold text-teal-700">
              Pay directly instead
            </button>
          </div>
        </div>
      )}

      {terms.length > 0 && (
        <ul className="mt-4 flex flex-col gap-1.5">
          {terms.map((t) => (
            <li key={t} className="flex gap-2 text-[12.5px] text-neutral-700">
              <svg className="mt-[2px] flex-none text-teal-700" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>
              {t}
            </li>
          ))}
        </ul>
      )}

      {quote.paidBySponsor ? (
        <button
          type="button"
          disabled={busy}
          onClick={accept}
          className="tap mt-4 inline-flex min-h-[48px] w-full items-center justify-center rounded-[12px] bg-teal-700 px-4 text-[14.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {busy ? "Switching on your package" : "Accept my package"}
        </button>
      ) : (
      <button
        type="button"
        disabled={busy || short}
        aria-disabled={busy || short}
        onClick={confirm}
        className={`tap mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[12px] bg-teal-700 px-4 text-[14.5px] font-bold text-white hover:bg-teal-800 ${short ? "opacity-50" : ""}`}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 11h14v10H5z" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
        {busy ? (funding === "online" ? "Opening Paystack" : funding === "balance" ? "Paying from your Balance" : "Making your reference") : cta}
      </button>
      )}
      {error && <p role="alert" className="mt-2 text-[13px] text-danger-ink">{error}</p>}

      {quote.freeAlternative && (
        <Link href={quote.freeAlternativeHref ?? "/billing"} className="tap mt-2 flex min-h-[44px] items-center justify-center text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
          {quote.freeAlternative}
        </Link>
      )}
    </section>
  );
}
