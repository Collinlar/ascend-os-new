# Ascend Commercial Simplification & Experience PRD v1.0

**Date:** 9 December 2026  
**Status:** Proposed product and engineering change specification; approved for documentation, not production pricing  
**Primary surfaces:** Ascend Business Web, Mobile App, Business App, owner administration, Control Center  
**Governing principle:** Commercial depth internally. Commercial simplicity externally.

> Run your business for free. Get more customers, understand your business and make work easier when you need to.

## 1. Decision and purpose

Ascend has developed an extensive commercial infrastructure around setup, growth, reporting, automation, AI, hardware and managed solutions. That infrastructure remains valuable. The problem is exposing its full complexity to merchants.

This PRD changes the presentation and composition of commercial offers, not the underlying free operating platform. It establishes three primary self-service commercial propositions, contextual discovery of on-demand services, a transactional Billing experience and a separate managed Business Solutions sales motion.

The merchant should not need to understand entitlements, service families, processing types or the internal commercial offer registry before making a purchase. Ascend should translate those concepts into a relevant, understandable outcome, a transparent price and a clear next action.

### 1.1 Objectives

- Reduce the effort required to understand and purchase Ascend services.
- Preserve the accessibility and independent usefulness of free POS, Shop, Services, Documents, Customers, basic Inventory and operational reporting.
- Increase qualified commercial conversion and repeat purchasing without damaging activation or retention.
- Make Intelligence and Automation understandable ongoing purchases, while Growth is primarily an outcome-oriented campaign experience.
- Preserve all purchased rights, delivery obligations and financial history.
- Enable commercial teams to retain a rich internal offer registry and configure managed solutions without exposing that complexity to merchants.

### 1.2 Non-goals

No new payment or entitlement engine; no new business identity; no compulsory software subscription; no deletion of legacy purchases; no automatic conversion of customers to a new offer; no blanket expansion of free entitlements; no removal of essential security, support, data access or existing contractual rights. This is not a live-code audit or an approved pricing sheet.

## 2. Current-state diagnosis

Basis: the two Business Web screenshots supplied on 9 December 2026: `screencapture-ascend-os-new-netlify-app-billing-bundles-2026-12-09-12_26_49.webp` and `screencapture-ascend-os-new-netlify-app-billing-add-2026-12-09-12_26_12.webp`.

The Outcome packages tab presents eight cards: Customer Return, Get Paid Faster, Run My Team, Stock Watch, Business Pulse, Grow My Business, Protect My Business and Get Started. The Add to your business tab presents five intent categories, two suggested offers and sixteen individual service listings across the expanded categories. Five tabs combine discovery, ownership, workflow administration and payment history.

| Observation | Product consequence | Required change |
|---|---|---|
| Eight competing outcome cards | Users must compare overlapping benefits and durations | Consolidate top-level choices into three propositions |
| Separate packages and all-services catalogue | Same need can be approached through different purchase paths | One canonical recommendation and coverage-aware quote |
| Stock Watch, Business Pulse, Advanced reports and Protection appear independently | Analytical products are difficult to distinguish | One Intelligence family with a clearly scoped standard pass |
| Customer Return and Discover appear alongside Grow My Business | Merchant must understand internal campaign components | One Growth guided experience |
| Free-path explanations repeated on cards | Dense, defensive copy | Explain the free foundation once; retain relevant disclosure on quote |
| Different units and dates presented together | Comparison requires unnecessary calculation | Disclose duration and units within the relevant purchase journey |
| Coming soon and available items coexist | Merchant sees things they cannot use | Only released, eligible services in purchase surfaces |
| Billing is a storefront and workflow dashboard | Main account destination has too many responsibilities | Billing manages purchases; products manage execution |

The screens show a Get Paid Faster package marked active and individual capabilities marked as already owned. That is an important existing behavior to preserve. Screenshot prices are observed UI values, not independently validated commercial terms. This PRD does not change them in production.

## 3. The simplified commercial architecture

| Layer | Merchant experience | Internal commercial treatment |
|---|---|---|
| Free operating platform | Run everyday business | Baseline capability policy |
| On-demand convenience | Buy assistance when a specific job becomes difficult | Existing offers, scoped service orders and capacity packs |
| Continuous business value | Growth, Intelligence, Automation | Campaigns and fixed-period passes with component-level entitlements |
| Managed Business Solutions | Buy a complete solution designed for the business | Approved package, quotation, provisioning and implementation |

Payments operate horizontally across the platform through approved payment partner arrangements. AI Assistant remains an embedded product experience, not a fourth standing package. Professional services, hardware, migration and document customization remain discoverable at the relevant point of need or through an explicit assistance request. Their commercial value is not removed.

The three propositions are navigation and commercial presentation families, not three mandatory subscription tiers. A business may use none, one or more. A proposition can guide the merchant into an individual campaign, report or workflow where that is the most suitable outcome. Growth is not a blanket pass for unlimited promotion.

