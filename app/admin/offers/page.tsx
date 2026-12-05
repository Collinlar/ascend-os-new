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
  const [rules, events, quotes, queue, workflows, runs, usage, passes] = await Promise.all([
    db.from("offer_rule").select("id, offer_key, title, release, status, surfaces, note").order("id"),
    db.from("offer_event").select("rule_id, event").gte("at", since).limit(50000),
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
  ]);
  if (rules.error) {
    return (
      <PageShell>
        <PageHeader title="Offers and delivery" intro="Each offer's funnel, and purchases waiting to run or be delivered." />
        <EmptyState title="This needs this week's update (0155)." detail="The offer rules start once it has run." />
      </PageShell>
    );
  }

  const funnel = new Map<string, { shown: number; dismissed: number; selected: number; quoted: number; paid: number; paidAmount: number }>();
  const f = (id: string) => {
    if (!funnel.has(id)) funnel.set(id, { shown: 0, dismissed: 0, selected: 0, quoted: 0, paid: 0, paidAmount: 0 });
    return funnel.get(id)!;
  };
  for (const e of (events.data ?? []) as Array<{ rule_id: string; event: string }>) {
    const x = f(e.rule_id);
    if (e.event === "shown") x.shown += 1;
    else if (e.event === "dismissed") x.dismissed += 1;
    else if (e.event === "selected") x.selected += 1;
  }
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
          <h2 className="px-5 pb-2 pt-4 font-heading text-base font-bold text-ink-heading">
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
          <h2 className="px-5 pb-1 pt-4 font-heading text-base font-bold text-ink-heading">Offer rules, last 30 days</h2>
          <p className="px-5 pb-2 text-[12.5px] text-neutral-600">
            Shown counts a business once a day. Chosen is a tap through to a quote or a campaign. Paid is a quote from the offer that was paid.
            {!canChange && " Only a platform admin can pause or resume an offer."}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-[13px]">
              <thead>
                <tr className="border-t border-neutral-100 text-left text-[11.5px] text-neutral-500">
                  <th scope="col" className="px-5 py-2.5 font-semibold">Offer</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Status</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Shown</th>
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

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Panel>
            <div className="px-5 py-4">
              <h2 className="font-heading text-base font-bold text-ink-heading">Workflows</h2>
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
              <h2 className="font-heading text-base font-bold text-ink-heading">Units used, 30 days</h2>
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
              <h2 className="font-heading text-base font-bold text-ink-heading">Summaries running</h2>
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
