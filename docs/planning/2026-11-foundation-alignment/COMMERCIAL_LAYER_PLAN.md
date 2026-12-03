# Round 5: the commercial layer (plan, 30 November 2026, for Collins to approve)

Sources: the 16 documents in "New commercial layer" (Balance, Pricing and Entitlements v2.0, Trigger and Offer Catalogue v1.0, Setup and Migration v2.0, Growth and Assisted Commerce v1.0, Automation, Intelligence, Assistant, Professional Services, Revenue Model, Commercial Experience spec, GTM v2.0, Phase 6 register) and the design canvas: the new **Ascend commercial kit** page and the redrawn **Ascend Services and Billing** page (five tabs: What you have, Add to your business, Outcome packages, Customer Return checkout, Balance and receipts).

## 1. The holistic view in one paragraph

The documents describe one idea: **the operating platform is free, and Ascend sells help** (setup, reach, repeat work, watching, devices, experts). They all share one commercial core: offer, quote, payment, entitlement, delivery, usage and refund. A single rule engine decides when an offer may be shown. Every service product (Setup, Growth, Automation, Intelligence, Assistant, Professional Services) is a delivery domain that plugs into that core and never builds its own billing. The design turns this into four reusable parts used everywhere: the **offer card**, the **quote sheet**, the **Balance card** and the **purchase status tracker**, plus six entitlement chips (Free, Active, Awaiting approval, Sponsored, Running low, Ended).

## 2. What Ascend already has against the core

| The documents ask for | Ascend today | Gap |
|---|---|---|
| Offer registry with versions | `price_book_entry` (0005, extended 0149: section, blurb, offer_mode buy/ask/coming) | No versions; no free alternative, terms, refund or renewal text per offer |
| Quote with price held, terms, expiry | None. Checkout prices straight from the price book | **New**: quote object |
| Purchase, funding, entitlement, delivery as separate states | `ascend_order` (requested, paid, cancelled) grants the entitlement on payment | **New**: approval and delivery states; "paid is not running" |
| Direct payment, MoMo or card | P5 (0153), waits for the Paystack key | Done once the key is set |
| Ascend Balance, own money and sponsored credit apart, credit first | `balance_entry`, `available_balance` with `restricted_to` (0005, 0025); promotions and messages spend it | Balance cannot pay for a pass or pack yet; no reservations shown; history is per page |
| Top-up | Bank transfer recorded by admin (0149), MoMo or card (0153) | Legal question, see decision 1 |
| Dismiss for 14 days on every device | `billing_suggestion_dismissal` (0149), permanent per key | Make it expire at 14 days; one register for every surface |
| Rule engine T01 to T24, caps (1 a session, 2 a day) | Hand-written suggestions in `loadBillingSuggestions` | **New**: shared offer rules and an exposure log |
| Usage packs (WhatsApp messages, Smart Setup units) | Messages are charged per send from Balance | **New**: pack with units left, "Running low", pauses at zero |
| Smart Setup from photos | `/api/shop/catalogue-suggest` on Groq, free and unmetered | Meter accepted items against a pack |
| Workflows that start only after approval | Document reminders exist, but there are no workflow objects | **New**: workflow, approval, runs, stop |
| Scheduled summaries (Stock Watch, Pulse) | Expiry and batches (0137), dashboard, relay cron | **New**: report snapshot and inbox |
| Account Manager | Built (0149) | Done |
| Control Center: offers, funnel, delivery queue | Admin Payments desk, Revenue | **New**: offer funnel and delivery queue |

So roughly half of the core exists. The new work is quotes, the approval and delivery states, the shared rule engine, usage packs and the first real recurring products.

## 3. Where I push back

