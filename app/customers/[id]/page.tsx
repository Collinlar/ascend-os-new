import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, primaryAction, secondaryAction } from "@/components/shell/Page";
import { Avatar } from "@/components/shell/Parts";
import { Icon } from "@/components/shell/icons";
import { History } from "@/components/customers/ProfileParts";
import Preferences from "@/components/customers/Preferences";
import EditDetails from "@/components/customers/EditDetails";
import Notes from "@/components/customers/Notes";
import { FollowUpList, NewFollowUp, SuggestedFollowUps } from "@/components/customers/FollowUps";
import { MODULES, customersTabs } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { formatGHS } from "@/lib/money";
import { loadCustomerProfile, type HistoryKind } from "@/lib/customers/profile";
import { customersContext } from "@/lib/customers/context";
import { loadFollowups, loadTeam } from "@/lib/customers/followups";
import { loadSuggestions } from "@/lib/customers/suggestions";
import OlderRows from "@/components/documents/OlderRows";
import { olderForCustomer, type OlderRow } from "@/lib/documents/older";

export const dynamic = "force-dynamic";

// One customer (Customers spec v1.0, 7): one relationship however they
// bought. Overview says where things stand and what is next; Activity is
// the whole history across the till, Shop, bookings, documents, payments
// and messages; Notes & Follow-ups is what the team knows and has to do.
// At most three actions up top: Message, New invoice, Follow up.

type Tab = "overview" | "activity" | "notes";

const VIA: Record<string, string> = {
  pos: "at the counter",
  shop: "from a Shop order",
  services: "from a booking",
  documents: "from a document",
  import: "by import",
  manual: "by hand",
};
const KIND: Record<HistoryKind, string> = {
  sale: "Counter sale",
  order: "Shop order",
  booking: "Booking",
  document: "Document",
  payment: "Payment",
  message: "Message",
};

const ACCRA = "Africa/Accra";
const localPhone = (e164: string) =>
  e164.startsWith("+233") && e164.length === 13 ? `0${e164.slice(4, 6)} ${e164.slice(6, 9)} ${e164.slice(9)}` : e164;
const longDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "long", year: "numeric" });
const monthYear = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: ACCRA, month: "long", year: "numeric" });

function interval(days: number): string {
  if (days < 14) return `about every ${days} day${days === 1 ? "" : "s"}`;
  if (days < 60) return `about every ${Math.round(days / 7)} weeks`;
  return `about every ${Math.round(days / 30)} months`;
}

