# Business Solutions pack v1.0 against the live platform

Analysis for Collins, 9 December 2026. Covers the three documents dated 8 December 2026:

- **BS**: Business Solutions & Commercial Packaging PRD v1.0
- **PB**: Commercial Package Builder & Entitlement Provisioning Specification v1.0
- **IM**: Managed Business Implementation & Deployment PRD v1.0

Each document says no live-code audit was done. This is that audit: every object the pack names, checked against the migrations (0001 to 0185), the app and the live database on 9 December 2026.

---

## 1. The short version

1. **The pack is sound in principle and matches what is already built more than it knows.** Its central rule, "the commercial team authorises the package, the entitlement engine switches it on", is how Ascend already works for single purchases. A package that is only a grouping of ordinary entitlements (PB §4) is the right design. No parallel system is needed.
2. **About half of IM already exists**, built in rounds 6 and 7 for setup: a setup request and a hand-written quote (0159), operator access that the owner approves (time-limited, products and stock only, ends on acceptance, 0160 and 0166), delivery and acceptance (0161), field partners, attribution, the commission ledger with holds and clawback, payouts and refunds (0164 to 0168), and Bulk Setup capacity that charges only for accepted records (0172, 0173).
3. **One gap blocks selling any package honestly today.** Staff can already write a custom quote with up to eight free-text lines at any price (`write_setup_quote`, 0159). But paying it switches on nothing except the setup work. If a quote said "setup plus 12 months of Intelligence", someone would have to grant Intelligence by hand in SQL. That is the exact shortcut all three documents forbid, and there is no floor price or second approver either.
4. **The example package cannot be sold as written.** Counter Complete includes "Advanced CRM", which does not exist (no capability, and the CRM SKUs are 'coming'), and 12-month Intelligence, Stock Watch and Business Pulse, which have no approved 12-month price. BS itself says not to multiply a monthly price. Only Counter Essentials can be assembled from released parts.
5. **The pack is built for a company Ascend is not yet.** It names 12 roles with separation of duties and 94 acceptance scenarios. Today there is one Control Center admin, 31 businesses, no field partners, no paid Ascend purchase, and one setup request. Building the full specification now would be months of work that nobody can operate. The pack itself says to pilot first and approve prices only from measured cost.
6. **Recommendation:** build the smallest slice that lets you sell Counter Essentials (and later Complete) without a manual grant, reusing the setup quote, operator access and acceptance that exist. That is roughly two migrations and three screens. Leave the rest of the pack as the target architecture, and grow into it as packages actually sell.

There are also two things to act on before any building (section 6): a real merchant's setup request has gone unanswered since 8 December, and two old "bundle" price entries would grant nothing if anyone paid for them.

---

## 2. What each document asks for

**BS (the commercial why and what).** Four selling motions sharing one platform: self-service, packaged, custom and sponsored. A package is a versioned bundle of identifiable purchase lines: free foundation shown as included, one-time delivery, capacity, fixed-period access, optional hardware, campaigns and support. Ten candidate templates, launching with Counter Essentials and Counter Complete. Full prepayment first. Floor price from cost, commission and minimum margin. My Package shows each part's real start, end and remaining capacity. No upsell for anything covered. Expiry never takes records or free selling away. Renewal never re-sells finished setup.

**PB (the engineering how).** Templates with immutable versions and component rules. A builder in the Control Center that checks coverage before pricing. Approval requests when out of policy, with maker-checker. An immutable quote. Funding only from confirmed payment. Provisioning per purchase line with a stable key, so retries never duplicate. Deferred starts (a 12-month pass starts at go-live, not at payment). Line-level refunds and change orders. Sponsor allocations. Reconciliation queues. 36 acceptance scenarios.

**IM (delivery).** Assessment and a complexity class (clean, moderate, complex). Hand-off from a funded order to an implementation project. Time-bound operator access the merchant approves. Staged dry-run import, then reconciliation. Configuration of POS, Shop and included capabilities. Training. Milestones the owner accepts. Go-live, which starts the deferred passes once. Handover that revokes all access. Merchant Success follow-ups on Days 1, 7, 14, 30, 60 and 90. Cost events. 38 acceptance scenarios.

