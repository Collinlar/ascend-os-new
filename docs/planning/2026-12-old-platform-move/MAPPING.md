# Moving businesses from the older AscendSME platform

22 December 2026. Collins approved round 1 the same day. Built, not yet run: see `RUN_STEPS.md`.
Nothing has been moved. Based on the old platform's code
(`ascendsme-b`, last change 31 October 2026) and on `old-database-check.sql`, which
Collins ran on the old live database on 22 December. The live database differs from the
code's migrations in places, so the import follows the live columns.

## What is really there

| | Count |
|---|---|
| Businesses, one owner each | 101 |
| Businesses in use (a product, invoice, receipt, booking or order) | 19 |
| Owners with a phone number of 9 digits or more | 98, including every owner of a business in use |
| Phone numbers shared by more than one user | 5 |
| Plans marked active and not yet ended | 5 (3 elite, 1 plus, 1 lite) |
| Plans marked active but past their end date | 21 |
| Products, shop listings, services | 139, 68, 13 |
| Customers, CRM profiles | 133, 573 |
| Invoices, receipts, proformas | 153, 133, 51 |
| Shop orders, bookings, expenses | 52, 10, 9 |
| Staff | 5 |
| Shops | 17 |
| Files | 190, of which 45 are verification documents |

Rules already set in the PRDs: SHOP-MIG-001 to 014 and OFF-MIG-001 to 017.

## Sign-in

The old platform signs in with email and password; the new one sends a code to a phone.
Every owner of a business in use has a number, so nobody in use is locked out for want of
one. Two checks remain: the old app never confirmed numbers, so each owner confirms theirs
before the move; and the 5 shared numbers must be settled, because one number is one
person here.

## What goes where

| Old | New | Note |
|---|---|---|
| `users` (sme) | `person` | Matched on phone in +233 form. Passwords are not moved. |
| `users` (account_manager), `admin_permissions` | Not moved | Ascend's own staff are set up by hand. |
| `businesses` | `business`, `location`, `role`, `business_membership` | Through `create_business`. Address and city go to the location. |
| `businesses.verification_status`, TIN | Not carried as verified | The new check (0229) asks for Ghana Card and TIN afresh. |
| `staff_members` (5) | Not moved | Old roles are job titles. Owners invite them again. |
| `user_products` + `shop_products` | `catalogue_item` + `channel_listing` | Two old rows become one product. |
| `user_products.current_stock` | One opening `stock_movement` | Old stock history is not rebuilt. |
| `booking_services` | `catalogue_item`, kind service | |
| `customers` + `crm_profiles` | `customer` | The old app kept two lists. Merged by phone, through `find_or_create_customer`. Marketing consent is not assumed. |
| `shops.slug` | `business.shop_slug` | Old links are `/shop/<slug>`, new ones `/s/<slug>`. Needs a permanent redirect. |
| `invoice_settings` | `document_branding` | |
| `invoices`, `receipts`, `proforma_invoices` | `document` | Round 2. Original numbers and dates kept. Old `/pay/` links need a decision. |
| `shop_orders`, `bookings`, `expenses` | Same-named areas | Round 2, marked as imported, never counted as new trade or evidence. |
| `ledger_entries` | Not moved | The new books are built from events. Used only to reconcile totals. |
| `sustainability_score`, its history | Not moved | Worked out differently. The new score must come from evidence. |
| `subscriptions`, `business_entitlements` | `entitlement` | Needs Collins's decision below. |
| `service_providers`, projects, escrow | Not moved | No matching marketplace here. The 3 escrow records (GHS 1,500 each) are pending and were never funded, so no money is held. |
| Carts, visitors, recommendations, logs, sessions | Not moved | |
| Files: `shop-images` (78), `business-logos` (37), `business-assets` (23) | `catalogue` | Copied one by one, then the saved links are rewritten. |
| `transaction-receipts` (6) | `money-receipts` | Round 2. |
| `verification-documents` (45) | Not moved | Identity papers. Owners verify afresh. |
| `recurring_invoice_schedules` (3), WhatsApp channel (1), forms (8) | Not moved | Few enough to set up by hand if the business still needs them. |

## Rounds

1. People, businesses, products, opening stock, services, customers, photos, shop links, paid access.
2. Invoices, receipts, orders, bookings and expenses, as labelled history.

Every round: dry run, a record of old ID to new ID, totals compared, undo per batch, one real business first.

## Who moves (proposed, from `old-business-list.sql`, 22 December)

| Group | Businesses | How |
|---|---|---|
| First, alone | Sheabutter Boss | 9 products, a published shop, active 31 October, no invoices or orders, phone not shared. The smallest complete test of round 1. |
| Then, round 1 | BVM Digital, Tourify, yagi pepper inc, Maa U's Kitchen, PnU Animal Farms, Ankara Global Logistics, ELMODONK LUX WASH, Seasons Benefits Company Ltd, Flex Digital, Add brand, Things Enterprise, BioSPACE GH LTD | New business each, unless the dry run finds the owner's phone already here. |
| Phone to settle first | Bold Vision MultiTech, Efe Organics, kenxeno, PreTee Garments, FASYL Technology Ghana | Each owner's number is also on another old user. Agree who owns the number before moving. |
| Joined, last | CLAS mart | Already the one real merchant here. Never create a second one. See below. |

**CLAS mart.** Its record here is live and is not overwritten: products, prices, stock, shop,
settings and package stay as they are. The dry run lists old products and customers that are
missing here, and only the ones Collins approves are added, with no opening stock. Old
invoices, receipts and orders (45, 45 and 28) are checked against the records here before
any of them come in as history, so nothing is counted twice.

**Placeholders.** 30 of the businesses already here are placeholders Collins entered. The dry
run reports any that match a moving business by phone or name, or that hold its shop link.
Nothing is merged or removed without his yes.

## Plans still running

| Business | Old plan | Ends | Recorded as paid |
|---|---|---|---|
| Bold Vision MultiTech | elite | 20 Jan 2027 | GHS 4,400 over 3 payments |
| CLAS mart | elite | 12 Apr 2027 | GHS 900 over 4 payments |
| BVM Digital | elite | 1 May 2027 | Nothing |
| Maa U's Kitchen | lite | 17 May 2027 | GHS 150, 1 payment |
| Sheabutter Boss | plus | 26 Jul 2027 | Nothing |

None is linked to a Paystack subscription, so none should renew by itself.

## Words to translate

- Product type: GOODS (119) to product, SERVICE (20) to service.
- Receipt method: cash (63), momo (41), bank (29).
- Invoice status: paid (94), pending (57), void (1), proforma (1).
- Order status: delivered (28), pending (19), confirmed (2), cancelled (2), dispatched (1).
- Booking status: fulfilled (4), confirmed (3), pending (2), cancelled (1).
- Staff roles are job titles, not permissions. The 5 staff are invited again by their owner.

Round 2 question: the 57 pending invoices and 19 pending orders are months old. They come in
as history, not as money owed or work to do, unless the owner says otherwise.

## For Collins to decide

1. Move only the 19 in use. Proposed: yes.
2. Honour the five running plans to their end dates, including the two with no payment. Proposed: yes for the three paid; the other two are his call.
3. Invoices, receipts, orders, bookings and expenses in a second round. Proposed: yes.
