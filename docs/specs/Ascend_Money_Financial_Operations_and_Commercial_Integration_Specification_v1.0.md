# Ascend Money, Financial Operations & Commercial Integration Specification v1.0

**Date:** 12 December 2026  
**Status:** Proposed for product, design, engineering and finance approval  
**Scope:** Business Web first; owner-facing Ascend App and Business App; POS, Shop, Services, Documents, Inventory, Billing, Reports and Control Center integration  
**Primary market:** Ghana; country-configurable financial and payment rules  
**Governing principle:** You don't need to be an accountant to understand your business's money.

**Dependencies:** AscendSME Financial Foundation Specification v1.0 (07); Payments and Settlement Specification v1.0 (03); Commerce Transaction Core; Identity, Tenancy and Authority; Ascend Business Intelligence PRD v1.0; Automation Engine PRD v1.0; Commercial Simplification & Experience PRD v1.1; Advanced Reporting & Decision Intelligence Addendum; Balance, Billing & Payment Experience Specification v1.0; Inventory Experience & Commercial Integration Specification v1.0; Commercial Opportunity Engine and Offer Catalogue; Business Solutions and Entitlement Provisioning specifications.

**Relationship:** This document extends the Financial Foundation into a merchant-facing operating experience. It does not create another financial ledger, accounting product, PSP integration or paid product tier. It governs Money navigation, interactions and presentation upon approval; canonical financial, payment, billing and inventory objects continue to govern underlying truth. Existing entitlements and free access commitments remain intact. The current build has been reviewed using the supplied Money screenshot, not a code or ledger audit. Proposed new functions are not claims about existing implementation.

## 1. Purpose and product direction

Money is the financial operating workspace for business owners. It should make it easy to see what money has come in, what has gone out, what is owed to the business, what the business owes and what requires action. A merchant should not need accounting training or a paid package to record basic financial activity.

Money is not a bank account, a full general ledger, an accounting statement generator or another sales dashboard. It connects operational records to financial facts, with transparent source and coverage information. Future accounting integrations can use the same foundation without requiring a second entry of the merchant's activity.

| Workspace | Primary question | Ownership boundary |
|---|---|---|
| Sales | What have I sold? | Commerce sales, returns, items and transaction performance |
| Money | What money came in, went out or remains owed? | Financial operational read models and authorized financial actions |
| Documents | What have I invoiced or documented? | Invoice, receipt, credit note and document lifecycle |
| Inventory | What stock do I have and what must I purchase? | Stock ledger, procurement and supplier delivery |
| Billing | What have I paid Ascend and what services do I have? | Ascend commercial purchases, prepaid purchasing value and entitlements |
| Reports | How is my business performing? | Shared metrics, historical reporting and advanced analysis |
| Intelligence | What should I understand or decide? | Paid analysis, monitoring and decision support |

### 1.1 Non-negotiable product rules

- Show useful financial facts before any commercial offer. Basic records, operational reports, ordinary reconciliation, manual expense entry, existing exports and essential warnings remain accessible.
- Distinguish sales, income receipts, expenses, outflows, obligations, settlement and profit. A payment does not imply settlement; an invoice does not imply payment.
- No merchant-sales custody in Ascend at launch. Integrated payment collection is subject to licensed partner approval and country rules. Ascend Balance is separate prepaid service purchasing value, not merchant cash.
- Never add receivables or payables to money movement as though they were cash. Do not add settlement proceeds to already recorded customer payments.
- Display unavailable or incomplete data honestly; never turn an absent value into zero or present incomplete activity as actual profit, bank balance or spendable cash.
- Use one Business ID and one financial source model across channels. All actions must be tenant scoped, permission checked, auditable and idempotent.
- Do not create Money-specific subscriptions or sell access to a merchant's own financial records. Use shared Intelligence, Automation, Payments and professional-service offers.
- Separate purchase entitlement from operating authority. A paid workflow cannot send messages or move funds without its own approved authorization.

## 2. Current-state review and migration decisions

Basis: merchant-supplied screenshot `screencapture-ascend-os-new-netlify-app-money-2026-12-12-03_06_52.webp`. The page displays a global Main location selector while explaining that Money covers all locations. It shows December, November and October filters; four metric cards; and three tabs (Money in and out, Owed to you, You owe).

| Observed | Implication | Required change |
|---|---|---|
| GHS 2,140 recorded cash; GHS 0 confirmed MoMo/card | Payment method is prominent before overall movement | Lead with recorded Money in; retain verification breakdown |
| GHS 1,070 owed to business, one outstanding item | Useful financial priority | Link to actual obligation and eligible collection actions |
| GHS 0 owed to suppliers | Screenshot limits scope to stock deliveries | Retain supplier-only label until broader bills are implemented |
| Open shifts excluded from cash figures | Reconciliation and receipt activity may be conflated | Include eligible recorded receipts independently of shift close; show open-shift status separately |
| Period controls and current outstanding amounts | Flow and point-in-time values can be confused | Explicit period for flows; as-of date for outstanding obligations |
| Two recorded cash receipts: GHS 680 and GHS 1,460 | Sum matches displayed GHS 2,140 | Use as UI regression example, not verified financial truth |
| No obvious expense action or outflow coverage | Business may not see full movement | Add Record expense; indicate incomplete coverage |
| Ascend Balance referenced in Money scope explanation | Blurs Money/Billing boundary | Keep purchasing balance in Billing, link relevant business spend |

The screenshot does not establish that expense recording, bill creation, integrated settlement records or reconciliation are missing from the codebase; it establishes only that they are not visible in this view. The initial engineering audit must inventory existing routes, source types, scope logic, permissions, and posted versus pending amounts before changing projections.

## 3. Information architecture and design

### 3.1 Navigation

Sidebar label: **Money**. Page title: **Money**. Subtitle: **Know where your money comes from and where it goes.**

