// Outbox relay: claims pending business events and fans them out to
// consumers. Today the consumer is the evidence engine; messaging and
// analytics join the same loop later. Consumers are idempotent, so a
// re-delivered event is harmless (ARC-007).

import { handOffEnded } from "@/lib/partners/handoff";
import { supabaseServer } from "@/lib/supabase";
import { buildDueReports } from "@/lib/reports/build";
import { clearOldVerificationPhotos } from "@/lib/verification-cleanup";
import { processEventForEvidence } from "@/lib/domains/evidence";
import { dispatchQueuedMessages } from "@/lib/messaging/send";
import type { BusinessEventType } from "@/lib/domains/events";
import { paymentProvider } from "@/lib/payments/provider";
import { resolveOpenIntents, type ResolveResult } from "@/lib/payments/resolve";

interface OutboxRow {
  event_id: string;
  event_type: BusinessEventType;
  business_id: string;
  verification:
    | "merchant_declared"
    | "system_recorded"
    | "customer_confirmed"
    | "provider_confirmed"
    | "institution_verified"
    | null;
  correction_of: string | null;
  /** The event this one undoes (0093); claim_outbox_batch returns every column. */
  reversal_of: string | null;
  payload: Record<string, unknown> | null;
  business_date: string | null;
}

export interface RelayResult {
  claimed: number;
  dispatched: number;
  failed: number;
  messagesSent: number;
  messagesFailed: number;
  /** Invoices that passed their due date on this tick. */
  overdue: number;
  /** Quotations nobody accepted in time. */
  expired: number;
  /** Reminders put on the queue for the message dispatcher below. */
  remindersQueued: number;
  /** Open payments the provider was asked about (0091), or null if skipped. */
  payments: ResolveResult | null;
}

