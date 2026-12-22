// The panels for the rest of a business on its Control Center page
// (Collins, 21 Dec). Read only. Data from lib/admin/business-picture.ts.

import Link from "next/link";
import { Panel } from "@/components/shell/Page";
import { formatGHS } from "@/lib/money";
import { UNIT } from "@/lib/billing/package";
import { startsWords } from "@/lib/billing/held";
import { DIMENSION_COPY, STATUS_COPY } from "@/lib/readiness/copy";
import type { BusinessPicture } from "@/lib/admin/business-picture";
import SignOutEverywhere from "@/components/admin/SignOutEverywhere";

const H2 = "px-5 pb-2 pt-4 font-heading text-base font-bold text-ink-heading";
const ROW = "border-t border-neutral-100 px-5 py-2.5 text-[14px]";

const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" }) : "Never";

function since(iso: string | null): string {
  if (!iso) return "Never signed in";
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
  return d <= 0 ? "Signed in today" : d === 1 ? "Signed in yesterday" : d < 60 ? `Signed in ${d} days ago` : `Last signed in ${day(iso)}`;
}

const ROLE: Record<string, string> = { owner: "Owner", manager: "Manager", accountant: "Accountant", cashier: "Cashier", staff: "Staff", setup_operator: "Setting up for them" };
const CHANNEL: Record<string, string> = { till: "Till sales", shop: "Shop orders", services: "Bookings", documents: "Invoices and receipts" };
const ORDER: Record<string, string> = { waiting: "Waiting for payment", paid: "Paid", cancelled: "Cancelled", refunded: "Refunded" };
const SETUP: Record<string, string> = { new: "Waiting for our quote", quoted: "Quoted, owner to accept", accepted: "Accepted", declined: "Declined by us", withdrawn: "Withdrawn by the owner" };
const PRIORITY: Record<string, string> = { high: "Most", medium: "Some", low: "A little" };

const Empty = ({ children }: { children: React.ReactNode }) => <p className={`${ROW} text-neutral-600`}>{children}</p>;
const Missing = () => <Empty>We could not read this just now. Refresh the page.</Empty>;

export function PeoplePanel({ p, businessId }: { p: BusinessPicture; businessId: string }) {
  return (
    <Panel>
      <h2 className={H2}>People</h2>
      {p.people === null ? (
        <Missing />
      ) : p.people.length === 0 ? (
        <Empty>Nobody yet.</Empty>
      ) : (
        p.people.map((m, i) => (
          <div key={i} className={`${ROW} flex flex-wrap items-center justify-between gap-x-4 gap-y-1`}>
            <span className="flex min-w-0 flex-col">
              <span className="font-semibold text-ink">
                {m.name}
                <span className="ml-2 text-[12.5px] font-normal text-neutral-600">
                  {ROLE[m.role] ?? m.role}
                  {m.status !== "active" ? `, ${m.status}` : ""}
                </span>
              </span>
              <span className="text-[12.5px] text-neutral-600">
                {since(m.lastSignIn)}
                {m.openSessions > 0 ? `, signed in on ${m.openSessions === 1 ? "1 phone or computer" : `${m.openSessions} phones or computers`}` : ""}
              </span>
              {m.openSessions > 0 && <SignOutEverywhere personId={m.personId} businessId={businessId} name={m.name} open={m.openSessions} />}
            </span>
            {m.phone && (
              <a
                href={`https://wa.me/${m.phone.replace(/\D/g, "")}`}
                target="_blank"
                rel="noreferrer"
                className="tap num flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-800"
              >
                {m.phone}
              </a>
            )}
          </div>
        ))
      )}
    </Panel>
  );
}