The three fit together well. The weak points are scale (section 5) and a few assumptions that do not match the live platform (section 4).

---

## 3. Reconciliation: every object in the pack, against what is live

**Exists** means live and usable as is. **Partial** means it exists but needs extending. **Missing** means nothing exists.

### 3.1 Commercial core (PB §4, BS §4)

| Pack object | Live today | State | Gap |
|---|---|---|---|
| Offer, OfferVersion, PriceVersion | `price_book_entry`, one row per (country, SKU), price edited in place | Partial | No versions. A price change rewrites the row. Quotes copy the amount, so accepted quotes are safe, but there is no history of offer versions |
| PackageTemplate, PackageVersion, ComponentRule | Nothing. Two old rows, `bundle_grow_12m` (GHS 1,800) and `bundle_run_12m` (GHS 3,600), are 'ask' bundles with no product set and no lines | Missing | See 6.2: these two must be retired or defined |
| Quote (immutable, lines, expiry) | `ascend_quote`: lines, amount, terms, free alternative, held 7 days, from the price book or hand-written by staff (`write_setup_quote`, up to 8 lines, any price) | Partial | Lines are text. Nothing links a line to what it switches on. No floor, no approval, no coverage snapshot |
| Purchase, PurchaseLine | `ascend_order` (one per quote) and `purchase` | Partial | **No purchase lines.** One order, one amount. Line refunds, revenue per component and a commission base per line all need lines |
| Funding | MoMo and card through Paystack, Balance, or a bank transfer recorded by an admin | Exists | The one live top-up was recorded by hand (bank transfer, recorded by an admin). PB §7 wants offline funding confirmed by Finance plus an independent approver |
| Entitlement, scope, term | `entitlement` with capacity, start, end and grace; `capability_source` decides coverage (0179) | Partial | **No place scope** (CS22: a package for one place of two cannot be expressed). **No deferred start** (everything starts on payment) |
| Capacity, reservation, consumption | `usage_pack` with expiry; Bulk Setup uses capacity only for accepted rows | Exists | Matches PB-19 and PB-20 |
| Provisioning, idempotent | `settle_ascend_order` switches one product set or usage pack on per order, once | Partial | Handles one component per order. A package needs many components per order, each with its own key |
| Complimentary grant | `entitlement.source = 'support_grant'`, created by SQL by hand (3 live) | Partial | PB-28 wants a reason code, cost owner, finite term and independent approval. Today none is enforced |
| Refund | `record_ascend_refund` (0167): once per order, up to its amount, to Balance or by Finance with a reference; commission reversed in proportion; does not switch off what was bought | Partial | Whole-order only, no line allocation |
| Change order | Nothing | Missing | Not needed until packages sell |
| Commission | `commission_rule` (9 live rules, versioned per SKU), `commission_entry` (acquisition on payment, activation on delivery, 14-day hold, reversal on refund), payouts (0168) | Exists | One rule per SKU. A package needs a rule for the package, or a pool across its lines |
| Sponsor allocation | Entitlement source 'sponsorship', a sponsorship page | Partial | Never used (0 rows). Leave for later, as the pack says |
| Prospect and claim | Nothing. The owner signs up. A field partner is credited through attribution (0165) | Missing | Only needed for selling to someone not yet on Ascend. A partner can sign them up first today |
| Outbox and events | Outbox pattern used across 60+ migrations | Exists | Event names in the pack need mapping, not new plumbing |

### 3.2 Delivery (IM)