```text
Money
  Overview                      default
  Transactions                  movement and reconciliation
    All activity / Money in / Money out
    Payments & settlements       conditional view
    Reconciliation               conditional view
  Owed to you                    receivables
  Bills to pay                   payables
```

Use four top-level destinations. Payment onboarding, expense entry, transaction details, invoice actions, bill recording, reconciliation and settlement details are focused dialogs or routes. Do not create a separate Finance navigation tree or paid tab. If no broader bill records exist, keep Bills to pay as the destination but label its current dataset “Supplier balances”; avoid claiming all obligations are captured. The business can discover relevant functionality without tabs proliferating.

### 3.2 Desktop overview hierarchy

```text
Money                                         [ + Record expense ]
Know where your money comes from and where it goes.
Overview   Transactions   Owed to you   Bills to pay
[ All locations ▼ ] [ This month ▼ ]

Recorded money in     Recorded money out     Owed to you       Bills to pay
GHS 2,140             —                     GHS 1,070          GHS 0*
Cash + digital        Coverage incomplete   1 invoice          Supplier scope*
During Dec            During Dec            As of today        As of today

Needs your attention                         Payment status (when relevant)
Outstanding invoice        View invoice      Confirmed / awaiting settlement
Open shifts                Review shifts     Reconciliation exceptions

Money movement (when enough data)            Recent activity
Free in/out trend                            Latest linked transactions

Contextual recommendation (at most one)      View all transactions
```

The example uses the screenshot figures and unknown expense completeness. GHS 0* is a scoped supplier figure, not an assertion that the business has no debts. If the actual dataset differs, use actual records. On desktop use the shared Ascend visual system: white/neutral surfaces, teal primary action, semantic amber for attention and restrained red for verified errors. Use tabular currency figures, plain labels and accessible status text, not color alone. Avoid large blocks of defensive copy; place metric definitions in detail disclosures. Money in/out are not profit indicators, so do not style positive inflow as proof of financial success.

### 3.3 Responsive and role-aware behavior

Mobile owner experience uses a stacked summary, compact scope control, recent activity and one primary expense action. Business Web adds filters, data tables, exports and review capabilities. Dedicated POS surfaces keep financial actions appropriate to the cashier and register: sale payment, refund request, cash movement and shift close. Do not introduce owner upsells during checkout. Hide restricted amounts, counts and links server-side, not just through CSS. Preserve selected scope and period when returning from details; never retain another business's selection or cached data after switching Business ID.

## 4. Overview requirements

The overview prioritizes four cards, a compact attention list, money movement and recent transactions. No mandatory charts on a new account. No invented values to fill empty states.

| Component | Content | Interaction |
|---|---|---|
| Recorded money in | Eligible recorded cash and confirmed incoming external payments; breakdown by method and source | Open filtered Transactions |
| Recorded money out | Posted outward movement within covered sources, including qualifying expenses, supplier payments and refunds | Open filtered Transactions |
| Owed to you | Valid outstanding customer obligations at displayed as-of date | Open receivables |
| Bills to pay | Valid recorded outstanding bills at as-of date; supplier-only if applicable | Open payables |
| Needs your attention | Due/overdue obligations, reconciliation gaps, open shifts, delayed settlement, failed action requiring review | Direct links to resolve; no charge to see critical issues |
| Money movement | Free recorded inflow/outflow time series, when supported | Switch interval, inspect source records |
| Recent activity | Most recent eligible posted movements and separately labeled unresolved payment states | Open transaction detail or full list |
| Payment activation/status | Contextual prompt or concise active-payment operational status | Open shared payment profile flow |
| Intelligence | One contextually relevant insight or offer, only with adequate coverage and authority | Open Finance in Reports or already entitled analysis |

Attention order: material operational or security issue, time-sensitive obligation, ordinary reconciliation, then commercial assistance. Show a short list (suggested maximum three items) with an accessible See all route if required. Do not claim an outstanding invoice is overdue unless due date and cutoff establish that. An open shift is not an error merely because it is still open.

### 4.1 Scope and time

Default owner view is All locations; user may select authorized locations. The global location selector and workspace filter must not silently contradict each other. Where global scope is used by other workspaces, display explicit Money scope in the page header. Changing location filters attributable records only. Business-wide or unattributed records must remain identifiable, included once in permitted consolidated results, and never allocated artificially among branches. Partial-access users cannot infer hidden business-wide amounts from a total.

Use shared date control (This month, Last month, Last 30 days, custom range, or other released periods). Store timestamps in UTC; derive periods using business time zone and country configuration. For Ghana, display GHS and business-local dates. Use half-open date intervals in computation to prevent boundary duplication. Flow metrics use event-effective dates within selected period. Receivables and bills are explicitly as of today by default even when reviewing past movement, or as of a selected historical cutoff where historical projections are supported. If historical balances cannot be reconstructed accurately, do not offer that view. Display both time bases next to their values.

## 5. Financial metric contract

Use the shared Financial Foundation and Intelligence metric registry. These are proposed presentation contracts to validate with finance and domain owners. Use integer minor units, currency code and explicit rounding rules; aggregate currencies separately absent approved conversion policy. Source records are authoritative; the UI is not a financial calculation engine.