## 4. Primary merchant-facing catalogue

Only three recurring-value propositions are eligible for the intentional Explore services destination. No parallel grid of individual service SKUs on that destination.

| Proposition | Merchant question | Default CTA | Commercial format |
|---|---|---|---|
| Ascend Growth | How do I get more customers? | Grow my business | Campaign budget plus disclosed delivery costs |
| Ascend Intelligence | How do I understand and improve my business? | Explore Intelligence | 30-day standard pass or contextual single report |
| Ascend Automation | How do I stop repeating the same work? | Explore Automation | 30-day standard workflow pass |

### 4.1 Growth: one guided campaign journey

**Card copy**

- Name: Ascend Growth
- Headline: Get more customers.
- Supporting line: Reach new customers and bring existing ones back.
- Price line: Choose your campaign budget.
- CTA: Grow my business

**First decision:** “Who do you want to reach?”

- New customers: Promote a product, Shop, service or location using eligible Discover inventory or approved channels.
- Existing customers: Reach eligible customers who have agreed to receive marketing messages.

Show only applicable routes. If only one is eligible, go directly to it and explain the reason. If neither is eligible, show the appropriate free prerequisite, e.g. publish a Shop or record customers with proper consent. Do not sell distribution that cannot be delivered.

The next screen selects the item or audience, campaign duration, available budget, delivery fees, estimated messaging or channel cost and approval requirements. Merchant may edit the campaign and must approve creative, recipients and spend. Display one all-in quote before purchase, with a clear breakdown available. Do not preselect a more expensive campaign, guarantee sales or claim a geographic audience without verified evidence.

Customer Return, Discover Starter, product campaigns, clearance campaigns, creative assistance and assisted Growth remain internal offers. The merchant does not compare these as peer packages on the default explore screen. Specialized performance commerce stays a later pilot with agreed merchant-held stock, attributable completed sales, refunds and commission rules.

**Boundary with Automation:** Growth purchases a defined customer campaign and its included delivery capacity. Automation purchases recurring workflow execution. A one-off reactivation campaign must not require an Automation pass. A recurring reactivation rule may be available through Automation; any paid campaign or messaging delivery must be disclosed, separately authorized or included in the purchased scope. Check coverage before charging; never charge both products for the same included execution.

### 4.2 Intelligence: one standard decision-support pass

**Card copy**

- Name: Ascend Intelligence
- Headline: Know your business better.
- Supporting line: Understand what is working, what needs attention and what to do next.
- Price line: {{approved_price}} for {{approved_duration}}
- CTA: Explore Intelligence

**Proposed test:** GH¢60 / 30 days for a defined standard single-location scope. This is a hypothesis, not approved pricing. The existing report pass range was GH¢60–100 for 30 days. Consolidating monitoring into that pass increases the delivered scope and requires new cost and willingness-to-pay validation.

Candidate standard inclusions, only where released and data-ready:

- Advanced sales and product performance reports.
- Slow-moving stock, turnover and replenishment analysis.
- Recorded-cost-based product margin analysis.
- Customer repeat purchase and receivables analysis.
- Standard weekly Business Pulse summaries.
- Scheduled stock/expiry monitoring and operational exception summaries.

The approved component matrix must enumerate actual report keys, monitoring schedules, included locations and compute limits. Do not advertise “all reports” if some are unavailable or excluded. Forecasts, advanced simulations, custom analysis, extra locations, external messaging, human review, verification and complex managed monitoring may remain separately quoted. They must not become additional competing top-level plans.

