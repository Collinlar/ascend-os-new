import Link from "next/link";
import { notFound } from "next/navigation";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { EmptyState, PageHeader, PageShell, Panel } from "@/components/shell/Page";
import { DeclineRequest, MarkReady, ProposeOperator, QuoteWriter, ReopenQuote, WithdrawOperator } from "@/components/admin/SetupDesk";
import { SetupChecklist } from "@/components/billing/SetupChecklist";
import { PackageQuoter } from "@/components/admin/PackageDesk";
import { toVersion, type Holding, type PackageVersion } from "@/lib/billing/packages";
import { setupChecklist, type CheckItem } from "@/lib/billing/setup-check";
import { ghs } from "@/lib/billing/load";
import {
  DELIVERY_WAYS,
  PRODUCT_COUNTS,
  RECORDS_NOW,
  REQUEST_COLUMNS,
  WANTS,
  labelOf,
  HELP_SCOPES,
  queryAssignments,
  withQuotes,
  type Assignment,
  type SetupRequest,
} from "@/lib/billing/setup";

export const dynamic = "force-dynamic";

// The setup desk (round 6, S1): requests from businesses for setup, moving
// records in, another place, devices and bundles. Waiting for a quote
// first, oldest first; then quoted and waiting for the owner; then what was
// accepted, declined or withdrawn in the last 30 days. S2 and S3 add the
// operator's access and the checklist.

const DAY = 864e5;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short" });
const ago = (iso: string) => {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / DAY);
  return d === 0 ? "today" : `${d} day${d === 1 ? "" : "s"} ago`;
};

type Row = SetupRequest & { businessId: string; businessName: string; offerName: string; offerAmount: number };

function Answers({ r }: { r: Row }) {
  const parts = [
    r.helpScope.length ? `Help with: ${r.helpScope.map((w) => labelOf(HELP_SCOPES, w) ?? w).join(", ")}` : null,
    r.wants.length ? `Ready: ${r.wants.map((w) => labelOf(WANTS, w) ?? w).join(", ")}` : null,
    r.productCount ? `Products: ${labelOf(PRODUCT_COUNTS, r.productCount)}` : null,
    r.recordsNow ? `Records: ${labelOf(RECORDS_NOW, r.recordsNow)}` : null,
    r.currentSystem ? `Uses now: ${r.currentSystem}` : null,
    r.locationName ? `For: ${r.locationName}` : null,
    r.places ? `Places: ${r.places}` : null,
    r.deliveryWay ? labelOf(DELIVERY_WAYS, r.deliveryWay) : null,
    r.city,
  ].filter(Boolean);
  return (
    <>
      <span className="text-[12.5px] text-neutral-600">{parts.join(" · ")}</span>
      {r.note && <span className="mt-1 whitespace-pre-line rounded-[10px] bg-neutral-50 px-3 py-2 text-[13px] text-ink">{r.note}</span>}
    </>
  );
}

