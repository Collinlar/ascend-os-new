# Ascend Advanced Reporting & Decision Intelligence Addendum v1.0

**Status:** Proposed amendment for approval, not a production commitment  
**Date:** 3 December 2026  
**Primary dependency:** Ascend Business Intelligence PRD v1.0  
**Related specifications:** Master Platform PRD v5.0; Business Enablement & Commercial Architecture v3.0; Commercial Opportunity Engine v1.0; Commercial Trigger & Offer Catalogue v1.0; Balance, Pricing & Commercial Entitlements v2.0; Assistant & AI Architecture v1.0; Automation Engine v1.0; Bulk Setup & Self-Service POS Addendum v1.0.

## 1. Decision and scope

Ascend Reports is a first-class merchant experience within Ascend Intelligence. On-demand analytical reporting becomes an independent revenue engine alongside proactive Watch services, Assistant and Automation. It does not introduce a separate data store or another product subscription prerequisite. It applies to merchants using Mobile POS, Smart POS, Counter POS (including self-service compatible equipment), Shop, Services, Documents and other activated capabilities. No hardware purchase, integrated payment activation or representative engagement is required to become eligible for reports supported by the merchant's recorded activity.

**Promise:** Run your business for free. Pay for deeper understanding when you need it.

Complex analysis must be translated into practical decisions, not presented as complexity for its own sake. Each report must answer a business question, cite its own source records, explain limitations and make next actions understandable. A merchant can act manually without purchasing any additional service.

## 2. Free and paid boundary

| Level | Access | Scope |
|---|---|---|
| Operational | Free | Transaction history, ordinary period filtering, daily/weekly/monthly basic totals, basic product sales, stock movements and current balances, recorded expiry dates, basic customer history, receipts, invoice balances, payment and settlement state, shift summaries and essential warnings. |
| Analytical | Paid | Derived performance comparisons, drivers, segmentation, stock efficiency, customer cohorts, profitability, cross-channel and multi-location analysis, advanced report filters and analytical dashboards. |
| Decision intelligence | Paid | Validated forecasts, replenishment scenarios, allocation recommendations, price/margin simulations, campaign opportunity analysis and consolidated decision packs. |

Access remains subject to authorized roles and available source capabilities. Do not withdraw previously free functionality or restrict access to a merchant's own underlying historical records or ordinary export merely to sell a report. Basic exports are distinct from formatted analytical report exports. Paid reports may include the latter. Critical security, safety and payment exceptions remain accessible even when the pass expires. No artificial transaction limit or compulsory monthly subscription. Never charge merely to show unavailable data.

## 3. Report registry: initial candidate catalogue

IDs below are **proposed report keys**, not existing offer or trigger IDs. Map to versioned offer definitions before launch. L = first commercial reporting release, P = later pilot when prerequisite data is reliable, F = future capability. Data prerequisites supplement permissions and shared quality rules.

