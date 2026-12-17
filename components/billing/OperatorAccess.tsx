// Ascend's operator in a business (round 6, S2): proposed and waiting for
// the owner, working until a date, or finished. The same card on the
// request page and on Team, so the owner always sees who, until when, and
// what they can and cannot do.

import Link from "next/link";
import { Card, Pill } from "@/components/billing/Parts";
import { OperatorDecision, RemoveOperator } from "@/components/billing/SetupRequest";
import { OPERATOR_CAN, OPERATOR_CANNOT, type Assignment } from "@/lib/billing/setup";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Accra", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short" });

function Lists() {
  return (
    <div className="mt-3 grid grid-cols-1 gap-3 text-[13px] sm:grid-cols-2">
      <div>
        <h3 className="text-[12px] font-semibold uppercase tracking-eyebrow text-neutral-500 font-sans">They can</h3>
        <ul className="mt-1 flex flex-col gap-1">
          {OPERATOR_CAN.map((t) => (
            <li key={t} className="flex gap-2 text-ink">
              <span aria-hidden className="mt-[7px] h-1.5 w-1.5 flex-none rounded-full bg-teal" />
              {t}
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="text-[12px] font-semibold uppercase tracking-eyebrow text-neutral-500 font-sans">They can never</h3>
        <ul className="mt-1 flex flex-col gap-1">
          {OPERATOR_CANNOT.map((t) => (
            <li key={t} className="flex gap-2 text-ink">
              <span aria-hidden className="mt-[7px] h-1.5 w-1.5 flex-none rounded-full bg-neutral-400" />
              {t}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// A field partner (round 7, F3): the same photo, Agent ID and territory a
// merchant sees on the verify page, so the owner checks the person in front
// of them before letting them in.
function PartnerCard({ p }: { p: NonNullable<Assignment["partner"]> }) {
  return (
    <div className="mt-3 flex items-start gap-3 rounded-[14px] bg-neutral-50 p-3">
      <div className="flex h-[80px] w-[64px] flex-none items-center justify-center overflow-hidden rounded-[10px] bg-neutral-100">
        {p.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.photoUrl} alt={`Photo of ${p.displayName}`} width={64} height={80} className="h-full w-full object-cover" />
        ) : (
          <span className="px-1 text-center text-[11px] text-neutral-500">No photo</span>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Ascend field partner</span>
        <span className="text-[14.5px] font-bold text-ink">{p.displayName}</span>
        <span className="num font-mono text-[13px] text-ink">{p.agentCode}</span>
        <span className="text-[12.5px] text-neutral-600">Works in {p.territory}</span>
        <Link href={`/verify/${p.agentCode}`} className="tap inline-flex min-h-[44px] items-center text-[13px] font-semibold text-teal-700">
          Check {p.displayName} is active
        </Link>
        <Link href={`/verify/${p.agentCode}#report`} className="tap inline-flex min-h-[44px] items-center text-[13px] font-semibold text-neutral-600">
          Report {p.displayName} to Ascend
        </Link>
      </div>
    </div>
  );
}

const PAY_RULE = "Never pay a partner personally. Your setup is already paid to Ascend.";

export function OperatorAccess({ a, businessId, canDecide }: { a: Assignment; businessId: string; canDecide: boolean }) {
  if (a.state === "proposed") {
    const until = day(new Date(Date.now() + a.days * 864e5).toISOString());
    return (
      <Card className="border-gold/50">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="font-sans text-base font-semibold text-ink-heading">Let {a.operatorName} work in your business?</h2>
          <Pill tone="warn">Waiting for you</Pill>
        </div>
        <p className="mt-1 text-[13.5px] text-ink">
          {a.askedBy === "partner"
            ? `${a.operatorName}, the Ascend partner who helped you join, asks to do your setup`
            : a.partner
              ? `Ascend proposes ${a.operatorName}, one of its field partners, to do your setup`
              : `Ascend proposes ${a.operatorName} to do your setup`}{" "}
          for {a.days} day{a.days === 1 ? "" : "s"}, until {until} if you agree now. Their access ends by itself then, or the moment you accept the work, and you can remove it at any
          time.
        </p>
        {a.partner && <PartnerCard p={a.partner} />}
        {a.note && <p className="mt-2 rounded-[12px] bg-neutral-50 px-3 py-2 text-[13px] text-ink">{a.note}</p>}
        <Lists />
        {a.partner && <p className="mt-3 text-[13px] font-semibold text-gold-ink">{PAY_RULE}</p>}
        <div className="mt-4">
          {canDecide ? (
            <OperatorDecision businessId={businessId} assignmentId={a.id} name={a.operatorName} until={until} />
          ) : (
            <p className="text-[13px] text-neutral-600">Only the owner can let someone from Ascend in.</p>
          )}
        </div>
      </Card>
    );
  }
  if (a.state === "active" && a.endsAt) {
    return (
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="font-sans text-base font-semibold text-ink-heading">{a.operatorName} is setting up your business</h2>
          <Pill tone="teal">Until {day(a.endsAt)}</Pill>
        </div>
        <p className="mt-1 text-[13.5px] text-ink">Their access ends {when(a.endsAt)}. Every change they make is in your audit log under their name.</p>
        {a.partner && <PartnerCard p={a.partner} />}
        <Lists />
        {a.partner && <p className="mt-3 text-[13px] font-semibold text-gold-ink">{PAY_RULE}</p>}
        {canDecide && (
          <div className="mt-4">
            <RemoveOperator businessId={businessId} assignmentId={a.id} name={a.operatorName} />
          </div>
        )}
      </Card>
    );
  }
  const ended =
    a.state === "expired"
      ? `${a.operatorName}'s access ended on ${a.endsAt ? day(a.endsAt) : "its end date"}.`
      : a.state === "revoked"
        ? `You removed ${a.operatorName}'s access${a.endedAt ? ` on ${day(a.endedAt)}` : ""}.`
        : a.state === "declined"
          ? `You said no to ${a.operatorName}. Ascend will be in touch about another way.`
          : a.state === "stopped"
            ? `Ascend stopped ${a.operatorName}'s access${a.endedAt ? ` on ${day(a.endedAt)}` : ""}. What they already did stays, and Ascend will be in touch about finishing your setup.`
            : a.state === "ended"
            ? `${a.operatorName} finished${a.endedAt ? ` on ${day(a.endedAt)}` : ""}. Their access has ended.`
            : null;
  if (!ended) return null;
  return (
    <Card className="bg-neutral-50">
      <p className="text-[13.5px] text-ink">{ended}</p>
    </Card>
  );
}
