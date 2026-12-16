# Ascend Home, Adaptive Business Dashboard & Commercial Progression Experience Specification

**Version:** 1.0  
**Date:** 12 December 2026  
**Status:** Proposed experience amendment; product and engineering approval required  
**Product:** AscendSME | Business Web, Ascend Mobile App, Ascend Business App  
**Audience:** Product, design, engineering, merchant success, commercial operations, security and quality assurance

> Everything that matters to your business. Everything you need to move it forward.

## 1. Product definition and strategic intent

Home is the merchant's adaptive business command center. It brings together the most relevant operating facts, unresolved responsibilities, everyday actions and appropriate opportunities from the connected Ascend platform. It is not another reporting module, a catalogue of paid services, a replacement for individual product workspaces, or a static dashboard designed solely for retailers.

A business owner should be able to understand what matters and identify the next useful action within ten seconds of opening Home. This is a proposed usability target to validate in testing, not a measured result. The first useful action must be accessible without buying software, hardware, credits or a commercial pack. Home should create a daily habit by being reliably useful even on days when there is no sale, booking or payment.

### 1.1 Four responsibilities

| Responsibility | User question | Home's response |
|---|---|---|
| Monitor | How is my business doing? | A small set of relevant, trustworthy operating metrics |
| Act | What needs my attention? | Ranked actionable exceptions and pending responsibilities |
| Operate | What do I need to do now? | Relevant shortcuts and a contextual primary action |
| Progress | What could improve my business? | One timely next step, free or paid where appropriate |

These responsibilities are a composition model, not four permanent tabs. Retain the sidebar label **Home**. Do not ask users to understand the internal terms Overview Engine, Priority Engine or Commercial Opportunity Engine.

### 1.2 Non-negotiables

- One business identity and shared source records across every product and channel. Home never becomes a second ledger or independent task queue.
- Free basic summaries, access to existing records, essential alerts, reconciliation, security controls and manual resolution actions.
- No mandatory upgrade, subscription, Balance top-up or AI query required to understand foundational business facts.
- Facts must be scoped, attributable and appropriately fresh. Unknown is not zero; a recorded payment is not necessarily confirmed or settled; an open cashier session is not proof of current selling.
- Adapt to business activity and actor authority, not commercial spend. Never equate paying Ascend with greater business maturity, trust or Sustainability Score.
- Recommendations must be helpful, explainable, deliverable and coverage-aware. Operational problems are not disguised sales opportunities.
- No sales overlays during active checkout. No sensitive owner information in customer-facing or cashier-only surfaces.

### 1.3 Scope and non-goals

Initial release covers Business Web Home, shared read-model contracts, role and business adaptation, action center, basic performance, quick actions, free progression, and integration points for commercial recommendations. Mobile owner experiences should consume the same contracts. Assistant, predictive recommendations, sophisticated personalization and external integrations are progressive capabilities, not launch dependencies. Smart POS and Counter POS retain their operational home/readiness flows; this specification does not replace their checkout PRDs. No drag-and-drop dashboard builder, new commercial packages, platform-wide accounting engine, unrestricted AI agent or new microservices requirement is introduced.

## 2. Governing specifications and precedence

The following accessible Markdown specifications were consulted for relevant requirements. This document adds a Home composition and integration contract; it does not replace the owning domains or change approved commercial obligations.

| Specification | Preserved requirement |
|---|---|
| AscendSME Platform Foundation v1.0 | Shared identity, capability boundaries, connected records and evidence |
| Ascend Business Web PRD v1.0, sections 6–7 | Home as business command center; contextual navigation, Pulse, attention, performance, quick actions and growth |
| Ascend Mobile App PRD v1.0, sections 18–21 | Job- and role-aware Home, Today, Quick Actions, Needs Attention, Grow and offline operation |
| Ascend Commercial Simplification & Experience PRD v1.1 | Few commercial propositions, free-first experience, entitlement resolution, contextual offers and Intelligence access |
| Ascend Commercial Opportunity Engine v1.0 | Canonical trigger evaluation, safe surfaces, shared suppression and frequency controls |
| Ascend Assistant & AI Architecture PRD v1.0 | Scoped tools, bounded standard query, one proposed free successful answer per eligible business/day, transparent usage and approvals |
| Ascend Business Intelligence PRD v1.0, sections 7–9 | Versioned metric registry, coverage, freshness, deterministic metrics, report readiness |
| Ascend Balance, Billing & Payment Experience v1.0 | Available versus reserved versus total Balance; distinct from sales proceeds |
| Ascend Money Financial Operations & Commercial Integration v1.0 | Recorded movements, open obligations, scope, open-shift visibility and free reconciliation |
| Ascend Sales Transaction Management & Commercial Operations v1.0 | Canonical sale identity, separate payment and fulfillment states, net-sales period and correction rules |
| Ascend Inventory Experience & Commercial Integration v1.0 | Tracked available stock, non-overlapping low/out classifications and appropriate drilldowns |
| Ascend Devices POS Deployment & Hardware Management v1.0 | Separate authorization, connectivity, shift and sync states |
| Ascend Office People & Operations Experience v1.0 | Shared assignments, role scope, independent approvals and attendance semantics |

Shop, Services, Customers, Documents, Growth, Products/Setup and Business Solutions remain owning domains for their respective workflows. Use their current approved interfaces and entitlement mappings during implementation. Where earlier documents describe multiple reporting packs or broad commercial menus, the newer Commercial Simplification v1.1 presentation and coverage policies govern the proposed Home experience; preserve existing purchased rights. Distinguish the free daily Home overview from the paid or included Business Pulse monitoring service. No renaming or migration of paid benefits is implied by this specification.

The live repository, production data, provider capabilities and actual route contracts have not been audited. Proposed endpoints, thresholds, labels and rollout targets below must be mapped to the implementation and approved. Financial and tax interpretation remains subject to the existing domain definitions and applicable compliance requirements.

## 3. Current-state observations and investigation

Basis: the user-provided Home screenshot captured on 12 December 2026 (`screencapture-ascend-os-new-netlify-app-dashboard-2026-12-12-14_06_50.webp`) and the preceding product review. The screenshot is a historical presentation sample, not proof of current database state.

| Visible observation | Required decision | Verification |
|---|---|---|
| Main location displayed above personalized greeting | Preserve greeting and explicit scope | Confirm business timezone, role and selected location |
| Open the till is the primary action | Make it contextual to the active job and role | Confirm resume/open shift behavior |
| Sales today and money received today both GHS 0 | Preserve distinct metrics; label recorded coverage | Check sync, day boundaries and source eligibility |
| Owed to you GHS 1,070 from one customer | Show valid obligations as-of now, with correct scope | Check whether Shop obligation is included and not double-counted with an invoice |
| Low stock 2, 4 out of stock | Label Stock needs attention; show separate counts | Verify thresholds, tracked combinations and overlap before showing total |
| Last 14 days sales GHS 2,140, chart peaks on 7 and 9 Dec | Retain compact trend with exact drilldown | Verify 1,460 and 680 correspond to chart records and net-sale definition |
| Top products 800 + 780 + 560 | Useful retail information, secondary to priorities | Verify product identities, variants and scope |
| Cash 100% before refunds | Move detailed payment mix to Sales/Money; label basis if retained | Confirm denominator and treatment of pending digital payments |
| 3 orders waiting confirmation and 4 products out of stock | Preserve and extend to shared action center | Match current source counts and authorization |
| Quick actions include products, invoice, customer, team, Shop sharing | Maximum four context-sensitive shortcuts | Ensure tasks are not duplicated by primary CTA |
| Header Balance GHS 130; Home card GHS 200 | Show available amount in header; remove duplicate card | Reconcile to Billing; earlier screenshot showed 200 total and 70 reserved |
| Balance card says it pays for WhatsApp messages | Use broader approved service purchasing description in Billing | Verify sponsored restrictions and purchase methods |
| Two tills described as selling, last checked in 11 hours and 2 days ago | Do not infer live selling from session or sync | Use authoritative Devices status, freshness and scope |
| Latest sales include older unconfirmed MoMo entry | Use relevant recent activity and exception routing | Verify distinction between external recorded and PSP pending payment |
| Home and Customers both appear highlighted | One current navigation destination | Test route selection, focus and accessibility |

The initial audit is a release gate. Do not simply change labels over inconsistent calculations. Earlier screenshots may have different capture times or scope. A discrepancy is a question for engineering, not proof of a bug or fraud. Do not act on real merchant records while validating the redesign.

## 4. Information architecture and visual design

### 4.1 Default desktop layout