export function ScorePanel({ p }: { p: BusinessPicture }) {
  const s = p.score;
  return (
    <Panel>
      <h2 className={H2}>Sustainability Score</h2>
      {p.score === null ? (
        <Empty>No score yet. It is worked out once the business has records to count.</Empty>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-2 border-t border-neutral-100 px-5 py-3">
            <span className="flex flex-col">
              <span className="text-[12px] text-neutral-600">Score</span>
              <span className="num font-heading text-[30px] font-extrabold leading-none text-ink-heading">{Math.round(s!.score)}</span>
            </span>
            <span className="flex flex-col">
              <span className="text-[12px] text-neutral-600">Trust</span>
              <span className="num text-[17px] font-bold text-ink">{Math.round(s!.trust)}</span>
            </span>
            <span className="flex flex-col">
              <span className="text-[12px] text-neutral-600">How sure</span>
              <span className="num text-[17px] font-bold text-ink">{Math.round(s!.confidence * (s!.confidence <= 1 ? 100 : 1))}%</span>
            </span>
            <span className="text-[12.5px] text-neutral-600">Worked out {day(s!.computedAt)}</span>
          </div>
          <p className={`${ROW} text-[13px] text-neutral-700`}>
            {s!.readyToPresent ? "Ready to show a lender." : "Not ready to show a lender yet."} {s!.identityVerified ? "Identity verified." : "Identity not verified."}{" "}
            <Link href="/admin/verify" className="tap font-semibold text-teal-800 underline underline-offset-2">Open Verification</Link>
          </p>
          {s!.gaps.length > 0 && (
            <div className={ROW}>
              <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-neutral-600">What holds it back</p>
              {s!.gaps.map((g, i) => (
                <p key={i} className="mt-1 text-[13.5px] text-ink">
                  {DIMENSION_COPY[g.dimension]?.name ?? g.dimension.replace(/_/g, " ")}
                  <span className="text-neutral-600">, {(PRIORITY[g.priority] ?? g.priority).toLowerCase()} to gain</span>
                </p>
              ))}
            </div>
          )}
          <details className="border-t border-neutral-100 px-5 py-2.5">
            <summary className="tap flex min-h-[44px] cursor-pointer items-center text-[13.5px] font-semibold text-teal-800">Every part of the score</summary>
            {s!.dimensions.map((d) => (
              <div key={d.dimension} className="flex justify-between gap-3 py-1 text-[13.5px]">
                <span className="text-ink">{DIMENSION_COPY[d.dimension]?.name ?? d.dimension}</span>
                <span className={STATUS_COPY[d.status]?.tone ?? "text-neutral-600"}>{STATUS_COPY[d.status]?.label ?? d.status}</span>
              </div>
            ))}
          </details>
        </>
      )}
    </Panel>
  );
}

export function SalesPanel({ p }: { p: BusinessPicture }) {
  const any = (p.sales30 ?? []).some((c) => c.count > 0);
  return (
    <Panel>
      <h2 className={H2}>Sold in the last 30 days</h2>
      {p.sales30 === null ? (
        <Missing />
      ) : !any ? (
        <Empty>Nothing sold in the last 30 days, on the till, the Shop, bookings or invoices.</Empty>
      ) : (
        p.sales30
          .filter((c) => c.count > 0)
          .map((c) => (
            <div key={c.key} className={`${ROW} flex justify-between gap-4`}>
              <span className="text-ink">
                {CHANNEL[c.key]}
                <span className="num ml-2 text-[12.5px] text-neutral-600">{c.count.toLocaleString("en-GB")}</span>
              </span>
              <span className="num font-semibold text-ink">{c.amount > 0 ? formatGHS(c.amount) : "No amount recorded"}</span>
            </div>
          ))
      )}
    </Panel>
  );
}

export function BoughtPanel({ p }: { p: BusinessPicture }) {
  return (
    <Panel>
      <h2 className={H2}>Bought from Ascend</h2>
      {p.bought === null ? (
        <Missing />
      ) : p.bought.length === 0 ? (
        <Empty>Nothing bought yet.</Empty>
      ) : (
        p.bought.map((o) => {
          const left = o.status === "waiting" && o.partPaid > 0 ? o.amount - o.partPaid : 0;
          return (
            <div key={o.id} className={`${ROW} flex flex-wrap justify-between gap-x-4 gap-y-0.5`}>
              <span className="flex min-w-0 flex-col">
                <span className="text-ink">{o.what}</span>
                <span className="text-[12.5px] text-neutral-600">
                  <span className="mono">{o.reference}</span> · {day(o.at)} · {left > 0 ? `${formatGHS(o.partPaid)} paid, ${formatGHS(left)} left` : ORDER[o.status] ?? o.status}
                  {o.paidWith ? ` · ${o.paidWith.replace(/_/g, " ")}` : ""}
                  {o.refunded > 0 ? ` · ${formatGHS(o.refunded)} refunded` : ""}
                </span>
              </span>
              <span className="num font-semibold text-ink">{formatGHS(o.amount)}</span>
            </div>
          );
        })
      )}
      {p.bought && p.bought.length > 0 && (
        <Link href="/admin/billing" className="tap flex min-h-[44px] items-center border-t border-neutral-100 px-5 text-[13.5px] font-semibold text-teal-800">
          Open Payments
        </Link>
      )}
    </Panel>
  );
}