| Metric | Inclusion | Exclusion / caveat |
|---|---|---|
| Recorded money in | Posted eligible cash receipts, confirmed external digital receipts, other recorded external inflows classified by type | Pending attempts, duplicate entries/allocations, internal transfers, PSP settlements already represented by receipts, unverified events represented as confirmed |
| Recorded money out | Posted eligible outward payments, refunds, supplier payments, fees and other recorded external outflows classified by type | Unpaid bills, duplicate expense/payment records, internal transfers, already represented settlement deductions |
| Net recorded movement | Recorded money in minus recorded money out, same scope and period | Not cash balance, profit or fully reconciled bank position; suppress when material coverage is insufficient |
| Cash recorded | Eligible merchant-recorded cash receipts; include eligible open-shift transactions | Separate from physically counted cash or reconciliation result |
| Cash reconciled | Cash amounts supported by completed till reconciliation | Not a second incoming receipt; not all business cash accounts |
| Provider-confirmed receipts | Successful verified incoming payments, gross or net as explicitly defined | Pending/unknown attempts, settlement duplicates; refunds separately tracked |
| Awaiting settlement | Provider-supported unpaid settlement obligations, net/gross basis clearly labeled | Not additional income or necessarily immediately available funds |
| Settled amount | Provider-confirmed settlement amount on settlement date | Not additional customer receipt; separate settlement view |
| Receivables | Valid issued obligations less effective credits and confirmed applied payments at cutoff | Drafts, void obligations; disputed balance separately identified |
| Payables | Valid recorded bills less confirmed payments and effective credits at cutoff | Unapproved drafts; scope explicitly disclosed |
| Recorded expense | Classified expense recognition from eligible source, according to approved policy | Stock asset purchase, prepaid value, owner drawings and liabilities not automatically operating expenses |
| Gross margin estimate | Eligible net sales less reliable cost of goods sold for covered lines | Not net profit; disclose cost coverage, tax and return policy |

### 5.1 Movement versus receipts and bank cash

Money in/out in the initial release is a **recorded external movement view**, not a bank statement. Treat receipt at PSP confirmation as recorded incoming business activity under the approved metric policy, even if settlement remains pending. A settlement into a bank account is a movement between payment clearing and merchant destination, not a new external receipt. In the settlement detail, show gross payment, deducted fee/refund adjustments, net settlement and actual provider state. If fees are shown in Money out, record each once and do not also subtract them a second time through netted receipts. Finance must approve a consistent gross receipt plus separately classified fees policy (recommended for transparency) or equivalent reconciled representation before launch. Internal cash-to-bank deposits, location cash transfers and movements between merchant accounts should be separately classified and excluded from external inflow/outflow totals.

### 5.2 Coverage and quality

Each metric response must carry definition version, scope, currency, effective date range/as-of, computation time, source watermark, covered source types, sync state and quality state (`sufficient`, `partial`, `stale`, `insufficient`, `unavailable`). Show source coverage in concise disclosures. Zero means the covered dataset has no qualifying value; unknown means it cannot be established. For example: “No expenses recorded” is different from “No expenses incurred.” Use “Recorded money out: GHS 0” only if there are no posted movements in the named scope, paired with a warning if completeness is unknown. Use an em dash glyph or “Not enough records” when calculation cannot be supported. Do not hide records due to data quality; show the records and flag the limitations. Forecasting and profitability offers require report-specific readiness checks. Offline sources and late reversals can invalidate aggregates; publish corrected version with effective date and as-of metadata, not silent rewrites of previously issued report snapshots.

### 5.3 Worked reconciliation scenarios (illustrative, GHS)

| Scenario | Expected result |
|---|---|
| Cash receipts 680 and 1,460, no duplicates | Recorded money in 2,140; open shift receipt still visible, reconciliation status separate |
| Invoice 1,070 unpaid | Receivable 1,070; no money in until recorded payment |
| Customer pays 100 by PSP; 2 fee; 98 settled | Money in 100; eligible fee out 2 once; settlement 98; no additional 98 income |
| Invoice 500; confirmed allocation 200; pending attempt 100 | Outstanding 300; pending attempt shown separately |
| Stock delivery 400 on credit, pay 150 | Payable 250; money out 150; stock/cost and liability distinct |
| Owner adds 500 personal capital | Other inflow 500 where recorded; not sales revenue or profit |
| Merchant transfers 200 cash to own bank | Internal movement; no change to external money in/out |
| Merchant tops up Ascend Balance 100, buys service 60 | External outflow 100 when linked as merchant-funded; prepaid consumption 60 tracked/classified without another external outflow; 40 prepaid remains, not available merchant cash |
| Direct Ascend package payment 2,000, implementation pending | Business cash outflow 2,000 where linked; no assumption that full amount is recognized operating expense or service delivered |
| Refund 20 after original receipt 100 | Original receipt stays 100; qualifying refund out 20 on effective refund date; linked to original, no double netting |

Cross-domain accounting classification and recognition timing are subject to approved policy. These examples define operational visibility, not tax or accounting advice.

## 6. Transactions workspace

Provide one searchable financial activity projection referencing source objects. It must not merge independent financial ledgers or duplicate source events. Default sort by latest effective activity date; provide date range, location, direction, method, counterparty, category, source and status filters. Offer search by reference, invoice, receipt or supported counterparty. Use server-side filtering and cursor pagination; allow export of authorized underlying records. Show only permitted details. Show source and payment verification without exposing provider secrets.

| Column | Default display |
|---|---|
| Date | Effective date and time, business-local |
| Activity | Plain event label and linked business transaction |
| Counterparty | Customer, supplier or other authorized label |
| Method | Cash, MoMo, card, bank, other recorded method |
| Status | Recorded, provider confirmed, pending, failed, reversed, refunded or reconciliation needed |
| Amount | Signed movement where applicable; obligation/settlement rows clearly distinguish non-flow amounts |

Detail panel: reference, original source, verification level, effective and recorded timestamps, amount/currency, direction, category, attributed location, counterparty, allocation, linked document/payment/settlement, attachments, audit/correction history and permitted actions. Allow download or export, request correction, match to an existing obligation, or initiate domain-owned refund only where authorized. Do not allow direct editing of provider-confirmed money amount or settlement status. Show pending activity separately from posted totals. Unknown PSP state must trigger resolution, not a second payment attempt.

### 6.1 Reconciliation views