| Key / phase | Report | Decision question and output | Required evidence / caveat |
|---|---|---|---|
| R-S01 / L | Sales performance | Net sales, units, average basket and trends by comparable period and channel; identify contributing categories | Completed commerce and returns; avoid double-counting invoices and payments |
| R-S02 / L | Product performance | Top and bottom sellers, contribution to net sales, units and rank changes | Item-level transactions; distinguish no sales from unavailable stock |
| R-S03 / P | Trading patterns | Sales by day/hour, peak periods, basket patterns; plan opening hours and staffing | Timezone, sufficient complete periods, transaction timestamps; traffic conversion requires actual footfall |
| R-S04 / P | Basket affinity | Products purchased together, support and confidence; suggest bundles | Sufficient transaction baskets; do not claim causal uplift |
| R-I01 / L | Slow and non-moving stock | Identify items with positive usable stock and low movement; capital tied up where costs exist | Stock history, costs for value, meaningful category-specific observation window |
| R-I02 / L | Stock efficiency | Sell-through, stock turnover, days of inventory; compare categories | Opening/closing inventory, receipts, sales, returns and adjustments; versioned definitions |
| R-I03 / L | Replenishment priorities | Current coverage, repeat low-stock items and review list | Reliable movements and availability; forecasts gated separately |
| R-I04 / P | Expiry exposure | Batch quantity, time buckets, cost exposure, data gaps, FEFO review | Valid expiry dates and quantities; essential warnings always free; no unsafe clearance |
| R-I05 / P | Reorder planner | Suggested units, safety stock, lead time and inbound stock; compare order scenarios | Reliable demand and lead times, stockout censoring, open orders, pack sizes and merchant approval |
| R-I06 / P | Inventory valuation and aging | Cost-based inventory by category, branch and age; evaluate cash tied up | Traceable cost method and receipt history; missing values disclosed |
| R-F01 / L | Gross margin by item | Revenue, eligible COGS, gross profit and margin; rank profit contributors | Recorded cost basis; covered portion only; not net profit |
| R-F02 / L | Receivables analysis | Aging bands, overdue concentration, partial payments, collection priorities | Invoice obligations, effective credits, allocations, dispute status |
| R-F03 / P | Cash-flow outlook | Cash receipts, expenses, expected obligations and scenario projection | Reliable cash records, opening position and timing assumptions; not bank balance or assurance |
| R-F04 / P | Pricing and discount review | Gross margin sensitivity, discount patterns, cost changes | Recorded prices and cost basis; no automatic price changes |
| R-F05 / P | Payment/channel economics | Payment fees, refund and settlement patterns; net receipts by method | Verified provider and fee data; distinguish recorded sales, receipts and settlements |
| R-C01 / L | Customer repeat analysis | Identified repeat purchase rate, recency and value segments; follow-up review | Identified transaction coverage; anonymous excluded from person-level cohorts |
| R-C02 / P | Retention and cohorts | First-purchase cohorts and observed repeat activity by period; assess retention | Sufficient comparable cohorts and observation periods; no implied churn certainty |
| R-C03 / P | Reactivation opportunity | Eligible inactive segments and historical spend; plan relevant campaign | Authorization, consent, opt-outs; distinguish historic value from predicted sales |
| R-D01 / P | Shop funnel | Visits, product views, cart, checkout and paid/fulfilled conversion | Reliable event instrumentation and consent; no invented traffic denominators |
| R-D02 / P | Campaign performance | Delivery, attributable orders, cost, net sales and contribution where available | Valid attribution rules, returns and cost inputs; attribution is not incrementality |
| R-V01 / P | Services performance | Bookings, observed no-shows, utilization and deposit/balance performance | Confirmed outcomes, staffed availability and duration; no assumed capacity |
| R-V02 / P | Service profitability | Revenue versus recorded direct labor and service costs; compare offerings | Valid service costs and labor allocation; disclose gaps |
| R-O01 / P | Shift and register performance | Sales, refunds, discounts, cash variance and exception review | Authorized shift records, opening/closing cash; never infer staff misconduct |
| R-O02 / P | Branch comparison | Net sales, margin, stock turnover, availability and comparable operating periods | Location-level permissions, consistent costs and operating hours |
| R-O03 / P | Stock allocation | Identify potential transfer candidates across locations | Available quantities, reservations, demand history; transfer requires separate authority |
| R-B01 / L | Business Decision Review | Consolidated findings across available Sales, Stock, Money and Customers; top priorities and next actions | Each included finding separately quality-gated; disclose omitted domains |
| R-B02 / F | Market benchmark | Compare opt-in, aggregated cohorts of sufficiently comparable businesses | Separate lawful-purpose/privacy review, minimum cohort and suppression rules; no identifiable competitor data |

No requirement to build all reports at once. Initial priority: R-S01, R-S02, R-I01, R-I02, R-I03, R-F01, R-F02, R-C01, R-B01, subject to data readiness. Forecasting launches only after separate validation.

## 4. Commercial offers and packaging

The merchant-facing entry point is Reports; inside it, show Basic Reports and Advanced Reports. Organize advanced reports by the decision the owner needs to make, not by technical metrics. Keep one consolidated pass prominently available for merchants who need multiple areas.

| Proposed offer key | Offer | Price hypothesis (GHS) | Entitlement |
|---|---|---:|---|
| intelligence.report_single | Single Advanced Report | 5–15 | One eligible report snapshot for chosen period/scope; corrections and re-download included |
| intelligence.sales_stock_pass | Sales & Stock Intelligence | 25–40 / 30 days | Covered sales and stock reports; standard single-location scope |
| intelligence.money_customer_pass | Money & Customer Intelligence | 25–40 / 30 days | Covered financial and customer analyses where data permits |
| intelligence.business_review | Business Decision Review | 20–40 | One combined review of selected period, eligible domains and authorized location |
| intelligence.reports_all_pass | Complete Business Intelligence | 60–100 / 30 days | All released standard analytical report families for defined business/location scope |
| intelligence.branch_pass | Multi-location Intelligence | 120–250 / 30 days | Defined branch count, comparisons and advanced consolidated views |

These are unvalidated Ghana pricing test ranges; not published prices, forecasts or contractual commitments. Avoid overwhelming merchants with many offers: launch with single report, Sales & Stock pack and consolidated pass; add other packs after observed demand. A report is not metered on every view or download. Standard filtering and refreshes within a pass should be included subject to transparent fair-use and compute controls. Exceptional long-running custom analysis may require a separately quoted task. Default pass is non-renewing, with explicit opt-in for renewals. Direct payment and legally approved eligible Balance are alternatives. Existing entitlements and sponsored coverage must be checked before quoting; no duplicate charge if a Watch, bundle or pass already includes the report. Do not sell a forecast pack when forecast prerequisites are missing.

