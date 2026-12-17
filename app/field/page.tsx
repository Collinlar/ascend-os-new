import Link from "next/link";
import { currentPersonId } from "@/lib/auth/session";
import { loadFieldView } from "@/lib/partners/field";
import { PartnerQr } from "@/components/partners/PartnerQr";
import { originFromRequest } from "@/lib/origin";
import { AskSetup, OpenBusiness, WithdrawAsk } from "@/components/partners/FieldSetup";
import type { FieldBusiness } from "@/lib/partners/field";
import { cedis, loadCommission, totalsOf } from "@/lib/partners/commission";
import type { CommissionRow } from "@/lib/partners/commission";
import { loadPayouts } from "@/lib/partners/payouts";
import type { Payout } from "@/lib/partners/payouts";

export const dynamic = "force-dynamic";

// A field partner's own page (round 7, F2): their Agent ID and the QR a
// merchant scans to check them, the sign-up link that credits them, and the
// businesses credited to them with where each one is, and what they have
// earned (F4). Never what a merchant paid, and no customer details.

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short" });

// One line of the partner's ledger, in words: what happened, never what the
// merchant paid.
function earnedLine(e: CommissionRow): string {
  if (e.reversal) return `Taken back: ${e.businessName} was refunded`;
  return e.component === "acquisition" ? `${e.businessName} paid for ${e.offer || "an Ascend offer"}` : `${e.businessName} received ${e.offer || "it"}`;
}

