# Commercial Simplification: implementation plan

**Date:** 9 December 2026
**Sources:** Ascend Commercial Simplification & Experience PRD v1.0, plus the Reporting & Intelligence Experience amendment (Collins, same day)
**Branch:** `bvm/ascend-commercial-simplification-eb7c43`
**Status:** Plan. No code written yet.

The PRD says the live code was not audited. This plan is that audit (section 1), followed by the build order. File references are to this repository as of `a3cff6b`.

---

## 1. What the code has today

### 1.1 Billing ("Services and billing", `/billing`)

| Today | Where | Notes |
|---|---|---|
| Five tabs: What you have, Add to your business, Outcome packages, Workflows, Balance and receipts | `lib/nav/modules.ts:238` `billingTabs()` | Sidebar title "Services and billing" at `lib/nav/modules.ts:33` |
| What you have: free list, paid and sponsored, usage packs, setup requests, waiting approvals, Balance, Coming up, Account Manager | `app/billing/page.tsx` (306 lines) | Most of the My Services data already loads here: `loadBilling`, `loadPacks`, `loadSetupRequests` |
| Add to your business: intent categories, suggested offers, the SKU catalogue | `app/billing/add/page.tsx` (431) | Renders `OfferSlot` with surface `billing` |
| Outcome packages: eight packages | `app/billing/bundles/page.tsx` (294) | Packages are **hard-coded in the page**, parts counted against holdings. Only `customer_return_90d` is a real bundle SKU (0176); `bundle_grow_12m`, `bundle_run_12m` are `ask` (0149) |
| Workflows | `app/billing/workflows/page.tsx` (215) | Workflow engine in 0157 (`workflow_template`, `workflow`, `workflow_run`) |
| Balance and receipts | `app/billing/usage/page.tsx` (190), `app/billing/receipt/[id]` | Becomes Balance & Payments almost as is |
| Quote and pay | `app/billing/get/[sku]`, `app/billing/ask/[sku]`, `components/commercial/QuoteSheet.tsx`, `lib/billing/quote.ts` | Keep. This is the "no parallel checkout" path |

### 1.2 The commercial registry

There is no single "Commercial Offer Registry" table. It is three things that already work together:

- **`price_book_entry`** (0005, extended in 0149): `sku`, `amount`, `duration_days`, `capacity`, `section` (`run|packs|devices|grow|bundle|setup`), `offer_mode` (`buy|ask|coming`), `product_set_key`, `sort`, `terms`, `free_alternative`. This is the offer registry the PRD means.
- **`offer_rule`** (0155): T01 to T24 and A01 to A03, `status`, `surfaces[]`, `dismiss_key`, cooldown. Evaluated in `lib/offers/engine.ts`, capped by `record_offer_shown` (two a day, 14-day dismissal).
- **`product_set` → `product_set_capability` → `entitlement`** (0005): what a purchase grants. Usage packs (`usage_pack`, `units_left`, 0156) for counted capacity: `smart_setup`, `bulk_setup`, `report_run`, `review_run`, `win_back_sends`.

### 1.3 Reports (`/reports`)

| Today | Where |
|---|---|
| Three tabs: Basic reports, Advanced reports, Your summaries | `lib/nav/modules.ts:229` `reportsTabs()` |
| Basic: totals, sales by day, top products, payment mix, owed, stock, movements, shifts, expiry | `app/reports/page.tsx`, `lib/reports/basic.ts`, RPC `basic_report_figures` (0169, by place 0177) |
| Advanced: nine reports in five groups, readiness per report, GHS 10 per report, two passes | `app/reports/advanced/page.tsx`, `lib/reports/advanced.ts` |
| Summaries: weekly Stock Watch and Business Pulse | `app/reports/summaries/page.tsx` |

Report catalogue (`lib/reports/advanced.ts:35`): released are `restock`, `slow_stock`, `tied_up`, `sales`, `products`, `owed`, `review`. **Not released: `margin` (Gross margin by item) and `repeat` (Customer repeat analysis).**

Live prices in the price book (GH):