| IM object | Live today | State | Gap |
|---|---|---|---|
| Assessment and scope | `setup_request`: what they want ready, product count band, where records are, places, remote or visit (0159) | Partial | No complexity class, no device check. Easy to add as fields |
| Implementation project | `setup_request` with ready, correction asked for and accepted (0161) | Partial | One deliverable per request. No milestones, no blockers list |
| Operator assignment and access | `setup_assignment` and the `setup_operator` role: products and stock only, owner approves, at most 14 days, owner can revoke, ends on acceptance, partners allowed, a paused partner loses access at once (0160, 0166) | **Exists** | This already meets IM-06 to IM-10 and IM-32. Prices of existing products, money, staff, customers and settings stay with the owner |
| Source intake, dry run, manifest, import | `setup_job`, `mapping_profile`, review before import, capacity on accepted rows only (0172, 0173) | Exists | No manifest hash or invalidation on change (IM-13). Fine for now |
| AI enrichment | Smart Setup packs (10 for GHS 10, 100 for GHS 250) | Exists | |
| Opening stock through the inventory ledger | Stock movements, receipts, counts | Exists | |
| Acceptance and evidence | `accept_setup` reads a real checklist from the business (products with prices, published Shop, services, places) and records delivery | Exists | Per request, not per milestone |
| Go-live starting deferred passes | Nothing | Missing | The one piece of IM that packages truly need |
| Handover revoking access | Acceptance ends operator access | Exists | |
| Merchant Success cadence, cost events, queues | Partner window of 30 days, then Merchant Success owns the business (0165). No cost events | Partial | Cost events matter only once there are packages to cost |
| Test transactions | 0161 deliberately has none: "a made-up sale would reach the ledger and the Sustainability Score" | Decided | IM §10 asks for a test sale. Keep the 0161 decision: check real state, count the first real sale |

### 3.3 The parts Counter Essentials and Counter Complete would contain

| Part (BS §5, §6) | Live SKU | On sale? | Can go in a package today? |
|---|---|---|---|
| Bulk Setup, structured import | `bulk_setup_250` to `bulk_setup_5000`, 90 days | Yes | Yes |
| AI enrichment | `smart_setup_10`, `smart_setup_100` | Yes | Yes |
| Assisted setup, one place | `setup_starter` GHS 500 (by quote) | Ask | Yes, through a setup request |
| Moving records in | `setup_migration` (by quote) | Ask | Yes |
| Another place | `setup_location`, `setup_multi` GHS 1,200 for 5 | Ask | Yes |
| Shop configuration | Part of setup (0161 checklist reads a published Shop) | Ask | Yes |
| Staff and register setup, training | Part of setup | Ask | Yes, as setup lines |
| Advanced inventory | `advanced_inventory_12m` GHS 900 | Yes | Yes |
| **Advanced CRM** | No capability. `crm_automation_6m` and `_12m` are 'coming' | **No** | **No.** BS-05 forbids selling it |
| Intelligence (all reports) | `intelligence_30d` GHS 60 | Yes, 30 days only | 30 days only. **No 12-month price approved** |
| Stock Watch, Business Pulse | `stock_watch_30d` GHS 30, `business_pulse_30d` GHS 45 | Yes, 30 days | Same as above |
| Automation | `automation_30d` GHS 40, three workflows | Yes, 30 days | Same as above |
| Documents Plus | `documents_plus_12m` GHS 360 | Yes | Yes |
| Team | `team_ops_5`, `_15`, `_30`, 12 months | Yes | Yes |
| WhatsApp messages | `whatsapp_500` | Coming | **No** |
| Hardware | `counter_register` GHS 2,800, `printer_58mm` GHS 450, `smart_pos` GHS 3,500 | Ask, delivered by Ascend | Yes, as a separate line (BS §5: never hidden) |

**Result:** Counter Essentials can be assembled entirely from released parts today. Counter Complete cannot, until there is a CRM decision and a 12-month (or 90-day) price for Intelligence, and optionally Automation and messages.

---

## 4. Where the pack does not fit the platform, or contradicts itself

