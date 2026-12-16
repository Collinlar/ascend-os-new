# Ascend Public Storefront, Consumer Commerce & Business Identity Experience Specification

**Version:** 1.0  
**Date:** 14 December 2026  
**Status:** Proposed implementation specification; Product, Engineering, Security and Commerce approval required  
**Product:** AscendSME | Public Shop and business storefront  
**Audience:** Product, Design, Frontend, Backend, Mobile, Commerce, Payments, Security, QA, Merchant Success and Growth

> Your business. Your brand. Your online store. Powered by Ascend.

## 1. Product definition and strategic intent

Ascend Shop is a merchant-owned, merchant-branded public commerce experience powered by the connected Ascend platform. It is not simply a digital product list, an embedded merchant dashboard, or a link that sends customers away to complete every transaction manually. For many merchants, it will be their first complete online business presence.

The consumer should arrive at a recognizable business, immediately understand what it offers, find an item or service, understand price and fulfillment terms, complete a supported order or booking, and return to track the outcome. This experience must be usable without installing an application or registering a business. A merchant can start with an attractive public Shop using an existing catalogue and add other capabilities as the business grows. Ascend provides the infrastructure while the business retains its brand and customer relationship.

The consumer-facing storefront is the public counterpart of the merchant-facing Shop workspace. The latter remains responsible for publishing, catalogue selection, orders, fulfillment, configuration and commerce operations. This document defines the consumer experience and the contracts connecting both sides.

### 1.1 Objectives

- Reduce the effort between opening a shared business/product link and completing a genuine order or booking.
- Deliver a mobile-first, low-bandwidth, accessible shopping experience relevant to Ghanaian merchants and consumers.
- Adapt composition to retail, visual/collection-led commerce, service-only businesses and mixed businesses without maintaining separate commerce engines.
- Give each merchant a distinct identity, simple branding and a public business address.
- Preserve connected records across Shop, Services, POS, Products, Inventory, Customers, Sales, Money and Documents.
- Support pay-on-collection, pay-on-delivery, delivery by arrangement and approved integrated payments without misleading payment or order states.
- Make WhatsApp a supported communication channel, not a substitute for the canonical order record.
- Enable discoverability and organic sharing through product links, search metadata and optional Discover distribution.
- Protect merchant and customer trust through truthful public identity, transparent terms, safe tracking and privacy.
- Preserve free core commerce; monetize optional convenience and genuine growth opportunities, not ordinary access to the storefront.

### 1.2 Non-goals and scope

No full drag-and-drop website builder, separate merchant inventory, compulsory consumer application, new payment custody system, mandatory subscription, universal logistics service, cross-merchant cart, public disclosure of private financial data, or public Sustainability Score by default. No promise of specialized vertical support (e.g. prescription fulfillment or restaurant kitchen operations) merely because a template exists. Consumer accounts, advanced domains/themes, paid discovery placement and delivery partner APIs may be staged. Existing operational capabilities and contractual commitments must not be removed to match a proposed layout. The document sets target behavior, not a claim of current implementation.

## 2. Governing specifications and source basis

Source basis: the user-provided CLASmart public storefront screenshot dated 14 December 2026 (`screencapture-ascend-os-new-netlify-app-s-clasmart-2026-12-14-14_18_27.webp`), the subsequent consumer storefront review and approved product direction. The screenshot was inspected for this specification. The existing Adaptive Product Experience & Capability Progression Specification v1.0 and Home specification are available in the working context; the Adaptive specification's scope, identity, authority, capability and progression rules were reviewed. The following related documents are integration references. Their full current versions and the live repository have not been audited in this exercise.

| Specification / domain | Integration responsibility |
|---|---|
| Adaptive Product Experience & Capability Progression v1.0 | One identity, separate customer and merchant contexts, capability-aware public compositions |
| Merchant-facing Shop & E-commerce Experience | Catalogue publication, merchant editor, order operations, location and fulfillment configuration |
| Services & Bookings | Availability, service publication, booking/request, deposits and cancellation rules |
| Products & Inventory | Canonical item/variant identity, published offer, availability and stock movement rules |
| Sales & Commerce | Canonical transactions, origin channel, order conversion, refunds and no duplicate effects |
| Money, Payments & Documents | Payment authority, provider verification, receivables, settlement and immutable issued records |
| Customers & Office | Merchant-scoped customer relationships, consent, staff roles and authorized fulfillment actions |
| Home & Adaptive Dashboard | Shared merchant action queue and accurate operational projections |
| Devices & POS | Offline POS operations, synchronization, assignment and stock conflicts |
| Commercial Simplification, Growth, Business Solutions | Existing offer, entitlement, campaign and fulfillment contracts |
| Platform Foundation, Business Identity & Evidence | Business ID, public profile, verified assertions, scoped evidence and partner access |
| Control Center | Audited support, moderation, complaint and incident resolution |

Where this specification proposes new fields, route names or state names, map to existing schemas and events before implementation. Security, payment, financial, legal and approved commercial authority rules take precedence over an illustrative UI. Resolve discrepancies through the domain owner. Do not add new subscriptions, alter financial posting rules or expose private data to satisfy a storefront design.

## 3. Current-state assessment: CLASmart public Shop

The screenshot shows a public retail storefront with a supermarket cover image, CLASmart identity, pickup at Main location or Adjiringanor, delivery by arrangement (cost confirmed by the shop), pay on the day, merchant confirmation via WhatsApp and a Track order link. Ten products and two consultation services are visible. Four products are labeled sold out. These are observations of a captured page, not live price, availability or payment verification.

| Observed element | Recommended decision |
|---|---|
| Main menu contains Shop all, Cooking Oil, Rice & Grains, Snacks and Book a service | Use a compact business-offering menu; keep categories within product discovery |
| Cover photo dominates top area but provides little direct action | Retain merchant cover as optional branded hero with one useful action or a compact catalogue-first header |
| Business description, delivery and pickup cards, upper strip and footer repeat fulfillment details | Keep one compact summary and authoritative detailed terms at decision points |
| Christmas Packages banner and Christmas Special collection tab | Keep genuine merchant promotions and curated collections; do not duplicate taxonomy |
| Search, category pills, category tiles and filters stacked above grid | One search surface, one category treatment, context-sensitive collections and a concise filter/sort control |
| Product images, prices and small plus actions | Retain real images; improve tap targets, consistent card layout, meaningful Add action and direct product links |
| Sold out labels and low-stock quantities | Prioritize orderable products, present truthful availability; exact public counts optional and safe |
| Who you are buying from sidebar and shop locations | Convert to compact identity/trust block and accessible About section, not a persistent narrow product grid |
| Two services: Import Consultation and Shipping consultation, each 1 hour and GH¢1,500 shown | Preserve service discovery on mixed businesses; use actual Services booking workflow, not product cart |
| Footer says merchant sets prices and handles fulfillment, returns and support | Preserve clear roles and terms; avoid unqualified guarantees such as a platform ensuring every merchant is safe |
| Track order and cart visible in header | Retain and strengthen mobile cart and privacy-preserving tracking |

Engineering must verify what the existing public route actually supports: product/variant routes, published catalogue filtering, cart storage, checkout, stock reservation, delivery configuration, order creation, payment options, WhatsApp actions, tracking authorization, booking links, public metadata and moderation. Do not infer backend behavior from UI copy. Do not change live CLASmart data during tests. In examples below, copy is conceptual; product claims and prices must be drawn from merchant-approved data at runtime.

## 4. Information architecture and storefront shell

### 4.1 Canonical public structure

Use one canonical public business identity and stable storefront address. Retain existing `/s/clasmart`-style public links; if routes change, resolve old links safely to the same public business or a truthful unavailable state. A public business address does not grant access to the merchant workspace. All public content is an explicit, sanitized projection of published merchant data.

| Surface | Function |
|---|---|
| Business landing / Shop home | Brand, clear offering, compact fulfillment summary, search, relevant featured content and catalogue/service entry |
| Product listing | Search, categories, collections, filters, availability, sorting and pagination |
| Product detail | Images, selected variant, price, availability, merchant terms, quantity and Add to cart |
| Services | Published service descriptions, durations, price/deposit or quote, available locations, provider where relevant and booking/request action |
| About / Contact | Public identity, published locations/hours, supported contact and support channels, return/fulfillment terms |
| Cart and checkout | Review selected items, terms, fulfillment and contact; create one canonical order |
| Order status | Secure scoped tracking, merchant confirmation, payment and fulfillment progress |
| Consumer account (where available) | Customer's own orders, bookings, saved details and privacy controls |