Within Transactions provide scoped views for shift reconciliation, payment matching and settlement reconciliation when supported. Reconciliation is foundational and free; advanced exception trends are Intelligence. Show expected versus counted cash, shift state, discrepancies, actor and completion time. Expected cash follows POS rules (opening float, cash receipts, cash refunds, authorized till movements). Reconciliation variances are not automatically expenses or proof of wrongdoing. Corrections require controlled posting with reason. Settlement matching uses provider identifiers and fee/adjustment breakdown; mismatches enter an exception queue. Never force a match merely to balance the screen. Future bank integrations remain optional and outside initial scope.

## 7. Record expense and other money activity

The primary action is **+ Record expense** for permitted owners and managers. Existing accounting-like categories should be reused; do not create a second expense schema if Office or another domain already owns the record. Implement a shared financial command adapter and route all relevant interfaces to it.

### 7.1 Merchant flow and exact copy

| Step | Interface |
|---|---|
| Start | “Record expense” / “Keep track of money you spend on your business.” |
| Amount | “Amount (GHS)” / positive value in supported currency, validated minor units |
| Category | “What did you pay for?” / Stock and supplies, Transport and delivery, Rent and utilities, Staff expenses, Marketing, Other; business-defined categories where supported |
| Timing | “When was it paid?” / default today, editable where authorized |
| Method | “How did you pay?” / recorded cash, MoMo, bank, card or other supported method |
| Location | “Which location is this for?” / selected location, business-wide or unknown as allowed |
| Optional | Supplier/payee, note, reference, receipt attachment |
| Review | “Record this expense” / show amount and clarify that no payment is initiated |
| Success | “Expense recorded.” / View transaction; edit via authorized correction |

If the business has not paid yet, route to Record bill rather than recording a cash outflow. If an existing supplier bill or posted stock payment matches, suggest linking instead of re-entering. If payment method is merchant-entered, label as recorded, not provider-confirmed. Distinguish costs of stock purchases from operating expenses through source classification. A lightweight Record money in action may be available in Transactions for non-sales receipts (capital contribution, other recorded income, reimbursement) with explicit categories and duplicate checks. It must not replace sale entry or create revenue automatically.

### 7.2 Integrity and corrections

Validate amount, currency, tenant, location, category, permissions, effective date, attachment type and allowed source action on server. Check likely duplicates with source ID, reference, amount/time/counterparty signals; block exact duplicate source postings, allow legitimate equal-value expenses after review. Client retry uses idempotency key and payload hash. Drafts may be edited; posted movements require audited correction/reversal/replacement rather than destructive edits. Period-closed changes require authorized adjustment policy. Receipt upload is optional, private, malware scanned and access-controlled. Attachment does not confer verification automatically. Preserve original source and audit trail. If offline recording is supported, clearly mark unsynced records and reconcile later without duplication; do not imply an unsynced amount is centrally confirmed.

## 8. Owed to you: receivables and collections

The receivables view is designed to help the owner collect money, not just read a list. Show total outstanding, overdue (if due dates exist), due soon and disputed where relevant. Use an as-of label. Search and filter by customer, document, due date, location, status and aging buckets. Do not count drafts or canceled invoices. Include partial allocations, deposits against bookings and other valid obligations where the canonical Commerce domain supports them; avoid duplicating invoices and sales obligations representing the same debt.

Default row: customer, invoice/reference, due date, outstanding amount, state and available action. Detail shows original amount, credits, payments, outstanding balance, pending attempts, allocation history and linked Documents. Actions: View invoice, Record payment (manual), Share payment link (where active), Send reminder (existing basic/manual path), Request correction or mark dispute via authorized domain action. A payment record reduces an obligation only after valid allocation. Unallocated receipts remain visible but cannot arbitrarily reduce a balance. Overpayments use the approved customer-credit/refund policy; never create negative outstanding as a collection amount.

### 8.1 Automation integration

When an authorized user repeatedly follows up or explicitly asks for recurring reminders, surface one relevant prompt: **“Spend less time chasing payments.”** / “Choose when Ascend should remind customers about unpaid invoices.” / **Review automation**. Existing weekly invoice reminders and basic/manual reminders remain accessible according to their existing terms; message costs and channel eligibility remain disclosed. Use shared `automation.invoice_followup` and `automation.template_pass` rather than introduce another Get Paid Faster offer. Existing Get Paid Faster entitlements remain honored. Purchasing automation is not permission to send. Configuration must specify recipients, business scope, cadence, quiet hours, approved message content, costs, budget and stop rules. Recheck payment, dispute, due date, contact eligibility, permissions and remaining budget immediately before sending. Stop on payment or dispute; hold if payment state is uncertain. Provide pause and stop. Never promise collection success.

## 9. Bills to pay: obligations beyond suppliers

Extend existing supplier obligations progressively. Phase one preserves the supplier delivery and payable records from Inventory/Procurement. Phase two adds manually recorded bills from approved operating categories and links relevant Office/Procurement records. Support due date, amount, currency, counterparty, business/location attribution, original source, status, partial payments and credit adjustments.

| Status | Meaning |
|---|---|
| Draft | Not yet posted or approved |
| Outstanding | Valid amount owed |
| Partially paid | Confirmed allocations reduce balance |
| Overdue | Remaining balance past recorded due date |
| Disputed | Requires investigation, shown separately |
| Paid / canceled | No remaining obligation within approved policy |

Bill list shows supplier/service provider, reference, due date, outstanding amount and status. Detail provides record payment, link existing transaction, attach supporting document and correction actions. Record payment records a past external payment; it does not transfer money. No supplier payout or automatic debit at launch. Any future initiation of actual payout requires licensed partner support, appropriate approval, amount and destination checks, risk controls, and separate product authorization. Do not expose non-operational methods. Scheduled reminders may use Automation only with approved workflow, but basic due dates and overdue facts remain free.

### 9.1 Avoid double recording

Receiving a supplier delivery on credit creates the appropriate canonical obligation, not a cash outflow. Paying it records an outward movement and reduces the obligation once. Receiving stock and recording supplier payment must use references to the same underlying procurement flow. A manually entered bill matching an existing supplier payable should suggest reconciliation, not create another liability. Multiple invoices or installments may share a payment via allocations; allocate no more than payment amount. Track adjustments and reversals explicitly. No deletion of stock movements as a side effect of bill cancellation; domain owners coordinate corrections.