**Reports entry:** Keep free operational reports in Reports. Advanced report cards answer specific business questions. For an eligible merchant needing a single report, offer one snapshot at the approved price (candidate GH¢10, consistent with the current screenshot's starting price and prior range). For frequent report use or multiple analyses, recommend the Intelligence pass instead. Do not default to two equal purchase buttons. The alternative can appear as a quiet secondary link inside the quote or report detail. A purchased snapshot remains accessible, including correction/re-download under existing terms; do not charge for each view. A valid pass includes covered standard refreshes and reports within its disclosed scope, without additional query credits.

**Free boundary:** Basic historical sales, stock, transaction, customer and payment records, existing exports, essential expiry/security warnings and audit controls remain accessible. Missing cost information is not zero cost. Reports show source, period, locations, coverage and last update. If coverage is insufficient, guide the merchant to improve records rather than sell a misleading report. Paid insight is not an assurance of financial success.

### 4.3 Automation: one standard workflow pass

**Card copy**

- Name: Ascend Automation
- Headline: Make work easier.
- Supporting line: Let Ascend take care of the routine, while you stay in control.
- Price line: {{approved_price}} for {{approved_duration}}
- CTA: Explore Automation

**Proposed test:** GH¢40 / 30 days, up to three concurrently active standard workflows. Validate template execution costs, retry costs, messaging economics and support before approval. An active workflow slot is a proposed commercial unit, not a limit on manual business activity.

Candidate standard workflows: invoice follow-ups, booking reminders, approved customer follow-up rules, recurring invoice/document drafts, replenishment notifications or drafts and scheduled operational summaries where not already included with Intelligence. Existing free weekly invoice reminders and basic alerts must not be moved behind the pass. Document branding and advanced Office functionality do not automatically become included with Automation; quote these in context or as part of Business Solutions.

The merchant chooses a business task, not a technical trigger builder. Configuration displays conditions, scope, schedule, recipients, exclusions, communication costs, budget cap, preview/test and pause/stop controls. Purchasing grants commercial access; activating a workflow requires separate action authorization. External messaging may be included in a defined allowance or quoted separately. No sending or charging beyond authorization. Stop future paid executions at expiry; keep history and drafts; resolve in-flight actions according to contract and safe completion policy. No automatic order placement or transfer of money in the initial standard scope.

### 4.4 Package policy

- Standard passes are non-renewing by default. No automatic Balance debit at expiry. Any future auto-renewal must require separate, informed opt-in, revocation and appropriate notice.
- Offer eligibility, actual price, term, capacity and inclusions come from the approved registry and quote service; not from frontend constants or these illustrative values.
- Existing sponsored, package and standalone rights count toward coverage. Recommend use, not purchase, when the need is already covered.
- No blanket “all-in-one” upsell. Do not introduce a fourth proposition or a new primary plan without evidence of a distinct recurring merchant need and product/commercial approval.
- Additional assistance remains available; do not make the three propositions a navigation barrier for merchants who explicitly seek a specific service.

## 5. Billing: a focused account destination

Rename the existing sidebar item **Services and billing** to **Billing**. Retain the existing account grouping. Use two internal tabs only:

1. **My Services** (default): active or pending purchases, package ownership, remaining units, expiry, delivery and service history.
2. **Balance & Payments**: Ascend Balance where enabled, direct funding history, Ascend purchase receipts, payment status, refunds and support.

Remove Add to your business, Outcome packages and Workflows as primary Billing tabs. These are changes to navigation and presentation, not deletion of underlying features or records. The existing business-facing Service catalogue sidebar entry for the merchant's own services/bookings is a different concept; preserve it and verify its route in implementation.

### 5.1 My Services: desktop reference layout

```text
Billing
Manage your Ascend purchases and services.
[My Services]    [Balance & Payments]

Your active services
+--------------------------------------------------------+
| Ascend Intelligence                   23 days remaining|
| Advanced reports and business insights        [Manage]|
+--------------------------------------------------------+
| AI Smart Setup                    38 of 100 credits left|
| Product processing capacity                       [View]|
+--------------------------------------------------------+

[Previous purchases]                              >

Need more from Ascend?
Explore ways to grow and improve your business.   [Explore services]
```

Example records and counts are fictitious. Show a compact list, not repeated marketing cards. For owners of a managed package, show My Package first, then only separate purchases not already represented by it. Group components behind package details rather than listing nine package lines on the landing view. Active services get priority. Pending delivery and expiring services appear only when relevant. Completed and expired purchases are accessible through history.

### 5.2 My Services: exact copy and states

| State | Heading / message | Action |
|---|---|---|
| Empty | No additional services yet. Your everyday business tools are free. | Explore services |
| Active pass | {{service_name}} • {{remaining_days}} days remaining | Manage |
| Active capacity | {{service_name}} • {{remaining_units}} {{unit_label}} remaining | View details |
| Package | Your business solution • {{package_name}} | View package |
| Pending funding | Payment confirmation pending. We will show your service when payment is confirmed. | Check payment status |
| Funded but not ready | Your purchase is confirmed. Setup is in progress. | View progress |
| Ready but unused | Included in your purchase. Ready to configure. | Set up / Use now |
| Expiring | {{service_name}} ends on {{date}}. Your everyday business tools will remain available. | Review renewal |
| Expired | This service ended on {{date}}. Your business records remain available. | View details |
| Failed delivery | We could not complete this service. Review the delivery status and available resolution. | View resolution |

Balance and top-up may be shown as a small summary shortcut on My Services only if approved and useful. The full account lives in Balance & Payments; avoid duplicating the entire wallet interface. No top-up requirement to purchase. If Balance is disabled in the country, remove the control and retain direct payment/receipts.

### 5.3 Balance & Payments

Header: “Your payments to Ascend.” Show available and restricted value separately where Balance is enabled, clear funding labels, pending/reserved amounts where relevant, and transaction history with filters. Primary action “Top up” only when legally and operationally available. Receipts show payment method, date, purchase scope, amount, status and refund details. Merchant sales proceeds and PSP settlements stay in Money, not Billing. Never imply a merchant payment receipt proves service delivery.

### 5.4 Intentional exploration

Link from My Services: “Need more from Ascend?” -> “Explore services.” Also accessible from Help/search and directly from relevant product contexts. This destination is not a third Billing tab or new permanent sidebar item.

H1: **What would you like to do better?**

Subtitle: “Your everyday business tools are free. Choose extra help whenever you need it.”

Three compact rows or equal-sized cards at most: Growth, Intelligence, Automation using section 4 copy. Show eligible, released propositions; if a proposition is included in a purchased package, replace its sales CTA with “Included in your package” and “Use now.” Suppress irrelevant proactive recommendations; an intentionally opened explore screen may explain unavailable capabilities and free prerequisites without offering purchase. If a service is not released, omit it. Footer text link: “Need help getting set up or equipping your business? Talk to Ascend.” Do not expand an all-services catalogue by default. Search/help can surface a specific eligible service in context. No suggested-for-you feed on Billing.

## 6. Contextual placement and exact copy

Every commercial prompt must answer one immediate need. This table maps existing capabilities to the product where their value is naturally understood. Existing triggers are stable; this is a routing/presentation change, not new automatic trigger IDs. Explicit user requests are always permitted subject to availability, authority and eligibility.

| Context | Merchant copy | Main action | Free path / included behavior |
|---|---|---|---|
| Products, manual setup (T01) | Still adding products? Let Ascend prepare your product details from photos or files. | Explore faster setup | Continue manually; use existing capacity first |
| Products, import (T02, T24) | Already have a product list? Get it ready for Ascend in one import. | Review import options | Standard prepared import where supported; manual entry |
| New business or location (T03, T08) | Need a hand getting started? We can help prepare your business. | Request setup help | Set up myself |
| Shop published (T04) | Your Shop is live. Now get it seen. | Reach more customers | Keep sharing my Shop |
| Products, validated best seller (T09) | Give this product more visibility. | Review campaign | View product performance |
| Inventory, slow stock (T10) | Give eligible slow-moving products another chance to sell. | Review clearance campaign | Review stock and sell independently |
| Inventory, expiry or restocking (T11, T12) | Know what to restock and what needs attention. | Explore Intelligence | Review stock records and essential warnings first |
| Reports, sufficient history (candidate reporting rules) | See what is driving your performance. | Review advanced report or Intelligence | Continue viewing basic reports |
| Owner, repeated report checks (T16) | Get your business summary without opening every report. | Explore Intelligence | Continue viewing reports |
| Operational exceptions (T19) | Stay informed about recurring stock and cash exceptions. | Explore Intelligence | Review exception and audit record first |
| Customers, eligible inactive segment (T15) | Bring previous customers back. | Prepare a campaign | View customer history; follow up manually |
| Documents / Money (T13) | Let Ascend help follow up on unpaid invoices. | Review automation | Manual and existing basic reminders |
| Bookings (T14) | Spend less time sending booking reminders. | Review automation | Remind customers manually |
| Team and Work (T18) | Make repeated team activities easier. | Review workflow / team solution | Basic roles and essential approvals remain |
| Assistant (T17) | Want this to happen regularly? | Review relevant recurring service | Ask manually or use existing allowance |
| Devices (T06, T07, T20) | Need a more reliable checkout setup? | Review compatible equipment or support | Existing supported equipment; included support first |
| Money, payments (T05) | Accept digital payments across your business. | Activate payments | Cash recording and existing records |
| Professional service request (T21) | Get help preparing your business records. | Request professional assistance | Own records and official self-service routes |
| Readiness (T22) | Prepare your business for the opportunity. | Review readiness assistance | Access and export underlying records |
| Explicit growth support (T23) | Need help planning your campaign? | Request growth assistance | Run your own campaign |

For multi-purpose contexts, choose one primary offer based on the current job. For instance, repeated low stock may justify a replenishment report or a recurring workflow; do not show both side by side. Start with the requested outcome and existing coverage. If the user asks specifically for automation, use that route. An Intelligence result may lead to a separate Growth or Automation action after the merchant has understood the result; that is a new voluntary decision, not a mandatory bundle.

Placement: after completion of a safe task, at an appropriate empty state, in an owner management view or on an explicit request. Never interrupt selling, checkout, digital payment confirmation, refunds, critical alerts, account recovery, dispute handling or support. No owner spending prompts in cashier or customer-facing views.

## 7. Commercial interaction contract

```text
Need observed or requested
    -> check actor, business context, availability and coverage
    -> if already included: Use / Configure / Continue delivery
    -> if eligible and not included: one relevant offer
    -> preview outcome and scope
    -> quote current price, term, exclusions and covered items
    -> explicit approval and confirmed funding
    -> canonical entitlement and service delivery
    -> show outcome and My Services record
```

The previous commercial experience contract remains valid for quote/payment/delivery/authorization and failure states. Simplification removes duplicate decisions, not required disclosures.

### 7.1 Reusable offer component

One benefit-led title, one short explanation, one primary CTA, optional price when a current approved price is meaningful, a quiet free path or dismissal. Full details on click. Example: “Know what to restock. Get a deeper view of your sales and stock history. [Explore Intelligence] [Continue with basic reports].” Include “Why this?” on demand for proactive offers with actual evidence and date range. Use no false urgency, fabricated savings, unsupported audience estimates or dark patterns.

### 7.2 Quote and purchase

The quote must clearly state:

- Business, authorized payer, exact service and included scope, dates or accepted-unit definition.
- Current total in local currency, applicable taxes, discounts, included/covered lines, optional extras and recurring terms.
- Exclusions, delivery timing where reliable, support/cancellation/refund terms and quote expiry.
- Available direct payment and eligible Balance or sponsorship, if enabled.

Price changes require reconfirmation. Check coverage again before charge. If already covered, route to the service rather than sell it. Use existing quote, purchase, entitlement and usage APIs; no parallel checkout. Confirm payment server-side; handle unknown status without a duplicate attempt. Purchase does not authorize communication, stock changes, AI execution or third-party record access. In-flight job failures must preserve free use and trigger the existing resolution path.

## 8. Commercial Opportunity Engine changes

Preserve T01–T24 and existing offer identifiers. New bulk/reporting identifiers from the addenda remain proposals until registry collision review and approval. Do not silently reuse T16 scheduled Business Pulse for a paid report. Map offer families to presentation families via versioned configuration.

### 8.1 Decision order

1. Reject invalid tenant, unauthorized actor, unsupported surface, stale or incomplete signal and unavailable offer.
2. Resolve requested job, existing entitlements, active delivery and capacity; uncertainty in coverage suppresses a sales prompt until resolved.
3. Prefer a free action where sufficient, particularly essential warnings; show included benefit before paid suggestion.
4. Match the most relevant eligible commercial outcome. Rank by current job, readiness, merchant intent, prior dismissals and ability to deliver, not solely revenue.
5. Deduplicate across component and package. Select at most one primary commercial CTA for that interaction.
6. Apply existing frequency and suppression policy across devices. Pilot defaults from Commercial Experience v1.0: one proactive offer per safe workflow session, at most two distinct proactive offers per business/day, 14-day dismissal cooldown, outbound promotion off by default. These remain test settings; consider stricter cadence if merchant friction rises. Intentional browse is not counted as proactive advertising.
7. Recheck authority, availability and coverage when the user opens the quote. Record reason, version and delivery outcomes.

### 8.2 Logical configuration extension

Add presentation metadata to the existing Commercial Offer Registry or an associated projection, not new financial objects:

| Field | Purpose |
|---|---|
| `presentation_family` | growth, intelligence, automation, contextual, managed |
| `visibility_mode` | contextual, intentional_browse, managed_only, legacy_owned_only, disabled |
| `merchant_job_key` | deduplicate competing offers for the same need |
| `primary_surface` | location within relevant product |
| `coverage_requirements` | component scope and availability prerequisites |
| `success_action` | canonical use/configure/delivery destination |
| `free_action` | supported manual or foundational alternative |
| `copy_version` | approved plain-language title, explanation and CTA |
| `release_flag` | country, audience, capability and pilot eligibility |

Names are logical proposals; reconcile to existing schema before implementation. Authoritative capabilities, pricing and grant enforcement stay in their respective domains. An offer hidden from discovery can still be valid for previously agreed orders, renewals under contract or admin-managed use. Visibility is not authority.

## 9. Managed Business Solutions and existing entitlements

Keep Business Solutions separate from the self-service storefront. Standard packages, configurable proposals and custom contracts remain managed by Control Center. Merchant My Package shows agreed scope, implementation status, included components, quantities, dates and renewal options. Sales personnel configure approved packages; the entitlement engine provisions paid rights. No free-form grant bypass, no payment self-confirmation and no unrestricted operator access.

If a Counter Complete merchant already has an eligible Intelligence or Automation component, show the covered service and how to use it. Only uncovered scope, consumed capacity or additional services may be offered. Apply the existing scope/period/units overlap rules. Do not combine three nominal passes into an assumed entitlement; check every covered capability against the accepted package version.

Legacy customer terms are authoritative for their purchased period. A new consolidated offer must not reduce a legacy 90-day workflow, messaging capacity, annual document branding, location allowance or team entitlement. If they explicitly upgrade, quote a permitted extension, credit, replacement or uncovered component, with transparent effective date and no double charge. Existing scheduled workflows continue under their current agreements and authorizations. Never auto-migrate to a higher-price service. Renew under existing terms if committed; otherwise offer the relevant new option with a comparison of what changes and explicit consent.

## 10. Migration from the current interface

| Current display name | Destination for new discovery | Existing purchase treatment |
|---|---|---|
| Customer Return | Customers / Growth guided campaign | Preserve term, workflow and messaging allowance |
| Get Paid Faster | Documents / Money / relevant Automation assistance | Preserve Documents Plus, reminders and recurring drafts as purchased; do not assume full Automation coverage |
| Run My Team | Office / managed solution | Preserve team size, term and covered workflows |
| Stock Watch | Inventory / Intelligence | Preserve existing monitoring scope and end date |
| Business Pulse | Home / Reports / Intelligence | Preserve scheduled summary and term |
| Grow My Business | Growth guided campaign | Preserve funded campaign budget, delivery terms and status |
| Protect My Business | Intelligence / relevant protection assistance | Preserve monitoring and review scope; human review is not automatically in standard Intelligence |
| Get Started | Products & setup / onboarding | Preserve implementation milestones and purchased AI capacity |
| Advanced reports | Reports | Preserve purchased report snapshots and pass scopes |
| Multi-location inventory | Inventory / Locations / managed solution | Preserve valid grants and location scope |
| Smart POS, Counter POS, receipt printer | Devices / setup / managed sales | Preserve hardware orders, warranties and support |
| AI Smart Setup, Bulk Setup, Move your records | Products & setup | Preserve jobs, capacity and accepted records |

Implementation sequence:

- Inventory existing offer IDs, active orders, entitlements, jobs, quoted scopes, paid history and old links. Freeze deletion of legacy definitions. Compare resolver output before/after for a representative and then complete affected dataset.
- Configure proposed presentation mappings without changing pricing or contractual coverage. Add feature flags separating navigation from pricing rollout.
- Add My Services and Balance & Payments projections; package ownership takes precedence over duplicate component display.
- Replace legacy discovery routes with contextual destinations. Old direct links to purchased services resolve to service detail/history; old discovery links route to relevant new proposition or intentional explore view. Existing valid quote links remain usable under approved quote terms or provide an explicit refresh path.
- Move workflow management to product locations and optional consolidated Automation workspace; maintain existing execution and pause controls. Do not remove the old controls until the new destination is tested and accessible.
- Introduce approved new versions of the Intelligence and Automation offers and guided Growth journey when ready. Hide legacy offers from general discovery only when there is a viable alternative or an intentional service route. Continue fulfilling legacy contracts.
- Pilot under flags with rollback. Rollback affects discovery and navigation, not completed purchases or active grants. Reconcile outstanding jobs and receipts before expansion.

## 11. Cross-channel design rules

| Channel | Required experience |
|---|---|
| Business Web | Two-tab Billing, direct deep links, compact service rows, intentional explore view; detailed reports and workflow configuration in their respective products |
| Mobile App | Primary tasks remain dominant; compact contextual prompts; account/More entry to Billing; no full catalogue grid |
| Business App | Owner insights, report/automation actions, alerts and My Services; already included services route straight to use |
| Smart POS / Counter | Only owner-authorized setup and back-office commercial access outside active trading; never expose paid offers to customers or restricted cashiers |
| Assistant | Context-aware help, free allowance where approved, quoted paid tasks, included-service detection and separate execution authorization |
| Control Center | Full internal catalogue, package builder, pricing, grant provenance, metrics, exceptions and support; no need to simplify internal data by deleting offers |

Visual direction: preserve current Ascend logo, teal primary action, restrained neutral surfaces, dark readable text, clear hierarchy and generous space. No dense catalogue grids, excessive pills or repeated explanatory paragraphs. Use one reusable compact commercial component. Desktop explore view may show three cards; mobile uses three short rows. Billing uses lists, not sales cards. Design keyboard navigation, clear focus, accessible contrast, text-based status, low-bandwidth behavior and responsive touch targets. Only show real counts and current states. Respect reduced motion. This PRD provides layout/copy contracts, not pixel-perfect mockups.

## 12. Pricing, contribution and commercial validation

Do not launch new pricing simply because it looks simpler. Use the following test candidates, then approve actual scope and price in the registry.

| Offer | Candidate test | Cost and margin considerations |
|---|---|---|
| Growth | Merchant-selected campaign budget; disclose fees | Traffic acquisition, messaging, creator commission, refunds, campaign delivery |
| Intelligence | GH¢60 / 30 days | Report compute, storage, scheduled monitoring, delivery, support, free-platform subsidy |
| Single report | GH¢10 starting test | Cost per delivered snapshot, correction/re-download, refund exposure |
| Automation | GH¢40 / 30 days; 3 active standard workflows | Scheduled execution, retries, external messaging, monitoring, support |
| Managed packages | Approved quote | Implementation, grants, renewal costs, hardware, commissions |

All values are hypotheses. Actual prices in the existing build may differ; preserve them until formally replaced. Finance must approve minimum contribution floors and accounting treatment. Measure margin at component and package level; do not count prepaid Balance as earned revenue before delivery. Track paid and free report computing separately. Attribute campaign media spend and PSP revenue according to the agreed principal/agent treatment; do not double count gross transaction value as Ascend revenue.

## 13. Measurement and release gates

Primary product metrics: Monthly Active Operating Businesses and activation rate. Commercial companion: monthly direct contribution per active business. For this UX change, measure qualified offer view-to-purchase conversion, median time to choose an offer, quote abandonment, repeat purchase, paid-service utilization, contribution after direct delivery, dismissals, complaints and free-task completion. Define qualified views as unique eligible business/offer exposures, not every render. Use business-level deduplication. Retention cohorts should compare like businesses by stage and entry path.

Pilot proposed: compare existing experience to simplified experience for eligible self-service merchants with stable offer availability. Assign by Business ID, not user/device. Keep pricing constant initially where feasible to isolate UX effect; test new consolidated offer pricing separately. Measure at least one full 30-day pass period plus a renewal observation window for recurring behavior. Do not interpret early conversion lift as proof of long-term retention. Maintain holdout, sample-size/power planning and qualitative merchant feedback. Pause if core activation, successful checkout, entitlement integrity, support load or trust deteriorates. Define numeric guardrails with Product and Finance before experiment starts.

## 14. Engineering implementation backlog

| Epic | Deliverable | Dependency / release gate |
|---|---|---|
| E1 | Presentation registry and offer-to-job mapping | Existing registry, approved routing, no ID collisions |
| E2 | Billing navigation and ownership projection | Canonical purchase/grant/delivery records; legacy rights parity |
| E3 | Contextual offer component and COE routing | Existing T01–T24, coverage and suppression |
| E4 | Growth guided journey | Released Discover/CRM capabilities, consent and campaign delivery |
| E5 | Intelligence consolidated pass + report entry | Report readiness, Watch coverage, approved cost/price/scope |
| E6 | Automation standard pass + workflow destinations | Template registry, authorization, quota and stop policies |
| E7 | Managed package rendering and overlap | Package Builder/Provisioning and Implementation PRDs |
| E8 | Legacy redirects, testing, analytics and rollout | Reconciled rights, feature flags, monitoring and rollback |

Build E1–E3 before introducing new consolidated paid products. E4–E6 may ship separately when delivery is ready; do not display unfinished capabilities. E7 must preserve package rights throughout the migration, even if the package-builder rollout is incomplete. Gate each phase on Product, Engineering, Commercial, Finance and relevant Risk approval. Use server-side access checks; frontend navigation alone never controls entitlements.

## 15. Acceptance scenarios

| ID | Test | Expected result |
|---|---|---|
| CS01 | New free merchant visits Billing | Two tabs; useful empty state; no wall of paid offers |
| CS02 | Merchant intentionally explores services | At most three top-level propositions; no all-services grid |
| CS03 | Unreleased service exists in registry | No merchant-facing purchase promotion |
| CS04 | Merchant adds qualifying manual products | At most one relevant faster-setup prompt; manual path works |
| CS05 | Merchant imports standard prepared file | Existing supported free route unchanged |
| CS06 | Merchant chooses advanced Bulk Setup | Accurate scope, validated count, quote and capacity; no catalogue cap |
| CS07 | Shop published without eligible distribution | No misleading Growth offer or invented audience |
| CS08 | Merchant launches eligible campaign | One total quote; approval required; results linked to delivery |
| CS09 | Merchant requests existing-customer campaign without consent | Ineligible recipients excluded; no unauthorized send |
| CS10 | Active Intelligence pass covers requested report | Use report without extra charge |
| CS11 | User purchases single advanced report | Snapshot remains readable and re-downloadable under terms |
| CS12 | Report prerequisites missing | Explain missing records; no paid analysis promising unsupported result |
| CS13 | Expiry/security warning shown | Free actionable warning appears before optional paid monitoring |
| CS14 | Intelligence expires | Basic records remain; paid future monitoring stops per terms |
| CS15 | Automation purchased but not configured | No workflow runs until authorized |
| CS16 | Automation includes three workflow slots in approved pilot | Fourth active workflow requires eligible extension or pause of another; manual tasks unrestricted |
| CS17 | Consent revoked or invoice paid | Next applicable reminder suppressed |
| CS18 | Automation expires during queue processing | No unauthorized future send; in-flight handling audited |
| CS19 | Campaign already covers message delivery | No second charge via Automation for same included send |
| CS20 | Owner has prepaid AI capacity | Offer becomes Use existing capacity, not Buy |
| CS21 | Package includes reports and CRM | My Package shows included scope; covered upsells suppressed |
| CS22 | Package covers one location, requested analysis covers two | Check scope and quote only permitted uncovered coverage |
| CS23 | Legacy Get Paid Faster active | All previously purchased components, dates and terms remain |
| CS24 | Legacy Customer Return workflow running | Continues according to purchased term and authorization |
| CS25 | Merchant upgrades from overlapping pass | Explicit credit, extension or uncovered scope; no unintended duplicate purchase |
| CS26 | Cashier visits checkout | No owner spending prompts, no commercial account disclosure |
| CS27 | Two devices see same proactive trigger | Shared dismissal and frequency controls apply |
| CS28 | Merchant dismisses proactive offer | Cooldown respected; manual discovery still possible |
| CS29 | Quote changes or expires | Fresh quote and explicit confirmation before charging |
| CS30 | Payment pending or duplicate callback | Single canonical purchase; no duplicate charge or grant |
| CS31 | Balance insufficient or unavailable | Direct payment option; no forced top-up |
| CS32 | Paid service fails | Delivery status and remedy accessible; no double billing |
| CS33 | Commercial service unavailable/offline | Free POS and records remain available within supported offline behavior |
| CS34 | Merchant opens historical deep link | Valid purchase/detail or correct contextual destination; no broken route |
| CS35 | Billing rollout rolled back | Existing purchases, grants, workflows and history unaffected |
| CS36 | User requests merchant's own service catalogue | Booking/service management route still works independently of Billing |
| CS37 | Merchant requests specialized service intentionally | Direct eligible request path available without browsing unrelated offers |
| CS38 | Expiring sponsored entitlement | Correct restrictions/term; no sponsor data access or automatic merchant charge |
| CS39 | Report snapshot and Assistant use same metric | Consistent canonical calculation and permissions |
| CS40 | Small screen, keyboard and screen reader | Clear hierarchy, accessible controls and status, no color-only indicators |

## 16. Governing document reconciliation

This PRD supersedes the merchant-facing catalogue/navigation and offer-presentation provisions of the earlier Commercial Experience & Design Specification v1.0, subject to approval. It is an amendment, not a wholesale replacement of the commercial or product architecture.

| Existing document | Required reconciliation |
|---|---|
| Master Platform PRD v5.0 | Adopt four-layer presentation model and three primary propositions |
| Business Enablement & Commercial Architecture v3.0 | Preserve ten internal revenue pillars; distinguish presentation families |
| Commercial Opportunity Engine v1.0 / Trigger & Offer Catalogue v1.0 | Route existing IDs, prioritize covered use, suppress duplicate offers |
| Balance, Pricing & Commercial Entitlements v2.0 | Preserve canonical quote, grant, overlap and metering; configure new offer versions |
| Commercial Experience & Design Specification v1.0 | Replace broad discovery/billing IA with section 5 and contextual component |
| Mobile App, Business App, Business Web, Control Center v2.0 | Apply cross-channel responsibilities and internal registry controls |
| Setup & Migration v2.0 / Bulk Setup addendum | Retain contextual bulk and AI setup pathways, no prominent standalone setup package |
| Growth & Assisted Commerce v1.0 | Guided campaign purchase and explicit overlap boundary |
| Intelligence v1.0 / Advanced Reporting addendum | Consolidate public pass; preserve single reports and free boundaries; narrower packs remain contextual or legacy until validated |
| Automation v1.0 / Assistant v1.0 | Standard pass candidate; separate operational authorization, AI and external costs |
| Business Solutions & Packaging, Package Builder & Provisioning, Managed Implementation v1.0 | Preserve managed sales and package-specific ownership/provisioning |
| Revenue & Unit Economics model / GTM strategy | Separate new pricing scenarios from approved targets; no unvalidated forecast change |

Source review performed for this document: supplied screenshots as shown in the conversation, Commercial Experience & Design Specification v1.0, Trigger & Offer Catalogue v1.0, Balance & Entitlements v2.0 (purchase and overlap rules), Bulk Setup and Advanced Reporting addenda, and Package Builder & Entitlement Provisioning v1.0. Other documents listed above are reconciliation targets, not claims of a full line-by-line audit. No live repository, database, merchant telemetry or production configuration was inspected. The exact screen routes, current IDs, release readiness, unit costs and entitlement mappings must be verified during E1.

## 17. Decisions before production

Approve the three-proposition IA and two Billing tabs. Confirm approved Intelligence scope, monitoring frequencies, Automation workflow limits and price tests. Confirm which existing free features are protected and which legacy purchase terms require continued renewal. Validate Ghana payment and prepaid Balance arrangements and any external communication costs. Approve trigger cadence, experimental guardrails, migration parity and rollback criteria. Publish only what can be delivered and supported.

The user-facing result should be simple enough to explain without a pricing catalogue:

> **Run your business for free. Get more customers. Know your business better. Make work easier. Whenever you need additional help, Ascend is there.**

Engineering owns reusable capabilities. Commercial teams own approved offers and viable economics. Product and design own the simplicity of the merchant experience. The merchant should never have to carry the complexity of the system underneath.