export function UnitsPanel({ p }: { p: BusinessPicture }) {
  const units = p.units ?? [];
  const waiting = p.waiting ?? [];
  if (p.units === null && p.waiting === null) return null;
  return (
    <Panel>
      <h2 className={H2}>What their packs hold</h2>
      {units.length === 0 && waiting.length === 0 && <Empty>No packs beyond setup.</Empty>}
      {units.map((u) => (
        <div key={u.capability} className={ROW}>
          <div className="flex justify-between gap-4">
            <span className="text-ink">{UNIT[u.capability] ?? u.capability.replace(/_/g, " ")}</span>
            <span className="num font-semibold text-ink">
              {u.left.toLocaleString("en-GB")} of {u.units.toLocaleString("en-GB")} left
            </span>
          </div>
          <p className="text-[12.5px] text-neutral-600">
            {u.used.toLocaleString("en-GB")} used · from {u.packs.map((k) => k.from).join(", ") || "packs now ended"}
          </p>
        </div>
      ))}
      {waiting.map((w, i) => (
        <div key={i} className={ROW}>
          <p className="text-ink">{w.label}</p>
          <p className="text-[12.5px] text-neutral-600">
            In {w.packageName}, not started. {startsWords(w)}
          </p>
        </div>
      ))}
    </Panel>
  );
}

export function SetupsPanel({ p }: { p: BusinessPicture }) {
  if (!p.setups || p.setups.length === 0) return null;
  return (
    <Panel>
      <h2 className={H2}>Setup requests</h2>
      {p.setups.map((r) => (
        <div key={r.reference} className={`${ROW} flex flex-wrap justify-between gap-x-4 gap-y-0.5`}>
          <span className="flex flex-col">
            <span className="mono text-ink">{r.reference}</span>
            <span className="text-[12.5px] text-neutral-600">
              {r.sku.replace(/_/g, " ")} · asked {day(r.at)}
            </span>
          </span>
          <span className="text-right text-[13px] text-neutral-700">
            {r.deliveredAt ? `Accepted by the owner ${day(r.deliveredAt)}` : r.readyAt ? `Marked ready ${day(r.readyAt)}, owner to check` : SETUP[r.status] ?? r.status}
          </span>
        </div>
      ))}
      <Link href="/admin/setup" className="tap flex min-h-[44px] items-center border-t border-neutral-100 px-5 text-[13.5px] font-semibold text-teal-800">
        Open Setup
      </Link>
    </Panel>
  );
}

export function JoinedPanel({ p }: { p: BusinessPicture }) {
  const j = p.joined;
  if (!j) return null;
  const who =
    j.setUpBy.kind === "partner"
      ? `${j.setUpBy.name} (Agent ID ${j.setUpBy.code}) set it up.`
      : j.setUpBy.kind === "team"
        ? `${j.setUpBy.name ? `${j.setUpBy.name} from Ascend's team` : "Ascend's team"} ${j.setUpBy.did}.`
        : "The owner set it up on their own, as far as we have on record.";
  return (
    <Panel>
      <h2 className={H2}>How they joined</h2>
      <p className={`${ROW} text-ink`}>{who}</p>
      <p className={`${ROW} text-neutral-700`}>
        {j.credited
          ? `${j.credited.name} (${j.credited.code}) is credited, ${j.credited.via === "signup_link" ? "from their sign-up link" : "entered by the owner"} on ${day(j.credited.at)}.`
          : "No partner credited."}
      </p>
      {j.source && <p className={`${ROW} text-neutral-700`}>Came from: {j.source.replace(/_/g, " ")}</p>}
    </Panel>
  );
}