function Payments({ payouts }: { payouts: Payout[] }) {
  const shown = payouts.filter((p) => p.status !== "cancelled").slice(0, 12);
  if (shown.length === 0) return null;
  return (
    <>
      <h3 className="mt-4 text-[14px] font-semibold text-ink font-sans">Payments to you</h3>
      <ul className="mt-1 flex flex-col">
        {shown.map((p) => (
          <li key={p.id} className="flex items-baseline justify-between gap-3 border-t border-neutral-100 py-2 text-[13.5px]">
            <span className="min-w-0 text-ink">
              {p.status === "paid" ? `Sent by MoMo on ${day(p.paidAt as string)}` : p.status === "approved" ? "Approved. Ascend sends it by MoMo soon" : "Being checked by Ascend"}
              <span className="block text-[12px] text-neutral-600">
                <span className="font-mono">{p.reference}</span>
                {p.momoReference ? ` · MoMo reference ${p.momoReference}` : ""}
              </span>
            </span>
            <span className="num flex-none font-bold text-ink">{cedis(p.amount)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

function Earned({ rows, payouts }: { rows: CommissionRow[] | null; payouts: Payout[] }) {
  if (rows === null) return null;
  const t = totalsOf(rows);
  const now = Date.now();
  const nextRelease = rows
    .filter((e) => e.status === "qualified" && !e.reversal && new Date(e.holdUntil).getTime() > now)
    .map((e) => e.holdUntil)
    .sort()[0];
  return (
    <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-5">
      <h2 className="font-sans text-base font-semibold text-ink-heading">What you have earned</h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-[13.5px] text-neutral-700">
          Nothing yet. You earn when a business you brought pays Ascend for setup, a device or a Smart Setup pack in its first 30 days, and again when the work is delivered. Signing up alone earns nothing.
        </p>
      ) : (
        <>
          <dl className="mt-3 grid grid-cols-3 gap-2">
            <div className="rounded-[14px] bg-neutral-50 px-3 py-2.5">
              <dt className="text-[12px] text-neutral-600">On hold</dt>
              <dd className="num font-sans text-[18px] font-semibold text-ink-heading">{cedis(t.held)}</dd>
            </div>
            <div className="rounded-[14px] bg-teal-50 px-3 py-2.5">
              <dt className="text-[12px] text-teal-800">Ready to pay</dt>
              <dd className="num font-sans text-[18px] font-semibold text-ink-heading">{cedis(t.payable + t.approved)}</dd>
            </div>
            <div className="rounded-[14px] bg-neutral-50 px-3 py-2.5">
              <dt className="text-[12px] text-neutral-600">Paid to you</dt>
              <dd className="num font-sans text-[18px] font-semibold text-ink-heading">{cedis(t.paid)}</dd>
            </div>
          </dl>
          <p className="mt-2 text-[12.5px] text-neutral-600">
            Each amount is held 14 days{nextRelease ? `; the next is ready on ${day(nextRelease)}` : ""}. Ascend pays you by MoMo. If a business is refunded, what you earned on it comes off your next payment.
          </p>
          <ul className="mt-2 flex flex-col">
            {rows.slice(0, 20).map((e) => (
              <li key={e.id} className="flex items-baseline justify-between gap-3 border-t border-neutral-100 py-2 text-[13.5px]">
                <span className="min-w-0 text-ink">
                  {earnedLine(e)}
                  <span className="block text-[12px] text-neutral-600">
                    {day(e.qualifiedAt)}
                    {e.status === "paid" ? " · paid" : e.reversal ? "" : new Date(e.holdUntil).getTime() > now ? ` · on hold until ${day(e.holdUntil)}` : " · ready to pay"}
                  </span>
                </span>
                <span className={`num flex-none font-bold ${e.amount < 0 ? "text-danger-ink" : "text-ink"}`}>{cedis(e.amount)}</span>
              </li>
            ))}
          </ul>
          <Payments payouts={payouts} />
        </>
      )}
    </section>
  );
}

function Step({ done, label }: { done: boolean; label: string }) {
  return (
    <span className={`inline-flex h-[24px] items-center gap-1 rounded-full px-2.5 text-[12px] font-bold ${done ? "bg-success-tint text-success-ink" : "bg-neutral-100 text-neutral-600"}`}>
      {done ? "✓" : "·"} {label}
    </span>
  );
}

// The setup line under a business (round 7, F3): ask, waiting, working, or
// someone else on it. Only while the business is still theirs.
function SetupLine({ b, active }: { b: FieldBusiness; active: boolean }) {
  const s = b.setup;
  if (!s) return null;
  const mine = s.mine;
  if (mine?.state === "active" && mine.endsAt) {
    return (
      <div className="flex flex-col gap-2 rounded-[14px] bg-teal-50 p-3">
        <p className="text-[13.5px] text-ink">
          The owner let you in until {day(mine.endsAt)}. Add their products and count their stock. Every change is in their audit log under your name.
        </p>
        <OpenBusiness businessId={b.businessId} name={b.name} />
      </div>
    );
  }
  if (mine?.state === "proposed") {
    return (
      <div className="flex flex-col gap-2 rounded-[14px] bg-gold-light p-3">
        <p className="text-[13.5px] text-ink">
          {mine.askedBy === "partner" ? "You asked to do their setup." : "Ascend proposed you for their setup."} Waiting for the owner to agree in their app.
        </p>
        {mine.askedBy === "partner" && <WithdrawAsk assignmentId={mine.id} />}
      </div>
    );
  }
  if (s.someoneElse) return <p className="text-[13px] text-neutral-600">Ascend has someone on their setup.</p>;
  if (!active || b.handedOff) return null;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-[13px] text-neutral-700">Their setup is paid and nobody is on it yet.</p>
      <AskSetup requestId={s.requestId} business={b.name} />
    </div>
  );
}

export default async function FieldPage() {
  const personId = await currentPersonId();
  if (!personId) {
    return (
      <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-5">
        <h1 className="font-heading text-[20px] font-medium text-ink-heading">Sign in to your partner area</h1>
        <p className="mt-2 text-[14px] text-ink">Use the WhatsApp number Ascend set you up with.</p>
        <Link href="/signin" className="tap mt-3 inline-flex min-h-[48px] items-center justify-center rounded-[12px] bg-teal-700 px-5 text-[15px] font-bold text-white">
          Send my WhatsApp code
        </Link>
      </section>
    );
  }
  const v = await loadFieldView(personId);
  const earned = v ? await loadCommission({ partnerIds: [v.partnerId] }, 200) : null;
  const payouts = v ? ((await loadPayouts([v.partnerId], 24)) ?? []) : [];
  if (!v) {
    return (
      <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-5">
        <h1 className="font-heading text-[20px] font-medium text-ink-heading">This number is not an Ascend partner</h1>
        <p className="mt-2 text-[14px] text-ink">Ascend sets up each partner after training. If you think this is wrong, talk to your Ascend contact.</p>
        <Link href="/dashboard" className="tap mt-2 inline-flex min-h-[44px] items-center text-[14px] font-semibold text-teal-700">
          Go to my business
        </Link>
      </section>
    );
  }
  const origin = originFromRequest();
  const signup = `${origin}/start?agent=${v.agentCode}`;
  const share = `https://wa.me/?text=${encodeURIComponent(`Set up your business on AscendSME, free: ${signup}`)}`;
  const active = v.status === "active";
  const list = v.businesses ?? [];

  return (
    <div className="flex flex-col gap-4">
      {!active && (
        <section className="rounded-[20px] border border-gold/50 bg-gold-light px-[18px] py-4">
          <h2 className="font-sans text-[16px] font-semibold text-ink-heading">{v.status === "paused" ? "Your new work is paused" : "You are not active yet"}</h2>
          <p className="mt-1 text-[14px] text-ink">
            {v.status === "paused"
              ? "Merchants who check you see that you are not working for Ascend right now, no new business can credit you, and any setup you were doing has stopped. Talk to your Ascend contact."
              : "Ascend activates you once your ID check, training and photo are done. Until then merchants see you are not active."}
          </p>
        </section>
      )}

      <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-5">
        <div className="flex items-start gap-4">
          <PartnerQr url={`${origin}/verify/${v.agentCode}`} size={132} label={`QR code that lets a merchant check ${v.agentCode}`} />
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Your Agent ID</span>
            <span className="num font-mono text-[24px] font-bold text-ink-heading">{v.agentCode}</span>
            <span className="text-[14px] text-ink">{v.displayName}</span>
            <span className="text-[13px] text-neutral-600">{v.territory}</span>
          </div>
        </div>
        <p className="mt-3 text-[13.5px] text-neutral-700">Show this to a merchant before anything else. Scanning it shows them your photo and that you are active with Ascend.</p>
      </section>

      {active && (
        <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-5">
          <h2 className="font-sans text-base font-semibold text-ink-heading">Bring a business in</h2>
          <p className="mt-1 text-[13.5px] text-neutral-700">
            Send this link, or ask the owner to type your Agent ID on their Home page in their first 14 days. A business is credited to one partner, once.
          </p>
          <p className="mt-2 break-all rounded-[12px] bg-neutral-50 px-3 py-2 font-mono text-[13px] text-ink">{signup}</p>
          <a href={share} target="_blank" rel="noopener noreferrer" className="tap mt-3 inline-flex min-h-[48px] w-full items-center justify-center rounded-[12px] bg-teal-700 px-4 text-[14.5px] font-bold text-white hover:bg-teal-800">
            Send my link on WhatsApp
          </a>
          <p className="mt-2 text-[12.5px] text-neutral-600">Never take a merchant&apos;s money. They pay Ascend in the app, by MoMo, card or transfer.</p>
        </section>
      )}

      <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-5">
        <h2 className="font-sans text-base font-semibold text-ink-heading">
          Businesses you brought {list.length > 0 && <span className="text-neutral-500">({list.length})</span>}
        </h2>
        {v.businesses === null ? (
          <p className="mt-2 text-[13.5px] text-neutral-700">This switches on after this week&apos;s update.</p>
        ) : list.length === 0 ? (
          <p className="mt-2 text-[13.5px] text-neutral-700">None yet. When a business signs up through your link or types your Agent ID, it shows here.</p>
        ) : (
          <ul className="mt-2 flex flex-col">
            {list.map((b) => (
              <li key={b.businessId} className="flex flex-col gap-2 border-t border-neutral-100 py-3 first:border-t-0">
                <span className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[14.5px] font-bold text-ink">{b.name}</span>
                  <span className="text-[12.5px] text-neutral-600">
                    {b.handedOff ? `With Ascend's team since ${day(b.windowEndsAt)}` : `Yours to help until ${day(b.windowEndsAt)}`}
                  </span>
                </span>
                <span className="flex flex-wrap gap-1.5">
                  <Step done label={`Joined ${day(b.recordedAt)}`} />
                  <Step done={b.firstSale} label="First sale" />
                  <Step done={b.setupPaid} label="Setup paid" />
                  <Step done={b.setupAccepted} label="Setup accepted" />
                </span>
                <SetupLine b={b} active={active} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <Earned rows={earned} payouts={payouts} />
    </div>
  );
}
