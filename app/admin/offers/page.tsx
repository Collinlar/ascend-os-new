import Link from "next/link";
import { notFound } from "next/navigation";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { EmptyState, PageHeader, PageShell, Panel } from "@/components/shell/Page";
import { MarkDelivered, RuleSwitch } from "@/components/admin/OfferDesk";
import { ghs } from "@/lib/billing/load";

export const dynamic = "force-dynamic";

// Offers and delivery (round 5, K7), the Control Center's commercial view:
// each offer rule's funnel over 30 days (shown, dismissed, chosen, quoted,
// paid), with pause and resume; purchases paid but not yet running or
// delivered, oldest first; workflows and usage at a glance. Counts are of
// distinct businesses a day for showings, and of events otherwise. Product
// analytics, not financial truth: money is on Payments and Revenue.

const DAY = 864e5;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short" });
const STATUS_TONE: Record<string, string> = {
  live: "bg-success-tint text-success-ink",
  paused: "bg-gold-light text-gold-ink",
  waiting: "bg-neutral-100 text-neutral-700",
  retired: "bg-neutral-100 text-neutral-700",
};

export default async function AdminOffers() {
  const admin = await currentAdmin();
  if (!admin) notFound();
  const db = supabaseServer();
  const since = new Date(Date.now() - 30 * DAY).toISOString();
  const [rules, events, quotes, queue, workflows, runs, usage, passes, experiment, allQuotes] = await Promise.all([
    db.from("offer_rule").select("id, offer_key, title, release, status, surfaces, note").order("id"),
    // arm (0183): before it runs the column is missing, so read without it.
    db.from("offer_event").select("rule_id, event, business_id, arm").gte("at", since).limit(50000)
      .then((x) => (x.error ? db.from("offer_event").select("rule_id, event, business_id").gte("at", since).limit(50000) : x)),
    db.from("ascend_quote").select("offer_rule_id, status, amount, order:order_id(status)").not("offer_rule_id", "is", null).gte("created_at", since).limit(20000),
    db
      .from("ascend_order")
      .select("id, reference, description, amount, recorded_at, delivery_status, business:business_id(name), quote:quote_id(setup_request_id)")
      .eq("status", "paid")
      .in("delivery_status", ["awaiting_approval", "preparing"])
      .order("recorded_at")
      .limit(200)
      .then((r) =>
        r.error
          ? db.from("ascend_order").select("id, reference, description, amount, recorded_at, delivery_status, business:business_id(name)").eq("status", "paid").in("delivery_status", ["awaiting_approval", "preparing"]).order("recorded_at").limit(200)
          : r,
      ),
    db.from("workflow").select("template_key, status").limit(20000),
    db.from("workflow_run").select("outcome, held").gte("ran_at", new Date(Date.now() - 7 * DAY).toISOString()).limit(20000),
    db.from("usage_entry").select("units, reason, pack:pack_id(capability)").gte("at", since).limit(50000),
    db.from("entitlement").select("product_set_key, expires_at").in("product_set_key", ["stock_watch", "business_pulse"]).in("status", ["active", "grace"]).limit(20000),
    db.from("commercial_experiment").select("key, status, holdout_percent, started_at").eq("key", "offers_v1").maybeSingle(),
    db.from("ascend_quote").select("business_id, entry, arm, created_at, order:order_id(status, recorded_at)").gte("created_at", since).limit(20000),
  ]);
  if (rules.error) {
    return (
      <PageShell>
        <PageHeader title="Offers and delivery" intro="Each offer's funnel, and purchases waiting to run or be delivered." />
        <EmptyState title="This needs this week's update (0155)." detail="The offer rules start once it has run." />
      </PageShell>
    );
  }

  // Qualified views (PRD section 13): distinct businesses an offer reached,
  // not every showing. A holdout business's eligible offer is "withheld".
  const funnel = new Map<string, { shown: number; withheld: number; dismissed: number; selected: number; quoted: number; paid: number; paidAmount: number; reached: Set<string>; held: Set<string> }>();
  const f = (id: string) => {
    if (!funnel.has(id)) funnel.set(id, { shown: 0, withheld: 0, dismissed: 0, selected: 0, quoted: 0, paid: 0, paidAmount: 0, reached: new Set(), held: new Set() });
    return funnel.get(id)!;
  };
  const exposed = { offers: new Set<string>(), holdout: new Set<string>() };
  for (const e of (events.data ?? []) as Array<{ rule_id: string; event: string; business_id: string; arm?: string | null }>) {
    const x = f(e.rule_id);
    if (e.event === "shown") { x.reached.add(e.business_id); exposed.offers.add(e.business_id); }
    else if (e.event === "withheld") { x.held.add(e.business_id); exposed.holdout.add(e.business_id); }
    else if (e.event === "dismissed") x.dismissed += 1;
    else if (e.event === "selected") x.selected += 1;
  }
  for (const x of Array.from(funnel.values())) { x.shown = x.reached.size; x.withheld = x.held.size; }

  // Where purchases start, and how long from quote to payment (0183).
  type Q = { business_id: string; entry: string | null; arm: string | null; created_at: string; order: { status: string; recorded_at: string | null } | null };
  const qs = allQuotes.error ? [] : ((allQuotes.data ?? []) as unknown as Q[]);
  const byEntry = new Map<string, { quoted: number; paid: number; hours: number[] }>();
  const paidBy = new Set<string>();
  for (const x of qs) {
    const k = x.entry ?? "before tracking";
    if (!byEntry.has(k)) byEntry.set(k, { quoted: 0, paid: 0, hours: [] });
    const e = byEntry.get(k)!;
    e.quoted += 1;
    if (x.order?.status === "paid") {
      e.paid += 1;
      paidBy.add(x.business_id);
      if (x.order.recorded_at) e.hours.push((new Date(x.order.recorded_at).getTime() - new Date(x.created_at).getTime()) / 36e5);
    }
  }
  const median = (v: number[]) => { if (v.length === 0) return null; const s = [...v].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const hoursLabel = (h: number | null) => (h === null ? "" : h < 1 ? "under an hour" : h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`);
  const exp = experiment.error ? null : (experiment.data as { status: string; holdout_percent: number; started_at: string | null } | null);
  const armRow = (k: "offers" | "holdout") => {
    const n = exposed[k].size;
    const p = Array.from(exposed[k]).filter((b) => paidBy.has(b)).length;
    return { n, p, rate: n ? `${Math.round((p / n) * 1000) / 10}%` : "" };
  };
  for (const q of (quotes.data ?? []) as unknown as Array<{ offer_rule_id: string; amount: number; order: { status: string } | null }>) {
    const x = f(q.offer_rule_id);
    x.quoted += 1;
    if (q.order?.status === "paid") {
      x.paid += 1;
      x.paidAmount += Number(q.amount);
    }
  }
  const nowIso = new Date().toISOString();
  const wf = (workflows.data ?? []) as Array<{ template_key: string; status: string }>;
  const wfCount = (k: string, s: string) => wf.filter((w) => w.template_key === k && w.status === s).length;
  const r7 = (runs.data ?? []) as Array<{ outcome: string; held: number }>;
  const used = new Map<string, number>();
  for (const u of (usage.data ?? []) as unknown as Array<{ units: number; pack: { capability: string } | null }>) {
    const k = u.pack?.capability ?? "unknown";
    used.set(k, (used.get(k) ?? 0) - Number(u.units));
  }
  const live = ((passes.data ?? []) as Array<{ product_set_key: string; expires_at: string | null }>).filter((p) => !p.expires_at || p.expires_at > nowIso);
  const q = (queue.data ?? []) as Array<Record<string, unknown>>;
  const canChange = admin.role === "admin";

  return (
    <PageShell>
      <PageHeader
        title="Offers and delivery"
        intro="Each offer's last 30 days, from showing to payment, and purchases that are paid but not yet running or delivered. Pausing an offer stops new showings at once; what was bought is kept."
      />
      <div className="flex flex-col gap-4">
        <Panel>
          <h2 className="px-5 pb-2 pt-4 font-sans text-base font-semibold text-ink-heading">
            Paid, not yet running or delivered {q.length > 0 && <span className="text-neutral-500">({q.length})</span>}
          </h2>
          {q.length === 0 ? (
            <p className="border-t border-neutral-100 px-5 py-4 text-sm text-neutral-600">Nothing waiting. Everything paid is running or delivered.</p>
          ) : (
            q.map((o) => {
              const age = Math.floor((Date.now() - new Date(o.recorded_at as string).getTime()) / DAY);
              return (
                <div key={o.id as string} className="flex flex-col gap-2 border-t border-neutral-100 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <span className="flex flex-col">
                    <span className="text-[14px] font-semibold text-ink">{(o.business as { name: string } | null)?.name ?? "A business"}: {o.description as string}</span>
                    <span className="text-[12.5px] text-neutral-600">
                      {o.reference as string} · {ghs(Number(o.amount))} · paid {day(o.recorded_at as string)}, {age} day{age === 1 ? "" : "s"} ago ·{" "}
                      {o.delivery_status === "awaiting_approval" ? "waiting for the owner's approval" : "Ascend is preparing it"}
                    </span>
                  </span>
                  {/* A setup job is delivered when the owner accepts it (round 6, S3), on the setup desk. */}
                  {o.delivery_status === "preparing" &&
                    ((o.quote as { setup_request_id: string | null } | null)?.setup_request_id ? (
                      <Link href="/admin/setup" className="tap inline-flex min-h-[44px] items-center text-[13px] font-bold text-teal-700">
                        On the setup desk
                      </Link>
                    ) : (
                      <MarkDelivered orderId={o.id as string} />
                    ))}
                </div>
              );
            })
          )}
        </Panel>

        <Panel>
          <h2 className="px-5 pb-1 pt-4 font-sans text-base font-semibold text-ink-heading">Offer rules, last 30 days</h2>
          <p className="px-5 pb-2 text-[12.5px] text-neutral-600">
            Shown is the number of different businesses an offer reached (a qualified view). Withheld is the same for the holdout, who were eligible but not shown it. Chosen is a tap through to a quote or a campaign. Paid is a quote from the offer that was paid.
            {!canChange && " Only a platform admin can pause or resume an offer."}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-[13px]">
              <thead>
                <tr className="border-t border-neutral-100 text-left text-[11.5px] text-neutral-500">
                  <th scope="col" className="px-5 py-2.5 font-semibold">Offer</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Status</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Shown</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Withheld</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Dismissed</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Chosen</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Quoted</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Paid</th>
                  <th scope="col" className="px-5 py-2.5 font-semibold"><span className="sr-only">Pause or resume</span></th>
                </tr>
              </thead>
              <tbody>
                {((rules.data ?? []) as Array<{ id: string; offer_key: string; title: string; release: string; status: string; note: string | null }>).map((r) => {
                  const x = funnel.get(r.id);
                  return (
                    <tr key={r.id} className="border-t border-neutral-100 align-top">
                      <td className="px-5 py-2.5">
                        <span className="font-semibold text-ink">{r.id} {r.title}</span>
                        <span className="block text-[12px] text-neutral-500">{r.offer_key} · {r.release === "L" ? "launch" : r.release === "P" ? "pilot" : "future"}{r.note ? ` · ${r.note}` : ""}</span>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`inline-flex h-[22px] items-center rounded-full px-2.5 text-[11.5px] font-bold ${STATUS_TONE[r.status] ?? STATUS_TONE.waiting}`}>{r.status}</span>
                      </td>
                      <td className="num px-3 py-2.5 text-right text-ink">{x?.shown ?? 0}</td>
                      <td className="num px-3 py-2.5 text-right text-ink">{x?.withheld ?? 0}</td>
                      <td className="num px-3 py-2.5 text-right text-ink">{x?.dismissed ?? 0}</td>
                      <td className="num px-3 py-2.5 text-right text-ink">{x?.selected ?? 0}</td>
                      <td className="num px-3 py-2.5 text-right text-ink">{x?.quoted ?? 0}</td>
                      <td className="num px-3 py-2.5 text-right text-ink">{x?.paid ?? 0}{x && x.paid > 0 ? ` · ${ghs(x.paidAmount)}` : ""}</td>
                      <td className="px-5 py-2.5"><RuleSwitch ruleId={r.id} status={r.status} canChange={canChange} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Panel>
            <div className="px-5 py-4">
              <h2 className="font-sans text-base font-semibold text-ink-heading">Offers experiment (offers_v1)</h2>
              {!exp ? (
                <p className="mt-2 text-[13px] text-neutral-600">Starts recording after this week&apos;s update (0183).</p>
              ) : (
                <>
                  <p className="mt-1 text-[12.5px] text-neutral-600">
                    {exp.status === "running"
                      ? `Running since ${exp.started_at ? day(exp.started_at) : "recently"}. ${exp.holdout_percent}% of businesses, chosen by Business ID, see no offers.`
                      : exp.status === "stopped" ? "Stopped. Every business sees offers." : `Off. Every business sees offers. When it runs, ${exp.holdout_percent}% are held out by Business ID.`}
                  </p>
                  <table className="mt-3 w-full border-collapse text-[13px]">
                    <thead>
                      <tr className="text-left text-[11.5px] text-neutral-500">
                        <th scope="col" className="py-1.5 font-semibold">Arm</th>
                        <th scope="col" className="py-1.5 text-right font-semibold">Eligible businesses</th>
                        <th scope="col" className="py-1.5 text-right font-semibold">Bought anything</th>
                        <th scope="col" className="py-1.5 text-right font-semibold">Rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(["offers", "holdout"] as const).map((k) => {
                        const a = armRow(k);
                        return (
                          <tr key={k} className="border-t border-neutral-100">
                            <td className="py-1.5 text-ink">{k === "offers" ? "Sees offers" : "Holdout"}</td>
                            <td className="num py-1.5 text-right text-ink">{a.n}</td>
                            <td className="num py-1.5 text-right text-ink">{a.p}</td>
                            <td className="num py-1.5 text-right text-ink">{a.rate}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <p className="mt-2 text-[12px] text-neutral-500">Last 30 days. An early difference is not proof of retention; read it against the guardrails in docs/checks/commercial-rollout.md.</p>
                </>
              )}
            </div>
          </Panel>
          <Panel>
            <div className="px-5 py-4">
              <h2 className="font-sans text-base font-semibold text-ink-heading">Where purchases start, 30 days</h2>
              {byEntry.size === 0 ? (
                <p className="mt-2 text-[13px] text-neutral-600">No quotes yet.</p>
              ) : (
                <table className="mt-2 w-full border-collapse text-[13px]">
                  <thead>
                    <tr className="text-left text-[11.5px] text-neutral-500">
                      <th scope="col" className="py-1.5 font-semibold">Started from</th>
                      <th scope="col" className="py-1.5 text-right font-semibold">Quoted</th>
                      <th scope="col" className="py-1.5 text-right font-semibold">Paid</th>
                      <th scope="col" className="py-1.5 text-right font-semibold">Not paid</th>
                      <th scope="col" className="py-1.5 text-right font-semibold">Median to pay</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from(byEntry.entries()).sort((a, b) => b[1].quoted - a[1].quoted).map(([k, e]) => (
                      <tr key={k} className="border-t border-neutral-100">
                        <td className="py-1.5 text-ink">{k.replace("_", " ")}</td>
                        <td className="num py-1.5 text-right text-ink">{e.quoted}</td>
                        <td className="num py-1.5 text-right text-ink">{e.paid}</td>
                        <td className="num py-1.5 text-right text-ink">{e.quoted - e.paid}</td>
                        <td className="py-1.5 text-right text-ink">{hoursLabel(median(e.hours))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </Panel>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Panel>
            <div className="px-5 py-4">
              <h2 className="font-sans text-base font-semibold text-ink-heading">Workflows</h2>
              <ul className="mt-2 flex flex-col gap-1 text-[13px] text-ink">
                <li>Invoice reminders: {wfCount("invoice.reminders", "active")} running, {wfCount("invoice.reminders", "paused") + wfCount("invoice.reminders", "stopped")} paused or stopped</li>
                <li>Booking reminders: {wfCount("booking.reminders", "active")} running, {wfCount("booking.reminders", "draft")} awaiting approval</li>
                <li>Recurring drafts: {wfCount("invoice.recurring_draft", "active")} running</li>
                <li>Runs this week: {r7.length}, {r7.filter((x) => x.outcome === "failed").length} failed, {r7.reduce((n, x) => n + Number(x.held), 0)} held</li>
              </ul>
            </div>
          </Panel>
          <Panel>
            <div className="px-5 py-4">
              <h2 className="font-sans text-base font-semibold text-ink-heading">Units used, 30 days</h2>
              <ul className="mt-2 flex flex-col gap-1 text-[13px] text-ink">
                <li>Smart Setup products: {used.get("smart_setup") ?? 0}</li>
                <li>WhatsApp messages: {used.get("whatsapp_sends") ?? 0}</li>
                <li>SMS messages: {used.get("sms_sends") ?? 0}</li>
              </ul>
              <p className="mt-2 text-[12px] text-neutral-500">Net of units given back for failed sends.</p>
            </div>
          </Panel>
          <Panel>
            <div className="px-5 py-4">
              <h2 className="font-sans text-base font-semibold text-ink-heading">Summaries running</h2>
              <ul className="mt-2 flex flex-col gap-1 text-[13px] text-ink">
                <li>Stock Watch: {live.filter((p) => p.product_set_key === "stock_watch").length}</li>
                <li>Business Pulse: {live.filter((p) => p.product_set_key === "business_pulse").length}</li>
              </ul>
            </div>
          </Panel>
        </div>
      </div>
    </PageShell>
  );
}