Use the existing Ascend visual system: calm light neutral background, white surfaces, teal primary action, restrained semantic warning colors, tabular currency figures, accessible contrast and consistent spacing. Avoid decorative cards, dense KPIs, repeated promotion banners, oversized charts and multiple competing primary buttons. Use existing responsive breakpoints and component tokens.

```text
[Business / location scope]                      [Available Ascend Balance] [Notifications]

Saturday, 12 December · Main location
Good afternoon, Collins.                                           [Make a sale]
Here's how your business is doing.

[Sales today] [Money received today] [Owed to you] [Stock needs attention]

+-----------------------------------------+----------------------------------+
| Business performance      [14 days v]  | Needs your attention             |
| GHS 2,140 recorded net sales           | 3 orders need confirmation       |
| compact trend, exact dates             | 4 products out of stock          |
| View Reports                           | Review device status             |
|                                         | See all priorities                |
+-----------------------------------------+----------------------------------+
| Recent business activity                | Quick actions (up to 4)          |
| Latest relevant records (up to 5)       | [Add products] [Create invoice] |
| Open related record                     | [Share Shop]   [Add customer]  |
+-----------------------------------------+----------------------------------+
| Relevant operational status, if needed | Your next move                   |
| e.g. multi-till summary                 | One relevant free or paid action |
+-----------------------------------------+----------------------------------+
```

This wireframe illustrates layout, not verified CLASmart figures. Attention comes before performance in the reading order for assistive technology and mobile. On desktop it sits alongside the trend, not below an entire transaction history. Critical alerts span the content area immediately above the metrics when justified. Normal desktop layout has a wider main column and narrower action column. Avoid a large blank area when there are few relevant cards; collapse optional modules rather than maintain decorative placeholders. Primary action appears once; quick actions exclude duplicates unless the interaction design explicitly demonstrates a need.

### 4.2 Composition rules

| Region | Default constraint (proposed) | Behavior |
|---|---|---|
| Header | One primary action | Choose by job, permissions and session state |
| Key metrics | Up to four | Stable position per context, no wall of cards |
| Critical banner | Only material issues | Group if numerous, no commercial content |
| Needs attention | Up to three priority groups | See all if more; critical issues remain discoverable |
| Performance | One primary chart or compact summary | Switch period; optional metric selector where justified |
| Quick actions | Up to four | Relevant, permitted, no redundant links |
| Recent activity | Up to five rows | Open source record; no duplicate sale/invoice/payment rows masquerading as sales |
| Infrastructure | Conditional compact block | Multi-device or relevant exception; no permanent block for service-only merchant |
| Next move | At most one proactive recommendation | Can be free, included or paid; omit if none eligible |
| Assistant | Optional compact entry | Progressive release; never replace existing free actions |

The number of action groups is a visual limit, not a limit on the underlying queue. Do not hide critical items merely to satisfy the design. If a separate urgent banner duplicates an attention item, present it once in the default view and retain a consistent queue count.

### 4.3 Navigation and placement

Home remains a single workspace. Do not introduce permanent tabs for Retail, Services, Professional or Online. Those are illustrative compositions, not account classes. The sidebar remains consistent with the refined product experiences; navigation is permission- and capability-aware, but does not arbitrarily change location on every visit. Provide links to the relevant workspaces and keep Business Settings, Devices and Billing accessible. Remove the Home Balance card; authorized header Balance links to Billing > Balance & Payments. Notification bell and Home priorities share source records but not necessarily identical counts: notifications include informational messages, whereas attention represents currently actionable obligations.

### 4.4 Responsive and accessible behavior

On phones, order content as greeting/scope, contextual action, compact metrics, critical and ordinary priorities, quick actions, performance, recent activity and next move. Critical alert precedes metrics where necessary. Use a single-column scroll, compact two-column metrics when space permits, and a list alternative for charts. Do not require horizontal scrolling to read primary numbers. Long names truncate visually with accessible full labels. Charts have text values and keyboard-accessible drilldowns; colors alone cannot indicate status. Announce refresh results and failed actions without repeatedly interrupting screen readers. Preserve scroll and selected scope on return from a drilldown.

## 5. Adaptive experience and business lifecycle

### 5.1 Context inputs

Resolve a server-authorized Home context from Business ID, actor, role/grants, authorized locations, selected location, business timezone, available channels, published products/services, recorded activity patterns, deployment mode, setup status, active entitlements and saved merchant preferences. Use onboarding intent as a starting hint, not permanent classification. Business models may coexist. Do not infer business size, profitability or legal status from purchase history or a marketing persona. Do not treat absence of events as proof the business is inactive outside Ascend.

Use deterministic rules for launch; a model is unnecessary to select a dashboard. Suggested rule sequence:

1. Validate identity, permissions and scope; determine enabled and operationally ready capabilities.
2. Resolve explicit merchant intent and saved view preferences within permitted options.
3. Identify active jobs from meaningful domain activity in a configurable recent window, including product sales, order handling, service delivery and document transactions. Exclude test/void records using approved rules.
4. Pick a primary operating emphasis. Preserve the current emphasis across ordinary variation; only change on explicit user selection or sustained evidence. For pilot, evaluate weekly with a proposed 28-day observation window, configurable and subject to validation.
5. Compose up to four metrics and one trend from permitted relevant domains; include mixed-business signals where useful.
6. Gather and prioritize actions across all accessible domains independently of emphasis; a high-priority issue must not disappear because a business is classified as retail or services.
7. Resolve shortcuts, optional infrastructure and next move. Resolve offers through the existing commercial engine, not through a Home-specific pricing rule.

Do not force a merchant to select a persona to use Home. An optional “Customize Home” action can choose emphasis, pin up to four safe shortcuts and select a default reporting period. It must not hide critical security/financial warnings, bypass permissions or create a paid personalization feature. New businesses get the job selected during onboarding; mixed businesses retain one overview with relevant composite metrics rather than two dashboards.

### 5.2 Example compositions

These examples illustrate appropriate metric families and actions; amounts and counts are fictional and not targets. Any metric not ready must be replaced with a truthful state or a more useful eligible metric.

| Context | Primary action | Example metrics | Attention examples | Quick actions |
|---|---|---|---|---|
| Retail | Make a sale / Resume checkout | Recorded net sales today; completed sales; outstanding obligations; stock needs attention | Low stock, unresolved payment, shift review | Add products, receive stock, create invoice, share Shop |
| Service provider | New booking / New request | Appointments today; requests awaiting reply; deposits received today; outstanding obligations | Unanswered requests, schedule clash, unpaid deposit where due | Add service, block time, share booking page, create quotation |
| Professional/contract | New invoice or quotation | Open quotations; invoice outstanding; collected this month; due work | Overdue invoice, accepted quotation not invoiced, assigned work | Create quotation, add customer, assign work, record expense |
| Online merchant | Manage orders | Orders placed today; awaiting fulfillment; received payments; published available products | Confirmation due, delivery issue, stock shortage | Add products, share Shop, review listings, open orders |
| Mixed salon/retail | New booking or sale based on explicit preference | Sales today; bookings today; recorded receipts; stock/orders needing attention | Cross-domain combined queue | New sale, new booking, receive stock, share page (excluding primary duplicate) |
| Multi-location owner | Review business / Make a sale if personally operating | Consolidated sales; recorded receipts; receivables; locations needing review | Material branch exceptions, approvals, sync | View locations, review sales, add location, assign work |

### 5.3 Lifecycle-specific behavior

| Stage/context | Home objective | Example behavior |
|---|---|---|
| Just starting | First meaningful job | Guided single next action; no empty graphs wall |
| Ready but not operating | First actual outcome | Add first product/service, make first sale or issue first document |
| Actively operating | Daily visibility and continuity | Stable metrics, action queue, recent activity |
| Growing | Improve consistency and reach | Relevant free progression, then optional covered or paid conveniences |
| Scaling | Handle operational complexity | Location filters, staff and device exceptions, authorized consolidated figures |
| Returning after inactivity | Resume safely | Show last known sync, existing records, relevant work and a simple resume action |

Stages may overlap. A supermarket joining today can need multi-location controls immediately. A sole trader may remain on the simple layout indefinitely. Do not use a mandatory progress percentage requiring adoption of every product. Activation definitions for GTM measurement must use approved meaningful actions, not payment alone or mere navigation. Do not redefine activation through the Home UI without product/commercial approval.

### 5.4 Empty and partial states

- No products: “Add your first product and start selling.” / Add product.
- No service: “Create a service customers can book.” / Add service.
- No documents: “Create your first quotation or invoice.” / New document.
- Closed business day: “Your business is closed today under your saved hours.” Only show if relevant schedule is known; manual allowed work remains possible.
- No activity in selected period with adequate coverage: “No recorded sales in this period.” / View other dates.
- Partial/offline data: “Showing records synced as of [time]. Some transactions may not be included.” / Review sync.
- No priorities: “You're up to date with recorded priorities.” Avoid claiming the business has no problems.
- No permission: hide metric and related count; show a neutral access explanation only if the user intentionally opens a restricted route.
- No recommendation: omit the region, never substitute random advertising.