Public product, service, order and document links are distinct resource routes. Product links must not reveal private invoice or customer data. Consumer account navigation does not show merchant tools or Ascend Balance. Customer-facing booking and document links may be reached directly without traversing the Shop.

### 4.2 Header and navigation rules

Desktop: merchant logo/name on the left, up to four relevant destinations (Shop, Services, Collections, About/Contact as appropriate), search, Track order and cart where product ordering is enabled. Small catalogues use a single category strip within the listing, not a mega menu. On mobile, compact brand header with search/cart and a collapsible menu; persistent cart summary only when relevant. No mandatory account sign-in overlay. Do not show an empty Services link for retail-only businesses, or a cart icon in a service-only composition without product checkout. Public support/reporting and tracking remain reachable for existing orders even if the relevant offering is later hidden.

Separate category from collection and site destination:

| Type | Meaning | Example |
|---|---|---|
| Site destination | A distinct business interaction | Shop, Services, About |
| Category | Item taxonomy for finding products | Cooking Oil, Rice & Grains |
| Collection | Merchant-curated, optionally time-bounded grouping | Christmas Special, New Arrivals |
| Filter | Narrow listing by actual published attributes | In stock, price range, size |
| Sort | Order current results | Recommended, newest, price |

Do not show a category both as top navigation and as repeated card and pill unless a large catalogue warrants a structured category menu and a selected breadcrumb. A collection is not a duplicate item or a new stock record. Empty or expired groups do not occupy the default storefront. Existing direct links may show an honest empty or expired state.

### 4.3 Proposed CLASmart composition

```text
[CLASmart logo]     Shop · Services · About      Search  Track order  Cart
[Compact cover / merchant headline: imported essentials] [Shop products]
Free pickup: Main location / Adjiringanor · Delivery by arrangement · Pay on receipt
[Christmas Special collection — Explore]
[Search products ...]                                  [Filter / sort]
All · Cooking Oil · Rice & Grains · Snacks · Bath & Body · Cleaning · Groceries
Products (current matching count)
[Product card] [Product card] [Product card] [Product card]
[Product card] [Product card] [Product card] [Product card]
[View more if required]
Book with us — Import and shipping consultation [View services]
About CLASmart · Locations · Fulfillment and payment terms · Help
Powered by AscendSME · Report a problem
```

Example headline copy must be approved by the merchant. Do not promise doorstep delivery, import origin, discounts or same-day service if not supported by the merchant's actual content and configuration. Fulfillment summary links to the full terms. Merchant identity remains prominent but does not permanently reduce grid width. For short catalogues, products should appear quickly after the header; skip optional sections entirely when no useful content exists.

## 5. Adaptive storefront compositions

Apply the Adaptive Product Experience specification's distinction between user intent, capability visibility, readiness and authority. A storefront preset is a presentation preference; it is not an entitlement, industry lock or new product. Public composition must resolve from published products/services, operational readiness, configured fulfillment and explicit merchant preferences. Do not use private sales, revenue or score data to determine public claims.

| Composition | Default emphasis | Show conditionally | Omit by default |
|---|---|---|---|
| Retail / catalogue-first | Search, availability, categories, product grid, quick add | Featured offers, bulk options if actually supported, multiple locations | Empty booking sections, decorative hero occupying entire mobile viewport |
| Visual / collections-led | Brand, featured collection, product photography, variants | New arrivals, merchant editorial content, fit/size information | Unsupported collection claims, empty categories |
| Services-first | Services, availability/request, location, duration, booking CTA | Team profiles with consent, published price/deposit, merchant story | Product cart, stock filters, empty catalogue |
| Mixed | Clear Shop and Services routes; primary emphasis chosen by merchant | Products and appointments, walk-in/pickup details, shared identity | Duplicate accounts, duplicate contact/terms blocks |
| Professional / request-led | Services, consultation/quote request, public business profile | Bookable consultation or published offering | Product cart unless products are actually published |

A barber may start service-first, then sell hair products. The storefront retains its URL, business identity, existing booking links and customer relationships; the merchant chooses mixed composition when useful. A social seller may begin with six products and expand to hundreds. Adapt listing depth, not the whole website unpredictably. A supermarket with many categories requires scalable filtering and search, not a wall of category cards. A baker selling custom cakes may require a quotation or booking/request flow instead of a false fixed-price checkout.

Proposed resolver: (1) authorize business publication; (2) determine public-ready offerings, allowed modes and business terms; (3) apply saved composition within compatible options; (4) include required identity, safety and support content; (5) hide empty sections and unsupported actions; (6) render with stable section ordering and merchant theme. If the chosen composition no longer fits, show the nearest truthful public presentation and alert authorized merchant to review. Never create a public page for a hidden product simply because a preset references it. Do not arbitrarily switch a public layout based on a single day's sales.

## 6. Mobile-first interaction, visual system and performance

### 6.1 Responsive presentation

Most shared links should be assumed to be opened directly in a browser or in-app browser; this is a design target, not a measured traffic claim. Do not require installation, browser redirect loops or popups. A small screen must provide the merchant name, a clear action and direct access to search or offerings quickly. Use a restrained optional hero with responsive image, not multiple full-screen banners. Two-column product cards on typical phones, one column or accessible reflow on narrow screens, three to four on wider views and additional columns only if readable. Support zoom, 320 CSS pixel width, large text, safe-area insets and touch targets (target approximately 44 CSS pixels). Ensure sticky cart does not cover item controls or keyboard focus. Respect reduced motion. Provide text alternatives to icons and merchant-approved alt text. No action represented only by color or an unlabeled plus.

Mobile order: compact header, optional business hero, concise fulfillment summary, one meaningful promotion if present, search/category, catalogue, relevant services, identity/terms/footer. Cart footer appears after adding an item: “View cart · 2 items · GH¢570.00” (example subtotal only). On desktop, allow a cart drawer for quick edits with a full cart page alternative. Back navigation restores filters, scroll and cart within the same business. Browser refresh and in-app browser recovery should not erase an unsubmitted cart unnecessarily. Never store sensitive payment details in cart state.

### 6.2 Merchant visual identity

Use merchant logo/name, cover, approved primary color, restrained typography choices and consistent commerce components. Ascend's teal is a default, not mandatory merchant branding. Provide an accessible fallback if a merchant-selected color fails text contrast; never let themes hide price, availability, legal or error text. Product photography must remain true to the item; use contain or merchant-approved crop for packaged goods, responsive sizes and consistent aspect ratios. Missing image gets a neutral placeholder, not a fabricated product photo. AI enrichment may assist merchant-authored descriptions or approved assets but must not invent authenticity, health claims or specifications.

### 6.3 Engineering performance targets

Proposed release budgets, subject to measurement on representative low-cost Android devices and constrained networks: p75 LCP ≤ 2.5 seconds, INP ≤ 200 ms, CLS ≤ 0.1 on representative public pages; target initial compressed route JS ≤ 200 KB where feasible, avoid loading merchant dashboard bundles in the public client, responsive image sizes and lazy-load below fold. These are design/test targets, not statements of observed performance or a service guarantee. Verify network profiles, cold and warm loads and local browser conditions. Serve actual public product HTML or equivalent server-rendered output for sharing/search; progressively enhance cart. Critical ordering actions require server validation. A failed catalogue load shows retry and contact/help where configured, not an empty “no products” assertion. Cache public content with scoped keys and bounded freshness; invalidate on publish, price, availability, fulfillment or suspension changes. Do not promise offline customer order confirmation; a pending local submission is not an accepted order. Prevent stale cached pages from authorizing checkout. Measure performance without collecting unnecessary personal data.

## 7. Catalogue, product discovery and product detail

### 7.1 Publication and search

Use the existing canonical catalogue; storefront publication is a separate merchant-authorized decision. A product available in POS is not automatically public unless an approved publication rule and merchant choice explicitly permit it. Public fields include published name, description, image, category, visible variant, offer price/currency, public availability label and fulfillment eligibility. Exclude cost price, supplier, internal SKU if private, stock valuation, exact warehouse count unless explicitly configured, tax secrets, archived records and private notes. Respect location and online-channel restrictions. Reuse the same product and variant identifiers across POS, Shop and Inventory; storefront category/collection IDs do not fork product data.

