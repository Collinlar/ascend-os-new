# Package Builder: plan for approval

Draft, 9 December 2026. **Superseded by ANALYSIS.md (same folder)**, which reconciles the three Business Solutions documents with the live platform; its section 7 and decisions D-A to D-I replace sections 3 to 5 here. Unblocks E7 (managed packages) in the Commercial Simplification PRD.

## 1. What this is, in one paragraph

A **package** is a business solution Ascend's team sells to one business by hand: several paid parts (for example Ascend Intelligence, Ascend Automation, 300 WhatsApp messages, Documents Plus) plus work done for the merchant (setup, training, a till device), for one agreed price and period. Staff build it in the Control Center from a template you have approved. The merchant gets a quote, pays with MoMo or their Balance, and Ascend switches on every part at once. The merchant then sees **My Package** first in Billing: what is included, what is used, what is still being set up, when it ends, and how to renew. Anything the package already covers is never offered to them again.

The PRD is firm on three limits, and this plan keeps them: staff can only build from approved templates (no free-form grants), a package switches on only when payment is confirmed (no marking it paid by hand), and staff never get open access to the merchant's business.

## 2. What already exists, and what this builds on

Checked in the code and the live database on 9 December 2026.

| Piece | State | Used for |
|---|---|---|
| Product sets, capabilities, entitlements (0005, 0179) | Live | Each package part is an entitlement, so coverage, Explore's "Included" and offer suppression already work |
| Usage packs (0156) | Live | Message and report units inside a package |
| Quote, order, settle (0154, 0155, 0172) | Live | Quote, pay with MoMo or Balance, switch on after payment |
| `quote_lines` on the price book (0176) | Live | A quote that shows what a bundle is made of. Customer Return already sells this way |
| Control Center (`platform_admin`) | Live, **one admin** | Who may build and approve |
| Package templates, a package per business, My Package | **None** | This plan |
| A grant screen in the Control Center | **None**. Support grants are SQL by hand | Not needed: packages are paid, never granted |

Live today: 31 businesses, no paid Ascend purchase in the last 30 days.

## 3. How it works

### 3.1 Template (Control Center, approved once)

A template is a versioned recipe: name, what it includes, the period, the list price and the lowest price a seller may go to.

- **Parts that switch on**: a product set with optional capacity, such as `intelligence` for 30 days, `automation` with `{"workflows": 3}`, `documents_plus`, or a usage pack such as `whatsapp_sends: 300`.
- **Work Ascend does**: setup, data import, training, a till device. These are lines with a price and a delivery status, not entitlements.
- **Scope**: one place, a set number of places, or the whole business (CS22).
- **Period**: 30, 90, 180 or 365 days.

A template is drafted, then **approved**, and only an approved version can be sold. Changing it makes a new version. Packages already sold keep the version they were sold on, so a later edit never changes what a merchant paid for.

### 3.2 Building one for a business

From the business's Control Center page, **Build a package**:

1. Choose an approved template.
2. Ascend shows what the business already holds. Any part they already own past the package start is flagged: "Already covered until 31 January. Leave it out?" (overlap rule, PRD 309).
3. Adjust within the template's limits: places, units, which work lines apply, the price (not below the floor).
4. **Send the quote.** It is an ordinary Ascend quote with the package's lines and is held for 7 days.

### 3.3 Merchant pays, Ascend switches it on

The merchant opens the quote from WhatsApp, Billing or the Control Center link, and pays with MoMo or their Balance on the existing payment path. Settling the order runs `provision_package`, which in one transaction:

- creates every entitlement and usage pack, each tagged with the package and the payment (`source 'purchase'`);
- marks work lines "to do";
- writes the audit trail.

It is idempotent: a payment webhook arriving twice creates nothing twice. If the payment fails or reverses, nothing switches on, or everything comes off together.

### 3.4 What the merchant sees

- **Billing, My Services**: first row "Your business solution · {package name}" with **View package**. The parts inside it are not listed again below (PRD 178, 334).
- **My Package** (`/billing/package/[id]`): what is included and how much is used ("120 of 300 messages sent"), which places it covers, the work being done ("Training: booked for 14 January"), the start and end dates, and **Renew my package** from 30 days before the end.
- **Explore and offers**: a part inside the package says "Included in your package" and **Use now**. No offer is shown for anything the package covers (CS21). Only parts the package does not cover can be offered (CS22).

### 3.5 Renewal and ending

From 30 days before the end, Ascend sends a renewal quote on the latest approved version of the same template, at the price agreed last time unless staff change it. There is no automatic charge. At the end, parts go into grace like any other pass, then switch off. Records stay.

## 4. Build order

Each phase ships on its own and is safe to deploy before its migration runs, as in the earlier phases.

| Phase | What ships | Migration | Proof |
|---|---|---|---|
| P1 | Templates, package per business, `provision_package` called from settle, overlap check | 0186 | PGlite: provision once, twice, reversal, overlap, floor price refused, unapproved template refused |
| P2 | Control Center: Templates page (draft, approve, retire), **Build a package** on the business page, the quote | none | Browser on a ZZ business, removed by id |
| P3 | Merchant: My Package, My Services first row, "Included in your package" on Explore and offers | none | Browser at 375px, CS21 and CS22 |
| P4 | Renewal quote at 30 days, work line status updates, package figures on the Offers and Revenue pages | 0187 | PGlite plus browser |

P1 and P2 together are the smallest useful slice: you can build and sell a package. Until P3, the merchant sees the parts listed one by one, which is correct but not grouped.

## 5. Decisions needed from Collins

| # | Decision | My recommendation | Why it matters |
|---|---|---|---|
| PB1 | Who approves templates and prices below the list price? There is one Control Center admin today | You approve templates. Anyone selling may go down to the floor; below it needs you. Add a `sales` role to `platform_admin` for future staff, able to build and send but not approve | The PRD wants the person who sells and the person who approves to be different. With one person that is not possible yet, so the floor does the job |
| PB2 | Payment: all upfront, or monthly instalments? | All upfront for v1, MoMo or Balance | Instalments need retries, partial switch-off and collections. Not worth it before the first package sells |
| PB3 | A part the business already owns | Leave it out of the package and price without it. No credit for unused time | A credit needs Finance's accounting rule. Leaving it out is simple and honest |
| PB4 | Work Ascend does (setup, training, device): tracked how? | A line with a status (to do, booked, done) and a short note, updated in the Control Center | Enough to show the merchant progress without building a project tool |
| PB5 | The first one or two templates: name, parts, period, list price, floor | I need these from you. Example to react to: "Counter Complete", 90 days, Intelligence, Automation, Documents Plus, 300 WhatsApp messages, till setup at one place | Nothing can be sold until one template is approved. Prices must come from you, not from me |
| PB6 | Hardware (a till device) inside a package | Leave hardware out of v1. Sell it separately as today | Hardware has stock, delivery and returns, which a bundle should not hide |

## 6. Risks

- **Two sources of truth for "covered".** Package parts must be ordinary entitlements read by `capability_source`, never a separate check, or a merchant could be offered what they own. P1 tests this.
- **Selling below cost.** The floor is set on the template and checked in the database, not only in the form.
- **Money before access.** Provisioning only runs from settlement of a confirmed payment. No Control Center button switches a package on.
- **Few buyers yet.** With 31 businesses, P1 and P2 are worth building only if you plan to sell packages by hand in the next few weeks. If not, this waits until the live purchase check shows the self-service path works.