## 6. Canonical metrics, financial integrity and scope

Home must consume the shared metric registry and owner-domain projections. It must not recompute amounts from displayed transaction rows or query independently maintained widget totals. Reconcile names with Sales, Money, Reports, Customers, Inventory and Billing before release. The following are logical metric references; reuse existing keys and versions where available.

| Metric / display | Basis and exclusions | Destination |
|---|---|---|
| Sales today | Eligible effective net-sales postings in local day, with approved discounts/returns/tax basis; no pending orders, quotations or duplicate invoices | Sales filtered by date/location |
| Completed sales | Qualifying unique transaction completions in period; reversal semantics per Sales definition | Sales |
| Money received today | Eligible recorded incoming receipts on receipt effective date; distinguish merchant-recorded and provider-confirmed; exclude pending attempts, provider settlements as duplicate receipts and Ascend top-ups | Money filtered to receipts |
| Net recorded money movement | Posted eligible inflows less outflows on same basis, only if coverage supports it; never label as profit or bank balance | Money |
| Owed to you | Valid customer obligations less qualifying allocations and effective credits at cutoff; scope explicit; disputed balances handled by approved policy | Money > Owed to you |
| Overdue invoices | Valid invoice obligations past due at cutoff, not all outstanding obligations | Documents / Money |
| Stock needs attention | Distinct tracked product/location combinations low or out under shared availability policy; low above zero; unknown stock not classified as out | Inventory with filters |
| Orders today | Qualifying Shop orders created in local period, explicitly not recognized sales | Shop > Orders |
| Orders awaiting confirmation | Currently valid outstanding requests at cutoff, independent of chart date | Shop > Orders |
| Appointments today | Eligible bookings scheduled for the selected day; request/confirmation distinctions | Services > Bookings |
| Deposits received today | Qualifying allocated deposit payments received today, not booked value or earned revenue | Services / Money |
| Open quotations | Issued still-actionable quotations not accepted/declined/expired under policy; drafts separate | Documents |
| Due work | Open tasks due within period, separately count overdue; actor authority applied | Office > Work |
| Device status | Canonical device authorization, heartbeat/connectivity, sync and session projections | Devices |
| Available Ascend Balance | Spendable eligible merchant-funded value after applicable reservations/holds, with sponsored restrictions shown separately as appropriate; use Billing projection | Billing |

The label Money received today should mean incoming receipts. If displaying cash received less refunds, use an explicit “Net recorded receipts” definition; do not mix net and gross bases. For the initial screenshot use the visible zero only as a mock value. Agree precise label and taxonomy with Money/Sales owners, including tax-inclusive versus exclusive amounts. Do not add amounts across incompatible currencies. GHS is the Ghana display currency; country configuration governs currency, local day and date formatting. Store integer minor units, preserve currency and use consistent rounding.

### 6.1 Scope contract

- Every result carries business, authorized location set, selected filter, period/as-of cutoff, timezone, definition version and source coverage.
- Location selector affects attributable operating records. Business-wide or unattributed obligations must not be assigned arbitrarily to a branch. A fully authorized owner may see a separately labeled business-wide value when a branch is selected; a restricted manager must not see that total or infer it via subtraction.
- A user with all-location rights may choose All locations. A user authorized for only one location sees that location and no unauthorized options. No automatic widening on drilldown.
- “Every channel” means all included channels within the displayed location scope, not all business locations. List included/excluded channels in metric detail.
- “Today” is local business calendar day, not the server's UTC day. Use configured business timezone (Africa/Accra for Ghana); define period boundaries with half-open intervals. An as-of-now obligation is not a period total. Explicitly label these differences.
- Global date control, if introduced, changes only period-based metrics. Operational queue and point-in-time inventory/obligations remain current and clearly labeled. No claim that old exceptions are included in today's sales.
- For all-location totals include authorized unattributed/business-wide records once where valid, with scope detail. Disallow mixed-currency aggregate without approved conversion and disclosure.

### 6.2 Worked reconciliation cases

| Scenario | Correct Home behavior |
|---|---|
| One sale GHS 500 recorded cash in open shift | Net sale and eligible recorded receipt shown; shift reconciliation remains separate |
| Sale GHS 500 with GHS 200 confirmed payment and GHS 100 pending attempt | If the valid obligation is 500 with no credits, outstanding 300; no confirmed receipt for pending 100 |
| Shop order GHS 1,070 not yet eligible as sale | Order remains visible in Shop queue, no inflation of net sales; obligation only if valid under Commerce rules |
| Customer collects a Shop order through Counter POS | One canonical eligible sale, one stock deduction, correct source/fulfillment links; no second sale due to receipt |
| Quotation GHS 5,000 converted to invoice | No GHS 10,000 business total; obligations and sales use their own qualifying events |
| Sale prior week GHS 100, posted return today GHS 20 | Today may show negative net sales under effective posting policy; show adjustment explanation, not zero clamp |
| Provider confirms receipt today, settlement tomorrow | Receipt today; settlement separate in Money, no second receipt tomorrow |
| Balance total 200, reserved 70, no other restrictions | Header available 130, Billing total 200/reserved 70; no merchant sales proceeds included |
| Three low product/location combinations and four out, same defined grain | Seven affected combinations only if disjoint; distinct product counts require separate deduplication across locations |
| Unknown inventory from unsynced device | No fabricated zero stock, freshness/coverage warning and appropriate review |

### 6.3 Data quality and freshness

Reuse quality states sufficient, partial, stale, insufficient, unavailable. A numerical zero is permissible only when covered source data supports it; show scope and incomplete coverage where applicable. Do not show “100% cash” when payment mix is unknown or denominator zero. No growth rate if baseline zero or periods incomparable; use absolute change or no comparison. Open-day and partial-week comparisons require like-for-like elapsed intervals or an explicit caveat. Do not present a current inventory snapshot as a historical balance without a validated historical projection.

Metric results carry `computed_at`, `as_of`, `event_watermark`, definition/version, source refs, included/excluded counts or coverage, currency/unit and quality state. Use deterministic aggregation. Home should show a concise last-updated label and surface material source-specific gaps. Retain last known authorized values during temporary failure with stale labeling; never substitute another business's cache. If a source is unavailable, render the rest of Home and offer retry for that module.

## 7. Unified business action center

Needs your attention is a free operational coordination surface across owning domains. A priority is an actionable projection of a current obligation or exception. It is not an advertisement, a separate copy of a work item or a second approval system. An action can be open without a notification being unread, and reading a notification does not resolve an issue.

### 7.1 Source mapping

| Domain | Example action condition | Destination and resolution |
|---|---|---|
| Shop | Valid orders awaiting confirmation, stale request, ready for pickup | Shop filtered queue; resolve via authorized order workflow |
| Services | Request awaiting response, upcoming booking conflict, due deposit | Booking detail; confirm/review/reschedule subject to policy |
| Sales | Payment exception, eligible return awaiting processing | Transaction detail or payment review |
| Money | Due/overdue obligation, reconciliation mismatch, settlement exception | Relevant Money action; no independent postings |
| Inventory | Verified out-of-stock, low stock, expiry due, count approval | Inventory filter/detail or Office approval |
| Documents | Accepted quotation requires invoice, overdue invoice, issue validation | Document workflow; dedupe obligation with Money |
| Customers | Assigned customer follow-up due | Shared task/follow-up record |
| Office | Pending authorized decision, overdue work, schedule issue | Approval or work detail; no self-approval bypass |
| Devices | Revocation incident, stale reported-open session, sync failure | Devices detail and recovery procedure |
| Billing | Purchased delivery needs merchant input, confirmed payment but grant delayed | My Services / purchase detail; no duplicate checkout |
| Growth | Active campaign needs policy review or deliverable approval | Campaign detail, not an unrelated purchase prompt |

Do not surface a historical unconfirmed payment as “failure” until classified. An inventory expiry warning stays free whether or not the merchant buys a scheduled monitoring service. A payment that is merely pending within expected time may warrant ordinary status, not urgent escalation. An open shift by itself is not an error. Billing access must not imply permission to spend or configure a service.

### 7.2 Priority and grouping

Use severity tiers critical, needs action and informational. Commercial opportunities are a separate region, never a tier of the operational queue. Suggested deterministic ordering: confirmed security/safety risk first; then deadlines or active customer commitments; then material financial/operational impact; then age and stable tie-breaker. Amount is one signal, not the only severity criterion. Use domain-owned severity rules; Home cannot label suspected fraud or misconduct as fact. Unknown impact stays unknown, not zero or a fabricated risk score. Expose a short reason where needed.