Search across normalized published product name, category and approved keywords. Support empty query, no matches, typo tolerance where feasible, clear query, pagination/load more, selected category, collection, in-stock filter and price range based on actual item attributes. Search must not leak unlisted records through counts, suggestions, facets or pagination. Sort by a truthful default (“Recommended” or “Featured”) unless popularity is computed from an approved genuine signal; do not claim “Popular” from arbitrary ordering. Available products first by default, preserve merchant explicit featured placement within policy; show sold-out items separately if useful. Never use scarcity or fake discount labels to pressure consumers. Distinguish filtered result count from full catalogue count. Debounce and cancel stale search responses; do not let results from a previous query or business replace the current view.

### 7.2 Product card requirements

| Field | Rule |
|---|---|
| Photo | Actual published product image; consistent aspect ratio and accessible alternative text |
| Name | Readable two/three lines, full name on detail; not a clipped essential variant/quantity |
| Price | Currency and actual selling price; “From GH¢…” only when selectable variants have different valid prices |
| Promotion | Original and current price only for a genuine, applicable, configured promotion |
| Availability | In stock, Sold out, Available on request, or availability to confirm as actually supported |
| Variant | Explicit selection required when variant is not determined; do not add random size/color |
| CTA | Add to cart for directly orderable items; Choose options, Request quote, or View details as appropriate |

For an item like the screenshot's Wesson Canola Oil 5 Gallon, the detail view should retain the full name, image and displayed price (GH¢280 in the capture, not a live offer). Quantity stepper respects current permitted quantity. Display unit/pack/size so a consumer does not mistake a pack for a single item. Sold out product remains directly reachable when merchant wants public visibility, with no checkout Add action; optional notify-me only if enabled and consented. If a product is unpublished, unavailable or removed by moderation, direct link must not reveal its private data. Do not automatically make an unpublished product public as a result of a cart or recommendation.

### 7.3 Product detail route

Shareable stable public URL, merchant breadcrumb, image gallery, full product name, variant selection, actual price and currency, stock status, quantity, merchant-approved description, applicable delivery/pickup terms, return policy and CTA. Show only supported fulfillment choices; if location must be chosen before availability, ask early. A customer arriving from Instagram or WhatsApp should not have to search the whole storefront. Preserve selected variant in a safe URL parameter only if it identifies an eligible public offer; validate on load. Social preview uses sanitized actual product image/title; do not include a cart token or order detail in sharing metadata. Provide Share and copy link. A “related products” section may use the same merchant's published catalogue and genuine relevance; no competitor ads on a merchant-branded storefront by default.

### 7.4 Stock and price consistency

Public display is a projection, not an inventory promise. Resolve stock per sellable variant and eligible fulfillment location/online allocation. Do not sum inaccessible stock across locations. For in-store offline sales, available quantity can change before sync; avoid overpromising. At cart review and order creation, revalidate price, promotion, variant, availability, fulfillment and merchant terms on server. If changed, highlight the affected line and ask the consumer to accept updated total or remove/adjust the item; never silently replace product or charge changed price. Distinguish stock on hand, available-to-sell and reserved quantity according to Inventory contract. Exact low-stock labels only if sourced and sufficiently fresh, with policy for withholding counts. If source unavailable, show “Availability to confirm” only when merchant supports request orders, otherwise disable direct checkout. Never manufacture a quantity or reserve inventory based on page view/add-to-cart alone.

## 8. Cart, fulfillment and checkout experience

### 8.1 Cart behavior

The cart belongs to one merchant/public business context. It can contain multiple eligible product variants of that merchant, subject to shared location and fulfillment constraints. A guest may maintain a cart without creating an account. Store a minimal opaque cart identifier or non-sensitive local item references; validate the cart server-side on submission. Do not reuse a cart across tenants or expose it to another customer on a shared device. Switching merchants opens a separate cart; do not silently merge. Guest carts can expire under a stated policy, but expiration must not be confused with cancellation of an already created order. Sign-in may offer to merge guest and owned cart for the same business after explicit confirmation and revalidation; no duplicate lines or quantity changes without notice.

Cart row: image, item name, selected variant/pack, unit price, quantity, line subtotal, remove action, availability warning if relevant. Cart summary: product subtotal, known discounts, applicable known taxes/fees, delivery if known, total if final; otherwise label “Estimated total” or “Products subtotal — delivery to be confirmed”. Distinguish an estimated amount from an amount the customer is accepting for payment. No hidden service fees, mandatory tips, surprise subscription, or preselected paid extras. Provide continue shopping and checkout. Empty cart links back to this merchant's offerings. If the last item disappears due to unavailability, explain and preserve other lines. A cart does not reserve stock unless the domain explicitly created a time-limited hold and the UI displays its expiry.

### 8.2 Checkout sequence

Keep the primary journey to a small number of clear steps; a single page with three progressive sections is acceptable. Do not force the consumer to select a merchant persona, complete a business profile, or install Ascend.

| Step | Required information | UI action |
|---|---|---|
| Review cart | Items, quantities, verified prices, applicable promotion, subtotal | Continue |
| Fulfillment | Pickup location or supported delivery option; address/landmark only when necessary | Confirm fulfillment |
| Contact and order review | Name/contact as needed; final or estimated terms; chosen payment method; consent only where applicable | Place order / Send order request / Pay and place order as applicable |
| Result | Canonical order reference; true order and payment states; next step; tracking link | Track order / Contact merchant / Pay now if ready |

Use Ghana cedi currency formatting consistently (e.g. GH¢280.00). Support phone numbers with +233 normalization and international formats where relevant; do not silently reject a valid non-Ghanaian contact. Validate fields with inline messages, support mobile keyboard types and autofill, retain safe inputs after a recoverable error. Request only data necessary for transaction and fulfillment. Pickup does not require a home address. Delivery address fields can accommodate landmark, area and recipient contact, not a compulsory precise GPS location. A merchant can require appropriate details for delivery if disclosed before submission. Marketing consent is separate, optional and unticked by default; transactional communication follows the appropriate lawful/consented basis and channel policy. Terms and merchant contact are accessible before submission. Account creation is optional unless a specific justified protected operation requires authentication; offer to securely associate the order with a personal account afterward.

### 8.3 Fulfillment and payment decision matrix

| Merchant-supported mode | Customer-visible terms | Server / workflow rule |
|---|---|---|
| Free pickup | Actual eligible branch, instructions, free charge and when to collect | Validate location and offer eligibility; do not imply ready until merchant/fulfillment confirms |
| Fixed-price delivery | Area, method, verified charge and expected timing if configured | Confirm delivery coverage and total before order/payment |
| Delivery by arrangement | “Delivery cost will be confirmed by the shop.” | Submit request, then merchant quotes charge; require customer acceptance of changed final amount before charging or committing where required |
| Pay on collection | “Pay when you collect your order.” | No online charge; payment remains due until recorded/verified under Money rules |
| Pay on delivery | “Pay when your order reaches you.” | No online charge; separately track due payment and fulfillment |
| Integrated online payment | Supported method/provider, verified amount and payment status | Provider-approved merchant; create scoped attempt and reconcile; no platform custody assertion |
| Custom/quotation request | “Request a quote”; estimate only if clearly labeled | Use existing request/quotation contract; no fixed-price sale inferred |
| Service booking | Time/location/provider/deposit if relevant | Use Services availability and booking contract; separate from ordinary product cart |

Only show choices enabled and operationally ready for the selected merchant and location. Pay-on-day remains a valid default for CLASmart's observed configuration; do not force activation of integrated payments. Do not display “free delivery” simply because a delivery amount is missing. If a merchant adjusts an order, the shopper sees an amended summary and can accept or decline according to domain terms. Price/fee acceptance and payment authorization must reference the exact version of the terms accepted. No hidden amount increase after authorization.

### 8.4 Confirmation, duplicate submission and failed network