| SKU | Name | Price | Mode |
|---|---|---|---|
| `report_single` | One advanced report | GHS 10 | buy |
| `review_single` | Business Decision Review | GHS 30 | buy |
| `reports_sales_stock_30d` | Sales & Stock Intelligence | GHS 35 / 30 days | buy (since 0171) |
| `reports_all_30d` | Complete Business Intelligence | GHS 80 / 30 days | buy (since 0171) |
| `stock_watch_30d` | Stock Watch | GHS 30 / 30 days | buy |
| `business_pulse_30d` | Business Pulse | GHS 45 / 30 days | buy |

So a merchant who wanted "everything Intelligence" today pays 80 + 30 + 45 = GHS 155 for 30 days. The proposed GHS 60 pass covers all of that. That is a large price cut, not just a consolidation. It needs Finance sign-off before it is sold (decision D1).

### 1.4 What the data can and cannot show yet

The amendment's mock-ups ask for figures the records do not hold today:

- **Recorded expenses.** There is an expense table from 0004, but `basic_report_figures` does not read it, and nothing on Money adds it up for a period. Finance tab needs a reader.
- **Customer activity.** `basic_report_figures` has no customer figures at all. Customers tab needs a reader (new, repeat, inactive 90 days, with `sales_with_customer` coverage, since most till sales have no customer attached).
- **Product profitability / margin.** `margin` is unreleased. Many products have no cost recorded (`productsWithCost` in coverage).
- **Customer retention.** `repeat` is unreleased.
- **Branch comparison.** Figures exist per place (0177), but no comparison report.

The Intelligence card copy must list only what is released (PRD 4.2: "Do not advertise all reports if some are unavailable"). So the amendment's seven-line Intelligence list ships as four or five lines at first, and grows as reports release.

---

## 2. Where I push back

1. **GHS 60 is a price cut from GHS 155 of current value.** Treat it as a test, as the PRD says, but it is not a neutral consolidation. Option: launch Intelligence at GHS 60 with the scope of today's Complete pass plus Stock Watch, and leave Business Pulse weekly summaries and the Decision Review out until the cost per business is known. Your call (D1).
2. **Do not sell the pass from a mock-up of insights we cannot compute.** "GHS 4,850 has not moved in 60 days" is real (`slow_stock`). "32 customers have no purchase in 90 days" needs the new customer reader. "Why are visitors not converting?" on Shop has no data behind it. The post-purchase "Three things worth your attention" view should be built on the existing Business Decision Review (`review` report), which already picks three priorities with evidence.
3. **Copy against our own rules.** The PRD uses "Continue with basic reports", "Continue viewing reports". CLAUDE.md forbids "Continue" on buttons. Use the existing wording ("Keep using basic reports"). Also, the app prints money as "GHS 60" (`ghs()` in `lib/billing/load.ts`); the PRD's "GH¢" stays in documents only.
4. **"Explore services" should not live under Billing.** The PRD says it is not a Billing tab. I propose `/explore`, linked from My Services, Help and contextual prompts, with no sidebar entry.
5. **Workflows need a home before the tab goes.** The PRD says do not remove old controls until the new destination works. Proposed: `/automation` (owner workspace listing workflows, with each workflow also reachable from Documents and Bookings), and `/billing/workflows` redirects there.

---

## 3. Build order

Collins asked for E1 to E3 first. The Reports amendment is mostly presentation and can run in parallel with E2, because it shares only the Intelligence coverage check from E1. Each phase is one or more commits, deployable on its own, behind a flag where it changes what a merchant sees.

### Phase 0. Documents (half a day)

- Add the PRD to `docs/planning/2026-12-commercial-simplification/` and write the Reporting & Intelligence amendment as section 18 of it, as you suggested, with the corrections in section 2 above.
- Record decisions D1 to D6 (section 5) in the same folder once answered.

### Phase 1. E1: presentation registry and coverage (2 to 3 days)

**Migration 0179 `commercial_presentation.sql`** (verify every column against the live schema first, and replay all migrations in the PGlite harness before handing it over):