export async function processOutboxBatch(limit = 50): Promise<RelayResult> {
  const db = supabaseServer();
  const { data, error } = await db.rpc("claim_outbox_batch", { p_limit: limit });
  if (error) throw new Error(`Outbox claim failed: ${error.message}`);

  const events = (data ?? []) as OutboxRow[];
  let dispatched = 0;
  let failed = 0;
  const touchedBusinesses = new Set<string>();

  for (const event of events) {
    try {
      await processEventForEvidence(event);
      await db.rpc("mark_outbox_dispatched", { p_event_id: event.event_id });
      touchedBusinesses.add(event.business_id);
      dispatched += 1;
    } catch (err) {
      failed += 1;
      await db.rpc("mark_outbox_failed", {
        p_event_id: event.event_id,
        p_error: err instanceof Error ? err.message : "unknown consumer error",
      });
    }
  }

  // Rescore only the businesses whose evidence actually moved. Scoring the
  // whole book on every tick would be wasteful and would rewrite results
  // that nothing changed.
  for (const businessId of Array.from(touchedBusinesses)) {
    try {
      await db.rpc("compute_readiness", { p_business: businessId });
    } catch {
      // A scoring failure must not block the outbox; the next tick retries.
    }
  }

  // A due date passing is a fact about the calendar, so it is applied on a
  // tick rather than waiting for somebody to open a screen. This runs
  // before reminders, because a reminder is only sent to an invoice that
  // has already been marked overdue.
  let overdue = 0;
  let expired = 0;
  let remindersQueued = 0;
  try {
    const { data } = await db.rpc("mark_overdue_documents");
    overdue = Number(data?.overdue ?? 0);
    expired = Number(data?.expired ?? 0);
  } catch {
    // Transport failure only; the next tick retries.
  }

  // Chasing what is owed. An invoice going out and nothing following it up
  // is the most expensive silence in the product for a business whose
  // hardest problem is being paid late.
  try {
    const { data } = await db.rpc("queue_payment_reminders", { p_limit: 50 });
    remindersQueued = Number(data?.queued ?? 0);
  } catch {
    // Transport failure only; the next tick retries.
  }

  // Workflows the owner approved (round 5, K5): booking reminders and
  // recurring invoice drafts. Before 0157 the function is not there, and
  // Supabase returns that as an error, not a throw.
  try {
    await db.rpc("run_workflows", { p_limit: 100 });
  } catch {
    // Transport failure only; the next tick retries.
  }

  // Customer Return (round 8, R7b): approved win-backs, 9am to 7pm only.
  // Before 0176 the function is not there; that comes back as an error.
  try {
    await db.rpc("run_win_back", { p_limit: 50 });
  } catch {
    // Transport failure only; the next tick retries.
  }

  // Business solutions (0186): a pass waiting for its setup to be accepted
  // starts at its latest start date anyway. Before 0186 the function is not
  // there; that comes back as an error.
  try {
    await db.rpc("start_due_package_lines", { p_limit: 50 });
  } catch {
    // Transport failure only; the next tick retries.
  }

  // Stock Watch and Business Pulse summaries (round 5, K6): a few a tick,
  // one a week per business. Before 0158 there is nothing to build.
  await buildDueReports(5).catch(() => 0);

  // Campaigns past their last day become ended, so their unspent budget
  // stops being held in the Balance (0231). balance_pots already ignores
  // them from midnight; this makes the status say so too. Before 0231 the
  // function is not there; that comes back as an error.
  try {
    await db.rpc("end_finished_campaigns", { p_limit: 100 });
  } catch {
    // Transport failure only; the next relay tick retries.
  }

  // Verification photos past their keeping time (0229, Collins 22 Dec): sent
  // back over 90 days ago, or picked and never sent over 7 days ago. Once an
  // hour is plenty; the relay ticks every five minutes.
  if (new Date().getUTCMinutes() < 5) await clearOldVerificationPhotos().catch(() => null);

  // Businesses whose 30 days with the partner who brought them ended go to
  // Merchant Success (round 7, F6). Before 0165 there is nothing to hand off.
  await handOffEnded(50).catch(() => ({ handedOff: 0 }));

  // Outbound messages ride the same worker: a merchant should never wait on
  // WhatsApp during a page load.
  const messages = await dispatchQueuedMessages(25).catch(() => ({
    attempted: 0,
    sent: 0,
    failed: 0,
  }));

  // Abandoned deposit checkouts return their slot to the calendar. Without
  // this a single unpaid booking would block a provider's time forever.
  // Supabase returns errors in the result rather than throwing, and a
  // failure here must not stop the rest of the relay.
  try {
    await db.rpc("release_expired_holds");
  } catch {
    // Transport failure only; the next relay tick retries.
  }

  // Shop requests nobody answered (0209): cancelled only where the business
  // turned the rule on, only orders placed after it did, never one with
  // money recorded. Before 0209 the function is not there; that comes back
  // as an error.
  try {
    await db.rpc("shop_order_housekeeping", { p_limit: 50 });
  } catch {
    // Transport failure only; the next relay tick retries.
  }

  // A customer's report on an order that the shop has not sorted in 48
  // hours reaches Ascend's risk desk (round 2, R5, decision 7). The desk
  // also lists overdue ones itself, so this tick only tidies the state.
  try {
    await db.rpc("escalate_customer_reports");
  } catch {
    // Transport failure only; the next relay tick retries.
  }

  // Payments nobody has heard back about: ask the provider (0091). Only
  // where a provider key is configured, so a site without one never marks
  // anything "unknown" just because it could not ask.
  let payments: ResolveResult | null = null;
  if (process.env.PAYSTACK_SECRET_KEY) {
    try {
      payments = await resolveOpenIntents(db, paymentProvider(), { limit: 20, budgetMs: 4000 });
    } catch {
      // The next tick asks again.
    }
  }

  return {
    claimed: events.length,
    dispatched,
    failed,
    messagesSent: messages.sent,
    messagesFailed: messages.failed,
    overdue,
    expired,
    remindersQueued,
    payments,
  };
}
