# Round 6: setup services and pilot offers (plan, 3 December 2026, for Collins to approve)

Sources: Setup and Migration PRD v2.0, the Trigger and Offer Catalogue v1.0 (T02, T03, T06, T08, T09, T10, T12, T24, and the merchant-initiated registry in section 7), Balance, Pricing and Entitlements v2.0. The round 5 commercial core (quote, payment, delivery, offer rules, packs, report inbox, the Control Center's Offers page) is reused, not rebuilt.

## 1. The holistic view

Round 5 built the till that sells. Round 6 lets Ascend **deliver help that people do**, not only features that switch on. The Setup PRD's rule is: "Start yourself for free. Let Ascend help when you need to start faster." That needs three things Ascend lacks today:

1. **A way to ask.** Today every "by quote" offer (setup, devices, bundles) is a WhatsApp link, and `ASCEND_SUPPORT_WHATSAPP` is not set on Netlify, so most owners see "Through Ascend" and nothing to tap. Nothing records the request, so nothing can be quoted, paid or delivered.
2. **A way for Ascend staff to work inside a business safely.** Admins can see a business from the Control Center but cannot act in it. The PRD needs an operator grant: owner-approved, limited in what it touches and how long it lasts, revocable, and never touching money, staff or customers.
3. **A free import.** There is no CSV or spreadsheet import at all. The PRD says the free standard import is the base path and paid migration buys the cleaning, mapping and review on top of it. Without the free import, paid migration has nothing to stand on.

The pilot offers (T09, T10, T12, T24) then read data Ascend already records: net sales, stock on hand, low marks, and expiry batches.

## 2. What exists against the PRD

| The PRD asks for | Ascend today | Gap |
|---|---|---|
| Free manual setup | Products, services, places, all free | Done |
| AI Smart Setup with exact units | K4: accepted units only, GHS 10 starter, free first 10 | Done |
| Request and scoped quote | `ascend_quote` from the price book at a fixed price | **New**: a request intake and an Ascend-written quote (scope, exclusions, estimate, price) |
| Payment and delivery apart | K1 (`delivery_status` preparing, delivered) | Reused |
| Setup Operator grant | `business_membership.expires_at` exists and is honoured at sign-in; `external_access.authorize` exists in the permission catalogue | **New**: an operator role with a fixed permission set, owner approval, revoke, audit |
| Definition of done per job | None | **New**: a checklist per job, read from real state where possible, then owner acceptance |
| Free standard import | None | **New**: CSV import with a check before saving |
| Migration (dry run, duplicates, reconcile, undo) | None | **New**, on the same import |
| Location setup | `save_location`, multi-place stock (A02) | Offer only (T08) |
| Catalogue refresh | None | Import in "update" mode, with changes shown side by side |
| Control Center delivery queue | K7 shows paid orders waiting | **New**: a setup desk (requests to quote, assignment, in progress, awaiting acceptance, grant expiry) |

## 3. Where I push back

1. **No made-up delivery promises.** The PRD forbids publishing turnaround times or a flat migration price before real costs are measured. Quotes will carry an estimate that Ascend writes per job, never a site-wide promise.
2. **Import products and opening stock only.** Customers, invoices, past sales and opening balances are "separate controlled scope" in the PRD, and they need legal checks (Data Protection Act) and finance reconciliation tools we don't have. Importing past sales would also blur the Sustainability Score's rule that imported history is never live, verified activity.
3. **Operators are Ascend staff only, for now.** Field partners were left to a later round. The grant is built so a field partner can use it later without changes.
4. **No test sales.** The PRD's done-checks include "a checkout test marked test". Ascend has no test-sale flag, and a fake sale would pollute the ledger and the Sustainability Score. The checklist reads real state instead (products saved, Shop published, a till assigned, a receipt setting done) and records the owner's acceptance. The first real sale is counted separately, when it happens.
5. **T10 without custody or commission.** Clearance campaigns with commission on sales are performance commerce, which round 5 left out. T10 offers a normal Promotions campaign for the slow product, or just viewing the stock for free.

## 4. Steps

| Step | What | Migration |
|---|---|---|
| **S1 Ask for help, get a quote** | `setup_request`: the owner says what they want ready (sell in person, Shop, services, documents, another place, move records in, printed receipts), roughly how many products, where the records are now, which places, and remote or a visit. Ascend writes a quote in the Control Center: what is included, what isn't, what the owner must provide, an estimate, and the price. It becomes an ordinary held quote (`ascend_quote` gains `scope` and a custom amount, written only by an admin), paid from the Balance or directly, exactly like K1. Every "by quote" offer gets **Ask for a quote** instead of the WhatsApp link. T02, T03, T06, T08 go live, all owner-initiated. Requests stay possible when an offer is paused. | 0159 |
| **S2 Operator access** | After payment, Ascend names an operator. The owner sees who, what they may touch, and until when (at most 14 days), and approves, or doesn't. Approval creates a time-limited membership with a fixed `setup_operator` role: products, prices as drafts, services, Shop setup, places, opening stock counts. Never money, payments, payout destination, staff, roles, customers or exports. The owner can remove them any time from Team. Access ends on acceptance or expiry. Every operator action is in the audit log under their name. Paying does not grant access; only the owner's approval does. | 0160 |
| **S3 Done, and accepted** | A checklist per job, ticked by reading real state (for example, Shop published with at least one listing). The operator marks the job ready. The owner sees what was done and accepts or asks for a correction. Acceptance records delivery (K1) and ends the operator's access. Control Center **Setup desk**: requests waiting for a quote, quoted, paid but not assigned, in progress with age, awaiting the owner, access ending soon. | none |
| **S4 Free import, with a check first** | Products, then Add, then **Import from a spreadsheet** (CSV; Excel and Google Sheets both save as CSV). Match columns (name, category, price, cost, SKU or barcode, unit, opening stock per place). The check shows new, update, skip and problem counts, exact SKU or barcode duplicates for review (never merged by name), and missing stock or prices shown as missing, never zero. The owner saves the checked file (by its hash; a changed file needs a new check). Saving is idempotent, opening stock goes through stock movements, and every item records that it came from an import. Undo is possible until any of the imported products has sold. Free, with no units used. | 0161 |
| **S5 Migration and catalogue refresh on the import** | Paid migration (T02) is an Ascend operator using the same import under S2, plus Ascend's cleaning and mapping. Catalogue refresh (T24) is the import in update mode: changes side by side, price and stock changes only with the owner's review, product ids kept. T24 shows on Products, offering Smart Setup units or a quote, with "Update manually for free". | none |
| **S6 Pilot offers from our own data** | **T09** best seller: the most net sales over 30 days, stock available, a Shop listing; opens a Promotions campaign for it. **T10** slow stock: stock on hand, listed over 60 days, no net sales in 60 days, the business has at least 60 days of sales, not expired; opens a campaign, or "View stock for free". **T12** ran low repeatedly: 2 or more low-stock crossings in 30 days; offers Stock Watch, and is hidden when Stock Watch is running. Stock Watch's summary gains a "ran low repeatedly" section. All follow round 5's caps (2 a day, 14-day dismissal, owners only, never on the till). | 0162 |

Each step runs the usual loop: PGlite test the migration, live test with ZZ data before it, you run it by hand, live test after, then commit locally.

## 5. Decisions for Collins

1. **Setup prices.** The price book shows "Around GHS 500" (one place) and "Around GHS 1,200" (several places). The PRD treats GHS 250 as the planning average, with each quote deciding the price. Keep 500 and 1,200 as the "around" anchors (recommended, since quotes set the real price), or change them? Migration and place setup show "Priced by quote" with no headline number, until real costs are measured (recommended)?
2. **Operators**: Ascend staff only this round, with field partners using the same grant later (recommended)?
3. **Operator access**: the fixed set in S2, at most 14 days, ending on acceptance (recommended)? Should operators see cost prices? I recommend yes, with entry only and the owner reviewing price changes.
4. **Import format**: CSV first (recommended), or Excel files too? Reading .xlsx adds a parser and the "dangerous spreadsheet" checks the PRD warns about.
5. **Import scope**: products and opening stock only (recommended); customers, invoices and past sales later?
6. **T10**: a normal Promotions campaign, with no commission or custody (recommended)?
7. **T12**: fold it into Stock Watch rather than a new paid product (recommended)?
8. **Design**: the Setup PRD says the choice, upload, review, exception and operator screens still need designing. Build them in the round 5 kit's style now (recommended), and redraw later if you design them in Claude Design? If you've already drawn any, send the link.
9. **Order**: S1 to S6 as listed (recommended), or the free import (S4) first, since it helps every owner straight away?

## 6. Approved (3 December 2026), and what was built

All nine decisions approved as recommended.

### S1 Ask for help, get a quote (done, 3 December 2026; 0159 run on live)

- **0159**: `setup_request` (what should be ready, roughly how many products, where the records are now, places, remote or a visit, town, a note; one open request per offer per business); `request_setup`, `withdraw_setup_request`; `write_setup_quote` and `decline_setup_request` for platform admins only (moderators refused). A quote Ascend writes is an ordinary `ascend_quote` with `scope` (included, not included, what the owner provides, an estimate for this job), `setup_request_id` and `quoted_by`; a new quote cancels the open one; a lapsed quote goes back to Ascend when the owner asks again. Paying it (Balance or directly) accepts the request by trigger; paying gives nobody access. Price book: setup and devices delivered by Ascend (`prepared`), terms and free paths on each; new `setup_migration` and `setup_location`, priced by quote only (amount 0). T02, T03, T06, T08 live (a paused one stays paused).
- **Owner**: `/billing/ask/[sku]` (the request form, where it is, the quote with its scope in the quote sheet, paid, declined with Ascend's reason, withdraw); the catalogue's quote offers open it with their offer rule and show the request's state; the old checkout sends quote offers there unless an order is waiting or just paid; What you have lists "Asked from Ascend"; Get Started links to it. Entry links for the buyer only: Add products (T03, T02) and Where you trade (T08).
- **Control Center**: Setup desk (`/admin/setup`, admin menu): waiting for a quote (oldest first, with the answers), quoted and waiting for the owner (requote), the last 30 days. `/api/admin/setup`.
- Tested: PGlite 32/32 (0159 applied twice, a paused T06 kept paused). Live before 0159, 10/10. After 0159 on live, 31/31: request with its answers and T03 counted; moderator and owner refused at the desk; the admin's quote shown with its scope; ready on the catalogue and What you have; paid from the Balance, request accepted, nobody joined the business; declined with a reason the owner reads; withdrawn, not twice; the desk's last 30 days; audit rows. The ask page at 375 with no sideways scroll, the form first on a phone. ZZ data removed.

### S2 Operator access (done, 3 December 2026; 0160 run on live)

- **0160**: the `setup_operator` role holds `catalogue.manage` and `inventory.manage` only (add and edit products and services, price a product they create, count and receive stock); changing an existing price (`prices.change`) stays with the owner. `setup_assignment`: a platform admin proposes Ascend staff (admin or moderator) for 1 to 14 days once a setup request is paid and being prepared (`propose_setup_operator`, `withdraw_setup_operator`); the owner, holding `external_access.authorize` (not a manager), approves or declines (`decide_setup_operator`) and removes (`revoke_setup_operator`). Approval creates or reopens a membership ending at the end date; removal stops it at once. A trigger keeps the role fixed: only approval gives it, it never turns into another role, and removing an operator from the team ends the assignment.
- **The app holds an operator to a short list** (`lib/authority/operator.ts`), whatever is enforced for the business's own team: pages (Products, Add products, Inventory with count and arrivals, Services, Shop) and routes (catalogue, stock, inventory counts, receipts, expiry, Shop catalogue, services offerings). Anything else sends them to Products or answers 403. Smart Setup is left out (it spends the owner's units). The page check now also runs on Home, Grow, Discover, MOT, Standing and Sponsorship (it changes nothing for the business's own team). Every change an operator makes is written to the audit log under their membership. Their menu shows only their pages, and they are called "Ascend operator".
- **Owner**: the request page and Team (Ascend access, apart from the team list) show who, for how many days, what they can and can never do, and Let in, Not now, or Remove now. **Control Center**: the setup desk's "Paid, Ascend is preparing it" section proposes who does the work and shows each assignment's state.
- Tested: PGlite 28/28 (0160 applied twice). Live before 0160, 9/9 (the owner's pages unchanged; the desk waits for 0160). After 0160 on live, 41/41: a moderator cannot propose, a non-staff person cannot be the operator; proposing gives no access; the owner sees who, how long, can and can never, on the request page and Team; a manager cannot let them in or remove them; let in for 3 days; the operator opens Products with only their pages in the menu, is sent away from Home, Money, Sales, Customers, billing, Team, Reports and Standing, adds a product (in the audit log under their membership), and is refused billing, the bell, customers and Smart Setup; their role cannot be changed to manager; removed, they can do nothing. ZZ data removed.
- Found on the way, not changed: on live a till-only business (no Shop) cannot save products from Add products, because `shop/catalogue` requires `shop.storefront` and the shop group is enforced. Raised with Collins.

### S3 Done, and accepted (done, 5 December 2026; 0161 run on live)

S3 needed a migration after all (the delivery steps are stored), so the free import becomes 0162 and the pilot offers 0163.

- **0161**: `setup_request` gains ready (when, by whom, Ascend's note), correction (when, the owner's words) and delivered (when, by whom). `mark_setup_ready` (platform admin; a paid request still being prepared, not already delivered); `request_setup_correction` (the owner, `business.settings`; only when ready; sends it back); `accept_setup` (the owner; only when ready): records delivery on the order and ends any operator access at once (the assignment is ended as finished, then the membership removed, so it is not counted as removed from the team).
- **The checklist** (`lib/billing/setup-check.ts`) reads the business itself for what was asked: products with prices, the Shop published and products showing, services, the details printed on documents, more than one place; a device says Ascend cannot see it and the owner confirms by accepting. No test sales.
- **Owner**: the request page shows "Ready for you to check" with Ascend's note, the checklist, "It is done, accept the work" (saying the operator's access ends at once) and "Something needs fixing"; then "Ascend is fixing what you asked" with their words; then delivered with access ended. **Control Center**: the setup desk shows each paid job's state, the correction in the owner's words, the checklist, and "Ready for the owner to check" (or "Fixed, ready to check again"). The Offers page no longer marks a setup job delivered; it points to the setup desk.
- Tested: PGlite 18/18 (0161 applied twice). Live before 0161, 7/7. After 0161 on live, 26/26: a moderator cannot mark it ready; the owner sees the note and the checklist read from the business (one product with a price); a manager can neither ask for a correction nor accept; the correction in the owner's words on their page and the desk, the operator still working; ready again; accepted, the order delivered, the assignment ended as finished, the operator refused at once; not twice; Team without Ascend access; the desk shows it accepted. ZZ data removed.