- `price_book_entry` gains `presentation_family` (`growth|intelligence|automation|contextual|managed`), `visibility_mode` (`contextual|intentional_browse|managed_only|legacy_owned_only|disabled`), `merchant_job_key`. Nullable, so nothing breaks before it runs.
- `offer_rule` gains `merchant_job_key` and `presentation_family`.
- Backfill every existing SKU. Draft mapping:

| SKU(s) | family | visibility | job |
|---|---|---|---|
| `report_single`, `review_single` | intelligence | contextual | `understand_report` |
| `reports_sales_stock_30d`, `reports_all_30d`, `stock_watch_30d`, `business_pulse_30d` | intelligence | legacy_owned_only (once Intelligence is on sale; until then unchanged) | `understand_business` |
| `smart_setup_*`, `bulk_setup_*`, setup requests | contextual | contextual | `add_products` / `get_started` |
| `customer_return_90d`, Discover campaigns | growth | contextual | `bring_back` / `reach_new` |
| `documents_plus_12m` | contextual | contextual | `branded_documents` |
| `advanced_inventory_12m` | contextual | contextual | `multi_location_stock` |
| office team pass | contextual | contextual | `run_team` |
| hardware (`smart_pos`, `printer_58mm`) | contextual | contextual | `checkout_setup` |
| `bundle_grow_12m`, `bundle_run_12m` | managed | managed_only | none |

- **New product set `intelligence`** whose capabilities are `intelligence.reports_all`, `intelligence.reports_sales_stock`, `intelligence.stock_watch` and, if D1 says so, `intelligence.business_pulse` and `review_run` coverage. Because grants go through `product_set_capability`, buying it switches on every report and monitor that already checks those capabilities. This is the PRD's "one purchase, connected intelligence" without a new entitlement engine.
- **New SKU `intelligence_30d`**, seeded `offer_mode = 'coming'` until D1 is approved. Nothing is sold by the migration.

**Code:**

- `lib/commercial/presentation.ts`: reads the new columns, groups offers by family and job.
- `lib/commercial/coverage.ts`: one `coverageFor(businessId, job)` that answers `included | partly | none` from entitlements, packs and packages. Today each page works this out on its own (`covered()` in `lib/reports/advanced.ts`, the parts check in `bundles/page.tsx`, the `active` flag in engine evaluators). Switch `covered()` from checking product set keys to checking capabilities, so a legacy Complete pass, a legacy Stock Watch and the new Intelligence pass all count.
- Engine (`lib/offers/engine.ts`): each card carries its `merchant_job_key`; at most one card per job per surface; an included job returns a "Use now" card, never a sales card (CS20, CS21).

Tests: PGlite replay plus a coverage script: legacy Complete pass covers `restock`; legacy Stock Watch does not cover `owed`; new Intelligence covers both; expired pass covers nothing; report snapshots stay readable after expiry.

### Phase 2. E2: Billing becomes two tabs (3 to 4 days)

- Rename `MODULES.billing.title` to "Billing", tagline "Manage your Ascend purchases and services."
- `billingTabs()` becomes **My Services** (`/billing`) and **Balance & Payments** (`/billing/payments`, the current `usage` page and receipts).
- **My Services** (`app/billing/page.tsx`, rebuilt as a compact list):
  - New `lib/billing/my-services.ts` projection that merges paid holdings, packs, preparing orders, waiting approvals, setup requests and sponsorship into one list of rows with the PRD 5.2 states (active pass, active capacity, package, pending funding, funded not ready, ready unused, expiring, expired, failed).
  - A package row comes first and hides its own components (PRD 5.1).
  - "Previous purchases" opens history (expired and completed).
  - Empty state: "No additional services yet. Your everyday business tools are free." with "Explore services".
  - Drop from this page: the "Free, always" card (said once on Explore instead), "Paid to Ascend this year" (moves to Balance & Payments), the Account Manager card (moves to the Explore footer "Talk to Ascend").
  - Keep: "Paid, and waiting for you" approvals, because nothing runs until the owner approves.