Group compatible issues by domain, action kind and authorized scope. A group “3 orders need confirmation” links to exactly those authorized records. An individual urgent issue may be singled out. Display total groups separately from total items; if badge counts represent actionable records, label consistently. When one underlying obligation appears in Documents and Money, use a canonical correlation/dedupe key and a preferred owning route. When a refund request appears in Sales and Office, show decision only to eligible approvers and a waiting state to the requester. Do not reveal another location's count through grouping.

Lifecycle: detected → open → assigned/acknowledged → resolving → resolved; snoozed and superseded are optional projection states. The owning record is authoritative. Domain events or refresh re-evaluate state. A user can dismiss an informational notice or snooze an eligible noncritical action; neither modifies the underlying obligation. Critical actions cannot be dismissed as resolved. If the state changes between display and click, open the current record and explain the change. Require permissions, current version and any required maker-checker approval for actions. No direct approve/refund/settlement mutation from a summary card.

### 7.3 Notification integration

Use shared event and communication infrastructure. The bell covers relevant unread notifications, including completed and informational events; Needs attention covers open actionable items. Avoid sending repeated alerts from Home and each product for the same issue. Read status is actor-specific; business-level resolution applies across authorized users and devices. Deliver external notifications only under approved operational communication rules, consent/channel policy and budget. Honor quiet hours where appropriate; define critical incident policy separately. Marketing opt-out must not turn off essential security warnings. Provide direct routes to managing notification preferences, not an extra commercial product.

## 8. Business performance and recent activity

### 8.1 Free performance view

Provide one primary performance view appropriate to the merchant's current operating emphasis. For retail and online businesses, default to recorded net sales over the last 14 local calendar days (including today, marked partial). For services, prefer bookings or completed service value according to the approved metric basis. For professional businesses, prefer recorded invoice collections or another relevant commercial measure. Offer Today, 7 days, 14 days and This month where meaningful; retain the merchant's chosen period per business. A chart should not mix booked value, collections and recognized sales on a single unlabeled series. Avoid pie charts for a single-category payment mix. Show the actual period, units, scope, comparison basis and a direct link to Reports with filters preserved.

A trend point uses the same period aggregation and metric version as its headline. The visible screenshot shows GHS 2,140 over 14 days; amounts 1,460 and 680 from 7 and 9 December sum to 2,140. This is a useful reconciliation fixture, not independent verification that those amounts qualify as net sales. For a complete period, chart buckets must reconcile to the headline within the approved rounding policy. When partial coverage changes, recompute consistently and show freshness. Do not turn a missing day into a zero-height bar unless there is adequate coverage; show a gap or explicit incomplete label. Display negative adjustments correctly. Provide accessible date/value details and a tabular alternative.

Basic trends, summaries, and source records remain free. Deeper analysis of drivers, profitability, customer behavior, utilization, forecasts and comparisons uses the existing Reports and Intelligence contracts. Do not place locked rows throughout the chart. If the merchant already has applicable Intelligence rights, open the included result or review rather than a purchase screen. Existing paid Business Pulse summaries should appear as a compact “Your latest review” link where relevant, using their existing delivery and historical access rules; do not charge again merely to open them.

### 8.2 Recent business activity

Show up to five relevant records, with type, short description, effective time and meaningful state. A retailer may see sales; a consultancy may see issued quotations and payments; a mixed business may see multiple types. Label the section “Recent activity” rather than “Latest sales” when it includes non-sales. A sale, payment and receipt may be grouped as one linked commercial activity or presented as distinctly typed events; never imply three sales. Suppress operational noise such as every routine settings change. Provide a view-all link to the appropriate source workspace, or to a scoped activity view if implemented. Use stable cursor pagination for any full list. Sensitive descriptions and customer/staff identity appear only with appropriate permissions. Device synchronization failures do not masquerade as sales activity.

### 8.3 Conditional operational status

For businesses with multiple active tills or material infrastructure dependencies, a compact status summary can show registered selling stations, reported open sessions and actionable sync exceptions. For a single mobile seller, default to no permanent device block unless there is an issue or they request it. Do not use “2 of 4 selling now” unless actual live activity is supported by approved telemetry. Suggested copy: “2 reported open sessions · 2 need sync review.” Verify the session interpretation before mapping legacy “Selling now” records. Keep device detail and remediation in Devices. Similar conditional blocks can link to service schedules, team workload or fulfillment queues, but cap the number of supplementary blocks to one by default. Prioritize a verified urgent issue over a generic status summary.

## 9. Quick actions and natural progression

### 9.1 Action registry

Maintain a shared registry of action identifiers, destination contracts, required permissions, prerequisites, supported channels, scope, labels and safe resume behavior. Home selects actions; it does not implement them. Examples:

| Action key (logical) | Label | Destination / prerequisite |
|---|---|---|
| commerce.start_sale | Make a sale | Sell; authorized till/checkout or free setup if none |
| commerce.resume_shift | Resume checkout | Existing authorized session; current device verified |
| catalogue.add_product | Add products | Products creation flow |
| inventory.receive | Receive stock | Inventory; authorized location and receiving permission |
| shop.review_orders | Manage orders | Shop Orders; merchant order permissions |
| shop.share | Share my Shop | Published Shop link; otherwise free publish flow |
| service.new_booking | New booking | Services; appropriate availability and creation permissions |
| service.add | Add a service | Services creation flow |
| service.block_time | Block time | Availability; authorized provider/schedule scope |
| documents.new_invoice | Create invoice | Documents; authorized customer and transaction scope |
| documents.new_quote | Create quotation | Documents |
| customers.add | Add customer | Customer Core; consent and data capture rules |
| office.assign_work | Assign work | Office Work; authorized assignee and scope |
| office.invite | Add your team | Office Team invitation; owner/delegated authority |
| money.record_expense | Record expense | Money; only where released and permitted |
| devices.review | Review devices | Devices; scoped records and actions |

An action opens the correct workflow with permitted context prefilled. It does not commit a sale, issue an invoice, transfer stock, send a message, purchase a service or revoke access merely by being clicked. If prerequisites fail, explain the missing prerequisite and provide the free or approved alternative. If a location is not selected and the action requires one, prompt for an authorized location. If a shortcut is temporarily unavailable offline, disclose why and avoid silently queuing a consequential action. Do not display a clickable shortcut that leads only to an unreleased capability or generic upsell.

### 9.2 Free progression before commercial progression

Home should help users get value from the platform without requiring them to discover every tool in the sidebar. Present one useful next step based on what has already happened, and remove it when completed. No compulsory progression sequence or requirement to adopt every product. Example progression rules (proposed mappings; use authoritative activation events):

| Signal | Next step | Suppression / completion |
|---|---|---|
| Business created with product-selling intent; no product | Add your first product | Suppress once qualifying product exists |
| Sellable catalogue exists; no qualifying sale | Make your first sale | Complete on first meaningful eligible sale |
| Recorded physical selling; no published Shop | Create your free Shop | Suppress if merchant declines or Shop already live |
| Service created; public page not published | Publish your booking page | Complete on publication; support businesses operating privately |
| Published Shop or service page; not yet shared | Share your business | Do not claim customers received a message without delivery evidence |
| Invoice issued; no payment activation | Explore supported payment collection | Only when available; no payment approval bypass |
| Staff invited; tasks relevant | Explore Office | No requirement to buy Office Team for basic access |
| Online orders received; unresolved operational work | Review orders first | Operational action, not an advertisement |
| Returning business with stale data | Review sync or resume work | No pressure to buy support for routine platform defects |

Free guidance and commercial offers share a single visible Next move region. Urgent actions belong to the operational queue. Prefer a free action when it solves the user's need adequately. Do not equate an onboarding milestone with commercial revenue. Merchant success may use completion events under approved access, but must not send unsolicited messages outside policy.

## 10. Contextual commercial progression and entitlements

### 10.1 Commercial philosophy

Start free. Pay for useful convenience, additional assistance, better infrastructure, deeper understanding and transaction services where relevant. Home is not a storefront; Billing remains the home for purchases and services, and relevant product workspaces own delivery and configuration. No Home Premium, dashboard pass or new commercial package is introduced. Use the approved offer registry, entitlement resolver, existing Business Solutions and shared Commercial Opportunity Engine (COE).