A report includes its deterministic explanation and recommended next steps. Do not charge Assistant credits just to understand purchased results. Optional extended conversational analysis or separate execution may have transparent pricing. Previously delivered snapshots remain readable and downloadable subject to lawful retention, tenant/role access, corrections and deletion obligations; expiry stops new premium computation, not access to underlying records. Free raw data export remains separate.

## 5. Merchant experience and commercial moments

Onboarding: explain that basic reports are included. Do not require a reporting purchase before first sale. In Reports, show the available basic dashboard, eligible advanced analyses and readiness messages. A preview must show real data only when authorized and sufficiently supported, with exact period and coverage. Avoid fabricated monetary losses or deliberately blurred essential information. A preview may show report questions, sample layout labeled illustrative and a verified fact already available free. Price, period, location coverage, included report families, renewal terms and missing inputs are disclosed before purchase.

Example journey: merchant records sales for 30 days on self-service Counter POS; opens Products report; Ascend identifies enough stock and sales coverage to offer Sales & Stock Intelligence. Merchant reviews report scope, selects pass, pays, and obtains advanced reports from the existing shared data. They can view findings, export, act manually, or separately approve a Discover campaign, replenishment draft or automation. The owner can access the same entitlement on mobile and web. No commercial pop-up during checkout.

Proposed merchant-facing copy: “Know what to restock, what to stop buying and where your money is tied up.” CTA: “Explore Sales & Stock Intelligence.” Alternative: “Keep using basic reports.” If evidence insufficient: “Add product costs to unlock margin analysis” with free data completion path; no purchase prompt for that unavailable report.

Channels: Mobile App shows compact Reports entry, free facts and concise premium results. Business App shows owner report inbox, Business Review and drill-down/action handoffs. Business Web provides report library, filter builder, comparisons, exports and purchases. Smart/Counter POS exposes operational reports to entitled roles; advanced owner analysis in back office, not cashier checkout. Control Center shows aggregate offer performance, delivery failures, cost, report quality, coverage and audit; no unrestricted merchant record access.

## 6. Engineering extension to Business Intelligence v1.0

Reuse MetricDefinitionVersion, MetricSnapshot, Insight, ReportSnapshot and ForecastArtifact from the existing PRD. Introduce a versioned ReportDefinition registry: key, business question, data grain, metrics, filters, dependencies, minimum coverage, period policy, output schema, authorized roles, report family, entitlement scope, cost budget, template version and release flags. ReportRequest records tenant, actor, scoped locations, report/version, parameters, as-of watermark, quote/entitlement references, idempotency key and job state. ReportSnapshot holds immutable calculation refs, coverage, findings, correction chain and export references. Permission is rechecked before generation, access, export or sharing. Metric sources are canonical and shared with all channels; no second analytics database owned by POS or AI.

Execution: readiness check → preview → quote and entitlement validation → reserve billable unit only where needed → compute from authorized source projections → coverage/quality check → render → publish snapshot → settle billable unit or release on failure. Use bounded query plans, incremental aggregates, async jobs for expensive reports, tenant-scoped caches and signed export access. Cache keys include tenant, permission scope, filters, definition version and watermark. Coalesce identical jobs safely. Do not settle usage on retries. Technical failures do not consume a new paid unit; follow approved remedy/refund policy when a purchased report cannot be delivered. Corrections mark old results superseded and regenerate without an additional charge for Ascend errors. Partial results require prior disclosure and delivery policy.

Calculation examples: net sales = eligible completed sales less posted returns/credits under approved tax and period policy; gross margin = (eligible net sales − eligible COGS) / eligible net sales for covered rows, undefined if denominator zero; average basket = net sales / eligible transaction count under consistent return policy; stock turnover by value = COGS / average inventory cost, with declared valuation method; inventory coverage = usable quantity / estimated daily demand, with availability and stockout caveats; customer repeat rate = repeat qualifying identified customers / eligible identified customers in defined cohort. Never confuse payments with revenue or settlement with cash available. Forecast reports show horizon, assumptions, data coverage, uncertainty and backtest against a simple baseline. Model failure means withhold forecast rather than invent a number.

## 7. Commercial Opportunity Engine and offer reconciliation