1. **Ascend Balance is already live, and the Balance spec says it shouldn't be yet.** Section 7 of Balance v2.0 says no real top-ups until Ghana legal, payments, tax and finance review prepaid value. We already take top-ups (by transfer since 0149, and by MoMo since 0153). The design also makes Balance the *default* way to pay. My view: keep it, because it is Ascend-services-only, never withdrawable, and your own money never expires. Then fold the question into the Act 987 legal advice you're already getting for Paystack, and select Balance by default **only when it covers the whole amount**. Otherwise default to paying directly, so nobody is nudged into topping up.
2. **Don't sell what can't be delivered.** Customer Return needs WhatsApp sends, and the WhatsApp templates still wait for Meta approval. Stock Watch and Business Pulse need a delivery channel. Every document says to stop selling an offer if it can't be delivered. So I'd build Customer Return to the approved draft, and sell it only once Meta approves. Summaries go to an in-app report inbox first, then WhatsApp.
3. **Illustrative prices.** The design labels prices "illustrative, pending approval". Our price book holds the prices you approved in round 3. Quotes should show price book amounts, with the illustrative note only on offers you haven't approved. The new ones are Stock Watch GHS 30, Pulse GHS 45, Protect GHS 60, campaign preparation GHS 25 and the 500-message pack GHS 250.
4. **The AI provider.** CLAUDE.md names the Claude API, but Smart Setup runs on Groq (chosen earlier for cost). The Assistant's daily free question is a Phase 4 pilot with a subsidy budget nobody has set. I'd leave it out of this round.

## 4. Out of this round, on purpose

These are all marked F, or gated on approvals the documents themselves name:
- Professional services (formalization, bookkeeping, tax).
- Performance commerce (commission on sales, and custody).
- The Assistant, and any authorized execution.
- Split payment (Balance plus direct together).
- Field partner identity, setup operator grants and commissions (the GTM network). This deserves its own round once you want field agents.
- Protect My Business monitoring. Cash variance review needs shift data we only partly have.

## 5. Steps

| Step | What | Migration |
|---|---|---|
| **K1 Quote core and the kit** | `ascend_quote` (lines from the price book, price held 7 days, terms, the free alternative, funding choice, status); pay a quote from Balance for any eligible offer (sponsored credit first where `restricted_to` allows it), or directly via P5; `ascend_order` gains `approval` and `delivery` states (paid, awaiting approval, running, delivered, ended). React components `OfferCard`, `QuoteSheet`, `BalanceCard`, `PurchaseStatus`, `EntitlementChip`, with the "Balance covers it", "Balance is short" and "sponsored credit first" states. | 0154 |
| **K2 Services and billing** | `/billing` rebuilt as the five tabs. **What you have**: Free always, Paid and sponsored, usage packs with units left, Coming up, the Account Manager. **Add**: the catalogue by Get set up, Grow, Know and protect, Equip, with filters for Packs, Passes, Devices and Quotes. **Packages**: Get Paid Faster, Run My Team, Stock Watch, Business Pulse, Grow, Get Started, each counting what you already own. **Checkout**: the quote sheet and the tracker. **Balance and receipts**: one ledger of your money, sponsored and reserved, plus receipts. Promotions' Balance page and the new-campaign charge use the same Balance card. | none |
| **K3 Offer rules** | `offer_rule` registry keyed by T-number; `offer_exposure` log; 14-day dismissal on every device; at most 2 proactive offers a day per business; never on the till, receipts, customer pages, refunds or payment checks. First rules, the ones our data supports today: T01 (3 hand-added products in 24 h), T03 (asked for help), T04 (Shop published), T07 (a checkout problem the team reported), T11 (expiry dates inside 14 days), T13 (2 or more overdue undisputed invoices), T15 (inactive identified customers with consent), T16 (3 report visits in 7 days). Cards appear in the matching workspace, each with its free path. | 0155 |
| **K4 Usage packs and Smart Setup units** | Packs with units, "Running low" under 20%, pausing at zero and never charging. WhatsApp messages draw on a pack before the Balance. Smart Setup counts **accepted** items only (retries and rejected drafts are free), with the GHS 10 starter. | 0156 |
| **K5 Workflows** | `workflow`, `workflow_approval` (hash of what, who, when, cap, end date), `workflow_run`; approve, pause, stop, run history. First templates: invoice follow-up (stops on payment or dispute), recurring invoice draft (prepared on the 1st, you send it), booking reminder. Customer Return built as a draft workflow, sellable once Meta approves the template. | 0157 |
| **K6 Stock Watch and Business Pulse** | `report_snapshot` with period, coverage and as-of time; weekly runs on the relay cron; an in-app report inbox; free essentials (expired-stock warning, daily Pulse) never gated. Unknown is shown as unknown, not zero. | 0158 |
| **K7 Control Center** | Offers: rules, eligible, shown, dismissed, quoted, paid, delivered. Delivery queue: paid but awaiting approval or not delivered, by age. Pausing an offer stops new quotes and keeps what was bought. | none |