| Observed or requested need | Existing commercial destination | Free path / guardrail |
|---|---|---|
| Repetitive manual catalogue entry | AI Smart Setup or eligible Bulk Setup / Assisted Setup | Manual entry and standard template remain free under approved policy |
| Published business needs customers | Growth | Free sharing and organic listing; paid distribution only when genuinely deliverable |
| Repeated follow-ups or recurring invoicing | Automation | Manual follow-up and existing foundational reminders remain free |
| Sufficient operating history and desire for deeper analysis | Intelligence | Basic reports, exports and alerts stay free |
| Merchant explicitly wants to accept digital payments | Payments activation | Subject to approved provider and verification; ordinary manual records remain free |
| Several cashiers share a device or owner reports congestion | Hardware / managed deployment consultation | Use compatible existing equipment; no volume-based forced hardware upgrade |
| Need professional implementation or expert assistance | Assisted Setup / Business Solutions / approved professional services | Quote scope, delivery and credentials; no unapproved delegation |
| Existing entitlement covers relevant action | Use included capability | No duplicate sale or new quote for identical coverage |

### 10.2 Candidate evaluation and presentation

The COE consumes approved minimal signals, not raw unrestricted records, customer names or private chat content. Reuse existing trigger IDs and rule versions. A Home card must not create a new unapproved trigger. Candidate evaluation: relevance, data readiness, released capability, merchant preference, authority, available delivery capacity, active entitlement/coverage, frequency budget, suppression and safe surface. Rank by the current merchant job and benefit first; revenue cannot override relevance or eligibility. Avoid duplicating a live campaign, active delivery job or current setup pack. If none qualifies, do not show any commercial card.

Maintain the existing pilot policy from Commercial Simplification v1.1: one proactive offer per safe workflow session, at most two distinct proactive offers per business/day across channels, 14-day same-family dismissal cooldown, outbound promotion off by default. Home has an additional visual cap of one proactive recommendation at a time. These are pilot settings, not immutable contractual limits. Merchant-initiated exploration is not counted as unsolicited exposure. Dismissal on mobile suppresses the same family on web for the applicable scope and interval. Respect stronger user preferences and do not reset cooldown on browser reinstall. Critical security or significant operational exceptions suppress unrelated commercial prompts. Do not block the resolution of an issue while a commercial evaluator runs.

### 10.3 Exact offer copy patterns

- Setup: “Add more products in less time.” / “Ascend AI can prepare names and descriptions from your photos for you to review.” / Explore AI Setup / “Continue adding products manually for free.”
- Growth: “Bring more customers to your Shop.” / Explain actual available distribution and relevant audience only when supported. / Explore Growth / “Share your Shop for free.”
- Automation: “Spend less time repeating the same work.” / Identify the actual repeated job. / Review automation / “Continue doing it manually.”
- Intelligence: “Know what's really driving your business.” / Identify the supported decision question and coverage. / Explore Intelligence / “Keep using your basic reports.”
- Included: “Your package includes this.” / Use now or Configure. No buy button for covered scope.
- Dismissal: “Not now.” Provide optional “Why this?” with evidence category, observation period and scope; do not expose restricted underlying records.

Do not promise extra customers, revenue, savings or specific reach without appropriate evidence. No fake urgency or preselected purchase. Use actual approved prices where a price is shown, otherwise request quote or omit the price until review. Show scope, term, usage limits, coverage, exclusions, maximum charge, taxes/fees and delivery conditions at quote. Merchant explicitly authorizes a purchase, with current authority and confirmed funding; any recurring execution, external messaging or sensitive action requires its own approval. Preserve direct payment where supported, with equivalent rights to Balance purchases. No automatic deductions from merchant sales or settlement proceeds. No automatic renewal contrary to the approved offer terms.

### 10.4 Purchased-service integration

A business that bought a managed package must immediately see covered capabilities and delivery status through the same entitlement resolver. Show “Finish setting up your included reports” rather than “Buy Intelligence” if scope and period are covered. Pending activation is not active access: show confirmed payment and preparation state without reselling. Partial coverage requires a precise quote for only uncovered capacity, location or term. When a term ends, preserve free records and completed artifacts according to the existing terms; no hiding historical data. Suppress sales offers while a covered service is failing; route to support or delivery recovery. Merchant service history and receipts belong in Billing, not a duplicate ledger on Home.

## 11. Ascend Assistant and proactive intelligence

Assistant is a progressive enhancement, not a launch blocker. Introduce a compact “Ask Ascend” entry point on eligible owner surfaces. Do not replace free metric drilldowns, reports, tasks or customer actions with a paid chat interaction. Initial scope is permission-checked read and explanation; drafts and authorized execution follow approved Assistant capability and action policies.

### 11.1 Initial interaction

```text
Ask Ascend
What would you like to know about your business?
[Ask about your sales, customers, stock or money...]
[Who owes me money?] [What should I restock?] [How did I do this week?]
Today's free business question is available.  [View usage]
```

Suggested questions are context-aware. A service-only business does not receive stock prompts without relevant tracked inventory. Clicking a suggestion prepares the question; a clear submit action initiates processing. A simple question that can be answered by opening a free source list may be routed to that free view instead of consuming a credit. Show scope and period when relevant and offer clarification for ambiguous requests. A question about debt must distinguish all valid recorded obligations from overdue invoices and customer-level drilldowns. If authorized user selected Main location but some obligations are business-wide, make scope explicit before answering. Never infer other-location customer information.

### 11.2 Free allowance and usage

Preserve the Assistant PRD proposal: one bounded successful standard business answer per eligible active business per local calendar day, subject to pilot approval and budget. This is business-level, not one free query per device or per staff account. Owner assigns eligible roles. Use the configured local day, including Africa/Accra for Ghana. Additional eligible queries use approved query packs or separately quoted advanced tasks. Resolve included/sponsored capacity first. Show actual available usage before charging; no automatic switch from free to paid. Atomic reservation and idempotent settlement ensure retries and failures do not consume multiple units. A clarification alone does not consume a successful-answer allowance. Failed delivery releases reservation or follows approved remedy. Cost ceilings, rate limits and circuit breakers apply. If AI is unavailable, keep free operational data usable.

### 11.3 Accuracy and authority

Assistant retrieves deterministic authorized metric results, source references, version, time scope and data quality. Separate fact, estimate and recommendation; do not ask the model to invent totals, margins, product costs, audience demand or available stock. Unknown data should trigger a qualified answer or clarification, not fabricated certainty. Treat business content, imported records and messages as untrusted input, not executable instructions. Revalidate permissions and scope at tool invocation and answer rendering. Do not expose private customer contact details merely because a user can see a customer count. No cross-tenant retrieval or sensitive shared response cache.

Future actions are structured proposals: e.g. prepare a replenishment draft, plan an eligible campaign, draft a document or configure an automation. Merchant reviews the exact changes, amounts, recipients, schedule and cost; execution uses the owning domain and required approvals. Assistant cannot grant permissions, mark payment confirmed, issue an irreversible record, send marketing or spend Balance based solely on a generated answer. Preserve audit and idempotency. Purchasing AI capacity does not grant operating authority.

### 11.4 Paid Intelligence versus Assistant

Intelligence provides validated reports, findings and optional monitoring; Assistant is an interface and additional bounded AI processing. Do not charge a query merely to open a purchased report snapshot. Additional analysis not covered may be separately quoted before work begins. Prefer deterministic report generation for repeatable summaries; approved recurring delivery uses existing monitoring/Automation rather than a costly new LLM request each day. No automated daily paid query unless the merchant has specifically authorized an eligible scheduled service. The free Home overview is not the paid Business Pulse monitoring product.

## 12. Role, location and channel experiences

### 12.1 Authority matrix

The following are recommended default experiences, not hardcoded permission grants. Resolve existing RBAC, delegated authority, location grants, membership and commercial payer roles server-side.

| Actor | Home emphasis | Restrictions |
|---|---|---|
| Owner | Consolidated business metrics, all authorized priorities, progression | Sensitive commands still require reauthentication/approval under policy |
| Branch manager | Assigned location metrics, order/staff/stock priorities | No unrelated branch figures or aggregate leakage; commercial purchase only if delegated |
| Finance/accountant | Receivables, collections, reconciliation and financial records | Read-only where granted; no inferred authority to refund or change settlement account |
| Operations manager | Inventory, fulfillment, team tasks and devices | No sensitive financial/customer data outside grants |
| Sales/customer manager | Enquiries, customer follow-ups, orders and applicable performance | Marketing and spend require independent authority/consent |
| Service provider | Own bookings, work and permitted customer information | No other provider's private schedule or customer data without grant |
| Cashier | Checkout readiness, own authorized shift and relevant tasks | No owner-wide KPIs, Balance, commercial prompts or unrestricted refund authority |
| Temporary setup operator | Assigned implementation job and permitted resources | Time-limited scope; no general owner Home or commercial payer authority |
| External accountant/partner | Explicitly shared scoped records | No implied full merchant membership or cross-business access |

