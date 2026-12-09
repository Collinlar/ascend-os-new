// Where an offer may appear in a workspace (round 5, K3; one compact
// component from Commercial Simplification, section 7.1). The engine
// decides whether one shows at all; at most one per page, one per merchant
// job. Owners only, never on a till, a receipt, a customer page or Billing.

import { OfferCard } from "@/components/commercial/Kit";
import { DismissSuggestion } from "@/components/billing/BillingActions";
import { offersFor, type Surface } from "@/lib/offers/engine";

export async function OfferSlot({ surface, max = 1, className = "", title }: { surface: Surface; max?: number; className?: string; title?: React.ReactNode }) {
  const r = await offersFor(surface, max);
  if (!r || r.cards.length === 0) return null;
  return (
    <div className={`flex flex-col gap-3 ${className}`}>
      {title}
      {r.cards.map((c) => (
        <OfferCard
          key={c.rule}
          title={c.title}
          line={c.line}
          evidence={c.evidence}
          what={c.what}
          price={c.price}
          priceNote={c.priceNote}
          action={c.action}
          actionSlot={
            c.ask ? (
              <a
                href={c.ask.href}
                target="_blank"
                rel="noopener noreferrer"
                className="tap inline-flex min-h-[44px] items-center rounded-[11px] bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800"
              >
                {c.ask.label}
              </a>
            ) : undefined
          }
          free={c.free}
          why={c.why}
          dismiss={<DismissSuggestion suggestionKey={c.dismissKey} businessId={r.businessId} ruleId={c.rule} surface={surface} />}
        />
      ))}
    </div>
  );
}