Preserve T11 Stock Watch, T12 Replenishment Watch, T16 scheduled Business Pulse, T17 repeated AI tasks, and T19 protection monitoring. T16 continues to mean scheduled reporting; it must not be silently reassigned to a paid on-demand report. Add proposed candidate IDs after current registry collision review (including Bulk Setup addendum). Candidate triggers: repeated basic report review with sufficient data; owner explicitly requests deeper analysis; owner views comparative stock or margin information and meets readiness; mature multi-location business explicitly requests comparisons. Launch rules require approved IDs, scope, exclusions and frequency policy. Do not use sensitive data or fear of loss to personalize prices. If already covered, show the report rather than a sales offer. Free safety alerts never depend on COE.

## 8. Economics and pilot

Model monthly contribution = paying active businesses × realized report revenue per payer − report computation − storage/export − AI narrative costs (if any) − direct support − refunds/credits − payment costs − incremental free-preview subsidy. Avoid counting the same payer/pass twice across reporting and Watch. Track recognized revenue under finance-approved policies; snapshot revenue on delivery and period access recognition according to contract. A target scenario of 10,000 monthly active businesses × 15% paying × GHS 40 monthly average = GHS 60,000 monthly gross service revenue. If direct costs are 20% of that revenue, contribution is GHS 48,000 before free-preview subsidy, acquisition, overhead and taxes. This is arithmetic only, not a forecast or measured margin.

Pilot with owner-operated retailers, growing shops, pharmacies and self-service Counter merchants. Test single report versus pass, willingness to pay, time to first paid report, reporting eligibility, read/use rate, repeat purchase at 30/60/90 days, report-to-action conversion, measured outcome where available, correction/refund rates, compute cost per successful report, contribution per active business and merchant retention. Use control groups to distinguish paid-service impact from existing merchant trends. Prioritize practical decision value and repeat purchases over number of reports generated. No price or paid launch approval until accuracy, delivery and contribution thresholds are agreed by Product and Finance.

## 9. Acceptance and release gates

1. A merchant with own hardware and cash-only transactions can purchase eligible reports without payment activation or hardware purchase.
2. Expired pass does not remove history, basic totals, raw exports, existing report snapshots or critical warnings.
3. Insufficient cost data prevents a definitive profit report; coverage and next steps are visible.
4. Missing offline sync is shown as incomplete, not zero; later corrections update snapshots with provenance.
5. Refunds, canceled orders and duplicated events cannot inflate sales or margin; payment records are not counted as sales.
6. A merchant cannot purchase a report already included in an active entitlement unless explicitly buying a different scope.
7. Concurrent identical requests or worker retries cannot create multiple charges for one authorized job.
8. Failed report releases reserved unit and enters remediation; no additional charge for Ascend-caused correction.
9. Cross-tenant and unauthorized branch access is denied at query and export boundaries.
10. Assistant returns the same metric values as the report, with date and coverage; no additional charge to read included explanation.
11. A proposed reorder, campaign or transfer requires separate authority and does not execute just because the report was purchased.
12. Critical expiry warning remains free; report never recommends sale of expired or unsafe goods.
13. A report cannot accuse staff of theft based on variance.
14. Forecast remains unavailable until data and validation gates are met; uncertainty shown when enabled.
15. Basic historical reporting continues across the original time ranges; no artificial retention paywall.
16. Control Center records earned revenue, costs, correction and delivery quality separately from raw merchant sales and payment volume.
17. Owner can access an eligible report across authorized channels without repurchasing it.
18. No paid recommendation interrupts checkout or appears for an unavailable report.

## 10. Reconciliation actions

Amend Business Intelligence PRD to v1.1 or incorporate this addendum as an approved annex. Update Master PRD v5.0 and commercial architecture with the on-demand reporting revenue line; add proposed offers to the approved registry; extend Billing snapshot/pass entitlement logic, Mobile App, Business App, Web, Commercial Experience and Control Center. Retain existing metric contracts and free boundaries. Revise financial model to include optional reporting attach rate and realized price separately from Watch and AI (zero until pilot scenario is explicitly enabled). Do not change six-month GTM revenue forecast without validated targets. Update public positioning only after availability is confirmed. No live code audit has been performed.

## 11. External product precedents (checked 3 December 2026)

These demonstrate existing commercial models, not Ghana-specific willingness to pay or evidence of Ascend adoption.
- Loyverse pricing: https://loyverse.com/pricing
- Square sell-through reports: https://squareup.com/help/us/en/article/7809-sell-through-report-with-square-for-retail
- Square cost of goods sold: https://squareup.com/help/us/en/article/8522-track-cost-of-goods-sold
- Zoho inventory reports: https://www.zoho.com/us/inventory/help/reports/inventory-reports.html
- Shopify Analytics: https://help.shopify.com/en/manual/reports-and-analytics/shopify-reports