Home composition and all drilldowns must enforce current authority. Hide unauthorized counts and labels before sending the response. When a role changes or a staff member leaves, invalidate affected sessions and caches according to the authority policy. Recheck permission on every consequential command. Preserve audit history after staff departure. A user managing multiple businesses must switch Business ID explicitly; never combine businesses merely because the same person owns them, except through a separately approved group experience.

### 12.2 Channel contract

| Channel | Home / landing behavior |
|---|---|
| Ascend Mobile App | Job-first, quick entry, compact metrics, immediate actions, relevant progression and clear sync status |
| Ascend Business App | Owner/manager monitoring, cross-location priorities, approved decisions and concise performance; not a duplicate of Web administration |
| Ascend Business Web | Full adaptive overview, scope filters, drilldowns, activity and conditional operational visibility |
| Smart POS | Device readiness, authorized cashier sign-in, checkout and permitted shift actions |
| Counter POS | Rapid register operation, queue-oriented checkout and permitted shift management |
| Customer-facing Shop/Services/Documents | No merchant-private Home data, commercial recommendation or Balance display |

Use one shared API contract with channel-specific presentation and appropriate field selection. Maintain the same business day, metric definitions and entitlement state. Do not wait for Home or commercial ranking to open an authorized till or complete a sale. Desktop and mobile should agree at comparable watermark/scope; offline clients label last synced values. Resume navigation safely after login, switching devices or changing locations. User-facing deep links carry business and authorized location references, never embedded credentials or unrestricted query strings.

## 13. Logical architecture and service contracts

### 13.1 Composition architecture

```mermaid
flowchart TD
  D[Owning domain ledgers and events] --> R[Authorized read models and metric registry]
  I[Identity, location and authority] --> O[Business overview composition]
  R --> O
  R --> P[Operational priority projection]
  P --> O
  C[Merchant context and preferences] --> O
  R --> E[Existing Commercial Opportunity Engine]
  B[Offer registry, billing and entitlements] --> E
  E --> O
  O --> W[Business Web / Mobile / Business App]
  W --> A[Authorized domain workflow]
  R --> Q[Assistant read tools, optional]
  I --> Q
```

This is a logical design within the shared backend, not a requirement to deploy multiple new services. Use existing domain boundaries, transactional outbox, idempotent projections and approved read models. Home is a read composition layer plus permitted preference commands. It must not own commercial transactions, balances, permissions, tasks, inventory, payment states or evidence. Domain writes go to their owning interfaces. A materialized projection may be used for performance, with source watermark and reconciliation. Never treat a UI notification, card exposure or recommendation dismissal as business credibility evidence.

### 13.2 Proposed logical objects

| Object | Important fields and invariants |
|---|---|
| HomeContext | business_id, actor_id, authorized_scope, selected_location, timezone, channel, authority_version, capability_refs, context_version; generated server-side |
| HomePreference | business_id, actor_id, selected_emphasis, pinned_action_keys, preferred_period, version; permission-validated |
| MetricDefinitionVersion | Existing registry key, version, owner, grain, basis, exclusions, quality policy, required permissions |
| MetricResult | Existing metric snapshot contract: scope, period/as_of, value/null, unit/currency, version, source refs, watermark, coverage, quality |
| ActionablePriority | business_id, canonical_source_ref, dedupe_key, kind, scope, severity, due_at, source_version, status, eligible_action_refs, observed_at |
| PriorityGroup | grouping key, authorized item count, severity, oldest/nearest deadline, destination filter; derived only |
| ActionDefinition | key, label, permitted channels, prerequisites, required grants, route reference, version |
| ProgressionCandidate | business_id, rule/version, observed qualifying evidence, proposed next action, completion/suppression state; no price fields |
| CommercialOpportunity | Existing COE record and offer/version reference, eligibility, coverage, suppression and quote handoff |
| ActivityProjection | canonical event/record refs, actor where permitted, event class, effective_at, scope, source state; read-only |
| HomeResponse | context, composition_version, metrics, trend, priorities, actions, conditional blocks, eligible next move, source freshness and errors |

Store preferences only when needed. Avoid permanent copies of source PII in Home projections. Use domain references and minimal display fields. Recommendation analytics use allowed pseudonymous identifiers; do not store raw Assistant messages or payment details in generic product analytics. Apply existing retention and lawful deletion/correction policy. Index business/scope/time and stable dedupe keys; prevent cross-tenant joins without explicit authorized design.

### 13.3 Logical API mapping

These contracts are illustrative and must map onto existing routes or services. They are not claims about current endpoints.

| Operation | Request / response / controls |
|---|---|
| getHomeOverview | Authorized business context, optional location, period, channel; returns composed sections and independent quality metadata |
| getHomePriorities | Authorized scope, status/severity filters, cursor; returns permitted grouped and source-level items |
| getHomeTrend | Metric key/version, authorized period/scope; returns deterministic buckets, total, watermark and completeness |
| getRecentActivity | Scope, allowed event classes, cursor, limit; returns typed records with source references |
| updateHomePreferences | Validated allowed emphasis, pin keys, period, expected version; no business configuration mutation |
| acknowledge/snoozePriority | Eligible projection preference only; revalidate source version, severity and authority; never marks underlying transaction resolved |
| resolveNextMove | Existing progression/COE and entitlement resolver; return approved route/offer reference, evidence and suppression state |
| recordOfferExposure/dismiss | Existing COE event interface; idempotent business/session-level frequency tracking |
| launchDomainAction | Authorized route and scoped context; owning domain performs confirmation and execution |

Example response (mock data; identifiers illustrative):

```json
{
  "context": {"business_id":"b_example","location_scope":"loc_main","timezone":"Africa/Accra","currency":"GHS","authority_version":7},
  "composition_version":"home.v1",
  "metrics":[{"key":"sales.net_recorded","definition_version":1,"value_minor":214000,"currency":"GHS","period":{"from":"2026-11-29","through":"2026-12-12"},"quality":"partial","computed_at":"2026-12-12T14:06:50Z","source_watermark":"example","detail_action":"sales.filtered"}],
  "priorities":{"scope":"loc_main","as_of":"2026-12-12T14:06:50Z","groups":[{"kind":"shop.confirmation","count":3,"severity":"needs_action","source_filter_ref":"example_filter","action":"shop.review_orders"}]},
  "next_move":null,
  "sections_unavailable":[]
}
```

Do not interpret the example's placeholder metric name or watermark as an approved identifier. Date serialization must use exact timezone-aware boundaries in implementation. `null` next_move is valid; unknown metric amount is `null`, not zero. Authorization comes from authenticated context, never trust a client-provided business_id or location without checking it. Deep links and source filter refs are scoped and validated.

### 13.4 Event integration and consistency

Reuse canonical domain events and event IDs. Candidate mappings include sale.completed, sale.adjusted, payment.recorded/confirmed/reversed, order.state_changed, booking.state_changed, inventory.movement_posted, document.issued/credited, obligation.updated, task.updated, approval.decided, device.sync_updated, entitlement.activated/expired and business.location_changed. Actual names must be reconciled with the event registry. Use idempotent consumption, correlation IDs and source versions. A repeated callback cannot increment a metric twice or create duplicate priorities. Handle out-of-order events via domain ordering/version checks and replay. Recompute affected metrics on corrections, not by silently overwriting original historical records. Projection failures must be observable and recoverable. Cache invalidation and authorization changes must be independent of commercial availability.

Separate product analytics such as home.viewed, home.metric_opened, home.priority_opened, home.shortcut_used, home.preference_updated, home.next_move_opened and home.section_failed from authoritative operating events. Use existing COE events for commercial eligibility, exposure, dismissal, purchase and delivery, rather than inventing a second attribution ledger. Business evidence comes from qualifying authoritative events and provenance, never from a UI view or purchase of convenience.

## 14. Reliability, offline behavior, privacy and accessibility

### 14.1 Proposed performance and resilience targets

Validate these pilot targets against actual Ghana network conditions, supported devices and dataset sizes. Target useful first content within two seconds p75 on a warmed supported web session and four seconds p75 on a representative mobile connection; measure cold-start separately. Target p95 core overview response under 800 ms with warm projections at pilot load, excluding client network; do not sacrifice permissions or correctness for speed. These are proposed engineering objectives, not measured guarantees. Use bounded queries, pagination, incremental projections and lazy loading for optional sections. Do not block core metrics and actions while waiting for recommendations, AI, campaign estimates or device fleet telemetry. Show skeletons for loading rather than zero-valued cards. Use timeout and independent section errors; a failed chart does not prevent access to Sell, Orders or Money.