After user submits, disable repeated UI clicks while request is in flight, but implement server-side idempotency independently. Generate stable per-attempt idempotency keys bound to business, cart version and customer/guest scope; persist an opaque attempt reference to recover after refresh or timeout. One successful command produces one canonical order. A timeout is an unknown outcome, not a definite failure; recover status before creating a new order or payment attempt. Return existing result for a duplicate identical request; reject conflicting use of a key. Revalidate changed cart before new attempt. Confirmation page appears only after acknowledged order creation. If network fails before server acknowledgment, show “We couldn't confirm whether your order was received. Check its status or try again safely.” Do not show order number or success until authoritative response. The system may allow customer to resume a draft but must not auto-submit a changed order in background.

Example result for current CLASmart pay-on-day mode:

```text
Order received
Your order [reference] has been sent to CLASmart.
Status: Awaiting shop confirmation
Pickup: [selected location] / Delivery: cost to be confirmed (if selected)
Payment: Pay when you collect or receive your order
[Track order]  [Contact CLASmart]
We'll update you using the supported contact method.
```

Order received is not order accepted, paid, reserved or ready. Copy must derive from actual state; do not promise a WhatsApp message or delivery unless that channel is configured and execution is observable. Show updated terms and required actions directly on tracking page.

## 9. Connected order lifecycle, inventory and payments

### 9.1 Independent state dimensions

The merchant-facing Shop and Commerce remain authoritative. Do not create a new public order table that duplicates business operations. The following are proposed experience labels to map onto actual domain enums; a single overloaded status is insufficient.

| Dimension | Illustrative states | Authority |
|---|---|---|
| Commercial order | submitted, awaiting confirmation, accepted, declined, cancelled, completed | Shop / Commerce |
| Customer acceptance | initial terms accepted, revised terms pending, revised terms accepted/declined | Shop / checkout |
| Fulfillment | not started, preparing, ready for pickup, dispatched, delivered/collected, failed/returned | Merchant fulfillment or approved partner |
| Inventory | unreserved, reservation pending, reserved, released, consumed, conflict, not applicable | Inventory |
| Payment obligation | unpaid, partially paid, due, paid, overpayment/review, refunded where applicable | Money / payment records |
| Provider attempt | not initiated, pending, succeeded, failed, unknown, reversed | Approved PSP verification |
| Communication | queued, sent, delivered, failed, unknown (capability-dependent) | Messaging adapter |

A submitted request is not automatically a completed sale. An accepted order does not prove stock was reserved or payment made. A merchant may mark a cash payment recorded under appropriate authority; that is not PSP-confirmed payment. Fulfillment completion does not prove payment, and refund does not automatically restock goods. Consumer labels should make the next action clear, using multiple statuses if necessary. Use domain-approved transitions with actor, version, timestamps, reasons and audit evidence. Define whether sale is posted at accepted order, fulfillment or another approved event through Commerce; do not introduce a second posting rule here. Existing records and original price/terms snapshots remain intact.

### 9.2 Availability and reservation policy

Map to existing Inventory reservation semantics. For direct-order modes that promise reservation, validate and reserve atomically or use an approved transactional workflow with explicit outcome; a consumer sees confirmed reservation only after authoritative result. For request/merchant-confirmed mode, if no hold is created on submission, state “Availability confirmed by the shop”. If a hold is created, assign expiry and release on approved decline, expiry or cancellation. Protect concurrency with version checks and idempotent stock operations. Never permit two online customers to receive a false guaranteed hold against one available unit. Offline POS can generate delayed stock movements; handle conflicts by domain-authorized review (contact shopper, alternate location if accepted, partial fulfillment or refund), not negative-stock concealment, silent substitution or deletion. Do not count hold as sale or reduce stock twice when order becomes sale. Restore/release holds according to approved cancellation policy. Restrict orderable quantity to available-to-sell and merchant constraints; never expose unrelated warehouse data to customer.

### 9.3 Payment integrity

Where integrated payments are enabled, use approved PSP flow for merchant and consumer; payment credentials and card/PIN secrets never enter ordinary storefront database/logs. Scope payment attempt to exact order/version, amount, currency and merchant recipient. Confirm via authoritative provider result and verification, not browser success redirect, WhatsApp screenshot or customer claim. Verify callbacks/signatures using provider contract, deduplicate events, reconcile pending/unknown results and prevent repeated charge on retry. A customer returning from PSP without confirmation sees “Payment is being verified”, not “Paid”. If provider confirms after cancellation or inventory conflict, route to existing refund/exception workflow; do not automatically create a replacement order. Refund status reflects actual provider or cash/manual evidence; no promise of immediate refund without provider evidence. Merchant sales proceeds and customer payments are not Ascend service Balance. Do not deduct platform convenience fees from consumer payment unless applicable authorized transparent arrangement exists.

### 9.4 Canonical commerce conversion

When an accepted Shop order is fulfilled at a counter or becomes a canonical commercial transaction, preserve original order and channel (Shop), fulfillment channel/device/till and actor separately. Use one stable link to canonical sale and approved domain events. A cashier retrieving an existing order does not create another sale merely by opening it. Reuse existing customer relationship; do not duplicate customer due to repeated contact field entry or payment retry. Preserve immutable receipt/invoice snapshots under Documents. Consumer can retrieve issued documents through authorized scoped links; generating receipt twice must not generate duplicate financial effects. A returned item, refund and stock adjustment follow their owning workflows, never a public cart action.

## 10. Order tracking, WhatsApp and consumer service

### 10.1 Secure guest and account tracking

Support Track order in merchant header and confirmation page, and direct scoped tracking link when available. Reference alone is not proof of access; order numbers may be guessed or forwarded. Use authenticated customer ownership or high-entropy scoped guest token, with additional verification when appropriate (e.g. phone-based verification for recovery). Avoid customer PII in URLs, analytics, referrers, public search or social previews. Guest token must be revocable/expiring according to Security policy, with a safe recovery path after expiration. Protect against enumeration and brute force; responses should not disclose existence of someone else's order. Guest scope permits only the relevant order and approved actions, not merchant dashboard, other customers or internal stock/cost data. On shared devices, sign-out clears account context; guest tracking links remain sensitive and should not persist in public caches.

Tracking shows business name, order reference, accepted items and terms, status/timestamps, fulfillment location/instructions, payment state, revised charge requiring acceptance if applicable, and contact/help. Do not display staff internal notes, private contact numbers, home addresses of other people or full provider reference unnecessarily. Show next action: Awaiting shop confirmation / Review delivery quote / Pay outstanding amount / Ready for collection / Track delivery if supported / Contact shop. Do not present estimated timing as guaranteed. If business unpublishes storefront, tracking for existing legitimate orders remains available subject to security, legal and incident constraints; suspension may restrict new transactions, not silently erase obligations. Provide report a problem and safe support route.

### 10.2 WhatsApp as communication channel

WhatsApp supports consumer-to-merchant contact, transaction messages and approved action links. Create or retrieve canonical Ascend order before sending notification. If consumer chooses “Contact on WhatsApp” before order, label as inquiry; do not infer a purchase. An outgoing link with a prefilled message may include a safe public order reference, not private credentials or unnecessary personal data. Opening WhatsApp, generating a link, or message sent/delivered does not mark an order confirmed, paid, delivered or completed. Merchant confirmation via WhatsApp requires an authenticated supported action bound to business, order, permitted actor and expected state; if unavailable, the merchant confirms in Shop. Do not grant authority based solely on a chat display name or phone string. Apply replay protection, scope, audit and rate limits. The result updates the canonical order and customer tracking, regardless of channel. Failure to send message creates a communication exception; order remains intact. Use approved messaging templates, opt-ins, delivery states and BSP capability. If no WhatsApp integration is operational, provide normal tracking and merchant-configured contact rather than a false promise.

Basic order receipt/tracking and essential transaction visibility remain accessible without paid AI or automation. Optional automated reminders, abandoned-cart campaigns or restock notices may be offered through existing Automation where permitted. Do not condition merchant access to the order on sufficient messaging credit. If a paid message cannot be sent, show truthful failure and available free/manual alternative. Customer marketing consent is separate from order processing; honor opt-out, frequency and suppression policies. A shopper should never be asked to purchase Ascend messaging credit.

## 11. Services and mixed-business commerce