1. **Maker-checker with one person.** PB §7 and BS §11 say the requester never approves their own exception, and complimentary grants need an independent approver. Ascend has one Control Center admin. Every safeguard that needs two people is impossible today, and the pack has no rule for that stage. My suggestion: until a second person joins, the database enforces the floor price and template limits (so nothing below policy can be issued at all), and every exception is logged for later review. Two-person approval switches on when a second admin exists.
2. **Manual grants already exist.** Three support grants were made by SQL. They are legitimate (a free Documents Plus and its kept drafts), but PB-28 says no grant without a reason code, a cost owner and approval. A small `grant_complimentary` function with those fields would close this for a day's work, independent of packages.
3. **Manual payment recording.** The one paid top-up was a bank transfer recorded by an admin. PB §7 says offline funding needs Finance plus an independent approver. Same stage problem as point 1.
4. **Term start.** BS §6 says a 12-month Intelligence pass starts at go-live. The platform starts every pass at payment. Without a "waiting to start" state, a package with a six-week setup would lose six weeks of paid term (IM-28 forbids silent backdating, and the reverse is unfair too). This is real work and the one IM piece a package truly needs.
5. **Place scope.** CS22 and PB §8 assume a pass can cover one place of several. Entitlements have no place. Intelligence already makes reports per place, but access is business-wide. For single-place businesses (most of Ascend today) it does not matter. Leave it out of v1 and say so on the quote.
6. **"Counter" naming.** The pack sells "Counter Essentials" and "Counter Complete". In the platform the product is Ascend POS, and "Counter" is the GHS 2,800 register device. A merchant could read "Counter Complete" as including the device. Worth deciding the name before a quote goes out (BS-03: the quote must separate hardware clearly).
7. **Test sales.** IM §10 asks for a test transaction at go-live. 0161 decided against test sales because they reach the ledger and the Sustainability Score. Keep 0161's rule.
8. **The two old bundles.** `bundle_grow_12m` and `bundle_run_12m` are 'ask' rows with no product set. `create_ascend_quote` refuses 'ask' entries, so they cannot be bought by self-service. But if staff quoted one and it was paid, settlement would grant nothing. They predate the pack and contradict it ("a package is a versioned bundle of identifiable lines"). Retire them in the first package migration.
9. **My own plan of earlier today** (`PLAN.md`, commit bac2f3e) missed three things the pack gets right: purchase lines, deferred start, and reusing the setup request instead of a new quote flow. Section 7 replaces it.

---

## 5. Scale: what the pack assumes against what Ascend has

| The pack assumes | Ascend on 9 December 2026 |
|---|---|
| 12 internal roles: Field partner, Commercial Manager, Commercial Ops, Implementation Lead, Setup Operator, Migration Specialist, Hardware Technician, Merchant Success, QA, Finance, Risk | 1 Control Center admin |
| A field sales force quoting packages | 0 field partners created |
| Commission pools across originator and activator | 9 commission rules, 0 entries |
| Implementation queues with ageing and severity | 1 setup request ever, unanswered |
| Package performance, margin variance, reconciliation dashboards | 0 paid Ascend purchases. 1 paid top-up |
| 94 acceptance scenarios | |

None of this makes the pack wrong. It describes where Ascend should be when packages sell every week. But building every workspace and approval now would produce screens nobody operates. The pack says the same thing: "Establish baseline using small pilot... then calibrate" (IM §16), and "Approve prices and term only after cost and capacity evidence" (BS §12).

The proposal to write the **Commercial Offer, Packaging & Pricing Playbook** next is right in direction, but its numbers (setup hours, AI cost, real delivery cost per package) can only come from the first few packages delivered. Writing it before any pilot would repeat the GHS 2,000 example as a guess. I would write it after three to five pilot packages, with real cost.

---

## 6. Before building anything

### 6.1 A real merchant is waiting

**CLASmart** (on Ascend since 21 August 2026, 41 money records) asked for setup help on 8 December: moving 50 to 200 products in from Excel, plus a Shop, documents, services, printing and selling in person, at one place, remote or a visit. Request SR-7804AEDE is still 'new', with no quote and no reply. If this is not your own test business, it is the first Counter Essentials prospect, and it can be quoted today with `write_setup_quote` from the Control Center's Setup page. Paying it would switch on the setup work, operator access and acceptance as built. Anything beyond setup would still need the gap in section 7 closed first.

### 6.2 Retire the two empty bundles

`bundle_grow_12m` and `bundle_run_12m` should go to inactive before any package is quoted, so nobody sells a bundle that switches nothing on.

---

## 7. Recommended build: the smallest honest package

The aim is to sell Counter Essentials, and later Complete, without a manual grant, a parallel system or a workspace nobody runs. It is built on what exists.

### Phase 1. A package quote that switches on what it says (one migration, about 0186)