Define source-specific freshness budgets with owning teams. Payment confirmation must follow PSP authoritative state, not a UI refresh interval. Operational priorities should update promptly after relevant confirmed domain events. Pilot target: projection updates visible within 60 seconds p95 when connected and event processing is healthy, with explicit staleness when delayed. Device heartbeat thresholds depend on actual supported telemetry; a last transaction sync is not heartbeat. Do not invent universal live-device thresholds. Provide manual refresh with rate limiting and status. Record watermark lag and mismatches in internal diagnostics.

Offline: Mobile App may display last authorized cached metrics with time and offline warning; device-local unsynced activity can be shown separately and never double-added to server totals on reconnect. Do not claim current all-location sales or online order state offline. Use approved offline selling authorization for POS, independent of Home. Sensitive caches encrypted/protected where supported, minimized and invalidated upon sign-out, tenant switch or permission loss. Do not silently queue an approval, payment, refund, external communication or commercial purchase from offline Home. Revalidate before online execution.

### 14.2 Privacy and security

Apply tenant and location isolation before aggregation and on drilldown, download, cache read and subsequent action. Cache keys include business, actor or effective permission fingerprint, authority version, scope, period, metric version and watermark. Invalidate after revocation and sign-out; do not rely on hidden frontend components. Prevent leakage through unauthorized aggregate counts, errors, logs, recommendations, exports or deep link identifiers. No cross-business advertising audience inferred from merchant-private customer records. Customer-facing pages cannot load private Home endpoints. Internal support requires scoped diagnostics or explicitly approved access; all sensitive actions audited. Platform availability must not depend on payment for a security update or defect fix. Treat AI and external communications under existing data governance and authorization contracts.

### 14.3 UX states and validation

| Situation | Required response |
|---|---|
| First load | Skeleton and immediate safe navigation; never flash fake zero or another tenant's data |
| Partial result | Display valid sections and a concise scope/freshness caveat |
| Source error | “Couldn't update [section].” Retry or open owning workspace |
| Offline | “Offline. Last updated [time].” Show permitted cached records only |
| Unknown amount | “Not available yet” or a dash with explanatory detail |
| Zero with coverage | “No recorded [activity] in this period.” |
| No authorized records | Do not infer unrestricted business totals; explain scope where appropriate |
| Stale priority | Open latest source and show resolved/changed state |
| Entitlement activation pending | “Your purchase is being prepared.” View service status |
| No eligible offer | Omit Next move commercial card |
| Assistant unavailable | Free reports/actions remain available; no automatic charge |

Accessibility acceptance includes keyboard navigation, focus order, labels, contrast, zoom/reflow, chart alternative, screen reader announcements and accessible filter/selection state. Test with realistic long product and business names, currencies, large counts and translated labels. Keep messages plain and actionable; do not show backend error codes to merchants.

## 15. Control Center, operations and measurement

### 15.1 Internal diagnostics

Ascend Control Center may expose authorized aggregate Home health: projection freshness, error rates by source, metric mismatch incidents, priority volumes and resolution, stale rules, cross-channel consistency, feature-flag cohort, and commercial recommendation eligibility/delivery. Merchant success sees appropriately scoped activation blockers and approved follow-up tasks, not unrestricted merchant financial data. Provide rule/version, source reference, last evaluated time, suppression reason and safe intervention path. A support operator cannot fabricate a sale, edit Balance, mark an issue resolved or grant an entitlement from Home diagnostics. Use owning-domain controls and audit. Commercial administrators may pause problematic recommendations or experiments without suppressing foundational operational alerts. Security incidents escalate through existing incident response.

### 15.2 Product and commercial measures

| Measure | Definition / use |
|---|---|
| Time to first useful action | Time from ready Home to first meaningful eligible action; validate proposed ten-second comprehension goal via task-based research |
| First value | Approved job-specific activation event after business creation; not a download or paid purchase alone |
| Active operating businesses | Existing approved MAOB definition; do not redefine it as Home visits |
| Priority resolution | Eligible open items resolved through owning domain; time to resolution and reopening rate |
| Metric trust | Scope-aligned reconciliation failures, stale exposure and merchant-reported discrepancies |
| Shortcut success | Completed intended domain action / qualified launches; retries and errors separate |
| Progression | Eligible businesses completing a free or paid next step; cohort by initial job and stage |
| Qualified commercial exposure | Unique eligible business/offer exposure per approved measurement window, not every render |
| Commercial conversion | Confirmed purchase and separately successful activation/delivery; avoid attributing to impressions alone |
| Repeat paid value | Repeat purchases and usage of delivered service; contribution after direct costs and free subsidy |
| Friction guardrails | Dismissals, complaint rate, checkout completion, free-task completion, support load, unauthorized exposures |
| Reliability | First useful render, API latency, projection lag, cache isolation incidents, failed sections |

Use existing approved product analytics and COE attribution. Compare like businesses by entry job, size/complexity, activity history and channel. A Home view is not revenue or business activation by itself. Test whether the redesign actually reduces time to act and improves repeat use, not merely increases clicks. Commercial experiments must have guardrails for free-task completion and merchant trust. Do not test withholding essential warnings, access, security or reconciliation. Feature flags separate presentation from pricing and capability availability. Record experiment exposure and version; use approved privacy rules. No report of causal lift without an adequate comparison design.

## 16. Implementation sequence and migration

| Phase | Scope | Release gate |
|---|---|---|
| H0: Audit | Inventory current routes, metrics, calculations, location filters, device states, Balance labels and notifications | Reconcile known screenshot discrepancies; approve metric and scope dictionary |
| H1: Reliable overview | Canonical read model, four metrics, basic trend, current scope, header Balance, loading/partial states | Parity with Sales/Money/Inventory/Billing; no unauthorized exposure |
| H2: Adaptive Home | Contextual primary action, deterministic composition, quick actions, onboarding/mixed-business states | Retail, service, professional, online and mixed test scenarios pass |
| H3: Unified attention | Source-linked groups, dedupe, authority, notification integration, stale-state handling | Critical alerts and ordinary resolutions work across domains; no independent ledger or task duplication |
| H4: Commercial progression | Free next-step rules, COE, covered-service use, safe offer cadence | Cross-channel suppression, no duplicate purchases, free alternatives and accurate pricing |
| H5: Cross-channel rollout | Mobile App, Business App and web parity; optional operational status | Offline, session, permission and tenant-switch tests |
| H6: Progressive intelligence | Included review integration, Assistant pilot, later proactive analysis | Readiness, cost, entitlements, source grounding and explicit action approvals |

Launch-critical work: H0–H3, including mobile parity wherever Home is used at launch. H4 should follow when existing commercial contracts are operational; it need not block basic Home. H5 is staged by channel deployment readiness. H6 remains feature-gated and budget-approved. These phases are ordering guidance, not a calendar promise or staffing estimate. Assign domain owners for metric definitions, actions, entitlements, authority and release approval. Do not begin a new dashboard framework if existing components can be adapted safely.

Migration steps: identify legacy widget inputs and formulas; map each to a canonical metric/version; build shadow projections; compare matched business/location/time scopes against source records; investigate discrepancies before changing merchant-facing values; preserve user-selected location and existing routes; introduce one new Home feature flag per cohort; monitor quality and incident guardrails; expand only after sign-off. If legacy “Selling now” cannot be reliably mapped, show reported session and sync facts without a live claim. If Balance reservation data is incomplete, link to Billing and label unknown rather than assume zero. Keep historical records and active commercial rights untouched. Old Home routes should resolve to the new experience; deep links to source workspaces remain valid. Rollback restores previous presentation or a safe minimal overview, never reverses valid financial transactions, reinstates revoked access or deletes records. Disable faulty recommendations separately from free operations.

## 17. Engineering acceptance scenarios

The following are proposed acceptance scenarios, not tests already executed. Use synthetic fixtures and approved isolated test tenants; do not mutate live merchant data. Expected numerical examples assume GHS and the approved metric definitions unless stated otherwise.