Use one public business shell with linked Services routes. For CLASmart, show “Book with us” or “View consultations” only because published import and shipping consultations exist in the screenshot; the actual duration, price and locations must come from published Services records. Do not put a time-dependent service in a product cart by default. Consumer chooses service, location/provider when applicable, slot or request, contact information, reviews duration/price/deposit/cancellation terms, submits booking request or confirms booking according to availability policy, receives accurate result and secure booking status. A service that requires manual quotation uses request language, not guaranteed booking. A slot is held only through approved Services reservation; concurrent customers cannot both receive the same exclusive appointment. A payment deposit does not prove booking accepted; payment and booking states remain separate. Booking confirmation link and order tracking remain independent; an authenticated consumer account can show both where supported without mixing transaction semantics.

Mixed businesses retain one public identity, one contact/terms section and shared merchant customer records with proper scope. A salon can sell products and receive appointments without forcing a combined checkout. Future combined product-and-service baskets require dedicated atomicity, cancellation, inventory and booking rules; not launch scope. Services-only business omits product search, product cart and stock filters; merchant has an optional service-oriented public page, not an empty Shop. A professional quote link can route directly to Documents with safe scoped access. Public Documents must never be listed as browseable records of other customers. Public site should not automatically advertise every capability enabled in merchant workspace.

## 12. Public business identity, trust and policies

Compact public identity header and About section present merchant-approved logo/name, trading location (public, not private home address unless explicitly appropriate and approved), public business description, public operating hours if configured, published pickup locations, contact/support, delivery/payment/returns policies and platform attribution. Display “On Ascend since August 2026” for CLASmart only if authoritative public-profile date supports it; membership age is not verified trading history. Separate business identity from legal registration or verification. A public name is not a registered legal name unless verified. Verified badges require an approved assertion source, evidence, validity/expiry, scope and public disclosure rule. No unsupported guarantees, fake reviews, fake popularity or conflating paid promotion with credibility. A purchase of hardware, Growth or AI cannot improve verification status or Sustainability Score directly.

Do not expose private Sustainability Score, lending eligibility, revenue, internal inventory, tax ID, documents, customer information, partner data or merchant staff notes by default. Any future public trading-history or fulfillment claim needs measured evidence, definition, consent/legal basis, minimum sufficient data, review and revocation. Do not promise financial readiness or funding to consumers based on public storefront. Public About content must be sanitized and moderated for prohibited/unsafe offerings, impersonation and abuse. Merchant remains responsible for product, price, fulfillment and ordinary support unless contract states otherwise; Ascend's responsibilities are clearly stated, including platform help and report mechanism. Avoid unqualified “Ascend keeps every merchant safe”.

Report a problem: select category (e.g. order issue, inaccurate listing, impersonation, unsafe item), optionally provide reference and relevant detail through protected form, obtain case reference and acknowledgement, route to merchant support or Control Center as appropriate. Do not publish complaint identity or details. Abuse and urgent safety cases can trigger scoped listing or storefront review. Support and security teams act only within delegated authority, with audit and case linkage. Do not automatically suspend a shop from a single unverified report; apply approved moderation policy. Existing customer obligations remain reviewable and supportable after a listing/storefront restriction. Policy text must be reviewed for applicable Ghana and destination-market consumer, tax, payment, data protection and commerce obligations before launch; this document does not assert specific legal conclusions.

## 13. Merchant Storefront Editor and publication workflow

Keep editor inside the existing merchant Shop workspace, not a new administrative suite. Make baseline publication possible without choosing every design field. Default to a usable structured composition with approved branding. Support mobile preview and desktop preview, clearly labeled as preview. Editing draft never mutates live page until authorized publish where required; catalogue price and stock updates follow their domain policy and may update live projection independently. Show published version, draft changes, last published date, link, and precise readiness blockers. Respect existing publication mechanisms; preserve established links and configurations.

| Editor area | Free foundation / controls |
|---|---|
| Business identity | Public name, logo, cover, short description, published profile/location references |
| Appearance | Approved preset, safe brand color, accessible font defaults, image crop/alt text |
| Offerings | Select eligible published products/services from canonical catalogue; manage public order separately from inventory |
| Featured content | One optional hero/action, collection, banner with valid schedule, preview and fallback |
| Sections | Show/hide optional content, select appropriate primary emphasis; required identity/terms and existing tracking cannot be hidden |
| Fulfillment / payments | Link to authoritative Shop configuration and approved payment setup, no duplicate settings |
| Public address | Stable shareable URL, slug validation, share preview, supported domain settings later |
| Publish | Readiness validation, approved role, draft/live diff, atomic version publication, success only after read-back or acknowledgement |

Proposed flow: Shop > Customize storefront > Choose composition > Add logo/cover/description (optional) > Select published offerings > Review delivery/payment/terms > Preview phone and desktop > Publish > Copy link. A merchant who already has a catalogue can skip branding refinements and publish with defaults. Services-only business chooses Bookings page rather than creating empty product catalogue. Preview uses authorized draft scope and cannot be indexed or used for a real payment. A failed publish preserves the last live version and draft; never replace live page with half-updated content. Slug changes preserve old links via safe mapping/redirect, prevent hijacking or reuse of another business's legacy identifier. Rollback applies safe prior composition only; never roll back order records, prices, current availability, payment permissions or moderation flags. Merchant can unpublish voluntarily with explicit consequences, while existing order/booking tracking survives. No paid design package required to publish basic site.

## 14. Discover, sharing, search and AI visibility

Ascend Discover is a separate consumer acquisition surface across eligible businesses. Merchant-owned Shop is the destination for direct traffic and should preserve the merchant's brand. A customer visiting a CLASmart link should not encounter competitor ads or a mandatory transition to Discover. Platform attribution and optional secondary Discover link are acceptable with restrained treatment. Discover can index public offerings only with approved eligibility, merchant visibility preferences and moderation. Sponsored placement is labeled and relevance-ranked according to Growth policy; purchasing a campaign does not create verification or guarantee sales. Attribution tracks direct share, organic, Discover and paid campaign separately; never count page impressions as orders or duplicate a canonical sale across channels.

Public storefront search-engine and generative-engine readiness: stable canonical business/product/service URLs, server-readable published text, unique title/description, meaningful headings, Open Graph/social preview, canonical tags, valid structured data based on actual public offers (e.g. Product, Offer, Organization/LocalBusiness or Service where accurate), published sitemap and robots/noindex rules. No fake review/rating fields, no misleading availability, no unsupported guarantee of ranking or AI inclusion. Do not index cart, checkout, account, tracking, drafts, preview, unpublished products, private documents or token-bearing routes. Robots directives are not authorization: restrict protected data at server and cache level. Filter/sort URLs should have deliberate canonical policy to avoid duplicate index bloat. Cache invalidation and deindex/removal workflow for unpublished or suspended resources; return appropriate HTTP status and public-safe copy. Old product links should redirect only to the same authorized public product or honest unavailable state, never another merchant's offer. Do not include customer data in public telemetry or social preview. Provide copy/share links with attribution parameters only where safe; merchant may choose clean URL. Use merchant-approved imagery and actual content, not inferred testimonials.

## 15. Commercial progression and consumer data boundaries

The storefront is a free operating entry point. Ordinary publication, product details, guest ordering, standard booking entry where supported, secure tracking, essential status/stock visibility, ordinary sharing and basic branding should not require a new paid package. Preserve previously purchased entitlements and existing contractual commitments. Monetize optional useful convenience through existing commercial engine, not a second storefront-specific subscription system.

| Signal / merchant need | Appropriate existing offer | Safeguard |
|---|---|---|
| Sparse catalogue descriptions/images | AI assisted enrichment or setup | Merchant reviews content; manual edit free; no invented claims |
| Large catalogue migration | Bulk/assisted setup | No duplicate stock/catalogue creation; scope and approved quote |
| Desire for professional design | Optional design assistance or advanced customization where available | Baseline attractive site free; no forced upgrade |
| Published shop seeking traffic | Growth / Discover | Only when eligible audience and offer actually exist; no guaranteed sales |
| Repetitive order follow-up | Automation / approved WhatsApp services | Opt-in, rate limits, transactional alternatives; no essential data paywall |
| Need deeper performance analysis | Intelligence | Basic orders and reports remain free; actual data readiness required |
| Partner-funded cohort | Business Solutions / assisted deployment | Apply existing entitlements before offer; scoped payer and merchant consent |
| Future delivery needs | Approved logistics partnership | Actual price/service availability and agreed margins; no fictitious integration |