- **`/explore`**: H1 "What would you like to do better?", three rows (Growth, Intelligence, Automation), each from the registry, each either a sales CTA or "Included in your package / Use now". A proposition with nothing released is left out. Footer: "Need help getting set up or equipping your business? Talk to Ascend."
- **Redirects** (in `next.config.mjs`, so old WhatsApp links keep working, CS34): `/billing/add` → `/explore`, `/billing/bundles` → `/explore`, `/billing/usage` → `/billing/payments`, `/billing/workflows` → `/automation` (Phase 5; until then the page stays reachable at its own URL, just not as a tab). `/billing/get/[sku]`, `/billing/ask/[sku]`, `/billing/receipt/[id]` and `/billing/customer-return` stay as they are.
- Fix inbound links: `app/api/billing/route.ts`, `components/billing/BillingActions.tsx`, `components/commercial/Kit.tsx`.
- Flag: `commercial_simplification` (per business, so the pilot is assigned by Business ID as PRD 13 asks). Old tabs render when off. Rollback touches navigation only (CS35).

### Phase 3. E3: one contextual offer component (2 to 3 days)

- Rework `components/commercial/OfferSlot.tsx` into the PRD 7.1 shape: title, one line, one primary action, optional price, a quiet free path, "Why this?" on demand with the evidence and dates the evaluators already produce.
- Remove `billing` from every `offer_rule.surfaces` (no suggested feed on Billing; migration update in 0179) and remove the `OfferSlot` from `/billing/add` with that page.
- Route each live rule to its product surface per PRD section 6. Most already are (`products`, `inventory`, `documents`, `team`, `shop`, `customers`). New: `reports` surface for the report and Intelligence prompts (T16, candidate reporting rule).
- Rewrite card copy to the PRD 6 table, adapted to our rules (no "Continue", no em dashes, GHS).
- Never on till, receipt, checkout, refund, payment check (unchanged; those surfaces never call the engine). Add a check that a cashier role gets no card (CS26).

### Phase 4. Reports & Intelligence amendment (4 to 6 days, can start after Phase 1)

One reporting workspace. Tabs are business areas, not access levels.

- `reportsTabs()` becomes **Overview | Sales | Inventory | Customers | Finance | Operations**, each shown only when the business has the capability and the person has the permission (a solopreneur with no stock tracking sees no Inventory tab; Operations needs tills or places).
- **Free section of each tab** ("Business Reports", what happened), from `basic_report_figures`:
  - Overview: today's headline figures and, for an Intelligence holder, the Business Review.
  - Sales: totals, by day, top products, payment mix (all exist).
  - Inventory: tracked, low, out, movements, expiry (exist).
  - Customers: **new reader** for new, returning and inactive customers, with how many sales had a customer attached.
  - Finance: money received, owed and overdue, refunds (exist), recorded expenses (**new reader**, D4).
  - Operations: shifts and cash differences (exist), places side by side (from 0177 readers).
- **Intelligence section of each tab** ("Business Insights", why and what next): one compact panel naming two or three questions this area's released reports answer (Inventory: "What should I buy more of?", "Where is my money tied up?", from `restock`, `tied_up`, `slow_stock`). Without Intelligence: one panel, one price, one action "Explore Intelligence". With it: the reports themselves, no price anywhere.
- **Single report purchase**: only inside a report's own page (`/reports/advanced/[report]` moves to `/reports/[area]/[report]`, old path redirects). The quote shows "Make this report once, GHS 10" as primary and "Or Intelligence for 30 days" as a quiet link (PRD 4.2). Decision Review keeps its GHS 30 single price and is in the pass if D1 says so.
- **Readiness**: move the readiness chips into each report's page as a note on what the records could not show, and into the report's own "why it cannot run yet" state. No readiness list on the landing page.
- **Remove**: "Nothing bought. Basic reports stay free." (`app/reports/advanced/page.tsx:67`), the two-pass comparison, the GHS 10 under every report, and any unreleased report (`margin`, `repeat`) from every purchase surface.
- **Summaries tab**: Business Pulse and Stock Watch summaries move into Overview ("Your latest summary") and a "Past reports" list (summaries and report runs together, from `report_run` and the summaries table).
- **Location**: use the shared place switcher from 5ccb940 instead of the page's own `?place=` chips, with the same member-scope rule already in `app/reports/page.tsx`.
- **After purchase**: Overview leads with the Business Decision Review ("Three things worth your attention"), each item linking to the report that backs it. It says plainly when the records are too thin to rank three things.
- **Legacy passes**: Sales & Stock and Complete holders see their reports covered as before, with the pass name and end date in My Services. Both SKUs go to `legacy_owned_only` the day Intelligence goes on sale; existing grants run to their end date (CS23, CS25).
- Cross-product hooks (amendment section 7): this phase only wires Home ("What needs my attention today?" from the Review when held) and Inventory. Sales, Customers, Money, Locations follow as reports release. Shop and Assistant wait for data that exists.