export default async function AdminSetup() {
  const admin = await currentAdmin({ sales: true });
  if (!admin) notFound();
  const db = supabaseServer();
  const since = new Date(Date.now() - 30 * DAY).toISOString();
  const [open, closed, accepted, staffRows, partnerRows] = await Promise.all([
    db.from("setup_request").select(`${REQUEST_COLUMNS}, business:business_id(name), entry:price_book_entry_id(name, amount)`).in("status", ["new", "quoted"]).order("created_at").limit(200),
    db
      .from("setup_request")
      .select(`${REQUEST_COLUMNS}, business:business_id(name), entry:price_book_entry_id(name, amount)`)
      .in("status", ["accepted", "declined", "withdrawn"])
      .gte("updated_at", since)
      .order("updated_at", { ascending: false })
      .limit(100),
    // Paid requests that may need someone to do the work (S2).
    db.from("setup_request").select(`${REQUEST_COLUMNS}, business:business_id(name), entry:price_book_entry_id(name, amount)`).eq("status", "accepted").order("updated_at").limit(200),
    db.from("platform_admin").select("person_id, role, person:person_id(full_name)").is("revoked_at", null).limit(200),
    // Active field partners can do the work too (round 7, F3).
    db.from("field_partner").select("person_id, agent_code, display_name, territory").eq("status", "active").order("display_name").limit(300),
  ]);
  if (open.error) {
    return (
      <PageShell>
        <PageHeader title="Setup desk" intro="Requests for setup, moving records in, another place and devices." />
        <EmptyState title="This needs this week's update (0159)." detail="Requests start once it has run." />
      </PageShell>
    );
  }
  const enrich = async (rows: Array<Record<string, unknown>>): Promise<Row[]> => {
    const base = await withQuotes(rows);
    return base.map((r, k) => ({
      ...r,
      businessId: rows[k].business_id as string,
      businessName: (rows[k].business as { name: string } | null)?.name ?? "A business",
      offerName: (rows[k].entry as { name: string } | null)?.name ?? r.sku,
      offerAmount: Number((rows[k].entry as { amount: number } | null)?.amount ?? 0),
    }));
  };
  const openRows = await enrich((open.data ?? []) as Array<Record<string, unknown>>);
  const closedRows = await enrich((closed.data ?? []) as Array<Record<string, unknown>>);
  const paidRows = (await enrich((accepted.data ?? []) as Array<Record<string, unknown>>)).filter((r) => r.order?.status === "paid" && r.order.deliveryStatus === "preparing");
  const assignList = await queryAssignments({ requestIds: paidRows.map((r) => r.id) }, 500);
  const assignError = assignList === null;
  const assignmentsByRequest = new Map<string, Assignment>();
  for (const a of assignList ?? []) {
    const prev = assignmentsByRequest.get(a.requestId);
    // The open one if there is one, else the latest.
    if (!prev || (a.state === "proposed" || a.state === "active") && !(prev.state === "proposed" || prev.state === "active")) assignmentsByRequest.set(a.requestId, a);
  }
  // The owner's checklist for each paid job (S3), read from the business.
  const checks = new Map<string, CheckItem[]>();
  await Promise.all(paidRows.map(async (r) => checks.set(r.id, await setupChecklist(r.businessId, r.wants, r.sku).catch(() => []))));
  // A person with a partner record is always treated as a partner (0166).
  const partnerPeople = new Set(((partnerRows.data ?? []) as Array<{ person_id: string }>).map((x) => x.person_id));
  const staff = [
    ...((staffRows.data ?? []) as Array<Record<string, unknown>>)
      .filter((x) => !partnerPeople.has(x.person_id as string))
      .map((x) => ({
        id: x.person_id as string,
        name: `${(x.person as { full_name: string | null } | null)?.full_name ?? "Ascend staff"}${x.role === "admin" ? " (admin)" : x.role === "sales" ? " (sales)" : ""}`,
      })),
    ...(partnerRows.error ? [] : ((partnerRows.data ?? []) as Array<{ person_id: string; agent_code: string; display_name: string; territory: string }>)).map((x) => ({
      id: x.person_id,
      name: `${x.display_name}, partner ${x.agent_code}, ${x.territory}`,
    })),
  ];
  // Business solutions (0186): approved packages to quote, what each
  // business already holds (a pass held for the whole term is left out),
  // and what each paid package switched on.
  const [pkgVersions, holdingRows, lineRows] = await Promise.all([
    db.from("package_version").select("*, template:template_key(name)").eq("status", "approved").limit(100),
    openRows.length
      ? db.from("entitlement").select("business_id, product_set_key, expires_at").in("business_id", Array.from(new Set(openRows.map((r) => r.businessId)))).in("status", ["active", "grace"]).limit(2000)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>>, error: null }),
    paidRows.length
      ? db.from("package_line").select("order_id, package_order_id, line_no, kind, label, status, start_by").in("package_order_id", paidRows.map((r) => r.order?.id).filter((x): x is string => !!x)).order("created_at").order("line_no").limit(500)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>>, error: null }),
  ]);
  const packages: PackageVersion[] = pkgVersions.error
    ? []
    : ((pkgVersions.data ?? []) as Array<Record<string, unknown>>).map((r) => toVersion(r, (r.template as { name: string } | null)?.name ?? (r.template_key as string)));
  // Each business's open places, for a package that covers some of them (0193).
  const placeBiz = Array.from(new Set(openRows.map((r) => r.businessId)));
  const { data: placeRows } = placeBiz.length
    ? await db.from("location").select("id, name, business_id").in("business_id", placeBiz).eq("active", true).order("created_at").limit(1000)
    : { data: [] as Array<{ id: string; name: string; business_id: string }> };
  const placesOf = new Map<string, Array<{ id: string; name: string }>>();
  for (const p of (placeRows ?? []) as Array<{ id: string; name: string; business_id: string }>) {
    placesOf.set(p.business_id, [...(placesOf.get(p.business_id) ?? []), { id: p.id, name: p.name }]);
  }
  const holdings = new Map<string, Holding>();
  for (const e of (holdingRows.data ?? []) as Array<{ business_id: string; product_set_key: string; expires_at: string | null }>) {
    if (e.expires_at && new Date(e.expires_at).getTime() <= Date.now()) continue;
    const h = holdings.get(e.business_id) ?? {};
    const prev = h[e.product_set_key];
    // The furthest end wins; no end beats any date.
    if (prev === undefined || (prev !== null && (e.expires_at === null || e.expires_at > prev))) h[e.product_set_key] = e.expires_at;
    holdings.set(e.business_id, h);
  }
  const partsByOrder = new Map<string, Array<{ label: string; status: string; startBy: string | null }>>();
  for (const l of (lineRows.error ? [] : lineRows.data ?? []) as Array<Record<string, unknown>>) {
    // Grouped by the package, so additions (0188) sit with it.
    const key = (l.package_order_id ?? l.order_id) as string;
    const list = partsByOrder.get(key) ?? [];
    list.push({ label: l.label as string, status: l.status as string, startBy: (l.start_by as string) ?? null });
    partsByOrder.set(key, list);
  }
  const partState = (x: { status: string; startBy: string | null }) =>
    x.status === "active"
      ? "on"
      : x.status === "waiting"
        ? `starts when the owner accepts, or ${x.startBy ? day(x.startBy) : "later"} at the latest`
        : x.status === "to_do"
          ? "to do"
          : x.status === "done"
            ? "done"
            : "cancelled";

  const toQuote = openRows.filter((r) => r.status === "new");
  const quoted = openRows.filter((r) => r.status === "quoted");
  const canChange = admin.role === "admin";
  // A sales person (0196) quotes packages; everything else here is an admin's.
  const canSell = canChange || admin.role === "sales";

  const head = (r: Row) => (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <Link href={`/admin/businesses/${r.businessId}`} className="text-[14px] font-semibold text-ink underline-offset-2 hover:underline">
        {r.businessName}
      </Link>
      <span className="text-[13px] text-ink">{r.offerName}</span>
      <span className="num font-mono text-[12px] text-neutral-500">{r.reference}</span>
    </span>
  );

  return (
    <PageShell>
      <PageHeader
        title="Setup desk"
        intro="Requests for setup, moving records in, another place, devices and bundles. Write each quote for the business in front of you: what is included, what is not, and an estimate you can keep. Paying never gives anyone access; the owner approves that separately."
      />
      <div className="flex flex-col gap-4">
        <Panel>
          <h2 className="px-5 pb-1 pt-4 font-sans text-base font-semibold text-ink-heading">
            Waiting for a quote {toQuote.length > 0 && <span className="text-neutral-500">({toQuote.length})</span>}
          </h2>
          {!canSell && <p className="px-5 pb-2 text-[12.5px] text-neutral-600">Only a platform admin can quote or decline.</p>}
          {toQuote.length === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">No one is waiting for a quote.</p>
          ) : (
            toQuote.map((r) => (
              <div key={r.id} className="flex flex-col gap-2 border-t border-neutral-100 px-5 py-3">
                {head(r)}
                <span className="text-[12.5px] text-neutral-600">
                  Asked {day(r.createdAt)}, {ago(r.askedAgainAt ?? r.createdAt)}
                  {r.askedAgainAt ? " · asked again after the last quote lapsed" : ""}
                  {r.offerAmount > 0 ? ` · usually around ${ghs(r.offerAmount)}` : " · priced by quote"}
                </span>
                <Answers r={r} />
                {canSell && (
                  <div className="mt-1 flex flex-col gap-2">
                    {canChange && <QuoteWriter requestId={r.id} firstLine={{ label: r.offerName, amount: r.offerAmount }} />}
                    <PackageQuoter requestId={r.id} businessId={r.businessId} versions={packages} held={holdings.get(r.businessId) ?? {}} places={placesOf.get(r.businessId) ?? []} />
                    {canChange && <DeclineRequest requestId={r.id} />}
                  </div>
                )}
              </div>
            ))
          )}
        </Panel>

        <Panel>
          <h2 className="px-5 pb-2 pt-4 font-sans text-base font-semibold text-ink-heading">
            Quoted, waiting for the owner {quoted.length > 0 && <span className="text-neutral-500">({quoted.length})</span>}
          </h2>
          {quoted.length === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">No quotes waiting.</p>
          ) : (
            quoted.map((r) => {
              const lapsed = !r.quote || r.quote.status !== "open" || new Date(r.quote.heldUntil).getTime() <= Date.now();
              return (
                <div key={r.id} className="flex flex-col gap-2 border-t border-neutral-100 px-5 py-3">
                  {head(r)}
                  <span className="text-[12.5px] text-neutral-600">
                    {r.quote ? `${r.quote.reference} · ${ghs(r.quote.amount)} · ${lapsed ? `lapsed ${day(r.quote.heldUntil)}` : `held until ${day(r.quote.heldUntil)}`}` : "No quote found"}
                  </span>
                  <Answers r={r} />
                  {canSell && (
                    <div className="mt-1 flex flex-col gap-2">
                      {canChange && <QuoteWriter requestId={r.id} firstLine={{ label: r.offerName, amount: r.quote?.amount ?? r.offerAmount }} requote />}
                      <PackageQuoter requestId={r.id} businessId={r.businessId} versions={packages} held={holdings.get(r.businessId) ?? {}} places={placesOf.get(r.businessId) ?? []} requote />
                      {canChange && <DeclineRequest requestId={r.id} />}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </Panel>

        <Panel>
          <h2 className="px-5 pb-1 pt-4 font-sans text-base font-semibold text-ink-heading">
            Paid, Ascend is preparing it {paidRows.length > 0 && <span className="text-neutral-500">({paidRows.length})</span>}
          </h2>
          <p className="px-5 pb-2 text-[12.5px] text-neutral-600">
            Paying gives nobody access. Propose who does the work; the owner sees what they can and cannot do, and lets them in for up to 14 days.
          </p>
          {assignError && <p className="px-5 pb-2 text-[12.5px] text-neutral-600">Operator access needs this week&apos;s update (0160).</p>}
          {paidRows.length === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">Nothing paid and waiting to be done.</p>
          ) : (
            paidRows.map((r) => {
              const a = assignmentsByRequest.get(r.id) ?? null;
              const open = a && (a.state === "proposed" || a.state === "active");
              return (
                <div key={r.id} className="flex flex-col gap-2 border-t border-neutral-100 px-5 py-3">
                  {head(r)}
                  <span className="text-[12.5px] text-neutral-600">
                    {r.quote ? `${ghs(r.quote.amount)} paid` : "Paid"} · {r.order?.reference}
                    {a
                      ? a.state === "proposed"
                        ? ` · ${a.operatorName}${a.partner ? ` (partner ${a.partner.agentCode})` : ""} ${a.askedBy === "partner" ? "asked" : "proposed"} for ${a.days} days, waiting for the owner`
                        : a.state === "active"
                          ? ` · ${a.operatorName} working until ${day(a.endsAt as string)}`
                          : a.state === "declined"
                            ? ` · the owner said no to ${a.operatorName}`
                            : a.state === "revoked"
                              ? ` · the owner removed ${a.operatorName}`
                              : a.state === "stopped"
                                ? ` · ${a.operatorName}'s access stopped: ${a.endReason ?? "the partner is not active"}`
                                : a.state === "expired"
                                ? ` · ${a.operatorName}'s access ended ${day(a.endsAt as string)}`
                                : ""
                      : " · nobody proposed yet"}
                  </span>
                  <Answers r={r} />
                  <span className={`text-[12.5px] font-semibold ${r.readyAt ? "text-gold-ink" : r.correctionAt ? "text-danger-ink" : "text-neutral-600"}`}>
                    {r.readyAt
                      ? `Ready for the owner to check since ${day(r.readyAt)}`
                      : r.correctionAt
                        ? `The owner asked for a correction on ${day(r.correctionAt)}`
                        : "Not yet marked ready"}
                  </span>
                  {r.correctionAt && !r.readyAt && r.correctionNote && (
                    <span className="whitespace-pre-line rounded-[10px] bg-danger-tint px-3 py-2 text-[13px] text-danger-ink">{r.correctionNote}</span>
                  )}
                  {r.sku === "setup_migration" && (
                    <span className="text-[12.5px] text-neutral-600">The operator brings the records in with Products, Import a spreadsheet: checked first, never merged by name, undone until anything sells.</span>
                  )}
                  {r.order && partsByOrder.has(r.order.id) && (
                    <ul className="flex flex-col gap-0.5 rounded-[10px] bg-neutral-50 px-3 py-2">
                      <li className="text-[11px] font-bold uppercase tracking-[0.18em] text-neutral-500">Package parts</li>
                      {(partsByOrder.get(r.order.id) ?? []).map((x, k) => (
                        <li key={k} className="text-[13px] text-ink">
                          {x.label} <span className="text-neutral-600">· {partState(x)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <SetupChecklist items={checks.get(r.id) ?? []} />
                  {canChange && !r.readyAt && <MarkReady requestId={r.id} again={!!r.correctionAt} />}
                  {canChange && !assignError && a?.state === "proposed" && <WithdrawOperator assignmentId={a.id} />}
                  {canChange && !assignError && !open && staff.length > 0 && <ProposeOperator requestId={r.id} staff={staff} />}
                </div>
              );
            })
          )}
        </Panel>

        <Panel>
          <h2 className="px-5 pb-2 pt-4 font-sans text-base font-semibold text-ink-heading">Last 30 days</h2>
          {closedRows.length === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">Nothing accepted, declined or withdrawn yet.</p>
          ) : (
            closedRows.map((r) => (
              <div key={r.id} className="flex flex-col gap-1 border-t border-neutral-100 px-5 py-3">
                {head(r)}
                <span className="text-[12.5px] text-neutral-600">
                  {r.status === "accepted"
                    ? `Accepted${r.quote ? `, ${ghs(r.quote.amount)}` : ""} · ${
                        r.order?.status === "waiting" ? "waiting for payment" : r.deliveredAt ? `accepted by the owner ${day(r.deliveredAt)}` : r.order?.deliveryStatus === "delivered" ? "delivered" : r.order?.status === "cancelled" ? "order cancelled" : r.order?.deliveryStatus === "running" ? "paid, every part switched on" : "paid, Ascend is preparing it"
                      }`
                    : r.status === "declined"
                      ? `Declined: ${r.declineReason ?? ""}`
                      : "Withdrawn by the owner"}
                </span>
                {canChange && r.status === "accepted" && r.order?.status === "waiting" && (
                  <ReopenQuote requestId={r.id} quoteLabel={r.quote ? `Quote ${r.quote.reference} (${ghs(r.quote.amount)})` : "The accepted quote"} />
                )}
              </div>
            ))
          )}
        </Panel>
      </div>
    </PageShell>
  );
}