Commercial recommendations appear in merchant Home, Shop settings/editor or appropriate safe context, not during consumer checkout, tracking or issue resolution. Check permission to purchase, existing grants, compatibility, cost and offer suppression rules. No automatic charge, hidden fee or prepaid Balance deduction without authorization. Ascend service payments distinct from merchant sales proceeds. If entitlement expires, retain free storefront, essential history and tracking; only optional convenience changes according to approved rights. Consumer consent to buy from merchant A is not consent for Ascend or merchant B to send promotions. A consumer may create a business account later using the same person identity, but explicit context creation is required; no automatic merchant conversion, duplicate identity, or access to another merchant's customer directory. Public merchant and consumer analytics must be scoped, aggregated as appropriate and privacy-minimizing.

## 16. Logical architecture, contracts and cross-channel consistency

### 16.1 Architecture

```mermaid
flowchart TD
 B[Canonical Business Identity] --> P[Public Profile and Publication Policy]
 I[Products and Inventory] --> O[Published Offer Projection]
 S[Services and Availability] --> O
 P --> X[Public Storefront Composer]
 O --> X
 M[Merchant Shop Editor] --> P
 X --> C[Customer Shop / Services UI]
 C --> Q[Cart and Checkout Orchestration]
 Q --> R[Canonical Shop Order / Services Booking]
 R --> V[Inventory / Booking Reservation]
 R --> Y[Payments and Money]
 R --> T[Sales and Documents]
 R --> K[Scoped Order Tracking]
 R --> W[Merchant Workspace and Messaging]
 P --> D[Eligible Discover Index]
 O --> D
```

The diagram is a logical separation of responsibilities, not a directive to create separate microservices. Reuse the existing application architecture, authority service, event contracts and domain owners. Public reads must be explicitly allowlisted projections rather than the merchant API with hidden columns. Public write commands are narrowly scoped to consumer transactions and cannot modify merchant configuration. Commerce operations validate current authoritative data; storefront cache is not authority for price, payment, stock or booking. The consumer page may read from optimized projections without rewriting source data. The public shell and merchant workspace must not share a browser state object containing private credentials or records.

### 16.2 Proposed logical objects

| Object | Essential fields / responsibility |
|---|---|
| PublicBusinessProfile | business ID, public ID/slug, published name, approved brand assets/description, public locations/contact, published status, version and provenance |
| StorefrontComposition | business ID, preset, optional section configuration, theme tokens, public profile version, draft/live versions and publication actor/time |
| PublishedOffer | business ID, public offer ID, canonical product/variant or service ID, published fields, currency/price reference, eligible channels/locations, availability policy and version |
| Collection | business ID, public collection ID, curated offer membership, public description/assets, schedule, display order and status |
| CheckoutTermsSnapshot | merchant and selected location, line details/prices, taxes/fees where applicable, fulfillment mode, total or estimated subtotal, payment method, policy version and acceptance time |
| Cart | scoped cart ID, business, customer/guest context, variant/quantity references, version and expiry; not an authoritative price or inventory reservation |
| Order | canonical existing order ID, business, source channel, customer/guest relation, accepted terms, status dimensions, reservation/payment/fulfillment/sale references |
| GuestTrackingGrant | opaque token verifier, resource/guest scope, creation, expiry/revocation and verification policy; never public in a projection |
| PublicationStatus | draft/live/suspended/unpublished, version and appropriate reason, visibility policy and authoritative moderation status |
| CommunicationEvent | business, order/booking ID, authorized destination/channel reference, template, provider event ID, delivery outcome and timestamps; no payment authority |

These are mappings to existing domain objects where possible, not new parallel business, product, inventory, payment or customer tables. Keep current order and public IDs stable. Separate public identity from merchant contact or personal identity. All fields with sensitive content require explicit purpose and access policy. Use approved retention/deletion policy; preserve necessary financial and dispute evidence under domain and legal requirements.

### 16.3 Logical API contract

The endpoint labels below describe behavior rather than mandatory paths. Review the actual backend and reuse existing routes. Validate tenant/resource binding server-side on every request; use opaque IDs as locators, never as authorization alone. Use bounded input validation, pagination, throttling and appropriate abuse controls. Public requests cannot choose arbitrary private fields or override merchant context through client-supplied tenant IDs.

| Operation | Input / result |
|---|---|
| Resolve public business | Public slug/ID; sanitized public profile, composition, current publication/version and allowed offering routes, or truthful unavailable response |
| List public offers | Business public ID, query, eligible category/collection/filters, cursor; published results, scope, count/freshness and supported facets |
| Read public offer | Public offer ID, selected variant and location if relevant; published fields, current availability policy and eligible actions |
| Create/read/update cart | Scoped cart reference, line/variant/quantity and expected version; validated cart snapshot, affected items, no implicit stock hold |
| Quote checkout | Cart version, fulfillment choice, necessary destination details; authoritative terms snapshot or explicit quote-pending status, validation errors |
| Place order/request | Terms version, necessary contact, accepted terms, idempotency key; canonical result/order reference, payment next step and scoped tracking access |
| Get submission outcome | Scoped attempt reference; accepted/failed/pending/unknown as verified; no second submission |
| Accept revised terms | Authorized scoped access, expected order/quote version, explicit acceptance; updated canonical state, payment eligibility |
| Start/review payment | Authorized order/terms, supported method; provider attempt reference and status; verified amount and merchant recipient |
| Track order | Customer ownership or valid scoped guest grant; sanitized authorized details and allowed next actions |
| Request/confirm booking | Public service, validated slot/request, scope and expected availability version; canonical Services result |
| Read/save draft | Merchant permissions, expected version; authorized preview and validation results |
| Publish/unpublish | Authorized business actor, draft version, explicit confirmation where required; atomic result, live version and cache invalidation |
| Submit complaint | Scoped minimal detail and optional verified reference; support case acknowledgment, no public complaint content |

Responses distinguish unsupported capability, invalid input, stale version, insufficient authority, unavailable resource, known failure and unknown outcome. Avoid leaking object existence in authorization errors. On conflict, return safe actionable information and request review. Do not return internal traces, credentials, inventory costs or PSP secrets. Commands use idempotency and version/atomicity where relevant; retries return canonical outcome. Do not let a public cart command manipulate the amount or recipient in an integrated payment request. All currency amounts use approved exact monetary representation and canonical rounding rules.

### 16.4 Events and consistency

| Candidate logical event | Effect / consumers |
|---|---|
| public.profile.updated | Invalidate public profile projection and approved metadata |
| storefront.published / unpublished | Atomic live version change; invalidate public caches and eligible Discover index |
| offer.publication.changed | Update searchable public offers, metadata and collection views |
| inventory.availability.changed | Refresh availability projections without exposing raw counts or private stock |
| shop.order.submitted / accepted / declined | Existing merchant action queue, tracking and customer communication; no independent sale posting |
| shop.order.terms.revised / accepted | Update customer required action and payment amount eligibility |
| inventory.reservation.created / released | Existing hold semantics; update order projection and availability |
| payment.attempt.verified / exception | Update authoritative payment state and relevant Sales/Money views |
| fulfillment.status.changed | Update merchant and customer view from authorized fulfillment authority |
| services.booking.status.changed | Update authorized booking state and public availability |
| communication.delivery.updated | Delivery evidence only; no change to order/payment states |
| support.case.created / resolved | Scoped help workflow and authorized audit |

Event names are illustrative. Adopt existing event envelope, transaction/outbox pattern where available, stable event ID, tenant and resource ID/version, actor, source, occurred/recorded times, correlation and causation IDs. Ensure idempotent consumers and version-aware projections. Duplicate or reordered messages cannot produce duplicate orders, sale, payment, booking, stock movement, refund or customer notification. Never derive an irreversible operational state from an analytics impression, cart event or WhatsApp click. When an event projection lags, show appropriate pending state and source freshness; reconcile authoritative records, not guesses. Public cache must be invalidated or access denied promptly after unpublish or moderation. Test critical freshness across web, merchant app and supported WhatsApp actions.

### 16.5 Cross-channel experience