Each step runs the usual loop: PGlite test the migration, live test with ZZ data before it, you run it by hand, live test after, then commit locally.

## 6. Decisions for Collins

1. **Balance**: keep top-ups on, with the Balance as the default only when it covers the total, and the prepaid question added to the Act 987 legal advice (recommended)? Or pause top-ups until the review?
2. **Prices to approve for sale**: Stock Watch GHS 30 / 30 days, Business Pulse GHS 45 / 30 days, campaign preparation GHS 25, WhatsApp 500 messages GHS 250, AI Smart Setup starter GHS 10. Approve these, change them, or leave them marked illustrative and unbuyable?
3. **Customer Return**: build it now and sell only after Meta approves the template (recommended), or hold it entirely?
4. **Summary delivery**: start with the in-app report inbox and add WhatsApp after Meta approves (recommended), or wait for WhatsApp?
5. **Quote hold**: price held 7 days, as drawn (recommended)?
6. **Proactive caps**: 2 a day per business and 14-day dismissal on every device, as the documents propose (recommended)?
7. **Assistant and field partner network**: leave both to later rounds (recommended)?
8. **Order**: K1 to K7 as listed (recommended), or Services and billing (K2) first on the existing data, with quotes after?

## 7. Approved (30 November 2026), and what was built

All eight decisions approved as recommended.

### K1 Quote core and the kit (done, 1 December 2026; 0154 run on live)

- **0154**: the price book carries each offer's terms, its free alternative and how it is delivered (switches on, needs the owner's approval, or prepared by Ascend). `ascend_quote` holds the price and lines for 7 days; opening the same offer again returns the held quote at the held price. `balance_pots` splits the Balance into own money, sponsored credit (Discover only, used first; credit that has ended is not spendable) and what live or submitted campaigns may still spend (reserved from sponsored credit first). `pay_ascend_quote` pays a held quote from own money in the Balance (one spend at a time per business) or makes the order that MoMo, card or a transfer then pays. A payment already under way is never paid again from the Balance; an unpaid transfer order is cancelled when the Balance pays instead. `ascend_order` keeps payment and delivery apart: awaiting approval, preparing, running, delivered; `approve_ascend_order` (owner) and `record_ascend_delivery` (admin).
- **The kit** (`components/commercial/`): `QuoteSheet` (Balance covers it, Balance is short with Top up and Pay directly instead, paying directly; the Balance is chosen first only when it covers the whole price), `BalanceCard`, `PurchaseStatus` with `purchaseSteps`, `EntitlementChip` (six states), `OfferCard` (placed in K3).
- **Pages**: the checkout (`/billing/get/[sku]`) shows the quote, the tracker and the Balance card, and an approve button for anything that waits for the owner; the receipt says how it was paid and the delivery state, apart; usage, receipt and the admin desk name "Ascend Balance". The top-up page says the Balance pays for any Ascend service.
- Tested: PGlite 28/28 (0154 applied twice). Live before 0154, 5/5. After 0154, 20/20 on live: a held quote with terms and the free way, an empty Balance never chosen first, the Balance refusing when short, a top-up recorded by a temporary ZZ admin (removed), paid from the Balance and running, the same quote refused twice, own money GHS 140 after, the receipt and usage, an expired quote refused, paying directly giving a reference; then the page at 375 and 1440 with no sideways scroll and every control at least 44px. ZZ data removed.
- Noted for K3: the old Counter Register suggestion fires on high sales; T07 says only on a reported checkout problem, never because sales are high.

### K2 Services and billing (done, 2 December 2026; no migration)