## 10. Integrated payments and settlements

Money is the owner-facing home for payment management, while payment acceptance remains available in the relevant selling and document experiences. Use the shared Merchant Payment Profile and provider-neutral Payment API. Do not create another payment provider integration or payment ledger for Money.

### 10.1 Activation and visibility

| Profile state | Merchant-facing experience |
|---|---|
| Not activated | “Give your customers more ways to pay.” / Activate payments; only show supported methods and eligible users |
| Application incomplete | Continue payment setup; indicate required information without exposing sensitive evidence |
| Under review | “Your payment application is being reviewed.” / View status |
| Approved | Show enabled payment methods, recent confirmed receipts and settlement status |
| Restricted or suspended | Explain affected methods and appropriate review/support path; preserve authorized financial history |
| Provider unavailable | Show affected service, freshness and recovery guidance; do not mark payments successful |

The activation path is independent of core business onboarding: prefill authorized Business ID information, collect additional required verification data securely, validate settlement destination and submit to licensed payment partner. Partner approval determines eligibility, methods and restrictions. No claim that Ascend verification itself authorizes regulated payment services. Show MoMo, card, payment links, QR or other methods only when approved, provisioned and operational. Cash recording remains available independent of activation. No automatic transfer of customer sales into Ascend Balance.

### 10.2 Payment management

Use conditional Payments & settlements view under Transactions. Show payment amounts, method, provider confirmation status, reference, related commerce/document object, fees where known, refunds/reversals and settlement association. Pending and unknown payments are displayed separately from confirmed incoming movement. A manual MoMo or bank transfer recorded by the merchant remains merchant-recorded unless independently confirmed. Never represent a screenshot or user assertion as a verified provider event.

Settlement summary displays amount awaiting settlement (where provider supplies it), latest completed settlement, failed or delayed settlement requiring attention and destination masked appropriately. Detail shows settlement date, currency, linked payment batch, gross receipts, fee and adjustment amounts, net amount, provider reference and reconciliation result. Avoid promises about settlement times unless supported by partner terms. Where a provider does not provide settlement data, show “Settlement information unavailable” rather than zero pending settlement.

### 10.3 Refunds and payment exceptions

Refund initiation occurs through the canonical payment/commerce workflow with original payment, remaining refundable amount, reason, role authorization and confirmation. A merchant may request a refund but cannot directly set a provider-confirmed refund status. Wait for authoritative provider confirmation, record pending/failed state and reconcile reversals. Partial refunds must not exceed eligible amount across concurrent requests. Do not mark an invoice unpaid, restock goods or reverse revenue indiscriminately; coordinate allocation, document credits, inventory returns and commerce corrections according to source policy. An unknown payment or refund remains unresolved until provider status reconciliation, not automatically retried through another provider. No double debit or refund.

## 11. Commercial integration without additional packages

Money uses the Commercial Opportunity Engine (COE), the same entitlement and quote checks as Reports and Billing, and the existing commercial delivery infrastructure. It is not a commercial storefront. One relevant recommendation at a time in a given task context; suppress irrelevant, dismissed, unavailable, already purchased or unsupported offers. If an existing entitlement covers the intended analysis or workflow, present the included benefit rather than a purchase prompt. Do not place upsells in critical reconciliation, payment resolution, receipt or security flows.

| Need / signal | Relevant assistance | Placement and free alternative |
|---|---|---|
| Eligible merchant accepts only recorded payments | Shared payment activation (existing T05 context) | Overview or Payments view; cash and manual recording remain |
| Repeated eligible invoice follow-up | Shared Automation (existing T13 context) | Receivables detail; manual/basic reminders remain |
| Sufficient sales and cost records | Financial analysis in Ascend Intelligence | Overview or Finance in Reports; basic records and export remain |
| Persistent outstanding receivables, sufficient history | Receivables aging/collection priority analysis | Owed to you; current invoices and due dates remain free |
| Owner wants cash-flow forecasting | Shared Intelligence; show readiness first | Money or Finance in Reports; recorded movement remains free |
| Complex reconciliation request | Assisted reconciliation or qualified professional assistance, if released | Explicit request or unresolved issue; basic reconciliation remains free |
| Repeated expense categorization or regular bills | Approved workflow or bookkeeping assistance | Contextual task; manual entry remains free |

Use existing offer IDs where supported; engineering must resolve canonical identifiers against registry rather than create duplicates. COE records recommendation source, readiness, entitlement status, consent and suppression reason. Commercial outcomes should be measured separately from operating metrics. Do not infer a need to purchase finance products merely because turnover is high or balances are low. Avoid financial pressure, guaranteed profit or debt-recovery claims. Essential security and financial exception notices must never be subject to upsell eligibility.

### 11.1 Ascend Intelligence

One standard Intelligence Pass across the business, as established by Commercial Simplification v1.1. Proposed test price GHS 60 / 30 days; no production price is approved by this document. Do not introduce a Money Watch subscription or separate Finance pass as a general discovery option. Honor existing contracts and reports. A merchant explicitly requesting a specific eligible analysis may purchase a one-time snapshot under approved terms. All purchased snapshots remain accessible after entitlement expiry. Standard included analyses do not incur extra AI query charges.

| Accessible financial facts | Advanced analysis, when supported |
|---|---|
| Recorded money in/out, basic trends | Expense patterns and drivers |
| Payment and settlement history | Payment method economics and advanced reconciliation analysis |
| Customer obligations and recorded due dates | Receivables aging, collection priorities and scenario planning |
| Supplier bills and payments | Working capital analysis and obligations outlook |
| Product costs and recorded sales | Product/category gross margin, cost coverage and sensitivity |
| Source records and basic exports | Cash-flow forecasts, pricing scenarios and Business Decision Review |