### Phase 5. Later epics (outline only, separate plans)

- **E4 Growth guided journey**: one "Grow my business" flow over `/promote/new` and Customer Return ("Who do you want to reach?"). Customer Return becomes an internal offer behind it.
- **E6 Automation**: `/automation` workspace, `automation_30d` SKU (GHS 40, three active workflows) seeded as `coming`, slot count enforced in `save_workflow`/`approve_workflow`. Free weekly invoice reminders stay free.
- **E7 Managed packages**: My Package rendering waits on the Package Builder work.
- **E8**: analytics events (qualified view, quote open, purchase, dismissal) in `offer_event`, the experiment split by Business ID, rollout checklist in `docs/checks/`.

---

## 4. Acceptance scenarios by phase

| Phase | PRD scenarios it must pass |
|---|---|
| 1 | CS10, CS20, CS21, CS22, CS23, CS25 (coverage only) |
| 2 | CS01, CS02, CS03, CS31, CS34, CS35, CS36, CS37 |
| 3 | CS04, CS13, CS26, CS27, CS28 |
| 4 | CS10, CS11, CS12, CS14, CS39, CS40, plus: no "Nothing bought", no unreleased report sold, no price shown to an Intelligence holder |
| 5 | CS07 to CS09, CS15 to CS19, CS24, CS29, CS30, CS32 |

Each phase gets a phone walkthrough in `docs/checks/`, like the places and tills one.

---

## 5. Decisions needed from Collins

| # | Decision | Why it blocks |
|---|---|---|
| D1 | Intelligence scope and price for the pilot: GHS 60 including Stock Watch and Business Pulse and the Decision Review, or a narrower scope at 60? | Today that value costs GHS 155. Without an answer `intelligence_30d` stays `coming` and Phase 4 shows the pass but cannot sell it |
| D2 | Do Sales & Stock (35) and Complete (80) stop selling the day Intelligence sells? | Sets when they go `legacy_owned_only` |
| D3 | Explore at `/explore` (my proposal) or under `/billing/explore`? | Route and redirects |
| D4 | Should the Finance tab show recorded expenses now, given few businesses record them? | New reader and an empty-state design. **Decided 9 Dec 2026: yes.** Built in commit 162e1a6 (Money spent on the Finance tab) |
| D5 | Pilot by flag per business, or switch everyone at once? Ascend is early; a holdout may not have the numbers to read | Flag design in Phase 2. **Closed by Collins 9 Dec 2026: no flag.** The new experience went live for everyone, so a flag has nothing to switch back to; the offers_v1 holdout (0183) stays the only split |
| D6 | Approve the Phase 1 job mapping table above | Drives dedupe and Explore |

---

## 6. Risks

- **Two definitions of "covered".** If any page keeps its own check after Phase 1, a merchant could be offered something they own. Phase 1 removes the page-level checks rather than adding another.
- **Copy drift.** Prices in copy must come from `price_book_entry`, never a constant (PRD 4.4). The amendment's "GH¢60 for 30 days" is a template, not text.
- **Migrations are run by hand.** 0179 must be safe to run before or after the deploy: nullable columns, code that reads them falls back when they are missing.
- **Mobile app (`/mobile`)** does not reference `/billing` or `/reports` today, so the redirects do not affect it. The PRD's Mobile and Business App rules (section 11) are a later round.
