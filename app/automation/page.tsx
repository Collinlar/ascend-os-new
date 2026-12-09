import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Card, day } from "@/components/billing/Parts";
import { EntitlementChip } from "@/components/commercial/Kit";
import { WorkflowControls } from "@/components/workflows/WorkflowControls";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { loadWorkflows, type WorkflowView } from "@/lib/workflows/load";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// Automation (Commercial Simplification, E6; workflows since round 5, K5).
// Its own workspace, reached from Explore, invoices and bookings, rather than
// a tab under Billing. From the Automation Engine's rule: every
// workflow shows what it does, when it next runs, who receives it, what it
// can cost, who approved it, and how to stop it. Invoice reminders are free
// and run as they always have; booking reminders are free once approved;
// recurring invoice drafts come with Ascend Automation (0182), and with
// Documents Plus while it still includes them.

const ACCRA = "Africa/Accra";
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: ACCRA, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function Status({ v }: { v: WorkflowView }) {
  if (v.status === "active" && v.awaitingApproval && v.approvedConfig) return <EntitlementChip state="awaiting_approval" label="New settings to approve" />;
  if (v.status === "active") return <EntitlementChip state="active" label="Running" />;
  if (v.status === "draft") return <EntitlementChip state="awaiting_approval" />;
  if (v.status === "paused") return <EntitlementChip state="ended" label="Paused" />;
  if (v.status === "stopped") return <EntitlementChip state="ended" label="Stopped" />;
  return <EntitlementChip state="ended" label="Not set up" />;
}