Report definitions must be shared with Reports Finance, Business Pulse and Ascend Assistant. No generative calculation of financial totals; AI explains approved metrics with source links, period, coverage and limitations. Cash-flow forecasts distinguish assumptions, estimated future receipts and known commitments. Do not display a forecast as an account balance or guarantee future performance. Where insufficient coverage exists, show how to improve records without requiring purchase. If a previously purchased report cannot be generated because of insufficient data or service failure, follow the existing refund/recredit policy and provide actionable explanation.

Suggested contextual copy: **“Understand the money behind your business.”** / “Explore margins, spending patterns and cash-flow insights with Ascend Intelligence.” / **Explore insights**. For an entitled user: **View financial insights**. If analysis is not ready: **“Add product costs and record expenses to understand profitability.”** Never paywall basic cost entry or source records.

### 11.2 Professional services and managed packages

Allow the merchant to request accounting, bookkeeping, tax or reconciliation assistance where operational and provided by appropriately qualified professionals. Quote clear scope, delivery dates and costs. Do not imply professional advice is automated or that purchasing access guarantees compliance. Use the Professional Services Ecosystem for provider verification, engagement and scoped access. Use the Business Solutions package grants for included reporting, setup, training or assisted services. Do not request payment again for covered benefits. Temporary support access must be owner-approved, scoped, audited and revoked on completion. Payment onboarding and settlement destination authority cannot be delegated to setup operators simply because a package includes payment assistance.

## 12. Shared architecture, logical contracts and integration

Money is a projection and command surface over shared financial domains. Reuse canonical Business ID, Location ID, Customer ID, Supplier/counterparty reference, source transaction and allocation IDs. Do not copy balances into mutable product tables. The owning domain writes source events; Financial Foundation projects normalized facts; Money and Reports read versioned views. Use transactional outbox or equivalent reliable source publication, idempotent consumers and reconciliation checks. Corrections propagate to affected projections while retaining audit references.

```text
POS / Shop / Services / Documents / Inventory / Office / Payments / Billing
                         | authorized source facts
                 Financial Foundation
                         | canonical projection + metric registry
          Money / Reports / Business App / Assistant / Evidence
                         | scoped commands back to owning domain
          Reconciliation / Allocation / Expenses / Bills / Payment API
```

### 12.1 Logical contracts (not prescribed physical schemas)

| Object / projection | Required attributes |
|---|---|
| FinancialActivity | business_id, activity_id, source_domain, source_id, source_event_id, effective_at, recorded_at, currency, amount_minor, direction, class, location_scope, counterparty_ref, verification, status, reversal_ref, posting_version |
| Obligation | business_id, obligation_id, type, source_ref, original_amount_minor, credits_minor, allocated_amount_minor, currency, due_at, scope, status, as_of, disputed flag |
| Allocation | allocation_id, obligation_ref, payment_ref, amount_minor, currency, effective_at, state, reversal_ref |
| Expense or Bill | source_ref, approved classification, amount/currency, date, scope, counterparty, status, supporting attachment refs, linked payment/obligation |
| Reconciliation | reconciliation_id, source refs, expected and observed values, currency, variance, state, approver, evidence refs, audit trail |
| Payment and Settlement | reuse Payment Core and provider account references; authoritative statuses, method, fees, related allocations and reconciliation state |
| MetricResult | metric_key, definition_version, scope, period/as_of, value or null, currency, coverage, freshness, source refs, quality state |

Stable uniqueness on source domain, business, source event and posting role prevents duplicate consumption. An event may legitimately produce several distinct roles (e.g., receipt and fee); they must not collide or double count. Validate currency and authorization before allocating. Concurrent allocations or refunds require transactional locking/optimistic version checks and limits. Record append-only reversal/correction relationships. Finance reconciliation jobs compare projection totals with source systems by business, currency, location and period. Alert on differences and suspend affected unreliable calculations rather than quietly overwrite facts.

### 12.2 Proposed API responsibilities

These logical routes are examples for implementation mapping, not a claim about current endpoints. Prefer existing services and version contracts. All operations authenticate user, resolve tenant and enforce server-side permission and location scope.

| Operation | Contract |
|---|---|
| Get overview | Scope, period, optional as-of; returns metric results, attention items, coverage and source links |
| List activity | Cursor, scope, dates, filters, search; returns stable authorized rows and status metadata |
| Get obligation | Canonical reference and cutoff; returns balances, allocations, disputes and available actions |
| Record expense | Validated payload, source/ref and idempotency key; returns record and projection status |
| Record bill | Validated draft/post request, explicit amount due, counterparty and due date |
| Record/allocate payment | Domain-owned command, available amount, currency, expected version and source evidence |
| Request correction/refund | Reason, source ref, authority, expected version; controlled workflow response |
| Payment profile/status | Partner-supported methods, approval, risk state and masked destination |
| List settlements/reconciliation | Provider and authorized location/business scope; source traceability and quality |
| Export | Same authorized dataset, filters, definitions and currency as UI; secure delivery |

Use decimal-to-minor-unit validation; reject unsupported precision, negative entry amounts where disallowed and invalid date/currency combinations. Outbound provider calls must not occur as part of ordinary record expense or bill entry. Projected results may lag writes: show success of accepted command separately from “Updating totals”; expose retry and reconciliation path rather than ask the merchant to re-enter.

## 13. Authority, security and Control Center

Proposed logical permissions must be mapped to existing role registry: view money summary, view transaction detail, record expense, create/approve bill, record/allocate payment, view receivables, send reminder, reconcile shift, reconcile settlement, request/approve refund, export financial records, view/manage payment profile, change settlement destination, purchase services, configure/approve automation. Commercial entitlement is not a permission grant.