| Channel | Responsibility |
|---|---|
| Public web / in-app browser | Mobile-first brand/store, browse, guest order or booking, secure tracking and contact |
| Ascend consumer app (when available) | Discover and authorized personal orders/bookings; same public offering and commerce APIs |
| Merchant Mobile / Business App | Publish and share eligible content, review incoming orders, confirm terms and manage fulfillment within permission |
| Business Web | Full editor, preview, publication, order and service management |
| Smart / Counter POS | Retrieve existing order and perform authorized fulfillment/sale steps; preserve origin channel and prevent duplication |
| WhatsApp | Familiar communications and supported scoped actions; not authority by message alone |
| Control Center | Authorized support, moderation, security review, incident and case management |

Use one business ID and canonical offer/order/booking identifiers. A user who also owns a business cannot access its private workspace through a customer link; context switch explicit and authorization checked. Cross-channel actions retain original attribution, actor and applicable location. Do not make checkout depend on the availability of Growth, recommendation ranking, AI or an institutional partner service.

## 17. Implementation sequencing, migration and operational readiness

### 17.1 Launch scope and dependencies

The February 2027 public commercialization target favors reliable, minimal commerce over ambitious website-builder features. Proposed priority groups must be reconciled with the existing implementation. P0 = mandatory before public product ordering; P1 = core launch value when the corresponding offering is supported; P2 = progressive expansion; P3 = later. Do not ship unsupported service/payment or delivery claims simply because the release date arrives. Where an existing feature is already available, integrate and preserve it instead of rebuilding it. Guest order tracking is P0 even if the full consumer account is deferred.

| ID | Priority | Workstream | Definition of done |
|---|---|---|---|
| SF-01 | P0 | Audit public routes, schemas, publication and permissions | Map canonical IDs, public allowlist, legacy links, actual capabilities and gaps; approved security boundary |
| SF-02 | P0 | Shared storefront shell and mobile layout | Brand header, compact identity, single search/category hierarchy, usable cart and responsive layout |
| SF-03 | P0 | Published catalogue and product detail | Canonical variants, direct links, actual pricing and availability, scoped search/pagination |
| SF-04 | P0 | Cart and guest checkout | Fulfillment and payment terms, revalidation, idempotency, recoverable errors and no forced registration |
| SF-05 | P0 | Canonical order/inventory/payment integration | Valid state mapping, stock/terms and payment integrity, existing merchant operations and POS conversion |
| SF-06 | P0 | Tracking and confirmation | Scoped guest/customer access, true statuses and safe merchant notification/confirmation |
| SF-07 | P0 | Public security, privacy and moderation minimum | No private projection leakage, safe cache, report/help, abuse limits and suspension workflow |
| SF-08 | P1 | Composition resolver | Retail, visual, services and mixed presets; stable defaults and no irrelevant sections |
| SF-09 | P1 | Basic storefront editor and publication | Preview, approved theme/branding, versioned publish and old-link preservation |
| SF-10 | P1 | Public service discovery and booking | Existing Services engine and validated availability; no product-cart duplicate |
| SF-11 | P1 | Search/social preview | Canonical public pages, accurate metadata, sitemap, noindex and protected routes |
| SF-12 | P1 | Metrics and operations | Safe funnel instrumentation, support runbook, merchant training and launch checks |
| SF-13 | P2 | Advanced collections, curated campaigns | Real schedules, published membership, expiry, merchant controls |
| SF-14 | P2 | Consumer account / repeat purchase | Authorized cross-order personal history, revalidation on reorder and privacy controls |
| SF-15 | P2 | Discover and Growth integration | Merchant eligibility and consent, sponsored disclosure and distinct attribution |
| SF-16 | P2 | Automation / restock / approved reminders | Consent, entitlement, capability and cost controls; essential manual alternatives |
| SF-17 | P3 | Advanced customization / domains | Approved domain ownership, TLS, safe canonical/redirect policy and operational support |
| SF-18 | P3 | Delivery partner integration / advanced commerce | Approved partner economics, API, coverage, failure/reconciliation and terms; no unsupported promise |

### 17.2 Migration

1. Inventory existing public slugs, product IDs, service links, shop settings, collections, pickup points, delivery terms, public assets, current orders, booking routes, customer accounts, guest tracking and payment modes. Record authoritative source and publication state.
2. Map existing public presentation to a conservative default preset. Preserve live merchant-approved content, existing published catalogue, delivery/payment policies and customer-facing terms. Do not publish new products/services during migration without approved policy and authority. Preserve private settings and records; new optional blocks default off if unsupported.
3. Keep old merchant and product URLs working with safe alias mapping. Do not expose private resources through new routes. Keep outstanding tracking grants and legitimate historical order access where safe; apply a controlled migration/recovery if existing tracking is insecure. Do not preserve insecure authorization merely for compatibility.
4. Run migration idempotently and reconcile pre/post published offerings, public identity, orders and reservation/payment links. No duplicate orders, customers, products, sales or stock movements. Test old direct shares, including in-app browsers.
5. Deploy behind business/client feature flags. Preview with synthetic merchant fixtures and authorized pilot merchants, compare canonical data and consumer completion, and roll out in cohorts. Presentation rollback does not revert financial records, stock or revocation; keep safe server contracts active. Notify affected merchants of material changes and provide assistance. Avoid mandatory new theme decisions before using existing Shop.

### 17.3 Launch gates and measurement

Before exposing checkout: verify public tenant isolation, publication, product/variant links, price and fulfillment revalidation, idempotent order creation, stock conflicts, tracking grant security, accepted terms, supported payment methods, provider verification if enabled, cancellation/reconciliation, mobile interaction and accessible error handling. Before exposing Services: verify published service terms, location/provider, slot concurrency and deposit state. Payment feature flags independent of pay-on-day checkout. No integrated payment launch without approved PSP readiness. Test with supported low-cost Android, iOS and in-app browsers, slow or interrupted networks, keyboard/screen reader and desktop. Establish alert ownership for failed checkout, payment pending, stock conflicts, undelivered notifications, unauthorized access and report cases. Merchant Success provides one-page instructions: publish, share a product, receive and confirm an order, fulfill, resolve payment/stock issues, and unpublish safely.

Measure using privacy-minimized events: public page viewed, offer viewed, search performed (avoid personal or sensitive queries in analytics), cart started, checkout started, order submitted, merchant accepted, genuine sale completed, booking request/confirmation, repeat customer where authorized, and scoped support issue. Keep unique consumer sessions separate from unique business registrations and activated merchants; test/void/fraudulent events excluded. Funnel definitions: checkout completion = canonical acknowledged order submissions / eligible checkout starts; merchant acceptance = accepted orders / eligible submitted orders; fulfillment completion = completed / eligible accepted; payment conversion based on actual applicable payment records; time to first order after publication; search zero-results rate; p75 performance; retry/duplicate incidents; support contacts and delivery-quote acceptance. Cohort and attribution rules must be versioned; do not treat page views, cart starts, message sends or sponsored placements as evidence of successful commerce or as direct Sustainability Score inputs. Track business evidence from verified actual operations with approved provenance. Avoid fabricated conversion targets before baseline measurement; pilot sets threshold and growth gates. Internal operational review is not a public trust rating.

## 18. Engineering acceptance scenarios

Test in synthetic tenants and authorized pilots. Each test verifies server authority, public UI, canonical record effects and audit/projection behavior where applicable, not only screenshot matching. Do not create test orders on the live CLASmart storefront. Use test PSP environment and synthetic contact details. All priorities applicable to the enabled release must pass before go-live; future-feature tests gate their later release.

