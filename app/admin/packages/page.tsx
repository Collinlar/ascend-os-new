import Link from "next/link";
import { notFound } from "next/navigation";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { EmptyState, PageHeader, PageShell, Panel } from "@/components/shell/Page";
import { versionPerformance, type PerfOrder, type PerfQuote } from "@/lib/billing/package-performance";
import { AssignPackage, ProspectForm, RecordPartPayment, WithdrawProspect } from "@/components/admin/PackageDesk";
import { ApprovalDecision, PolicyForm, WithdrawApproval } from "@/components/admin/PackageDesk";
import { BlockerForm, ChangeQuoter, ClearBlocker, CostForm, PackageEditor, PartRefund, StepTick, VersionAction, VoidCost, costKindLabel, type Saleable } from "@/components/admin/PackageDesk";
import { ghsText, partSummary, refusalText, toVersion, type PackageVersion } from "@/lib/billing/packages";
import { suggestPrices, type PlaybookPackage } from "@/lib/billing/pricing-playbook";

export const dynamic = "force-dynamic";

// Business solutions (Package Builder, Phase 2, 0186): each package and
// its versions. A version is drafted from what Ascend sells today, then
// approved once; an approved version never changes, so an edit is a new
// draft. Approving retires the version before it. Quoting happens on the
// setup desk, for the business in front of you.

const PACK_KEYS = ["smart_setup", "whatsapp_sends", "sms_sends", "report_run", "review_run", "bulk_setup", "win_back_sends"];
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });

