# Round 7: the field partner network (plan, 5 December 2026, for Collins to approve)

Sources: GTM and Commercial Operations Strategy v2.0 (sections 3 to 13, 17, 21, 28), Balance, Pricing and Entitlements v2.0 (section 12, cases B19 and B20), Setup and Migration PRD v2.0 (sections 5 and 13), Revenue and Unit Economics Model v1.0 (CAC and commission treatment). Builds on round 6: setup requests and quotes (0159), operator access the owner approves (0160), acceptance (0161).

## 1. The holistic view

The GTM strategy wants a **controlled activation network, not an unmanaged sales force**: every partner action attributable, permissioned, paid centrally, time-bound, auditable and measurable. In Ascend terms that is five things, most of which round 6 already started:

1. **Who the partner is**, and a way for a merchant to check them on the spot (photo, Agent ID, QR, active or not).
2. **Which businesses they brought**, recorded once and permanently, with a 30-day activation window before Merchant Success takes over.
3. **Setup access through the round 6 operator grant**: the owner approves, it is time-bound, products and stock only, revoked on acceptance. Today only Ascend staff can be operators; partners become a second kind.
4. **Commission for outcomes, not sign-ups**: part when the merchant pays Ascend, part when the owner accepts the work; held, approved by two people, paid outside Ascend by Finance and recorded; reversed by a compensating entry when money goes back.
5. **Complaints that bite**: a merchant reports a partner (asked for personal payment, unauthorised access, misleading price); serious reports pause the partner's new work at once.

The money rule runs through all of it: **a partner never collects a merchant's money**. Merchants pay Ascend through the existing quote and payment flow (Balance, MoMo, card, transfer).

## 2. What exists

| The strategy asks for | Ascend today | Gap |
|---|---|---|
| Official order with partner, channel, payment state, setup entitlement | `ascend_quote`, `ascend_order`, setup requests (0154, 0159) | Order and request carry no partner |
| Time-bound setup access approved by the merchant | `setup_assignment`, `setup_operator` role, the owner's approval (0160) | Operators must be Ascend staff |
| Acceptance of delivery | `accept_setup` (0161) | Nothing qualifies on it yet |
| Attribution | `business.onboarding_source` jsonb, written once at creation, free-form | **New**: an attribution record with origin, partner and window |
| Account ownership after handoff | `account_manager` (0149) | Handoff at the end of the window |
| Partner identity, verification, QR | None (`/partner/[token]` is bank report sharing, unrelated) | **New** |
| Commission rules, entries, states, clawback, payout | None | **New** |
| Complaints | Risk cases for businesses (0111) | **New**: about a partner |

## 3. Where I push back

1. **No ID numbers stored.** "Verified identity" can be met by recording that Ascend checked a Ghana Card (who checked, when, which document type) without keeping the number or a scan. That keeps us clear of holding national ID data under the Data Protection Act 2012. The photo is kept (merchants need it to verify), in the private bucket, shown only through the verify page.
2. **No self-signup for partners in the pilot.** Section 21 says start with a controlled cohort. Ascend creates each partner in the Control Center after training. A public application form can come once the pilot proves out.
3. **Commission rates are yours to set, and I won't invent them.** The documents give one illustration (GHS 50 on a GHS 250 setup, 20%). I propose a table per offer below; until you approve a rate for an offer, it earns nothing.
4. **Payout stays outside Ascend.** Ascend records what is payable and Finance pays by MoMo, then records the reference. Moving money to partners from Ascend would be a payout service with its own licensing questions; it also has to wait for the Paystack terms.
5. **Contract classification and the launch allowance are out of the code.** The strategy says employment or contract status must be validated locally before rollout. The allowance is HR, not product.
6. **Visits are not tracked.** Field metrics list "visits", but recording every walk-in would mean partners logging activity by hand, which is unreliable and invites gaming. We measure what Ascend can see: businesses brought, paid, set up, first real sale, still operating at 30 days, complaints, refunds.

## 4. Steps