| Role | Default responsibility (subject to business configuration) |
|---|---|
| Owner | Authorized business-wide financial visibility, approval and payment profile control |
| Manager | Assigned location records, expense and bill actions within approved authority |
| Cashier | Own register/shift payment operations; no default consolidated finances or settlement destination changes |
| Finance role | Delegated reconciliation, obligations and exports; additional authority explicitly granted |
| Ascend support/operator | Minimum scoped diagnostics or merchant-approved implementation access; no unrestricted financial mutation |
| Internal finance/risk | Controlled reconciliation and provider exception operations with maker-checker approval where required |

Settlement destination changes require strong reauthentication, owner confirmation, risk checks, audit and partner verification. Never expose full account details, verification documents or provider credentials in ordinary Money views. Enforce tenant isolation for exports, cache keys, background jobs, attachment URLs, support sessions and analytics. Avoid logging sensitive raw financial details unnecessarily. Financial records and evidence retention follow approved legal and contractual rules; do not silently delete posted history. Record sensitive actions and internal access with actor, authority, timestamp, reason and affected references. Existing audit and essential security features remain accessible without paid services.

Control Center should provide exception queues for unmatched payments/settlements, duplicate or unallocated events, overdue provider states, projection divergence, manual recording corrections, reconciliation discrepancies and unauthorized access attempts. Separate platform commercial economics from merchant money. Monitor PSP confirmed volume, settled amount, fees, agreed revenue share, operational failures and support burden; do not present merchant TPV as Ascend revenue. Control Center does not become a tool for staff to freely rewrite customer balances. Any exceptional correction is approved, sourced, logged and reconciled.

## 14. Interface copy, states and accessibility

| Situation | Recommended copy / action |
|---|---|
| No movement yet | “Your money activity will appear here as you record sales and payments.” / Record expense or view Sales as relevant |
| Missing expense records | “No expenses recorded yet.” / Record expense; distinguish unknown actual spending |
| Incomplete source coverage | “Based on records available in Ascend.” / View coverage |
| Open shift | “Some cash is awaiting shift reconciliation.” / Review shifts |
| Outstanding payment | “GHS 1,070 awaiting payment.” / View invoice (only if supported by source) |
| Pending digital payment | “Payment not confirmed yet.” / Check status |
| Confirmed but unsettled | “Payment received. Settlement pending.” / View settlement |
| Settlement data absent | “Settlement information unavailable.” / View payment details |
| No supplier balance | “No outstanding recorded supplier bills.” |
| Historical view | “Money movement: [period]. Outstanding amounts: as of [date].” |
| Limited location scope | “Showing your authorized locations.” |
| Unavailable analysis | “More complete records are needed for this analysis.” / Improve records |
| Entitled intelligence | “View financial insights.” |
| Expense saved | “Expense recorded.” / View transaction |
| Record action failure | “This record could not be saved. Check its status before trying again.” |
| Restricted user | “You do not have permission to view this information.” |

Use currency formatting consistently, readable numerals, accessible keyboard navigation, focus management, responsive tables, descriptive form errors and text equivalents for charts. Avoid color-only indicators and horizontal overflow on small screens. For net recorded movement, use neutral label with signed value; negative movement is not necessarily a loss. Keep financial explanations accessible at point of need. Loading, stale, error, partial and empty states must be distinct. Never display zeros while loading. Payment and expense actions require review where consequential; a display mockup must not be mistaken for an executable action.

## 15. Delivery roadmap and release gates

| Epic | Deliverable | Release gate |
|---|---|---|
| M0 | Audit existing Money routes, canonical event sources, payment status, cash shift logic, location scope and obligation metrics | Domain owners approve metric definitions; identify existing functions and gaps |
| M1 | Money Overview, four-tab navigation and scope/date controls | Existing numbers reconcile by named scope; no source write changes required |
| M2 | Transactions, source drill-down, filters, exports and reconciliation access | No duplicate events; permission and pagination tests pass |
| M3 | Record expense and existing payment allocation actions | Idempotency, duplicate checks, corrections and coverage validated |
| M4 | Actionable receivables and Bills to pay | Partial allocation, disputes, supplier coverage and due dates verified |
| M5 | Payment profile activation and settlement visibility where available | Partner/regulatory approval and security/reconciliation readiness |
| M6 | Contextual Intelligence and Automation | Shared entitlement parity, readiness and safe workflow execution |
| M7 | Cross-channel parity, support, observability and staged rollout | Regression checks, rollback tested, product/finance sign-off |

Prioritize M0–M2 immediately. M3 and M4 may leverage existing domain commands where already implemented. Do not postpone basic financial visibility for advanced forecasts, payment integrations or full accounting. Use independent feature flags for presentation, new expense/bill writes, payment enablement and commercial offers. Preserve legacy links and current routes until parity is confirmed. Redirect Money in and out to Transactions, Owed to you to the receivables view, You owe to Bills to pay with supplier scope. Preserve exports and historical access. Roll back presentation without reversing genuine financial events or revoking entitlements. Reconcile baseline and new projection outputs against representative multi-location and single-location merchants before expanding rollout.

## 16. Measurement and commercial validation

Primary product outcomes: active operating businesses with reliable financial records; frequency of Money visits; completion of expense recording; percentage of valid receipts linked to source transactions; receivables reviewed and correctly allocated; reduced unresolved reconciliation exceptions. Measure time to find a specific transaction or due amount, error correction frequency, support contacts and owner comprehension of recorded vs confirmed vs settled.

Commercial measures: eligible payment activation conversion, successfully provisioned merchants, confirmed payment volume (not revenue), contracted PSP revenue and margin, Intelligence offer acceptance and repeat purchase, approved automation activation and attributable delivery costs. Track outcomes without suggesting reminders caused all payments. Compare cohort outcomes or controlled tests when feasible. Do not optimize offer clicks at the expense of accuracy, user trust or financial completion rates. Use data minimization in telemetry; avoid raw financial amounts in generic product analytics unless authorized and necessary.