export default async function AdminPackages() {
  const admin = await currentAdmin({ sales: true });
  if (!admin) notFound();
  const db = supabaseServer();
  const [templates, versions, entries, quotes, admins] = await Promise.all([
    db.from("package_template").select("key, name, description, created_at").order("created_at").limit(200),
    db.from("package_version").select("*").order("version", { ascending: false }).limit(1000),
    db.from("price_book_entry").select("sku, name, kind, amount, duration_days, capacity, product_set_key").eq("country_code", "GH").eq("active", true).eq("offer_mode", "buy").order("sort").limit(500),
    db.from("ascend_quote").select("id, package_version_id, business_id, status, order_id, amount, held_until, change_of_order_id, lines").not("package_version_id", "is", null).limit(5000),
    db.from("platform_admin").select("person_id").eq("role", "admin").is("revoked_at", null).limit(50),
  ]);
  if (templates.error || versions.error) {
    return (
      <PageShell>
        <PageHeader title="Packages" intro="Business solutions Ascend prepares and quotes for one business at a time." />
        <EmptyState title="This needs the package update (0186)." detail="Packages start once it has run." />
      </PageShell>
    );
  }

  const saleable: Saleable[] = [];
  for (const e of (entries.data ?? []) as Array<Record<string, unknown>>) {
    if (e.kind === "duration_pass" && e.product_set_key && e.duration_days) {
      saleable.push({ sku: e.sku as string, name: e.name as string, kind: "pass", amount: Number(e.amount), durationDays: Number(e.duration_days), units: null });
    } else if (e.kind === "capacity" && e.capacity && typeof e.capacity === "object") {
      const cap = e.capacity as Record<string, number>;
      const k = PACK_KEYS.find((x) => Number(cap[x]) > 0);
      if (k) saleable.push({ sku: e.sku as string, name: e.name as string, kind: "pack", amount: Number(e.amount), durationDays: e.duration_days ? Number(e.duration_days) : null, units: Number(cap[k]) });
    }
  }

  const names = new Map(((templates.data ?? []) as Array<{ key: string; name: string }>).map((t) => [t.key, t.name]));
  const all: PackageVersion[] = ((versions.data ?? []) as Array<Record<string, unknown>>).map((r) => toVersion(r, names.get(r.template_key as string) ?? (r.template_key as string)));
  // How each version sells and earns (build order item 5). Ascend only.
  const quoteRows = (quotes.data ?? []) as Array<Record<string, unknown>>;
  const perfQuotes: PerfQuote[] = quoteRows.map((q) => ({
    id: q.id as string,
    versionId: q.package_version_id as string,
    businessId: q.business_id as string,
    status: q.status as string,
    orderId: (q.order_id as string) ?? null,
    amount: Number(q.amount ?? 0),
    heldUntil: (q.held_until as string) ?? null,
    changeOf: (q.change_of_order_id as string) ?? null,
    lines: Array.isArray(q.lines) ? (q.lines as PerfQuote["lines"]) : [],
  }));
  const orderIds = Array.from(new Set(perfQuotes.map((q) => q.orderId).filter((x): x is string => !!x)));
  const [perfOrders, perfRefunds, perfCosts] = await Promise.all([
    orderIds.length ? db.from("ascend_order").select("id, status, amount, refunded_amount, recorded_at, delivered_at").in("id", orderIds) : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    db.from("package_line").select("package_order_id, refunded_amount").gt("refunded_amount", 0).limit(5000).then((r) => (r.error ? { data: [] as Array<Record<string, unknown>> } : r)),
    db.from("package_cost").select("package_order_id, amount").is("voided_at", null).limit(10000).then((r) => (r.error ? { data: [] as Array<Record<string, unknown>> } : r)),
  ]);
  const perfOrderById = new Map<string, PerfOrder>(((perfOrders.data ?? []) as Array<Record<string, unknown>>).map((o) => [o.id as string, { id: o.id as string, status: o.status as string, amount: Number(o.amount ?? 0), refundedAmount: Number(o.refunded_amount ?? 0), recordedAt: (o.recorded_at as string) ?? null, deliveredAt: (o.delivered_at as string) ?? null }]));
  const sumBy = (rows: Array<Record<string, unknown>>, key: string, val: string) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r[key] as string, (m.get(r[key] as string) ?? 0) + Number(r[val] ?? 0));
    return m;
  };
  const refundsByPackage = sumBy((perfRefunds.data ?? []) as Array<Record<string, unknown>>, "package_order_id", "refunded_amount");
  const costsByPackage = sumBy((perfCosts.data ?? []) as Array<Record<string, unknown>>, "package_order_id", "amount");
  const perfOf = (id: string) => versionPerformance(id, perfQuotes, perfOrderById, refundsByPackage, costsByPackage);
  const pct = (x: number | null) => (x === null ? "" : `${Math.round(x * 100)}%`);
  const twoAdmins = (admins.data ?? []).length > 1;

  // Packages prepared for businesses not on Ascend yet (0194); none before it.
  const [prospectRes, setupRes] = await Promise.all([
    db.from("package_prospect").select("id, reference, business_name, city, owner_name, phone_e164, amount, status, expires_at, created_at, claimed_at, business_id, withdraw_reason, version_id").order("created_at", { ascending: false }).limit(50).then((r) => (r.error ? { data: null } : r)),
    db.from("price_book_entry").select("sku, name").eq("country_code", "GH").eq("active", true).eq("offer_mode", "ask").eq("section", "setup").order("sort"),
  ]);
  const prospects = (prospectRes.data ?? null) as Array<Record<string, unknown>> | null;
  const setups = ((setupRes.data ?? []) as Array<{ sku: string; name: string }>);
  const quotable = all.filter((v) => v.status === "approved");
  const canChange = admin.role === "admin";
  // A sales person (0196) drafts, quotes and prepares links; approving, paid packages, costs and margins are an admin's.
  const canSell = canChange || admin.role === "sales";

  // The discount limit and requests waiting for approval (0196); none before it.
  const [policyRes, approvalRes] = await Promise.all([
    db.from("package_policy").select("*").maybeSingle().then((r) => (r.error ? { data: null, missing: true } : { data: r.data, missing: false })),
    db.from("package_approval_request")
      .select("id, reference, status, amount, list_amount, discount_pct, limit_pct, reason, answer, requested_by, requested_at, decided_at, business:business_id(id, name), version:version_id(template_key, version), asker:requested_by(full_name), decider:decided_by(full_name), quote:quote_id(reference)")
      .order("requested_at", { ascending: false })
      .limit(30)
      .then((r) => (r.error ? { data: null } : r)),
  ]);
  const limitPct = policyRes.data?.approval_above_pct === null || policyRes.data?.approval_above_pct === undefined ? null : Number(policyRes.data.approval_above_pct);
  const approvals = (approvalRes.data ?? null) as Array<Record<string, unknown>> | null;
  // Margin targets for the Pricing Playbook (0197); absent before it.
  const pol = (policyRes.data ?? null) as Record<string, unknown> | null;
  const margins = pol && "target_margin_pct" in pol
    ? { target: pol.target_margin_pct === null ? null : Number(pol.target_margin_pct), floor: pol.floor_margin_pct === null ? null : Number(pol.floor_margin_pct) }
    : null;
  // A package's delivered cost history, for its next version's prices (item 10). Original packages only, not additions.
  const playbookOf = (versionIds: string[]): PlaybookPackage[] =>
    perfQuotes
      .filter((q) => versionIds.includes(q.versionId) && !q.changeOf && q.orderId)
      .map((q) => perfOrderById.get(q.orderId as string))
      .filter((o): o is NonNullable<typeof o> => !!o && o.status === "paid")
      .map((o) => ({ cost: costsByPackage.get(o.id) ?? 0, delivered: !!o.deliveredAt, refundedWhole: o.refundedAmount >= o.amount && o.amount > 0 }));
  const tpl = (templates.data ?? []) as Array<{ key: string; name: string; description: string | null }>;

  // Paid packages, newest first, with what was added to each (0188).
  const { data: pkgQuotes } = await db
    .from("ascend_quote")
    .select("id, reference, description, amount, status, order_id, package_version_id, setup_request_id, change_of_order_id, held_until, business:business_id(id, name)")
    .not("package_version_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(500);
  const pq = (pkgQuotes ?? []) as Array<Record<string, unknown>>;
  const mains = pq.filter((q) => !q.change_of_order_id && q.order_id);
  const changes = pq.filter((q) => q.change_of_order_id);
  const pkgOrderIds = Array.from(new Set([...mains.map((q) => q.order_id as string), ...changes.map((q) => q.order_id as string | null).filter((x): x is string => !!x)]));
  const reqIds = mains.map((q) => q.setup_request_id as string | null).filter((x): x is string => !!x);
  const [pkgOrders, pkgReqs] = await Promise.all([
    pkgOrderIds.length ? db.from("ascend_order").select("id, reference, status, amount, refunded_amount, recorded_at, delivered_at, refunded_at, delivery_status").in("id", pkgOrderIds) : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    reqIds.length ? db.from("setup_request").select("id, reference, delivered_at").in("id", reqIds) : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ]);
  const orderById = new Map(((pkgOrders.data ?? []) as Array<Record<string, unknown>>).map((o) => [o.id as string, o]));
  const reqById = new Map(((pkgReqs.data ?? []) as Array<Record<string, unknown>>).map((r) => [r.id as string, r]));
  const paid = mains
    .map((q) => ({ q, o: orderById.get(q.order_id as string) }))
    .filter((x): x is { q: Record<string, unknown>; o: Record<string, unknown> } => !!x.o && x.o.status === "paid");
  // Each paid package's parts, its additions' too, for part refunds (0189).
  const paidPkgIds = mains.map((q) => q.order_id as string).filter((id) => orderById.get(id)?.status === "paid");
  const { data: partRows } = paidPkgIds.length
    ? await db.from("package_line").select("id, order_id, package_order_id, kind, label, status, amount, refunded_amount, ended_at").in("package_order_id", paidPkgIds).order("created_at").order("line_no").limit(1000)
    : { data: [] as Array<Record<string, unknown>> };
  // Steps and blockers (0191); none before it.
  const lineIds = ((partRows ?? []) as Array<Record<string, unknown>>).map((l) => l.id as string);
  const [stepRes, blockRes] = await Promise.all([
    lineIds.length ? db.from("package_milestone").select("id, line_id, position, name, done_at").in("line_id", lineIds).order("position") : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    paidPkgIds.length ? db.from("package_blocker").select("id, package_order_id, line_id, says, started_at").in("package_order_id", paidPkgIds).is("cleared_at", null).order("started_at") : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ]);
  const stepsOf = (id: string) => ((stepRes.data ?? []) as Array<Record<string, unknown>>).filter((m) => m.line_id === id);
  // What delivering each package cost Ascend (0192); none before it. Never shown to the owner.
  const { data: costRows } = paidPkgIds.length
    ? await db.from("package_cost").select("id, package_order_id, kind, what, who, amount, days, spent_on, voided_at, void_reason").in("package_order_id", paidPkgIds).order("spent_on").order("recorded_at").then((r) => (r.error ? { data: [] as Array<Record<string, unknown>> } : r))
    : { data: [] as Array<Record<string, unknown>> };
  const costsOf = (id: string) => ((costRows ?? []) as Array<Record<string, unknown>>).filter((c) => c.package_order_id === id);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
  // What the business paid for the package and its additions, less what went back.
  const keptOf = (o: Record<string, unknown>) => {
    const addOrders = changes.map((c) => (c.change_of_order_id === o.id && c.order_id ? orderById.get(c.order_id as string) : null)).filter((x): x is Record<string, unknown> => !!x && x.status === "paid");
    const paidIn = Number(o.amount ?? 0) + addOrders.reduce((n, x) => n + Number(x.amount ?? 0), 0);
    const wholeBack = [o, ...addOrders].reduce((n, x) => n + Number(x.refunded_amount ?? 0), 0);
    const partBack = partsOf(o.id as string).reduce((n, l) => n + Number(l.refunded_amount ?? 0), 0);
    return Math.round((paidIn - wholeBack - partBack) * 100) / 100;
  };
  const blockersOf = (id: string) => ((blockRes.data ?? []) as Array<Record<string, unknown>>).filter((b) => b.package_order_id === id);
  const partsOf = (id: string) => ((partRows ?? []) as Array<Record<string, unknown>>).filter((l) => l.package_order_id === id);
  const PART_STATE: Record<string, string> = { waiting: "waiting to start", active: "on", to_do: "work to do", done: "done", cancelled: "cancelled" };
  const changeState = (c: Record<string, unknown>) => {
    const o = c.order_id ? orderById.get(c.order_id as string) : null;
    if (o?.status === "paid") return o.delivery_status === "preparing" ? "paid, work to do" : "paid, switched on";
    if (o?.status === "waiting") return "accepted, waiting for payment";
    if (c.status === "open") return new Date(c.held_until as string).getTime() > Date.now() ? `sent, held until ${day(c.held_until as string)}` : "lapsed";
    return "cancelled";
  };

  // Packages given to businesses without a request (0225), newest first,
  // each business's result kept. Empty before the migration.
  const [bizList, assignRes] = await Promise.all([
    canSell ? db.from("business").select("id, name").order("name").limit(2000) : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    db
      .from("package_assignment")
      .select("id, reference, mode, how, paid_with, payment_reference, reason, created_at, version:version_id(version, template:template_key(name)), person:created_by(full_name), rows:package_assignment_business(business_id, status, refusal, order_id, business:business_id(name), order:order_id(amount))")
      .order("created_at", { ascending: false })
      .limit(20)
      .then((r) => (r.error ? { data: null } : r)),
  ]);
  const assignments = (assignRes.data ?? null) as Array<Record<string, unknown>> | null;
  const ASSIGN_HOW: Record<string, string> = { paid_outside: "switched on, paid outside the app", complimentary: "switched on, given by Ascend", part_paid: "paid in parts, switches on when paid in full" };
  // What is paid so far on orders being paid in parts (0226).
  const partOrderIds = (assignments ?? []).flatMap((a) => ((a.rows ?? []) as Array<{ status: string; order_id: string | null }>).filter((r) => r.status === "part_paid" && r.order_id).map((r) => r.order_id as string));
  const partRes = partOrderIds.length ? await db.from("ascend_order_part_payment").select("order_id, amount").in("order_id", partOrderIds) : { data: [] as Array<Record<string, unknown>> };
  const paidOn = (id: string) => Math.round(((partRes.data ?? []) as Array<Record<string, unknown>>).filter((x) => x.order_id === id).reduce((n, x) => n + Number(x.amount), 0) * 100) / 100;

  const startFrom = (v: PackageVersion, keepId: boolean) => ({
    versionId: keepId ? v.id : undefined,
    templateKey: v.templateKey,
    name: v.name,
    parts: v.parts.map((p) => ({ kind: p.kind, sku: p.sku, starts: p.starts, quantity: p.quantity, label: p.label, listAmount: p.listAmount, detail: p.detail, milestones: p.milestones })),
    floorAmount: v.floorAmount,
    startWithinDays: v.startWithinDays,
    terms: v.terms,
  });

  return (
    <PageShell>
      <PageHeader
        title="Packages"
        intro="Business solutions Ascend prepares for one business at a time. Build a package from what Ascend sells today, approve it once, then quote it on the setup desk. Every part switches on by itself when the owner pays; nobody grants anything by hand."
      />
      <div className="flex flex-col gap-4">
        {approvals && (
          <Panel>
            <div className="flex flex-col gap-2 px-5 py-4">
              <h2 className="font-heading text-base font-bold text-ink-heading">Pricing rules</h2>
              <p className="text-[13px] text-ink">
                {limitPct === null
                  ? "No limit is set, so any quote down to the lowest price goes straight to the owner."
                  : `A quote more than ${limitPct}% below the list price waits for another person's approval before the owner sees it.`}
              </p>
              <p className="text-[12.5px] text-neutral-600">
                {twoAdmins
                  ? "Nobody approves their own request."
                  : "While you are the only admin, your own quotes past the limit go straight through and are logged for review. A sales person's always wait for you."}
              </p>
              {margins && (
                <p className="text-[13px] text-ink">
                  {margins.target === null || margins.floor === null
                    ? "No margin targets are set, so the Pricing Playbook suggests nothing yet."
                    : `The Pricing Playbook suggests prices for a ${margins.target}% margin at the list price and at least ${margins.floor}% at the floor, from what delivering each package has cost.`}
                </p>
              )}
              {canChange && <PolicyForm current={limitPct} margins={margins} />}
            </div>
            {approvals.length > 0 && (
              <ul className="flex flex-col">
                {approvals.map((a) => {
                  const b = a.business as { id: string; name: string } | null;
                  const ver = a.version as { template_key: string; version: number } | null;
                  const who = (a.asker as { full_name: string | null } | null)?.full_name ?? "Ascend staff";
                  const decider = (a.decider as { full_name: string | null } | null)?.full_name ?? "Ascend staff";
                  const waiting = a.status === "waiting";
                  const mine = a.requested_by === admin.personId;
                  const state = waiting
                    ? `Asked ${day(a.requested_at as string)}, waiting`
                    : a.status === "approved"
                      ? `Approved by ${decider} ${day(a.decided_at as string)}, quote ${(a.quote as { reference: string } | null)?.reference ?? "sent"}`
                      : a.status === "declined"
                        ? `Declined by ${decider}: ${a.answer as string}`
                        : "Withdrawn";
                  return (
                    <li key={a.id as string} className="flex flex-col gap-1 border-t border-neutral-100 px-5 py-3">
                      <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13.5px]">
                        <span className="font-semibold text-ink">{b?.name ?? "A business"}</span>
                        <span className="num text-ink">{ghsText(Number(a.amount))} <span className="text-neutral-500">of {ghsText(Number(a.list_amount))}, {Number(a.discount_pct)}% off</span></span>
                      </span>
                      <span className="text-[12.5px] text-neutral-600">
                        {a.reference as string} · {names.get(ver?.template_key ?? "") ?? "A package"}, version {ver?.version ?? ""} · asked by {who} · {state}
                      </span>
                      <span className="text-[13px] text-ink">&ldquo;{a.reason as string}&rdquo;</span>
                      {waiting && canChange && !mine && <ApprovalDecision id={a.id as string} />}
                      {waiting && mine && <WithdrawApproval id={a.id as string} />}
                      {waiting && canChange && mine && <span className="text-[12.5px] text-neutral-600">You asked, so another admin decides.</span>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        )}

        {canSell && (
          <Panel>
            <div className="flex flex-col gap-2 px-5 py-4">
              <h2 className="font-heading text-base font-bold text-ink-heading">Give a package to businesses</h2>
              <p className="text-[12.5px] text-neutral-600">
                For businesses that want it but have not asked: send each one a quote, or switch it on now. Every business&apos;s result is kept below.
              </p>
              {assignments === null ? (
                <p className="text-[13px] text-neutral-700">This switches on after the database update 0225.</p>
              ) : (
                <AssignPackage
                  versions={quotable}
                  businesses={((bizList.data ?? []) as Array<Record<string, unknown>>).map((b) => ({ id: b.id as string, name: b.name as string }))}
                  canSwitchOn={canChange}
                />
              )}
            </div>
            {assignments && assignments.length > 0 && (
              <ul className="flex flex-col">
                {assignments.map((a) => {
                  const ver = a.version as { version: number; template: { name: string } | null } | null;
                  const rows = (a.rows ?? []) as Array<{ business_id: string; status: string; refusal: string | null; order_id: string | null; business: { name: string } | null; order: { amount: number } | null }>;
                  return (
                    <li key={a.id as string} className="flex flex-col gap-1 border-t border-neutral-100 px-5 py-3">
                      <span className="text-[13.5px] font-semibold text-ink">
                        {ver?.template?.name ?? "A package"}, version {ver?.version} · {a.mode === "quote" ? "quote sent" : ASSIGN_HOW[a.how as string] ?? "switched on"}
                      </span>
                      <span className="text-[12.5px] text-neutral-600">
                        {a.reference as string} · {(a.person as { full_name: string } | null)?.full_name ?? "An admin"}, {day(a.created_at as string)}
                        {a.payment_reference ? ` · ${a.paid_with as string} ${a.payment_reference as string}` : ""} · {a.reason as string}
                      </span>
                      <ul className="flex flex-col gap-0.5 text-[12.5px] text-ink">
                        {rows.map((r) => (
                          <li key={r.business_id}>
                            <Link href={`/admin/businesses/${r.business_id}`} className="font-semibold text-teal-700">
                              {r.business?.name ?? "A business"}
                            </Link>
                            : {r.status === "switched_on"
                              ? "switched on"
                              : r.status === "quoted"
                                ? "quote sent"
                                : r.status === "part_paid" && r.order_id
                                  ? `${ghsText(paidOn(r.order_id))} of ${ghsText(Number(r.order?.amount ?? 0))} paid, ${ghsText(Math.round((Number(r.order?.amount ?? 0) - paidOn(r.order_id)) * 100) / 100)} left`
                                  : `not done: ${refusalText(r.refusal)}`}
                            {r.status === "part_paid" && r.order_id && canChange && (
                              <div className="mt-1.5">
                                <RecordPartPayment orderId={r.order_id} left={Math.round((Number(r.order?.amount ?? 0) - paidOn(r.order_id)) * 100) / 100} />
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        )}

        {canSell && (
          <Panel>
            <div className="flex flex-col gap-2 px-5 py-4">
              <h2 className="font-heading text-base font-bold text-ink-heading">A new package</h2>
              <p className="text-[12.5px] text-neutral-600">
                {twoAdmins ? "Another admin approves it before it can be quoted." : "You are the only admin, so you approve your own drafts. Once a second admin joins, the person who drafts cannot approve."}
              </p>
              <PackageEditor saleable={saleable} newTemplate label="Draft a new package" />
            </div>
          </Panel>
        )}

        {prospects && (
          <Panel>
            <div className="flex flex-col gap-2 px-5 py-4">
              <h2 className="font-heading text-base font-bold text-ink-heading">For businesses not on Ascend yet</h2>
              <p className="text-[12.5px] text-neutral-600">Agree a package with an owner before they sign up. They open the link on their WhatsApp, sign up with that number, and the quote is waiting in their new business.</p>
              {canSell && <ProspectForm versions={quotable} setups={setups} />}
            </div>
            {prospects.length > 0 && (
              <ul className="flex flex-col">
                {prospects.map((x) => {
                  const live = x.status === "open" && new Date(x.expires_at as string).getTime() > Date.now();
                  const state = x.status === "claimed" ? `Claimed ${day(x.claimed_at as string)}` : x.status === "withdrawn" ? `Taken back: ${x.withdraw_reason as string}` : live ? `Open until ${day(x.expires_at as string)}` : `Ran out ${day(x.expires_at as string)}`;
                  const version = all.find((v) => v.id === x.version_id);
                  return (
                    <li key={x.id as string} className="flex flex-col gap-1 border-t border-neutral-100 px-5 py-3">
                      <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13.5px]">
                        <span className="font-semibold text-ink">
                          {x.business_name as string}
                          {x.city ? `, ${x.city as string}` : ""}
                        </span>
                        <span className="num text-ink">{ghsText(Number(x.amount))}</span>
                      </span>
                      <span className="text-[12.5px] text-neutral-600">
                        {x.reference as string} · {x.owner_name as string}, number ending {(x.phone_e164 as string).slice(-2)} · {version ? `${version.name}, version ${version.version}` : "A package"} · {state}
                        {live && version && version.status !== "approved" ? ". This version is no longer quoted, so the owner cannot open it: take it back and prepare a new one." : ""}
                      </span>
                      {x.status === "claimed" && x.business_id ? (
                        <Link href={`/admin/businesses/${x.business_id as string}`} className="tap inline-flex min-h-[44px] items-center self-start text-[13px] font-semibold text-teal-700">
                          Open the business
                        </Link>
                      ) : null}
                      {canChange && live && <WithdrawProspect id={x.id as string} />}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        )}

        {canChange && (
        <Panel>
          <h2 className="px-5 pb-1 pt-4 font-heading text-base font-bold text-ink-heading">
            Paid packages {paid.length > 0 && <span className="text-neutral-500">({paid.length})</span>}
          </h2>
          <p className="px-5 pb-2 text-[12.5px] text-neutral-600">Add to a package the owner has paid for. The addition is paid on their My Package page, and its parts switch on as the package's did.</p>
          {paid.length === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">No package paid yet.</p>
          ) : (
            paid.map(({ q, o }) => {
              const b = q.business as { id: string; name: string } | null;
              const v = all.find((x) => x.id === q.package_version_id) ?? null;
              const rq = q.setup_request_id ? reqById.get(q.setup_request_id as string) : null;
              const accepted = !!o.delivered_at || !q.setup_request_id || !!rq?.delivered_at;
              const adds = changes.filter((c) => c.change_of_order_id === o.id);
              return (
                <div key={o.id as string} className="flex flex-col gap-2 border-t border-neutral-100 px-5 py-3">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    {b ? (
                      <Link href={`/admin/businesses/${b.id}`} className="text-[14px] font-semibold text-ink underline-offset-2 hover:underline">
                        {b.name}
                      </Link>
                    ) : null}
                    <span className="text-[13px] text-ink">{q.description as string}</span>
                    <span className="num font-mono text-[12px] text-neutral-500">{o.reference as string}</span>
                  </span>
                  <span className="text-[12.5px] text-neutral-600">
                    {ghsText(Number(q.amount))} paid{o.recorded_at ? ` ${day(o.recorded_at as string)}` : ""} ·{" "}
                    {o.refunded_at ? "refunded" : accepted ? "setup accepted" : "setup not accepted yet"}
                  </span>
                  {adds.length > 0 && (
                    <ul className="flex flex-col gap-0.5 rounded-[10px] bg-neutral-50 px-3 py-2">
                      <li className="text-[11px] font-bold uppercase tracking-[0.18em] text-neutral-500">Additions</li>
                      {adds.map((c) => (
                        <li key={c.id as string} className="text-[13px] text-ink">
                          {c.description as string}, {ghsText(Number(c.amount))} <span className="text-neutral-600">· {changeState(c)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {partsOf(o.id as string).length > 0 && (
                    <details className="rounded-[10px] bg-neutral-50 px-3 py-2">
                      <summary className="tap min-h-[44px] cursor-pointer py-2 text-[13px] font-semibold text-ink">Parts, and money back on one</summary>
                      <ul className="flex flex-col divide-y divide-neutral-200">
                        {partsOf(o.id as string).map((l) => {
                          const ord = orderById.get(l.order_id as string);
                          const back = Number(l.refunded_amount ?? 0);
                          return (
                            <li key={l.id as string} className="flex flex-col gap-1 py-2">
                              <span className="text-[13px] text-ink">
                                {l.label as string}, {ghsText(Number(l.amount))}{" "}
                                <span className="text-neutral-600">
                                  · {l.ended_at ? "ended" : PART_STATE[l.status as string] ?? (l.status as string)}
                                  {back > 0 ? `, ${ghsText(back)} refunded` : ""}
                                  {l.order_id !== o.id ? ", an addition" : ""}
                                </span>
                              </span>
                              {stepsOf(l.id as string).length > 0 && (
                                <span className="flex flex-col pl-1">
                                  {stepsOf(l.id as string).map((m) => (
                                    <StepTick key={m.id as string} id={m.id as string} name={m.name as string} done={!!m.done_at} open={canChange && l.status === "to_do"} />
                                  ))}
                                </span>
                              )}
                              {canChange && !ord?.refunded_at && (
                                <PartRefund
                                  lineId={l.id as string}
                                  label={l.label as string}
                                  left={Math.round((Number(l.amount) - back) * 100) / 100}
                                  on={l.status === "active" && l.kind !== "work"}
                                  ended={!!l.ended_at || l.status === "done" || l.status === "cancelled"}
                                />
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  )}
                  {(() => {
                    const cs = costsOf(o.id as string);
                    const live = cs.filter((c) => !c.voided_at);
                    const spent = Math.round(live.reduce((n, c) => n + Number(c.amount), 0) * 100) / 100;
                    const kept = keptOf(o);
                    const margin = Math.round((kept - spent) * 100) / 100;
                    const days = live.reduce((n, c) => n + Number(c.days ?? 0), 0);
                    return (
                      <details className="rounded-[10px] border border-neutral-200 px-3 py-2">
                        <summary className="tap min-h-[44px] cursor-pointer py-2 text-[13px] font-semibold text-ink">
                          Delivery cost {ghsText(spent)} · kept {ghsText(kept)} ·{" "}
                          <span className={margin < 0 ? "text-danger-ink" : "text-teal-800"}>
                            margin {ghsText(margin)}
                            {kept > 0 ? ` (${Math.round((margin / kept) * 100)}%)` : ""}
                          </span>
                        </summary>
                        <p className="pb-2 text-[12px] text-neutral-600">
                          Kept is what was paid for the package and its additions, less refunds.{days > 0 ? ` Operator time: ${days} day${days === 1 ? "" : "s"}.` : ""} The owner never sees this.
                        </p>
                        {cs.length > 0 && (
                          <ul className="flex flex-col divide-y divide-neutral-100">
                            {cs.map((c) => (
                              <li key={c.id as string} className="flex flex-col gap-1 py-2">
                                <span className={`flex flex-wrap items-baseline justify-between gap-x-3 text-[13px] ${c.voided_at ? "text-neutral-500 line-through" : "text-ink"}`}>
                                  <span>
                                    {costKindLabel(c.kind as string)}: {c.what as string}
                                  </span>
                                  <span className="num">{ghsText(Number(c.amount))}</span>
                                </span>
                                <span className="text-[12px] text-neutral-600">
                                  {c.who as string}
                                  {c.days ? `, ${Number(c.days)} day${Number(c.days) === 1 ? "" : "s"}` : ""}, {day(c.spent_on as string)}
                                  {c.voided_at ? `. Voided: ${c.void_reason as string}` : ""}
                                </span>
                                {canChange && !c.voided_at && <VoidCost id={c.id as string} />}
                              </li>
                            ))}
                          </ul>
                        )}
                        {canChange && <CostForm orderId={o.id as string} today={today} />}
                      </details>
                    );
                  })()}
                  {blockersOf(o.id as string).length > 0 && (
                    <ul className="flex flex-col gap-1 rounded-[10px] bg-gold-light px-3 py-2">
                      <li className="text-[11px] font-bold uppercase tracking-[0.18em] text-gold-ink">Waiting on the owner</li>
                      {blockersOf(o.id as string).map((b) => (
                        <li key={b.id as string} className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink">
                          <span>
                            {b.says as string} <span className="text-neutral-600">· since {day(b.started_at as string)}</span>
                          </span>
                          {canChange && <ClearBlocker id={b.id as string} />}
                        </li>
                      ))}
                    </ul>
                  )}
                  {canChange && !o.refunded_at && partsOf(o.id as string).some((l) => l.kind === "work" && l.status === "to_do") && (
                    <BlockerForm
                      orderId={o.id as string}
                      work={partsOf(o.id as string).filter((l) => l.kind === "work" && l.status === "to_do").map((l) => ({ id: l.id as string, label: l.label as string }))}
                    />
                  )}
                  {canChange && !o.refunded_at && v && (
                    <ChangeQuoter orderId={o.id as string} saleable={saleable} goLive={!accepted} ratio={v.floorAmount / v.listAmount} />
                  )}
                </div>
              );
            })
          )}
        </Panel>
        )}

        {tpl.length === 0 ? (
          <EmptyState title="No packages yet." detail="Draft one above. It is quoted on the setup desk once approved." />
        ) : (
          tpl.map((t) => {
            const vs = all.filter((v) => v.templateKey === t.key);
            const approved = vs.find((v) => v.status === "approved") ?? null;
            const draft = vs.find((v) => v.status === "draft") ?? null;
            const latest = draft ?? approved ?? vs[0] ?? null;
            return (
              <Panel key={t.key}>
                <div className="flex flex-col gap-1 px-5 pb-2 pt-4">
                  <h2 className="flex flex-wrap items-baseline gap-x-2 font-heading text-base font-bold text-ink-heading">
                    {t.name}
                    <span className="font-mono text-[12px] font-normal text-neutral-500">{t.key}</span>
                  </h2>
                  {t.description && <p className="text-[12.5px] text-neutral-600">{t.description}</p>}
                  <p className="text-[12.5px] font-semibold text-ink">
                    {approved ? `Version ${approved.version} can be quoted` : "Nothing approved yet, so it cannot be quoted"}
                    {draft ? ` · version ${draft.version} is a draft` : ""}
                  </p>
                </div>
                {vs.map((v) => {
                  const s = perfOf(v.id);
                  return (
                    <div key={v.id} className="flex flex-col gap-2 border-t border-neutral-100 px-5 py-3">
                      <span className="flex flex-wrap items-baseline gap-x-2">
                        <span className="text-[14px] font-semibold text-ink">Version {v.version}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            v.status === "approved" ? "bg-teal-light text-teal-800" : v.status === "draft" ? "bg-gold-light text-gold-ink" : "bg-neutral-100 text-neutral-600"
                          }`}
                        >
                          {v.status === "approved" ? "Approved" : v.status === "draft" ? "Draft" : "Retired"}
                        </span>
                        <span className="num text-[13px] text-ink">
                          List {ghsText(v.listAmount)} · lowest {ghsText(v.floorAmount)}
                        </span>
                      </span>
                      <ul className="flex flex-col gap-1">
                        {v.parts.map((p, k) => (
                          <li key={k} className="flex items-baseline justify-between gap-3 text-[13px]">
                            <span className="min-w-0">
                              <span className="text-ink">{p.label}</span>
                              <span className="block text-[12px] text-neutral-600">{p.detail ?? partSummary(p)}</span>
                            </span>
                            <span className="num shrink-0 text-neutral-600">{ghsText(p.listAmount)}</span>
                          </li>
                        ))}
                      </ul>
                      <span className="text-[12px] text-neutral-600">
                        {v.parts.some((p) => p.starts === "go_live") ? `Parts that wait for the setup start within ${v.startWithinDays} days of payment. ` : ""}
                        {v.approvedAt ? `Approved ${day(v.approvedAt)}. ` : ""}
                        {s.businessesQuoted === 0 ? "Not quoted yet." : ""}
                      </span>
                      {s.businessesQuoted > 0 && (
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-[10px] bg-neutral-50 px-3 py-2 text-[12.5px] sm:grid-cols-4">
                          <div>
                            <dt className="text-neutral-600">Quoted</dt>
                            <dd className="num font-semibold text-ink">
                              {s.businessesQuoted} business{s.businessesQuoted === 1 ? "" : "es"}
                              {s.openNow ? `, ${s.openNow} open` : ""}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-neutral-600">Paid</dt>
                            <dd className="num font-semibold text-ink">
                              {s.paid} ({pct(s.conversion)})
                            </dd>
                          </div>
                          <div>
                            <dt className="text-neutral-600">Below list</dt>
                            <dd className="num font-semibold text-ink">{s.averageDiscount === null ? "None paid yet" : `${pct(s.averageDiscount)} on average`}</dd>
                          </div>
                          <div>
                            <dt className="text-neutral-600">Payment to acceptance</dt>
                            <dd className="num font-semibold text-ink">
                              {s.averageDeliveryDays === null ? "None accepted yet" : `${Math.round(s.averageDeliveryDays * 10) / 10} days, ${s.delivered} accepted`}
                            </dd>
                          </div>
                          {canChange && s.paid > 0 && (
                            <>
                              <div>
                                <dt className="text-neutral-600">Kept</dt>
                                <dd className="num font-semibold text-ink">{ghsText(s.kept)}</dd>
                              </div>
                              <div>
                                <dt className="text-neutral-600">Delivery cost</dt>
                                <dd className="num font-semibold text-ink">{ghsText(s.cost)}</dd>
                              </div>
                              <div className="col-span-2">
                                <dt className="text-neutral-600">Margin</dt>
                                <dd className={`num font-semibold ${s.margin < 0 ? "text-danger-ink" : "text-ink"}`}>
                                  {ghsText(s.margin)}
                                  {s.kept > 0 ? ` (${pct(s.margin / s.kept)})` : ""}
                                  {s.withCosts < s.paid && (
                                    <span className="block font-normal text-gold-ink">
                                      Costs recorded on {s.withCosts} of {s.paid} paid package{s.paid === 1 ? "" : "s"}, so this margin is higher than real.
                                    </span>
                                  )}
                                </dd>
                              </div>
                            </>
                          )}
                        </dl>
                      )}
                      {v.terms.length > 0 && <span className="text-[12px] text-neutral-600">Terms: {v.terms.join(" · ")}</span>}
                      {canSell && v.status === "draft" && (
                        <div className="flex flex-col gap-2">
                          {!canChange ? (
                            <span className="text-[12.5px] text-neutral-600">An admin approves this draft before it can be quoted.</span>
                          ) : twoAdmins && v.draftedBy === admin.personId ? (
                            <span className="text-[12.5px] text-neutral-600">You drafted this, so another admin approves it.</span>
                          ) : (
                            <VersionAction
                              versionId={v.id}
                              action="approve"
                              label="Approve this version"
                              warn={approved ? `Version ${approved.version} stops being quoted. Quotes already sent on it are kept.` : "Once approved, it never changes."}
                            />
                          )}
                          <PackageEditor saleable={saleable} start={startFrom(v, true)} label="Change this draft" />
                        </div>
                      )}
                      {canSell && v.status === "approved" && (
                        <div className="flex flex-col gap-2">
                          {!draft && <PackageEditor saleable={saleable} start={startFrom(v, false)} label="Make a new draft from it" />}
                          {canChange && <VersionAction versionId={v.id} action="retire" label="Stop quoting it" warn="Nothing already sold changes. It can no longer be quoted until a new version is approved." />}
                        </div>
                      )}
                    </div>
                  );
                })}
                {canChange && margins && (() => {
                  const base = approved ?? latest;
                  if (!base) return null;
                  const workList = base.parts.filter((p) => p.kind === "work").reduce((n, p) => n + p.listAmount, 0);
                  const sg = suggestPrices(playbookOf(vs.map((x) => x.id)), { workList, otherList: base.listAmount - workList, floor: base.floorAmount }, margins.target, margins.floor);
                  if (!sg) {
                    return margins.target !== null && margins.floor !== null ? (
                      <p className="border-t border-neutral-100 px-5 py-3 text-[12.5px] text-neutral-600">Pricing Playbook: no delivered package of this kind has costs recorded yet, so there is nothing to suggest from.</p>
                    ) : null;
                  }
                  // A draft at the suggested prices: the work parts scaled to reach the list, the floor as suggested.
                  const works = base.parts.map((p, k) => ({ p, k })).filter((x) => x.p.kind === "work");
                  const start = startFrom(base, false);
                  if (sg.workAt !== null && workList > 0) {
                    let given = 0;
                    works.forEach((w, i) => {
                      const amt = i === works.length - 1 ? sg.workAt! - given : Math.round((w.p.listAmount * sg.workAt!) / workList);
                      given += amt;
                      start.parts[w.k] = { ...start.parts[w.k], listAmount: amt };
                    });
                  }
                  start.floorAmount = Math.min(sg.floor, (sg.workAt ?? workList) + (base.listAmount - workList));
                  return (
                    <div className="flex flex-col gap-2 border-t border-neutral-100 bg-gold-light px-5 py-3">
                      <h3 className="text-[12px] font-bold uppercase tracking-eyebrow text-gold-ink">Pricing Playbook</h3>
                      <p className="text-[13px] text-ink">
                        From {sg.sample} delivered package{sg.sample === 1 ? "" : "s"}, delivery cost {ghsText(sg.averageCost)} on average (highest {ghsText(sg.highestCost)}).
                        {sg.withoutCosts > 0 ? ` ${sg.withoutCosts} delivered without costs recorded ${sg.withoutCosts === 1 ? "is" : "are"} left out.` : ""}
                        {sg.underWay > 0 ? ` ${sg.underWay} still being delivered ${sg.underWay === 1 ? "is" : "are"} left out until accepted.` : ""}
                      </p>
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-[10px] bg-white px-3 py-2 text-[12.5px] sm:grid-cols-4">
                        <div><dt className="text-neutral-600">Suggested list</dt><dd className="num font-semibold text-ink">{ghsText(sg.list)}</dd></div>
                        <div><dt className="text-neutral-600">List now</dt><dd className="num font-semibold text-ink">{ghsText(sg.currentList)}</dd></div>
                        <div><dt className="text-neutral-600">Suggested floor</dt><dd className="num font-semibold text-ink">{ghsText(sg.floor)}</dd></div>
                        <div><dt className="text-neutral-600">Floor now</dt><dd className={`num font-semibold ${sg.currentFloorMargin < 0 ? "text-danger-ink" : "text-ink"}`}>{ghsText(sg.currentFloor)}, {pct(sg.currentFloorMargin)} margin</dd></div>
                      </dl>
                      {sg.workAt !== null && <p className="text-[12.5px] text-ink">To reach the suggested list with the passes and packs as they are, the work is listed at {ghsText(sg.workAt)} instead of {ghsText(workList)}.</p>}
                      {sg.list < base.listAmount - workList && <p className="text-[12.5px] text-ink">The passes and packs alone are listed above the suggestion, so the cost is already covered at any price above the floor.</p>}
                      {sg.thin && <p className="text-[12.5px] font-semibold text-gold-ink">Fewer than three packages to go on. Treat this as a rough guide.</p>}
                      {!draft && <PackageEditor saleable={saleable} start={start} label="Make a draft at these prices" />}
                      <p className="text-[12px] text-neutral-600">A suggestion only. The draft is yours to change, and is approved like any other.</p>
                    </div>
                  );
                })()}
                {canSell && !latest && <div className="px-5 pb-4"><PackageEditor saleable={saleable} start={{ templateKey: t.key, name: t.name, parts: [], floorAmount: 0, startWithinDays: 60, terms: [] }} label="Draft a version" /></div>}
                {canSell && latest?.status === "retired" && (
                  <div className="border-t border-neutral-100 px-5 py-3">
                    <PackageEditor saleable={saleable} start={startFrom(latest, false)} label="Make a new draft from the last version" />
                  </div>
                )}
              </Panel>
            );
          })
        )}
        <p className="px-1 text-[12.5px] text-neutral-600">
          Quote an approved package on the <Link href="/admin/setup" className="font-semibold text-teal-700 underline underline-offset-2">setup desk</Link>, against the business&apos;s request.
        </p>
      </div>
    </PageShell>
  );
}