function Facts({ rows }: { rows: Array<[string, string]> }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k} className="flex flex-col">
          <dt className="text-[12px] font-semibold text-neutral-500">{k}</dt>
          <dd className="text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Runs({ v }: { v: WorkflowView }) {
  if (v.runs.length === 0) return <p className="text-[12.5px] text-neutral-500">No runs yet.</p>;
  return (
    <ul className="flex flex-col gap-1.5">
      {v.runs.map((r, i) => (
        <li key={i} className="flex flex-col text-[12.5px] sm:flex-row sm:gap-2">
          <span className="whitespace-nowrap text-neutral-500">{when(r.at)}</span>
          <span className="text-ink">
            {r.outcome === "failed" ? "Did not run. " : ""}
            {r.done > 0 ? `${r.done} done. ` : ""}
            {r.held > 0 ? `${r.held} held. ` : ""}
            {r.note ?? ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default async function AutomationPage() {
  await checkPageAccess("/automation");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.automation}>
        <EmptyState title="Sign in to see this." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const d = await loadWorkflows(workspace.businessId);
  // Customer Return's win-back (R7b, 0176): run from its own page.
  const wb = ((await supabaseServer().from("workflow").select("id, status, ends_at").eq("business_id", workspace.businessId).eq("template_key", "customer.win_back").order("created_at", { ascending: false }).limit(1)).data ?? [])[0] as
    | { id: string; status: string; ends_at: string | null }
    | undefined;
  const inv = d.invoiceReminders;
  const ic = (inv.approvedConfig ?? inv.config) as { every_days: number; max_reminders: number; before_due_days: number; quiet_after_hour: number | null };
  const icRun = d.plus ? ic : { every_days: 7, max_reminders: 6, before_due_days: 0, quiet_after_hour: null };
  const bk = d.bookingReminders;
  const bc = (bk.approvedConfig ?? bk.config) as { hours_before: number };
  const messageCost = "Each WhatsApp message GHS 0.05, from a message pack or your Balance. Email is free.";
  // Slots (0184): only Ascend Automation limits how many run at once;
  // Documents Plus kept its drafts without a limit.
  const slotsUsed = d.recurring.filter((r) => r.status === "active").length;
  const limited = d.drafts && !d.plus && d.automation !== null;
  const full = limited && slotsUsed >= (d.automation?.slots ?? 3);
  const held = "Until WhatsApp approves the message, WhatsApp reminders outside a customer conversation are held and not charged. Email still goes.";

  return (
    <ModulePage identity={MODULES.automation}>
      <div className="flex flex-col gap-4">
        <p className="max-w-[640px] text-[13.5px] leading-relaxed text-neutral-600">
          Jobs Ascend repeats for you. Each one runs only the settings you approved. You can pause or stop it at any time, and every run is listed. Invoice and booking reminders are free.
        </p>
        {!d.ready && <p className="rounded-[14px] bg-neutral-50 px-4 py-3 text-[13px] text-neutral-700">Workflows switch on after this week&apos;s update. Invoice reminders keep running as they do today.</p>}

        <Card className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-heading text-[17px] font-bold text-ink-heading">Invoice reminders</h3>
              <p className="text-[13px] text-neutral-600">Reminds customers about unpaid invoices, by WhatsApp and email. Stops when the invoice is paid.</p>
            </div>
            <span className="flex flex-col items-end gap-1"><Status v={inv} /><EntitlementChip state="free" /></span>
          </div>
          <Facts
            rows={[
              ["What it does", `After the due date, a reminder every ${icRun.every_days} days, up to ${icRun.max_reminders}${icRun.before_due_days ? `, and a nudge ${icRun.before_due_days} day${icRun.before_due_days === 1 ? "" : "s"} before` : ""}.`],
              ["When", icRun.quiet_after_hour ? `Checked every few minutes, never after ${icRun.quiet_after_hour - 12}pm.` : "Checked every few minutes, any time of day."],
              ["Who receives it", "Customers with an unpaid invoice who have a phone number or email."],
              ["Most it can cost", messageCost],
              ["Approved by", inv.approvedBy ?? "Ascend's standard timing, as it has always run"],
              ["Stops when", "The invoice is paid or credited, or you pause or stop it here."],
            ]}
          />
          {!d.plus && <p className="text-[12.5px] text-neutral-600">Choosing the timing comes with <Link href="/billing/get/documents_plus_12m" className="font-semibold text-teal-700 underline-offset-2 hover:underline">Documents Plus</Link>. The free weekly timing stays on without it.</p>}
          {inv.status === "active" && d.plus && inv.awaitingApproval && <p className="text-[12.5px] text-gold-ink">New settings are saved and wait for your approval. The approved ones keep running until then.</p>}
          <p className="text-[12px] text-neutral-500">{held}</p>
          <WorkflowControls businessId={workspace.businessId} templateKey="invoice.reminders" workflowId={inv.id} status={inv.status} config={inv.config} awaitingApproval={inv.awaitingApproval && Boolean(inv.id)} plus={d.plus} />
          <details className="text-[13px]"><summary className="tap min-h-[44px] cursor-pointer py-2 font-semibold text-teal-700">Recent runs</summary><Runs v={inv} /></details>
        </Card>

        <Card className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-heading text-[17px] font-bold text-ink-heading">Booking reminders</h3>
              <p className="text-[13px] text-neutral-600">One reminder before each confirmed booking. A cancelled or moved booking never gets one.</p>
            </div>
            <span className="flex flex-col items-end gap-1"><Status v={bk} /><EntitlementChip state="free" /></span>
          </div>
          <Facts
            rows={[
              ["What it does", `One message ${bc.hours_before} hours before each confirmed booking, checked at the moment it sends.`],
              ["When", "Between 7am and 8pm."],
              ["Who receives it", "Customers with a confirmed booking ahead who have a phone number or email."],
              ["Most it can cost", messageCost],
              ["Approved by", bk.approvedBy ? `${bk.approvedBy}${bk.approvedAt ? `, ${day(bk.approvedAt)}` : ""}` : "Not approved yet. Nothing is sent until you approve it."],
              ["Stops when", "You pause or stop it here."],
            ]}
          />
          {bk.status !== "not_set_up" && <p className="text-[12px] text-neutral-500">{held}</p>}
          <WorkflowControls businessId={workspace.businessId} templateKey="booking.reminders" workflowId={bk.id} status={bk.status} config={bk.config} awaitingApproval={bk.awaitingApproval && Boolean(bk.id)} plus={d.plus} />
          {bk.id && <details className="text-[13px]"><summary className="tap min-h-[44px] cursor-pointer py-2 font-semibold text-teal-700">Recent runs</summary><Runs v={bk} /></details>}
        </Card>

        {wb && (
          <Card className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-heading text-[17px] font-bold text-ink-heading">Customer Return</h3>
                <p className="text-[13px] text-neutral-600">Messages regulars who have not bought for a while and agreed to hear from you, then follows up once. Stops for anyone who comes back.</p>
              </div>
              {wb.status === "active" ? (
                <EntitlementChip state="active" label={wb.ends_at ? `Running until ${day(wb.ends_at)}` : "Running"} />
              ) : wb.status === "draft" ? (
                <EntitlementChip state="awaiting_approval" />
              ) : (
                <EntitlementChip state="ended" label={wb.status === "paused" ? "Paused" : "Ended"} />
              )}
            </div>
            <Link href="/billing/customer-return" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
              {wb.status === "draft" ? "Review the draft and approve" : "Open Customer Return"}
            </Link>
          </Card>
        )}

        <Card className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-heading text-[17px] font-bold text-ink-heading">Recurring invoice drafts</h3>
              <p className="text-[13px] text-neutral-600">For a customer you invoice every month. On the day you choose, Ascend prepares the draft. You check it and send it, so nothing goes out without you.</p>
            </div>
            {d.drafts ? <EntitlementChip state="active" label={limited ? `${slotsUsed} of ${d.automation?.slots ?? 3} running` : "Included"} /> : <EntitlementChip state="ended" label="Ascend Automation" />}
          </div>
          {!d.drafts ? (
            d.automation ? (
              <div className="flex flex-col gap-2">
                <p className="text-[13px] text-neutral-700">
                  Recurring drafts come with Ascend Automation: GHS {d.automation.amount.toLocaleString("en-GB")} for {d.automation.days} days, up to {d.automation.slots} running at once. It does not renew by itself.
                </p>
                <Link href="/billing/get/automation_30d?from=automation" className="tap inline-flex min-h-[44px] items-center self-start rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800">
                  Get Ascend Automation
                </Link>
                <p className="text-[12.5px] text-neutral-600">You can always copy an invoice yourself for free from Documents.</p>
              </div>
            ) : (
              <p className="text-[13px] text-neutral-700">
                Recurring drafts are part of Ascend Automation, which is not on sale yet. Until it is, they come with <Link href="/billing/get/documents_plus_12m" className="font-semibold text-teal-700 underline-offset-2 hover:underline">Documents Plus</Link>. You can always copy an invoice yourself for free from Documents.
              </p>
            )
          ) : (
            <>
              {d.recurring.map((r) => (
                <div key={r.id} className="flex flex-col gap-3 border-t border-neutral-100 pt-3">
                  <div className="flex items-start justify-between gap-3">
                    <strong className="text-[14px] text-ink">{r.source ? `${r.source.number ?? "Invoice"} for ${r.source.customer ?? "a customer"}` : "Invoice draft"}</strong>
                    <Status v={r} />
                  </div>
                  <Facts
                    rows={[
                      ["What it does", `A draft copy of ${r.source?.number ?? "the invoice"}${r.source ? ` (GHS ${r.source.total.toLocaleString("en-GB")})` : ""}, ready for you to check and send.`],
                      ["When", r.nextRunAt ? `Next on ${when(r.nextRunAt)}` : `On the ${String((r.approvedConfig ?? r.config).day_of_month)} of each month, once approved`],
                      ["Who receives it", "Nobody until you send it. It waits in Documents as a draft."],
                      ["Most it can cost", "Nothing extra. It is included in what you have."],
                      ["Approved by", r.approvedBy ? `${r.approvedBy}${r.approvedAt ? `, ${day(r.approvedAt)}` : ""}` : "Not approved yet."],
                      ["Stops when", "You stop it here, or what includes it ends (your settings are kept)."],
                    ]}
                  />
                  <WorkflowControls businessId={workspace.businessId} templateKey="invoice.recurring_draft" workflowId={r.id} status={r.status} config={r.config} awaitingApproval={r.awaitingApproval} plus={d.plus} invoices={d.invoices} />
                  <details className="text-[13px]"><summary className="tap min-h-[44px] cursor-pointer py-2 font-semibold text-teal-700">Recent runs</summary><Runs v={r} /></details>
                </div>
              ))}
              {d.invoices.length === 0 ? (
                <p className="text-[13px] text-neutral-600">Send an invoice first. A recurring draft copies one you sent before.</p>
              ) : full ? (
                <p className="border-t border-neutral-100 pt-3 text-[13px] text-neutral-700">
                  All {d.automation?.slots ?? 3} are running. Pause or stop one to start another. Copying an invoice yourself in Documents is never limited.
                </p>
              ) : (
                <div className="border-t border-neutral-100 pt-3">
                  <WorkflowControls businessId={workspace.businessId} templateKey="invoice.recurring_draft" workflowId={null} status="not_set_up" config={{ day_of_month: 1 }} awaitingApproval={false} plus={d.plus} invoices={d.invoices} />
                </div>
              )}
            </>
          )}
        </Card>
      </div>
    </ModulePage>
  );
}