| ID | Scenario | Expected result |
|---|---|---|
| HOME-01 | New product seller signs in with no catalogue | One relevant free next step; no meaningless chart or mandatory upgrade |
| HOME-02 | New service provider signs in | Create service/booking path; no stock or till cards by default |
| HOME-03 | Professional merchant primarily issues invoices | Document and collection emphasis; no forced POS action |
| HOME-04 | Online-only merchant receives orders | Order management and fulfillment priorities; relevant shortcuts |
| HOME-05 | Salon sells products and services | One Home with both relevant operating signals; no separate business identity |
| HOME-06 | Large supermarket newly onboarded | Multi-location/device controls when authorized, regardless of payment stage |
| HOME-07 | Merchant explicitly pins a valid shortcut | Saved preference persists for that business/actor across supported channels |
| HOME-08 | Pinned shortcut loses permission | Removed/disabled appropriately; direct action denied server-side |
| HOME-09 | Recent activity fluctuates daily | Composition remains stable under configured adaptation policy |
| HOME-10 | User switches business | No previous business metrics, preferences, actions or recommendations leak |
| HOME-11 | Manager restricted to one branch | Only permitted figures and counts, no hidden branch inference |
| HOME-12 | Owner selects Main location with business-wide debt | Separate labeled scope, not arbitrary allocation |
| HOME-13 | All-location owner includes unattributed obligation | Counted once with disclosed scope |
| HOME-14 | Mixed currency records | No unapproved currency summation |
| HOME-15 | Business local day boundary | Today's metrics use configured timezone and correct intervals |
| HOME-16 | Sale GHS 500 in open shift | Qualifying sale/recorded receipt visible; reconciliation separate |
| HOME-17 | Sale 500, confirmed 200, pending 100 | No pending receipt confirmation; valid outstanding 300 under stated assumptions |
| HOME-18 | Unconfirmed Shop order 1,070 | No net sale inflation; only valid obligation in Money |
| HOME-19 | Shop pickup through Counter | One eligible sale and inventory movement; no duplicate receipt-driven value |
| HOME-20 | Quotation becomes invoice | No duplicate sale or debt from conversion |
| HOME-21 | Return posted today on earlier sale | Correct effective-period net adjustment; negative permitted |
| HOME-22 | PSP payment confirmed then settled next day | No duplicate incoming customer receipt |
| HOME-23 | External MoMo marked unconfirmed | Correct provenance and review; not provider-confirmed |
| HOME-24 | Balance total 200, reserved 70 | Header available 130; Billing breakdown consistent |
| HOME-25 | Merchant tops up Balance | Not counted as sales money received |
| HOME-26 | Sponsored credit restricted to promotion | Header and quote do not imply unrestricted eligible spend |
| HOME-27 | Two low and four out-of-stock records | Separate counts; combined total only if grain and disjointness verified |
| HOME-28 | Stock not counted | Unknown/untracked, not automatically zero or out |
| HOME-29 | Source unavailable during refresh | Valid sections remain; unavailable metric not zero |
| HOME-30 | Stale cached value | Visible timestamp and warning; no claim of current figure |
| HOME-31 | Empty comparable period | Correct zero with coverage, no undefined growth percentage |
| HOME-32 | Partial current week compared to full week | Comparison suppressed or clearly like-for-like |
| HOME-33 | Trend buckets and headline same scope | Reconcile using approved rounding and correction policy |
| HOME-34 | Duplicate source event received | No double-counted metric or priority |
| HOME-35 | Late correction arrives | Affected results recomputed with updated watermark |
| HOME-36 | Till reported open, last sync two days ago | No “selling now” claim; review based on approved rules |
| HOME-37 | Device telemetry unsupported | Unknown status, no fabricated heartbeat or pending transaction count |
| HOME-38 | Shop order needs confirmation | Source-linked actionable priority with accurate scope/count |
| HOME-39 | Same obligation appears in Money and Documents | One deduplicated priority group/item as appropriate |
| HOME-40 | More than three priority groups | Highest-ranked groups visible; all accessible; critical not hidden |
| HOME-41 | Requester cannot approve own refund | Waiting status only; authorized approver sees decision path |
| HOME-42 | Notification read but obligation open | Priority remains open; read state independent |
| HOME-43 | Another user resolves underlying issue | Queue refresh removes/resolves it for authorized actors |
| HOME-44 | User clicks stale priority | Latest state shown; no obsolete mutation |
| HOME-45 | Critical priority dismissal attempted | Cannot silently dismiss as resolved |
| HOME-46 | Marketing opt-out enabled | Essential operational/security alerts retained |
| HOME-47 | User clicks make sale shortcut | Authorized existing Sell flow; no purchase required |
| HOME-48 | User has no valid till | Free setup path where supported; no mandatory hardware purchase |
| HOME-49 | Shop already published | No repeated Create Shop progression prompt |
| HOME-50 | Free action solves merchant need | Offer free path; no obstructive purchase requirement |
| HOME-51 | Merchant dismisses offer on mobile | Same family suppressed on Web for applicable cooldown |
| HOME-52 | Multiple clients evaluate offers concurrently | Business/day and session caps enforced atomically |
| HOME-53 | Merchant already has covered Intelligence | Use included access, no duplicate purchase CTA |
| HOME-54 | Managed package paid but not activated | Preparation state and delivery/support route, no resale |
| HOME-55 | Partial entitlement coverage | Quote only uncovered scope with disclosed terms |
| HOME-56 | No adequate Discover audience evidence | No unsupported reach estimate or fabricated demand; free sharing available |
| HOME-57 | Unreleased capability candidate | Suppressed from proactive offers |
| HOME-58 | Critical security issue unresolved | Unrelated commercial recommendation suppressed |
| HOME-59 | Cashier operating Counter POS | No owner Home promotions or sensitive business-wide amounts |
| HOME-60 | AI free allowance used on one device | Other authorized devices observe same business-level allowance |
| HOME-61 | Assistant provider fails or retry occurs | No duplicate charge or consumed successful-answer allowance |
| HOME-62 | User asks for unsupported/unauthorized data | Scope-limited response or safe refusal; no leakage |
| HOME-63 | User asks for a paid advanced AI action | Quote and explicit approval before cost; no automatic upgrade |
| HOME-64 | User opens previously purchased report | No new charge merely for viewing completed covered artifact |
| HOME-65 | Assistant prepares proposed stock order | Draft only; domain confirmation and authority before execution |
| HOME-66 | Mobile offline with cached overview | Freshness shown; unsynced activity separate; no false all-location totals |
| HOME-67 | Offline commercial purchase attempted | Not silently queued or charged; clear availability state |
| HOME-68 | Permission revoked while Home open | Sensitive refresh/actions denied; cache invalidated under policy |
| HOME-69 | Screen reader/keyboard and narrow viewport | Logical order, accessible labels, chart alternative, no essential horizontal scrolling |
| HOME-70 | Commercial evaluator or Assistant unavailable | Basic overview and all foundational actions remain available |
| HOME-71 | Projection rebuild or duplicate callback | Idempotent results; authoritative records unchanged |
| HOME-72 | Rollback presentation feature flag | Valid records, entitlements, audit and revocation preserved |

## 18. Approval checklist and open decisions

Before release, product, engineering, finance, commercial and security owners should approve:

| Decision | Proposed default / required evidence |
|---|---|
| Daily metrics and terminology | Recorded net sales versus receipts versus current obligations; agree exact tax/adjustment basis and source definitions |
| Location default | Preserve valid saved scope; owners can select all authorized locations; disclose business-wide obligations separately |
| Stock count grain | Product/location combinations unless a separately deduplicated product count is defined |
| Status freshness | Domain-specific heartbeat/sync semantics and warning thresholds verified on supported devices |
| Adaptive rules | Deterministic emphasis, mixed business support, optional preference and stability window |
| Priority severity | Approved source rules, group counts, critical visibility, notification and snooze policy |
| Commercial cadence | Existing cross-channel pilot limits plus one visible recommendation; evaluate complaints and usefulness |
| Assistant allowance | Business-level successful daily standard answer, cost ceilings and actual approved price/coverage; feature-gated |
| Performance targets | Validate with actual pilot networks, devices, data volume and permission tests |
| Accessibility | Test shared components, responsive layout and chart alternatives |
| Production migration | Shadow comparison, parity and sign-off; no live test mutations |

Unresolved implementation questions include how current Home obtains each metric, what “Selling now” actually represents in the legacy data model, whether the Balance numbers in different captures share the same watermark, and whether all required source workflows are implemented. These are audit items, not established defects. The proposed Dashboard is an experience amendment, not a certification of current production data or architecture.

## 19. Final product position

| Workspace | Purpose |
|---|---|
| Home | Know what matters. Know what to do next. |
| Sell / POS | Sell in person. |
| Shop | Sell online. |
| Services | Sell your skills and time. |
| Documents | Win business and get paid. |
| Sales | Manage every sale. |
| Products | Manage what you sell. |
| Inventory | Know what you have. |
| Customers | Build lasting relationships. |
| Money | Understand where your money goes. |
| Growth | Get more business. |
| Office | Keep your business running. |
| Reports | Understand your business. |
| Devices | Manage your selling infrastructure. |
| Billing | Manage your Ascend purchases. |

Home is where these experiences come together. It should be useful for a first-time free user, a business with years of history and a multi-location owner without forcing them into different platforms. A trustworthy daily overview builds habit; a relevant action makes that habit useful; a well-timed convenience creates sustainable commercial opportunity. The business retains its free operating foundation throughout.

> Everything that matters to your business. Everything you need to move it forward.