| ID | Scenario | Expected result |
|---|---|---|
| PS01 | Open existing CLASmart-style public URL | Correct merchant brand and public offerings; no merchant authentication requirement |
| PS02 | Retail shop has no services | No empty Services section or booking link |
| PS03 | Services-only merchant | Published services, booking/request CTA; no product cart or stock filters |
| PS04 | Mixed salon adds products | Same business identity and URLs; both eligible journeys, no duplicate customer data |
| PS05 | Visual collection-led brand | Appropriate featured collection and actual published imagery; commerce controls remain accessible |
| PS06 | Small catalogue of ten products | One category treatment, search and products quickly accessible; no repeated category wall |
| PS07 | Large catalogue | Bounded pagination, correct counts, filter/search without leaking private offers |
| PS08 | Mobile at narrow viewport with large text | No horizontal overflow; readable price, quantity and labeled actions |
| PS09 | Sticky cart when using keyboard or screen reader | Does not obscure focus or checkout; accessible quantity and total updates |
| PS10 | Logo or product photo missing | Truthful fallback, no generated substitute item photo |
| PS11 | Merchant chooses inaccessible brand color | Safe accessible contrast without hiding controls |
| PS12 | Product has multiple variants | Select valid variant before Add; correct variant and price carried to cart |
| PS13 | Shopper opens direct product link | Exact merchant offer and shareable canonical URL; no general shop search required |
| PS14 | Product unpublished or moderated | Direct link and search do not reveal private fields or allow order |
| PS15 | Search for nonmatching query | Honest empty state, clear filters; no unrelated merchant records |
| PS16 | Rapid successive search queries | Older response cannot overwrite current results |
| PS17 | Expired Christmas collection | Removed from default featured content; old link safely explains availability |
| PS18 | Sold-out offer with visible detail | Sold out state, no direct Add; optional restock action only if configured |
| PS19 | Stock count source unknown | No fabricated “Only 1 left”; request mode or checkout unavailable per policy |
| PS20 | Product price changes after cart add | Updated line and total clearly shown; customer explicitly reviews before submission |
| PS21 | Available product becomes unavailable during checkout | Revalidation blocks invalid order or switches only to explicit supported request with consent |
| PS22 | Two customers order last unit | No duplicate guaranteed reservation; actual approved conflict/request behavior |
| PS23 | Offline POS later consumes stock | Reconcile conflict with authorized workflow, not silent substitution or negative-stock concealment |
| PS24 | Cart refresh before submission | Same scoped cart recoverable subject to expiry; no order created |
| PS25 | Switch to another merchant | Separate cart; no cross-tenant mix |
| PS26 | Guest completes pickup checkout | No business registration/app required; no unnecessary delivery address |
| PS27 | Delivery by arrangement | Clearly estimated subtotal and later quote; no false free delivery |
| PS28 | Merchant proposes revised delivery charge | Consumer sees and explicitly accepts relevant new terms before payment/commitment |
| PS29 | Fixed delivery option outside coverage | Ineligible delivery rejected; valid alternatives shown if configured |
| PS30 | Merchant supports only pay on collection | No online charge option; payment marked due, not paid |
| PS31 | Integrated payments not approved | Hidden/unavailable as configured; no misleading payment link |
| PS32 | PSP returns browser success before verification | Pending verification, not confirmed paid |
| PS33 | PSP callback repeated or out of order | One authoritative payment effect, no duplicate receipt/sale |
| PS34 | Payment attempt timeout | Recover status before retry; no duplicate charge |
| PS35 | Payment succeeds after cancelled order | Approved refund/exception case, no automatic replacement order |
| PS36 | Double tap Place order | One canonical order; repeated submission resolves original result |
| PS37 | Network response lost after order commit | Recover acknowledged order through scoped attempt, no second order |
| PS38 | Checkout fails before commit | No false order reference or success page |
| PS39 | Shop order awaiting merchant confirmation | Accurate status; not ready, paid or reserved absent evidence |
| PS40 | Merchant confirms order in authorized Shop workspace | Tracking and canonical order updated consistently |
| PS41 | Shopper opens WhatsApp link | Communication action only; no automatic confirmation/payment |
| PS42 | Authorized WhatsApp action replayed | Deduplicated/rejected under state and authority rules |
| PS43 | Transaction message fails | Order persists; truthful communication state and manual/track alternative |
| PS44 | Merchant opens existing order on Counter POS | Origin Shop retained; no duplicate sale, stock or payment |
| PS45 | Receipt reissued/retrieved | Existing immutable record linked; no second financial event |
| PS46 | Product returned and payment refunded | Separate authorized inventory/refund effects; no automatic restock without approved rule |
| PS47 | Stranger guesses order reference | No order or personal information disclosed |
| PS48 | Guest tracking grant expired | Safe recovery or reauthentication; no bypass with reference alone |
| PS49 | Authenticated customer accesses another customer's order | Denied; no existence or data leak |
| PS50 | Unpublished merchant has outstanding orders | New commerce restricted; legitimate tracking/support remains subject to security policy |
| PS51 | Service slot requested by two customers | Exclusive availability not double-booked; exact request/confirmation state shown |
| PS52 | Service deposit verified but booking not approved | Deposit and booking state remain distinct |
| PS53 | Customer shares a private quotation link | Only scoped recipient access; no public catalogue indexing or cross-document leakage |
| PS54 | Consumer visits verified-looking unverified merchant | No unapproved badge, fabricated trust or public private score |
| PS55 | Merchant changes public profile | Authorized versioned update; only allowed public fields rendered |
| PS56 | Merchant previews draft | Live unchanged; preview protected from indexing and real commerce |
| PS57 | Publish fails halfway | Prior live version remains intact; retry draft safely |
| PS58 | Merchant changes slug | Old eligible links resolve to same business; no legacy-slug hijacking |
| PS59 | Merchant hides optional section | No lost records, permissions or published obligations |
| PS60 | Search engine visits private cart/track/account route | No public data or indexing; server authorization enforced |
| PS61 | Share product social preview | Correct merchant/product metadata, no guest token or customer PII |
| PS62 | Direct merchant visitor sees Discover attribution | No default competitor ads or forced marketplace redirect |
| PS63 | Sponsored Discover placement | Clear sponsor label; no verification claim or duplicated sale attribution |
| PS64 | Optional Growth/Automation entitlement expires | Free Shop, order history and tracking remain available |
| PS65 | Customer opts out of marketing | Marketing stops according to policy; legitimate transactional status remains accessible |
| PS66 | Another merchant tries to use cart/order IDs | Server denies cross-tenant read/write; no leakage via errors |
| PS67 | Public content contains unsafe HTML/script | Sanitized/rejected; no script execution or credential exposure |
| PS68 | Cached public page after suspension | New actions denied and safe invalidation; no stale checkout authority |
| PS69 | Consumer reports misleading listing | Scoped case acknowledgment, no public disclosure of complaint identity |
| PS70 | Legacy storefront migration runs twice | Stable URLs and mappings; no duplicated product/order/booking/customer records |
| PS71 | Business owner is also a shopper | Personal and merchant contexts isolated; explicit context switch required |
| PS72 | Performance/analytics events collected | No customer contact, tokens or payment secrets; no fake activation or sale counted |

## 19. Decisions requiring approval and final product position

| Decision | Owner and evidence required |
|---|---|
| Existing merchant/public route, product/variant IDs and checkout semantics | Engineering audit of actual schemas/routes, existing Shop specification and supported modes |
| Inventory hold and offline conflict policy | Inventory, POS and Commerce; concurrency/reconciliation tests |
| Order-to-sale posting and payment transitions | Commerce, Sales, Money, Payments; canonical state mapping and approved PSP contract |
| Guest tracking grants, contact verification and privacy retention | Security, Product, compliance; threat model and protected recovery |
| Public identity verification/badge and moderation policy | Product, Trust/Control Center, compliance; approved evidence and appeal policy |
| Public terms, payment methods, taxes, returns, delivery and data obligations | Merchant policy owners, legal/compliance and relevant payment/fulfillment partners |
| Editor presets and allowed theme controls | Design/Product; merchant testing and accessible mobile examples |
| SEO and cache invalidation | Engineering; indexability and public projection audit |
| Optional design, AI, Growth, Automation and delivery offers | Commercial, Product and Finance; actual approved prices, entitlements and partner capability |
| Performance budgets and pilot scale gates | Engineering, Merchant Success and Product; actual low-bandwidth/device results |

The screenshot establishes the current visual state, not live system correctness. This document is an implementation proposal, not an audit of production code, provider approval, contractual/legal compliance or current inventory. The earlier merchant-facing Shop specification and actual domain contracts must be reconciled before implementation. Do not treat suggested route names, states or thresholds as deployed capabilities. Preserve legitimate merchant publication, history, existing rights and links while correcting unsafe behavior. The consumer experience must never be less trustworthy because a merchant uses the free entry model.

**Final definition:** Ascend Public Storefront is the merchant's branded, mobile-first public business presence, connected to its existing operations. It provides direct product discovery, supported ordering, services and transparent transaction follow-through with the same canonical business identity. Ascend Discover brings eligible businesses additional customer reach without turning their independent storefronts into competitor advertising pages. Free foundational commerce stays accessible; paid convenience improves a genuinely useful experience.

> Your business. Your brand. Your online store. Powered by Ascend.
