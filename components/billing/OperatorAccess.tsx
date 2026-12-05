// Ascend's operator in a business (round 6, S2): proposed and waiting for
// the owner, working until a date, or finished. The same card on the
// request page and on Team, so the owner always sees who, until when, and
// what they can and cannot do.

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
        <h3 className="text-[12px] font-bold uppercase tracking-eyebrow text-neutral-500">They can</h3>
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
        <h3 className="text-[12px] font-bold uppercase tracking-eyebrow text-neutral-500">They can never</h3>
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

export function OperatorAccess({ a, businessId, canDecide }: { a: Assignment; businessId: string; canDecide: boolean }) {
  if (a.state === "proposed") {
    const until = day(new Date(Date.now() + a.days * 864e5).toISOString());
    return (
      <Card className="border-gold/50">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="font-heading text-base font-bold text-ink-heading">Let {a.operatorName} work in your business?</h2>
          <Pill tone="warn">Waiting for you</Pill>
        </div>
        <p className="mt-1 text-[13.5px] text-ink">
          Ascend proposes {a.operatorName} to do your setup for {a.days} day{a.days === 1 ? "" : "s"}, until {until} if you agree now. Their access ends by itself then, or the moment
          you accept the work, and you can remove it at any time.
        </p>
        {a.note && <p className="mt-2 rounded-[12px] bg-neutral-50 px-3 py-2 text-[13px] text-ink">{a.note}</p>}
        <Lists />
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
          <h2 className="font-heading text-base font-bold text-ink-heading">{a.operatorName} is setting up your business</h2>
          <Pill tone="teal">Until {day(a.endsAt)}</Pill>
        </div>
        <p className="mt-1 text-[13.5px] text-ink">Their access ends {when(a.endsAt)}. Every change they make is in your audit log under their name.</p>
        <Lists />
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