Pricing is inherited from approved commercial offers; GHS 60 Intelligence and GHS 40 Automation are existing test hypotheses, not final prices. Payment economics depend on signed PSP agreements. No new merchant charge for viewing payment status, basic receipts, ordinary reconciliation, existing records or free exports. Commercial actions must display exact cost, scope and funding before approval.

## 17. Engineering and product acceptance scenarios

| ID | Scenario | Expected result |
|---|---|---|
| MO01 | Owner opens Money | Overview first; four clear destinations |
| MO02 | Global location is Main, Money is consolidated | Explicit All locations; no hidden filter contradiction |
| MO03 | User restricted to one branch | No unauthorized totals, records or inferred counts |
| MO04 | Business-wide bill has no location attribution | Included once in permitted consolidated totals; not assigned to arbitrary branch |
| MO05 | Select November for movement | Receivables as-of label remains explicit; no misleading period mix |
| MO06 | Historical obligation snapshot unsupported | Historical as-of option unavailable with explanation |
| MO07 | Two valid cash receipts 680 and 1,460 | Recorded inflow 2,140 in scope |
| MO08 | Cash receipt in open shift | Receipt visible; reconciliation separate |
| MO09 | Close same shift | No second cash inflow |
| MO10 | Duplicate event replay | Projection unchanged after first valid posting |
| MO11 | Digital payment pending | Pending visible but excluded from confirmed receipts |
| MO12 | Merchant records manual MoMo | Label recorded, not PSP-confirmed |
| MO13 | Provider confirms existing payment | Verification updated; no duplicate receipt |
| MO14 | PSP settlement 98 from receipt 100 less fee 2 | Receipt counted once; fee once; settlement separate |
| MO15 | Settlement data missing | Unknown/unavailable, not zero pending |
| MO16 | Internal cash-to-bank transfer | Excluded from external movement |
| MO17 | Owner capital contribution | Other inflow, not sales or profit |
| MO18 | Missing expenses | Coverage incomplete; no claim of zero actual expenses |
| MO19 | Recorded inflow/outflow data complete for named scope | Net recorded movement shown with clear definition, not profit |
| MO20 | Different currencies present | Separate aggregates unless approved conversion |
| MO21 | Record expense succeeds | Single posted record; no money transfer initiated |
| MO22 | Retry expense request after timeout | Same idempotency key returns original result |
| MO23 | Expense matches supplier payment source | Link or review; no duplicate outflow |
| MO24 | Unpaid expense entered | Route to bill/obligation instead of posted payment |
| MO25 | Correct posted expense | Controlled reversal/replacement with audit |
| MO26 | Unauthorized correction in closed period | Rejected; approved adjustment path available |
| MO27 | Receipt attachment uploaded | Private, validated access; no automatic verification uplift |
| MO28 | Invoice 500, confirmed payment 200, pending 100 | Outstanding 300, pending shown separately |
| MO29 | Unallocated customer receipt | Receipt recorded, obligation not arbitrarily reduced |
| MO30 | Two concurrent allocations exceed receipt | Reject excess, preserve valid allocation |
| MO31 | Invoice paid during reminder scheduling | Suppress next applicable reminder |
| MO32 | Invoice disputed or contact consent revoked | Suppress relevant automated communication |
| MO33 | Supplier delivery 400 on credit | Payable 400, no external money out yet |
| MO34 | Pay 150 against supplier bill | Payable 250, outflow 150 once |
| MO35 | Supplier-only data exists | Label supplier scope; do not claim no other bills |
| MO36 | Ascend Balance top-up 100 and service consumption 60 | One external outflow 100 if linked; no double outflow for consumption |
| MO37 | Direct package payment awaiting delivery | Payment/outflow separate from service fulfillment and expense recognition |
| MO38 | Refund request pending | No confirmed refund before authoritative state |
| MO39 | Partial refund confirmed | Linked correction, correct allocation and movement, no excessive refund |
| MO40 | PSP unknown payment state | Status resolution before retry; no cross-provider double charge |
| MO41 | Payment partner unavailable | Accurate status; no success claim or unavailable payment method |
| MO42 | Cashier attempts settlement destination change | Server rejects; owner approval and risk flow required |
| MO43 | Existing Intelligence entitlement | Included analysis opened, no duplicate charge |
| MO44 | Inadequate product cost data | Margin analysis not sold as ready; coverage guidance shown |
| MO45 | Existing Get Paid Faster contract | Preserve original purchased rights and renewal terms |
| MO46 | Automation purchased but not authorized | No reminder sent until separate approval |
| MO47 | User dismisses contextual offer | Suppression respected; core workflow unaffected |
| MO48 | Export filtered transactions | Same authorized period/scope/currency; source-linked records |
| MO49 | Tenant switches with cached data | No previous business records displayed |
| MO50 | Offline transaction later syncs | Recorded once, freshness and verification updated |
| MO51 | Projection/source mismatch | Exception raised; affected metrics flagged, no silent override |
| MO52 | UI rollback after new financial postings | Posted events and entitlements retained, legacy routes still work |

## 18. Open decisions and final governance

Before production, approve metric classification and gross/net representation; verify current open-shift exclusion, actual expense and bill coverage, provider capabilities, settlement data and existing reconciliation workflows. Confirm the approved treatment of Ascend Balance funding and consumption, direct commercial purchases and refunds in merchant projections with finance. Decide whether historical obligation snapshots can be supported reliably. Confirm permissions, receipt attachment retention, jurisdiction-specific payment obligations and commercial offer scope. Do not claim these approvals have occurred.

This specification preserves one Financial Foundation, one Payment Core, one commercial entitlement infrastructure and one business identity. Money provides a simple operating experience; Reports provides the analytical workspace; Intelligence provides paid depth; Billing manages purchases from Ascend. No new standalone finance subscription, separate wallet or accounting ledger is authorized.

**Final experience principle:** Show the money first. Explain its source. Help the owner take the next useful action. Reveal complexity only when required.