export default async function CustomerProfilePage({ params, searchParams }: { params: { id: string }; searchParams: { tab?: string; follow?: string } }) {
  await checkPageAccess("/customers");
  const ctx = await customersContext().catch(() => null);
  if (!ctx) {
    return (
      <ModulePage identity={MODULES.customers}>
        <EmptyState title="Sign in to see this customer." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) notFound();
  const tab: Tab = searchParams.tab === "activity" ? "activity" : searchParams.tab === "notes" || searchParams.follow === "1" ? "notes" : "overview";
  const [c, followups, team, suggested, older] = await Promise.all([
    loadCustomerProfile(ctx.businessId, params.id).catch(() => null),
    loadFollowups(ctx.businessId, { customerId: params.id }).catch(() => ({ available: false, items: [] })),
    ctx.runsThePlace ? loadTeam(ctx.businessId).catch(() => []) : Promise.resolve([]),
    ctx.runsThePlace && (searchParams.tab === "notes" || searchParams.follow === "1")
      ? loadSuggestions(ctx.businessId, { customerId: params.id }).catch(() => [])
      : Promise.resolve([]),
    ctx.canSeeDocuments && tab !== "notes" ? olderForCustomer(ctx.businessId, params.id).catch(() => []) : Promise.resolve([]),
  ]);
  if (!c) notFound();

  const first = c.name.split(/\s+/)[0];
  const caps = ctx.capabilities;
  const wa = c.phone ? `https://wa.me/${c.phone.replace(/[^\d]/g, "")}?text=${encodeURIComponent(`Hello ${first}, this is ${c.businessName}. `)}` : null;
  const open = followups.items.filter((f) => f.status !== "done" && f.status !== "cancelled");
  const next = open[0] ?? null;
  const tabHref = (t: Tab) => (t === "overview" ? `/customers/${c.id}` : `/customers/${c.id}?tab=${t}`);

  return (
    <ModulePage identity={MODULES.customers} title={c.name} tabs={customersTabs(null)}>
      <div className="flex flex-col gap-4">
        <Link href="/customers" className="tap flex min-h-[40px] items-center gap-1.5 self-start text-[13.5px] font-bold text-teal-800">
          <Icon name="back" size={15} />
          Back to customers
        </Link>

        <header className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-[18px] py-4 lg:flex-row lg:items-center lg:justify-between">
          <span className="flex min-w-0 items-center gap-3">
            <Avatar name={c.name} size={48} />
            <span className="flex min-w-0 flex-col gap-0.5">
              <strong className="truncate font-heading text-[20px] text-ink-heading">{c.name}</strong>
              <span className="text-[13px] text-neutral-600">
                Customer since {monthYear(c.createdAt)}
                {c.figures.lastActivity ? ` · Last activity ${longDay(c.figures.lastActivity.at)}` : " · No activity recorded yet"}
              </span>
            </span>
          </span>
          <span className="flex flex-wrap gap-2">
            {wa ? (
              <a href={wa} target="_blank" rel="noopener noreferrer" className={`${primaryAction} min-h-[44px]`}>
                <Icon name="send" size={15} />
                Message on WhatsApp
              </a>
            ) : null}
            {caps.has("documents.issue") && (
              <Link href={`/documents/new?type=invoice&customer=${c.id}`} className={secondaryAction}>
                New invoice
              </Link>
            )}
            {followups.available && (
              <Link href={`/customers/${c.id}?tab=notes&follow=1`} className={secondaryAction}>
                Follow up
              </Link>
            )}
          </span>
        </header>
        {wa && <p className="-mt-2 text-xs text-neutral-600">WhatsApp opens on your phone. Ascend does not see whether the message was sent or read.</p>}

        <nav aria-label="Customer sections" className="flex gap-1 self-start rounded-full bg-neutral-100 p-1">
          {(["overview", "activity", "notes"] as Tab[]).map((t) => (
            <Link
              key={t}
              href={tabHref(t)}
              aria-current={tab === t ? "page" : undefined}
              className={`tap flex min-h-[40px] items-center rounded-full px-4 text-[13px] font-semibold ${tab === t ? "bg-white text-ink shadow-sm" : "text-neutral-600 hover:text-ink"}`}
            >
              {t === "overview" ? "Overview" : t === "activity" ? "Activity" : open.length ? `Notes & Follow-ups (${open.length})` : "Notes & Follow-ups"}
            </Link>
          ))}
        </nav>

        {tab === "overview" && (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="flex min-w-0 flex-col gap-4">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <Figure label="Recorded spend" value={formatGHS(c.figures.spent)} sub="Paid to you, less refunds" />
                <Figure label="Outstanding" value={formatGHS(c.figures.owed)} sub={c.figures.owed > 0.005 ? "Still to pay on what they committed to" : "Nothing owed"} warn={c.figures.owed > 0.005} />
                <Figure
                  label="Purchases"
                  value={String(c.figures.purchases)}
                  sub={
                    c.figures.lastPurchaseAt
                      ? `Last on ${longDay(c.figures.lastPurchaseAt)}${c.figures.intervalDays ? `, ${interval(c.figures.intervalDays)}` : ""}`
                      : "No completed purchase yet"
                  }
                />
              </div>
              {c.figures.purchases > 0 && c.figures.purchases < 3 && (
                <p className="-mt-2 text-xs text-neutral-600">Not enough purchase history yet to say how often they come back.</p>
              )}

              {(next || c.figures.owed > 0.005) && (
                <Card title="Next action">
                  {next ? (
                    <span className="flex flex-col gap-0.5 text-[13.5px]">
                      <strong className="text-ink">{next.title}</strong>
                      <span className="text-xs text-neutral-600">
                        {next.dueAt ? `Due ${longDay(next.dueAt)}` : "No date"}
                        {next.assigneeName ? `, with ${next.assigneeName}` : ""}
                      </span>
                    </span>
                  ) : (
                    <span className="text-[13.5px] text-ink">They owe {formatGHS(c.figures.owed)}. Nothing is planned to follow it up.</span>
                  )}
                  <Link href={tabHref("notes")} className="tap flex min-h-[40px] items-center self-start text-[13px] font-bold text-teal-800">
                    {next ? "Open follow-ups" : "Add a follow-up"}
                  </Link>
                </Card>
              )}

              <History entries={c.history} limit={5} allHref={tabHref("activity")} title="Recent activity" />
              <Older rows={older} limit={5} customerId={c.id} />
            </div>

            <div className="flex flex-col gap-4">
              <Card title="Relationship">
                <div className="flex flex-col gap-1.5 text-[13px]">
                  <Row k="First recorded" v={c.figures.firstInteraction ? `${KIND[c.figures.firstInteraction.kind]}, ${longDay(c.figures.firstInteraction.at)}` : "Nothing yet"} />
                  <Row k="Added" v={`${VIA[c.createdVia] ?? "by hand"}, ${longDay(c.createdAt)}`} />
                  {c.notes && c.notes.length > 0 && <Row k="Notes" v={String(c.notes.length)} />}
                </div>
              </Card>
              <Card title="Contact and preferences">
                <div className="flex flex-col gap-1.5 text-[13px]">
                  <Row k="Phone" v={c.phone ? localPhone(c.phone) : "None given"} />
                  <Row k="Email" v={c.email ?? "None given"} />
                </div>
                {ctx.canManage && <EditDetails customerId={c.id} name={c.name} phone={c.phone} email={c.email} updatedAt={c.updatedAt} />}
                <Preferences customerId={c.id} status={c.marketing} history={c.consentHistory} canRecord={ctx.canManage} hasPhone={Boolean(c.phone)} />
              </Card>
            </div>
          </div>
        )}

        {tab === "activity" && (
          <>
            <History entries={c.history} />
            <Older rows={older} customerId={c.id} />
          </>
        )}

        {tab === "notes" && (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            <Card title="Follow-ups">
              {followups.available ? (
                <>
                  <NewFollowUp customer={{ id: c.id, name: c.name }} team={team} me={ctx.membershipId} runsThePlace={ctx.runsThePlace} startOpen={searchParams.follow === "1"} />
                  <FollowUpList
                    items={followups.items}
                    me={ctx.membershipId}
                    runsThePlace={ctx.runsThePlace}
                    showCustomer={false}
                    emptyText={`Nothing planned for ${first}. Add a follow-up whenever they need your attention.`}
                  />
                  <SuggestedFollowUps items={suggested} showCustomer={false} />
                </>
              ) : (
                <p className="text-sm text-neutral-600">Follow-ups arrive with this week&apos;s update to Ascend.</p>
              )}
            </Card>
            <Card title="Notes">
              {c.notes === null ? (
                <p className="text-sm text-neutral-600">Notes arrive with this week&apos;s update to Ascend.</p>
              ) : (
                <Notes customerId={c.id} notes={c.notes} me={ctx.membershipId} runsThePlace={ctx.runsThePlace} />
              )}
            </Card>
          </div>
        )}
      </div>
    </ModulePage>
  );
}

/** What they did on the older Ascend. Apart from the figures above, which it is not in. */
function Older({ rows, limit, customerId }: { rows: OlderRow[]; limit?: number; customerId: string }) {
  if (rows.length === 0) return null;
  const shown = limit ? rows.slice(0, limit) : rows;
  return (
    <section aria-labelledby="older" className="flex flex-col gap-2">
      <h2 id="older" className="font-heading text-base font-bold text-ink-heading">
        From the older Ascend
      </h2>
      <p className="text-[13px] text-neutral-600">Not counted in the spend or the balance on this page.</p>
      <OlderRows rows={shown} back={`/customers/${customerId}${limit ? "" : "?tab=activity"}`} showParty={false} />
      {shown.length < rows.length && (
        <Link href={`/customers/${customerId}?tab=activity`} className="tap flex min-h-[44px] items-center self-start text-[13px] font-bold text-teal-800">
          See all {rows.length} older records
        </Link>
      )}
    </section>
  );
}

function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-[18px] py-4">
      {title && <h2 className="font-heading text-base font-bold text-ink-heading">{title}</h2>}
      {children}
    </section>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <span className="flex justify-between gap-3">
      <span className="text-neutral-600">{k}</span>
      <strong className="min-w-0 truncate text-right text-ink">{v}</strong>
    </span>
  );
}

function Figure({ label, value, sub, warn }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <div className="flex flex-col gap-1 rounded-[18px] border border-line-brand bg-white px-4 py-3.5">
      <span className="text-[12.5px] text-neutral-600">{label}</span>
      <span className={`num font-heading text-[20px] font-extrabold ${warn ? "text-gold-700" : "text-ink-heading"}`}>{value}</span>
      <span className="text-xs text-neutral-600">{sub}</span>
    </div>
  );
}