- **`package_template` and `package_version`.** Key, name, status (draft, approved, retired), and a version that never changes once approved. Each version lists components. Each component points to a real price book SKU (so only released parts can be included, BS-05), with quantity, term, whether it starts on payment or at go-live, and whether it is required. The version also holds the list price and the floor.
- **Purchase lines.** `ascend_quote.lines` gains, per line, the SKU, quantity, term, start rule and allocated amount. Text-only lines (setup work, training) stay allowed but switch nothing on. The order keeps its lines, which gives per-line refunds and revenue later without a new table.
- **`write_package_quote`** (platform admin). From an approved version for one business: checks what the business already holds and leaves covered parts out (PB §8, first and second cases), refuses a price under the floor, writes the quote, and links it to a setup request when the package includes setup.
- **`settle_ascend_order` provisions every line once**, keyed by (order, line). Capacity and passes marked "starts on payment" switch on at payment. Passes marked "starts at go-live" are created **waiting to start**, which is a new entitlement status that `capability_source` does not count.
- **`accept_setup` (0161) becomes the go-live.** When the owner accepts the setup, every pass on that order that is waiting to start begins, once (IM-27, PB-15). The end date is counted from that moment.
- **Retire** the two old bundles.
- **Tests** in the local Postgres against all migrations: provision once and twice, a covered part left out, a floor refusal, an unapproved version refused, waiting passes not counted as coverage, go-live starting them once, a refund leaving switched-on parts alone (as 0167 does today).

### Phase 2. Control Center (no migration)

- **Packages**: draft a template, approve a version, retire it.
- On the setup request and business pages: **Quote a package** (choose a version, see what they already hold, adjust within limits, send). This uses the existing quote screen and payment path.

### Phase 3. Merchant (no migration)

- My Services shows the package first, "Your business solution · {name}", with **View package**. Its parts are not listed again below.
- **My Package**: each part with its real state ("Waiting for setup to finish", "Active until 9 March 2027", "1,240 of 2,500 records used"), the setup checklist from 0161, and the quote and receipt.
- Explore and offers say "Included in your package" and **Use now** (CS21, PB-22).

### Not now, and when

| Pack item | Build when |
|---|---|
| Two-person approval, sales role, approval requests | A second Control Center person joins |
| Place scope on entitlements | A multi-place business buys a package for part of its places |
| Milestones, blockers, cost events, implementation queues | 5 or more packages are in delivery at once |
| Change orders, line-level refunds, overlap credits | The first time a package buyer asks for one. Until then: whole-order refund as today, and a new quote for anything extra |
| Prospects and claim | Selling to a business that is not on Ascend yet, beyond what a partner sign-up covers |
| Sponsored allocations | A sponsor contract is signed |
| Package performance and margin dashboards | After the first cost data from pilots |
| Pricing Playbook | After 3 to 5 pilot packages with recorded delivery cost |

---

## 8. Decisions for Collins

These replace PB1 to PB6 in `PLAN.md`.

| # | Decision | My recommendation |
|---|---|---|
| D-A | Is CLASmart's setup request (SR-7804AEDE, 8 December) a real merchant? | If yes, reply and quote it this week with what exists. It is the pilot |
| D-B | Build the slice in section 7 now, or wait until the first package is agreed with a merchant? | Build Phase 1 only when a real package conversation exists. Phases 2 and 3 follow within a week of it |
| D-C | Counter Complete: what replaces "Advanced CRM", and what is the price of Intelligence for 90 or 365 days? | Sell Counter Essentials first. Decide Complete after the first Essentials delivery shows real setup cost |
| D-D | Package name: "Counter" is the register device's name today | Rename the packages so they do not imply the device, or rename the device |
| D-E | Passes in a package start at go-live (setup accepted) or at payment? | At go-live, with a stated latest start date on the quote (for example 60 days after payment), so a stalled setup does not hold the term forever |
| D-F | While there is one admin: floor and limits enforced in the database instead of a second approver | Yes. Switch on two-person approval when a second person joins |
| D-G | Complimentary grants: add `grant_complimentary` (reason, cost owner, end date, audited) and stop granting by SQL | Yes, small and worth doing on its own |
| D-H | Retire `bundle_grow_12m` and `bundle_run_12m` | Yes, in the first package migration |
| D-I | The Pricing Playbook | Write it after 3 to 5 pilot packages, from measured cost |