- The module is now **Services and billing** (sidebar, title, kicker), with four tabs: What you have, Add to your business, Outcome packages, Balance and receipts. The design's fifth tab (the Customer Return checkout) comes with K5, when that package can be sold.
- **What you have** (`/billing`): "What you have, and why"; Free, always (with the people and places, and Today and reports); Paid, and waiting for you (approve buttons) when anything waits for the owner; Paid and sponsored with the entitlement chips, things being prepared, and Discover credit; the Balance card; Coming up; the Account Manager; at most two offer cards, each with its free way. Paid to Ascend this year counts money that came in, not a Balance purchase on top of its top-up.
- **Add** (`/billing/add`): every service grouped by the job (Get set up, Run the business, Grow with the Discover campaign, Know and protect, Equip), filtered by Packs, Passes, Devices, Quotes (a device by quote is both). What it has shows Active; buyable offers open their quote.
- **Outcome packages** (`/billing/bundles`): replaces the Start, Grow and Run tiers. Get Paid Faster, Run My Team (band by team size), Stock Across My Places (2 or more places), Grow My Business, Stock Watch and Business Pulse (Coming, never priced or charged), Get Started (by quote). Each says what is in it, what you already have, what is coming, and what stays free. Several packages: ask the Account Manager.
- **Balance and receipts** (`/billing/usage`): the table of how the Balance is used, with Your money and Sponsored in their own columns and Your money after (`loadBalance` now splits each movement: promotion spends sponsored credit first; a Balance purchase is named by what it bought), what live campaigns hold, purchases with payment and delivery as separate chips, the month's spend, how you pay Ascend, and the details on receipts.
- Removed the Counter Register suggestion from high sales (T07: only on a reported checkout problem; K3).
- Tested on live (no migration), 18/18: Documents Plus paid from the Balance; each page's content; GHS 220 available of GHS 140 own and GHS 80 sponsored; paid this year GHS 500 not GHS 860; the Devices and Quotes filters; packages counted and Coming never priced; every movement in its pot. Two first-run misses were a bug (devices sit under Quotes only; fixed so a device shows under both) and the test (Promotions is not on a documents-only business). All four pages at 375 and 1440: no sideways scroll, every control at least 44px. ZZ data removed.

### K3 Offer rules (done, 2 December 2026; 0155 run on live)

- **0155**: `offer_rule` holds T01 to T24 and A01 to A03 (the round 3 offers: Documents Plus, stock across places, the Team Pass), each with its offer, release, surfaces, dismissal key and status. Live: T04, T07, A01, A02, A03; the rest wait for their service (T01 for K4, T13 and T14 for K5, T11 and T16 for K6, T15 for Meta's approval). A rerun never switches a paused rule back on. `offer_event` records shown, dismissed and chosen; `record_offer_shown` is the cap: at most two different offers a day per business (Accra day), once per offer a day. `offer_signal` with `report_offer_signal` records a checkout problem. A quote remembers the offer that led to it (`ascend_quote.offer_rule_id`, chosen recorded once).
- **The engine** (`lib/offers/engine.ts`): the registry's live rules for the surface, each rule's evaluator on the business's own records, 14-day dismissal on every device (the dismissal's date), the cap, owners only (`business.settings`). T07 shows only after the team reports a checkout problem, never from sales, and only when there is someone to arrange it with. T04 shows when listings are on Discover and nothing is promoting them.
- **Where**: `OfferSlot` at the foot of Shop, Documents, Stock and Team (one each), two on What you have. Add to your business has "Tell us about a checkout problem". The old hand-written suggestions are gone.
- Tested: PGlite 20/20 (0155 applied twice, a paused rule kept paused). Live before 0155, 8/8. After 0155 on live, 17/17 once two test mistakes were corrected: the Stock offer shown once and not again on refresh; a checkout problem reported and shown with its words; a third different offer held back, then shown the next day; T07 dismissed and hidden, back after 14 days; a quote traced to A02; a paused rule shown nowhere, then restored; 27 rules, five live. One real bug found and fixed: T rule dismissal keys were capitals, which the dismissal table refuses; the engine now uses the registry's key in lowercase. ZZ data removed.
- Not yet: choosing the Discover offer ("Plan a campaign") is not recorded as chosen, since campaigns are not bought through a quote; the cashier exclusion is in code but was not exercised on live.

### K4 Usage packs and Smart Setup units (done, 2 December 2026; 0156 run on live)

- **0156**: `usage_pack` (Smart Setup, WhatsApp or SMS units; bought, free trial, gift or sponsored) and `usage_entry` (each unit used or given back, once per thing, never below zero). `ensure_smart_setup_trial` gives every business its first 10 products from photos free, once. `use_pack_unit` uses the pack that ends soonest, then sponsored, free and gifted before bought. AI Smart Setup 10 products (GHS 10, units chosen here) and 100 products (GHS 250) are sold; message packs stay Coming until Meta approves the templates. `queue_message` uses a message pack before the Balance; a message the provider fails gives its unit back (trigger on message status). Paying for a pack creates it (`settle_ascend_order`). T01 goes live.
- **App**: a photo suggestion needs a Smart Setup unit left (402 at zero, the free way named first) and uses none; a product saved from a suggestion uses one, and saving is never blocked. Add products shows the units left. What you have lists each pack with units left, Running low under 20%, and the free 10 while it lasts. T01 (three typed in by hand in a day) on Products and What you have: free while the first 10 last, then the GHS 10 starter.
- Tested: PGlite 23/23 (0156 applied twice). The before-0156 live run was skipped (0156 ran before it). After 0156 on live, 15/15: the free 10 given on first visit, a saved suggestion using one and a hand-typed product none, pausing at zero with a new suggestion refused (402) and saving still allowed, T01 on Products, the GHS 10 starter quoted from T01 and paid from the Balance for 10 more, What you have and Add; then What you have and Products at 375 with no sideways scroll. ZZ data removed. Live testing waited on a machine short of memory until a restart.