| Step | What | Migration |
|---|---|---|
| **F1 Partner identity and the verify page** | `field_partner`: the person (signs in with WhatsApp like anyone), Agent ID (`AG-` and 5 characters), photo, territory, training completed date, identity checked (by whom, when, document type, no number), status (active, paused, inactive) with a reason. Control Center **Field partners**: create from a phone number, record the identity check and training, pause or reactivate (admins only, audited). Public `/verify/AG-XXXXX` (the QR opens it): photo, first name, territory, active or not, "Never pay a partner personally. Pay Ascend only", and Report this partner. | 0164 |
| **F2 Bringing a business** | `business_attribution`: one row per business, written once: origin (field, digital, partner, self), partner, when, window end (30 days), handed off. Two ways in: the partner's link or QR (`/start?agent=AG-XXXXX`) carried through sign-up; or the owner enters an Agent ID in their first 14 days ("Who helped you set up?"), once. Never changed after, so one business is never counted twice. A **partner area** on the phone: my Agent ID and QR, the businesses I brought with where each is (created, first sale, paid setup, accepted), and what I have earned. | 0165 |
| **F3 Setup by a partner** | The round 6 assignment takes a partner as operator: a partner may ask to set up a business they brought, once its setup is paid; Ascend may also assign one. The owner approves exactly as today (same card, same lists of can and can never, the partner's photo and Agent ID shown). An inactive or paused partner loses access at once. Their changes are in the audit log under their name. | 0166 |
| **F4 Commission ledger** | `commission_rule` per offer (version, acquisition amount or percent, activation amount or percent, cap per order, active from), `commission_entry` (immutable: business, order, partner, component, amount, state, qualified at, reversal of). Acquisition qualifies when an attributed business pays an eligible order in its window; activation when the owner accepts the delivery. States: qualified, then payable after a 14-day hold, approved, paid; a refund or cancelled order adds a reversal entry (clawback), never an edit. Registration alone earns nothing (B19), and a refund after payment opens a clawback (B20). | 0167 |
| **F5 Payouts and complaints** | Payout run: one admin prepares (payable entries per partner), a second admin approves, Finance pays by MoMo outside Ascend and records the reference; the same person cannot prepare and approve. Complaints: from the verify page or the business's app (categories from section 13). A serious one (personal payment, unauthorised access, fraud) pauses the partner's new assignments and attributions at once and opens a review; the outcome is recorded. | 0168 |
| **F6 Handoff and field metrics** | At the end of a business's 30-day window it is handed to Merchant Success (its Account Manager if set). Control Center: per partner and cohort, businesses brought, paid, set up and accepted, first real sale within 30 days, still operating at 30 days, complaints, refunds, commission qualified, payable and paid. No test data counts: a business with no real sale is not activated. | none |

Each step runs the usual loop: PGlite test the migration, live test with ZZ data before it, you run it by hand, live test after, then commit locally.

## 5. Decisions for Collins

1. **Identity**: record that Ascend checked a Ghana Card (who, when, document type), keep the photo, store no ID number or scan (recommended)?
2. **Who becomes a partner**: Ascend creates each partner after training; no public signup in the pilot (recommended)?
3. **Commission rates** (proposed for the pilot; nothing pays until you approve a line):

   | Offer | On payment | On the owner's acceptance | Cap |
   |---|---|---|---|
   | Setup (one place, several places, another place, moving records) | 10% of the paid quote | 10% of the paid quote | GHS 300 per order |
   | Smart POS | GHS 100 | GHS 100 | |
   | Counter Register | GHS 150 | GHS 150 | |
   | Receipt printer | GHS 20 | GHS 20 | |
   | Smart Setup packs | 10% | none (switches on) | GHS 25 |
   | Passes, Discover, top-ups | none | none | |

   Approve, change, or leave the table empty until Finance sets it?
4. **Window**: the partner earns on a business's purchases in its first 30 days, and is credited as its originator forever; Merchant Success owns it after (recommended)?
5. **Payout**: a 14-day hold after qualifying, two admins (one prepares, one approves), Finance pays by MoMo outside Ascend and records the reference (recommended)?
6. **Complaints**: a serious report pauses the partner's new work at once, pending review (recommended)?
7. **Order**: F1 to F6 as listed (recommended)?

## 6. Approved (5 December 2026), and what was built

All seven decisions approved as recommended, including the commission table in decision 3.

### F1 Partner identity and the verify page (done, 5 December 2026; 0164 run on live)

- **0164**: `field_partner` (person, Agent ID `AG-` plus five characters without 0, O, 1 or I, the name merchants see, territory, photo path in the private `reports` bucket under `partners/<id>/`, identity document type with who and when, training date, status inactive, active or paused with a reason). Only a partner with a checked identity, training and a photo can be active, enforced by a check constraint as well as the functions. `field_partner_event` is the partner's own history, so partner records never write business-less audit rows that cannot be erased. `create_field_partner` (from a WhatsApp number; an existing person is reused), `update_field_partner`, `set_field_partner_status` (a reason for pausing or switching off): platform admins only. `field_partner_public` returns the seven fields the verify page may show.
- **Control Center** `/admin/partners` (admin menu: Partners): add a partner; per partner the photo (made 480 pixels and a JPEG in the browser), "I checked it matches them" with the document type, "They finished training today", activate, pause or switch off with a reason, and "See what merchants see".
- **Public** `/verify` (type an Agent ID) and `/verify/AG-XXXXX`: photo, the name they go by, territory, "Active with Ascend today" or "Not working for Ascend right now" or "No Ascend partner has this Agent ID", always "Never pay a partner personally", and a WhatsApp report link while F5's form is not built. No sign-in, nothing private, not indexed.
- **QR code**: `qrcode` 1.5.4 added with Collins's approval. `components/partners/PartnerQr.tsx` draws it on the server as SVG (no QR code shipped to phones); each partner in the Control Center has one opening their verify page, to print on their card. The partner area (F2) shows it too.
- Tested: PGlite 18/18 (0164 applied twice). Live before 0164, 6/6. After 0164 on live, 22/22: not staff gets nothing, a moderator cannot create, a number without its country code explained; created with an Agent ID; not active before the check; only a JPEG photo, into the partner's private folder; checked, trained, activated; the verify page with the photo through a signed link, name, territory, active, the payment rule and nothing private; lower-case IDs work; pausing needs a reason and the verify page then says not working, without the reason; an unknown ID says not an Ascend partner; the Control Center lists it all; six history rows (refused attempts are not recorded). The QR renders in the Control Center pointing at the verify page. ZZ data removed (`cleanPartners.mjs "ZZ <prefix>"` removes partners, their history, photos, sessions and people).

### F2 Bringing a business (done, 5 December 2026; 0165 run on live)

- **0165**: `business_attribution` (one row per business: origin `field`, the partner, recorded via the sign-up link or the owner, when, window end at the business's creation plus 30 days, handed off time for F6). A trigger keeps everything but the handoff time permanent. `attribute_business`: the owner (business.settings), in the first 14 days, once; only an active partner; never a partner who is a member of the business; a second credit is refused and the first stands. In the business's audit log.
- **The partner's link** `/start?agent=AG-XXXXX` (a rewrite to `/api/start`, public): keeps only the Agent ID in an HttpOnly cookie for 14 days and opens sign-up; creating the business credits that partner if active, and never blocks creation.
- **The owner** sees "Did an Ascend partner help you set up?" on Home in the first 14 days until someone is credited (owners only), and types the Agent ID (loosely typed IDs are tidied).
- **The partner area** `/field` (no business needed): their Agent ID and the QR a merchant scans, a pause or not-yet-active notice, the sign-up link with "Send my link on WhatsApp" (active partners only), and the businesses credited to them with steps (joined, first sale, setup paid, setup accepted) and whose they are (theirs until the window ends, then Ascend's team). No money or customer details. A partner without a business of their own is sent there from Home; one with a business sees a link on Home.
- Tested: PGlite 10/10 (0165 applied twice). Live before 0165, 7/7 (the link, creation unaffected, crediting waiting, the partner area). After 0165 on live, 16/16: the link sets the cookie and a wrong ID in it is ignored; creation works either way; signing up through the link credits the partner (signup_link, window 30 days from creation); Home asks nothing of a credited business and asks an uncredited one; an unknown ID is explained; a partner not active cannot be credited; the owner credits with a loosely typed ID; once only, the first credit stands; the card goes once credited; the partner area lists both businesses with their steps, the first sale shown as done, no money or customers; a partner without a business is sent to `/field`; a partner not yet active is told so, without the link. ZZ data removed.

### F3 Setup by a partner (done; 0166 run)

- **0166**: `setup_assignment` gains the partner and who asked (Ascend or the partner), and a `stopped` status. `propose_setup_operator` takes Ascend staff or an active partner (a person with a partner record is always treated as one, so pausing always bites). `partner_ask_setup`: the partner who brought the business (0165), inside its 30-day window, once its setup is paid and being prepared, when nobody is proposed or working; it never replaces Ascend's proposal. `partner_withdraw_setup` takes back an unanswered ask. `decide_setup_operator` re-checks the partner is still active. Pausing or switching off a partner (trigger on `field_partner`) stops their working assignments, removes the membership and withdraws unanswered ones, in each business's audit log.
- **The owner** decides exactly as in round 6, on the same card, now with the partner's photo, Agent ID, territory, a link to check them on the verify page, and "Never pay a partner personally". The card says whether the partner who helped them join asked, or Ascend proposed one of its partners; a stopped assignment says Ascend stopped it.
- **The partner area** shows, under a business with a paid setup: "Ask to do their setup" (days and a note for the owner), then waiting with "Take my ask back", then "Open <business> to set it up" until the end date. Working in a business, a partner sees only the operator pages plus "Your partner area".
- **Control Center** Setup desk offers active partners alongside staff and shows who asked and any stop.
- Tested: PGlite 20/20 (0166 applied twice). Live before 0166, 7/7 (the partner area offers the ask, the desk lists partners, the owner's page unchanged, asking and naming a partner wait for 0166). ZZ data removed. Live after 0166, 28/28: a non-partner and a partner who did not bring the business are refused; the ask, one open at a time, take-back; Ascend names a partner and a partner's ask never replaces it; the owner lets the partner in; she works in Products, money pages and Team send her back; pausing stops the assignment and removes her membership at once; owner, desk and partner area all say why; every step in the audit log. ZZ data removed.

### F4 Commission ledger (done; 0167 run)

- **0167**: `commission_rule` per offer, versioned (when paid and when delivered, each a percent or a fixed amount, an optional cap per order across both), seeded at version 1 with the approved table: setup offers 10% + 10% capped at GHS 300, Smart POS GHS 100 + 100, Counter Register GHS 150 + 150, receipt printer GHS 20 + 20, Smart Setup packs 10% capped at GHS 25. No rule, no commission (passes, Discover, top-ups). `commission_entry` is append-only: one acquisition and one activation per order; what was earned never changes; the payout steps (approved, paid, F5) only move forward; held 14 days, and payable once the hold passes. Only `erase_history` can remove entries (test data, a data protection request).
- **Qualifying**, by trigger on `ascend_order`, so every way of paying counts the same: acquisition when a purchase is paid by a business credited to a partner, after it was credited and inside its 30-day window; activation when that order is delivered (the owner accepts a setup, or Ascend records a device delivered), on what is left after any refund. Earned whatever the partner's status at the time; F5 decides what a paused partner is paid.
- **Refunds**: there was no way to record money going back on an Ascend order, so F4 adds one. `record_ascend_refund` (platform admins): a paid order, once, up to its amount, to the Balance (a reversal entry on the Balance) or sent back by MoMo, bank transfer or card with a reference, with a reason. Every commission entry on the order gets a negative entry in proportion (B20). It does not switch off what was bought. In the business's audit log.
- **Rates** change with `set_commission_rule` (platform admins, with a reason): a new version from now on; entries keep the version they were earned under; both parts empty stops an offer earning.
- **Partner area**: "What you have earned": on hold, ready to pay, paid, and each line in words ("<business> paid for <offer>", "<business> received <offer>", "Taken back: <business> was refunded"), never what the merchant paid.
- **Control Center**: Partners links to **Commission** (`/admin/partners/commission`): today's rates and earlier versions, "Change a rate" (admins), totals by partner, and the ledger. **Payments** gets "Record a refund" on paid orders (admins) and shows what went back and why.
- Tested: PGlite 37/37 (0167 applied twice): the approved table; paid before credited, outside the window, a pass, a top-up and a business nobody brought earn nothing; setup 30 + 30; the cap 200 + 100 on GHS 2,000; printer 20 + 20 on delivery; Smart Setup 100 capped at 25 with no activation; entries cannot be changed or deleted and steps only move forward; refunds need an admin, a reason, a reference unless to the Balance, at most the order; half refunded reverses 15 and 15 and credits the Balance; once only; refunded before delivery, activation on what is left; fully refunded, no activation; a new rate is a new version for new orders only; no rate stops earning; erase_history removes entries. Live before 0167, 9/9 (setup paid and accepted as before, the partner area, commission page, refund and rate change all wait for 0167). ZZ data removed. Live after 0167, 27/27: GHS 30 when paid and GHS 30 when the owner accepted, a business nobody brought earns nothing; the partner area shows GHS 60 on hold in words and never the GHS 300 paid; the Commission page shows rates, Abena and the ledger; a moderator cannot change a rate or record a refund, a rate change needs a reason (no live rate changed); a MoMo refund needs its reference; half back to the Balance credits GHS 150 and takes back 15 and 15; one refund per order; Payments shows what went back and why; the partner sees GHS 30 on hold and nothing negative ready to pay (a take-back comes off where its original sits, found and fixed in this run); an entry cannot be changed even with the service key. ZZ data removed.

### F5 Payouts and complaints (done; 0168 run)

- **0168 payouts**: `commission_payout` (reference `PO-`, partner, amount, entries, the MoMo number, prepared, approved, paid with the MoMo reference, or cancelled with a reason). One admin prepares from what is payable; a different admin approves (enforced by a check constraint as well as the function); whoever sent the MoMo records the reference (unique). One open payout per partner. A paused partner is not paid while paused. Cancelling, even after approval, sends the amounts back to payable (0167's guard now allows exactly that step; a paid entry never moves). What a payout takes: amounts past their hold, and take-backs whose original is paid or in the same payout; a take-back against something still on hold waits for it; nothing is prepared unless the total is above nothing.
- **0168 complaints**: `partner_complaint` with the seven kinds in section 13. Personal payment, unauthorised access and fraud are serious. From someone signed in to a business they belong to, a serious complaint pauses the partner at once (stopping setup access and new credits, 0165 and 0166); from someone not signed in it goes to the top of the list with "Pause <name> while you review it", because otherwise anyone could pause any partner. Three a day per phone (an anonymous cookie, kept as a hash), number or account. A partner cannot report themselves. Ascend records upheld or not upheld with what it found; reactivating stays a deliberate step on the partner.
- **Verify page**: "Report this partner to Ascend" opens the form (the seven kinds in plain words, what happened, a call-back number when not signed in), with WhatsApp as the fallback. The owner's partner card links straight to it.
- **Control Center**: Partners links to **Payouts** (waiting for a step, ready to pay, paid and cancelled, who is not paid while paused) and **Complaints** (serious and open first, the decision form, decided); each partner shows their complaint count.
- **Partner area**: "Payments to you": being checked, approved, or sent by MoMo with the reference.
- Tested: PGlite 40/40 (0168 applied twice). Live before 0168, 9/9 (the verify page offers the form; reporting, payouts and both pages wait for 0168; the partner area unchanged). ZZ data removed. Live after 0168, 32/32: only the amount past its hold is ready; a moderator cannot prepare; a number needs its country code; one admin prepares to the partner's own number and cannot approve it, the page says so, a second admin approves; the MoMo reference is required and recorded, the entry marked paid; the partner sees it sent with the reference; a serious report from someone not signed in is recorded without pausing, shown first with the call-back number and a one-tap pause; three a day per phone; a partner cannot report herself; the owner's serious report pauses her at once, the verify page and partner area say so, in the business's audit log; a paused partner is not paid and the payouts page says so; a moderator cannot decide, an outcome needs what was found, she stays paused after it; her record shows her complaints. ZZ data removed.

### F6 Handoff and field results (done, 5 December 2026; no migration)

- **Handoff**: when a business's 30 days end, `lib/partners/handoff.ts` sets its handoff time (the only part of the attribution record that may change) and writes `business.handed_off` to its audit log with the Agent ID and its Account Manager if set. The partner stays its originator. The relay runs it every tick (50 at a time, safe to run twice); admins can also run it from the Control Center.
- **Control Center** Partners links to **Field results** (`/admin/partners/field`), from Ascend's own records, never from what a partner logs: for all partners, each partner, and each month's group of businesses: brought, paid Ascend in their 30 days, setup accepted, first real sale in 30 days (activation means a real completed sale), still selling in week 4 (once the 30 days are over), refunds, complaints and upheld, commission earned and paid. **Handed to Merchant Success** shows how many are still with their partner and handed over, offers to hand over any waiting, and lists those handed over with no Account Manager, linking to the business to set one.
- Tested on live, 20/20: a business through the link with setup paid and accepted and a sale; a business credited 40 days ago with a sale in its fourth week; Kwame's numbers (brought 2, paid 1 of 2, accepted 1 of 2, first sale 2 of 2, still selling 1 of 1, GHS 60 earned, nothing paid); both months listed; no real business was waiting, so handing over touched only the test business; a moderator cannot hand over; one handed over, its time set, Kwame still its originator, in its audit log; again does nothing; the other stays with Kwame; listed without an Account Manager until one is set; Kwame's partner area shows it with Ascend's team. Checked at phone width with no sideways scroll. ZZ data removed.

**Round 7 complete** (F1 to F6, 0164 to 0168, all run on live).

### Choices made while building, kept by Collins (5 December 2026)

1. **F3**: a partner can ask to do a business's setup only inside its 30-day window; after that Ascend can still name them from the Setup desk.
2. **F4**: a paused partner keeps earning on businesses that pay or are delivered while paused; F5 holds their payouts until they are reactivated.
3. **F4**: an order paid before the business was credited to a partner earns nothing (no back-dating).
4. **F4**: one admin can change a commission rate alone, with a reason kept on the rate (payouts need two people).
5. **F4**: Ascend records refunds on its own orders (to the Balance, or sent back with a reference); this did not exist before and clawback needs it.
6. **F5**: a serious complaint from someone not signed in does not pause the partner by itself; it goes to the top of the Complaints list with a one-tap pause. One from an owner signed in to their business pauses at once.
7. **F5**: recording a complaint's outcome does not reactivate the partner; reactivating is a separate, deliberate step.