### K5 Workflows (done, 3 December 2026; 0157 run on live)

- **Found first, decided 2 December**: invoice reminders already ran free for every business since 0056 (weekly, up to 6), with no way to see or stop them. They stay free and on; booking reminders and recurring drafts did not exist.
- **0157**: `workflow_template` (invoice reminders and booking reminders free, recurring invoice drafts with Documents Plus), `workflow` (saved settings and approved settings apart; only approved settings run), `workflow_run`, `workflow_action` (each booking reminded or month drafted, once). `save_workflow`, `approve_workflow` (refused if the settings changed since the owner looked), `set_workflow_status` (pause, resume, stop). `queue_payment_reminders` now honours pause and stop, Documents Plus timing (every 3 to 30 days, up to 1 to 6, a nudge 1 to 3 days before due, no sends after an hour) falling back to the free timing when Plus ends, and records a run per business. `run_workflows` (on the relay tick) sends booking reminders 2 to 48 hours ahead between 07:00 and 20:00 Accra, only for bookings confirmed and ahead at that moment, and prepares recurring drafts on the day (one a month, never sent). New message templates `booking.reminder` and `booking.reminder.email`.
- **App**: Services and billing gains a Workflows tab (`/billing/workflows`). Each workflow shows what it does, when, who receives it, the most it can cost, who approved it and what stops it, with its recent runs, settings, approve, pause, resume and stop. `/api/workflows`. Get Paid Faster now lists reminders at your timing and recurring drafts as included.
- Tested: PGlite 31/31 (0157 applied twice). Live before 0157, 7/7. After 0157 on live, 22/22: the three workflows and their facts; invoice reminders paused through the app (none sent), resumed (sent) and the run recorded as held until WhatsApp approves the template, not charged; custom timing refused without Documents Plus, then saved with it, waiting while the approved timing ran, refused for approval against settings not shown, approved and shown; booking reminders set up, said to send nothing until approved, approved; a recurring draft from an invoice approved for the 15th, shown with its invoice, then stopped; audit log. The Workflows page at 375 with no sideways scroll. ZZ data removed.

### K6 Stock Watch and Business Pulse (done, 3 December 2026; 0158 run on live)

- **0158**: product sets, capabilities and price book entries for Stock Watch (GHS 30) and Business Pulse (GHS 45), 30 days, not renewing; `report_snapshot` (one per business, kind and week, with figures and coverage); T11 and T16 live.
- **Summaries** (`lib/reports/build.ts`): built from the same readers as the pages (stock levels, expiry report and summary, the commerce dashboard figures, settlements). Stock Watch: past-date batches, batches due in 14 days with their value, low, out and slow stock. Business Pulse: recorded sales against the week before, money received, owed and overdue, on its way from the provider (kept apart), bookings ahead. Each records its week, when it was worked out, and what it could not see (no expiry date is unknown, not safe; unread days are flagged); unknown is never zero. The relay builds due summaries a few a tick; opening the inbox builds a due one at once.
- **App**: the report inbox (`/reports`), linked from What you have while either runs; both packages sold with prices; T11 on Stock and What you have, T16 on What you have.
- Tested: PGlite 7/7 (0158 applied twice, a paused rule kept paused). Live before 0158, 5/5. After 0158 on live, 11/11: T16 offered from three days of report visits; both sold and paid from the Balance; What you have links the inbox; opening it built both first summaries for the week ending yesterday, each with its coverage notes, an empty business shown as nothing recorded rather than guessed; opening again built nothing new and marked them read. The inbox at 375 with no sideways scroll. T11 was not exercised on live (it needs recorded expiry batches). ZZ data removed.
