# Round 2: old invoices, receipts, orders, bookings and expenses

22 December 2026. Approved and built the same day (0233). All 329 records moved the same day.

Who may answer an unpaid invoice: anyone who can make documents (owner, manager, accountant).
An answer can be changed until the new invoice is sent.

## What is there

For the 15 businesses: 124 invoices, 103 receipts, 47 proformas, 45 Shop orders, 5 bookings
and 5 expenses. 329 records. Sheabutter Boss has none.

What a check of every record found:

- Every document's lines add up to its total.
- The same money is often recorded more than once. 39 of 45 orders also have an invoice, and
  78 receipts belong to an invoice. Six invoices have the same receipt twice (GHS 2,799.66).
- 12 receipt numbers are used twice. On 7 of them the two receipts are for different money.
- The old ledger does not agree with the old receipts: GHS 190,727 against GHS 237,823.
- 50 invoices are still marked unpaid, GHS 370,937 in all. 5 are for GHS 0. Many are months
  past due, and some look like the same bill entered again.
- CLAS mart has 2 paid invoices in the old app from after it started here. Neither is here.

## Why the records should not be entered again as new ones

Here, saving an invoice or a payment does more than store it. It also records income, updates
Money, Home and reports, issues a receipt with a new number, and can become evidence for the
Sustainability Score. Putting old records through that would:

- add income to months the business has already looked at, or push it into a later month where
  the old one is closed
- count money twice wherever the old app held it twice
- turn unproven history into score evidence, which SHOP-MIG-013 rules out
- be close to permanent, because income and evidence records cannot be edited or deleted

This replaces the first idea in MAPPING.md, which was to use the ordinary document tables.

## The plan

**1. A separate, read-only history.** Every old record is kept with its original number, date,
customer, lines, total and status, marked "From the older Ascend". It cannot be edited. It is
linked to the customer where round 1 brought that customer over. An order, its invoice and its
receipt show as one piece of business. A repeated receipt is marked as a repeat.

**2. Where owners see it.** In Documents, under "Older records", with search and print. On a
customer's page, below what they have done here. Only people who may see documents see it.

**3. It stays out of the figures.** Not in Home, Money, reports, tax or the Sustainability
Score. The history page shows its own yearly totals, with repeats left out and labelled as
the older app's figures.

**4. Unpaid invoices: the owner decides.** Each has two choices: "Still owed" makes a draft
invoice here that names the old number, for the owner to check and send. "Not owed" closes it.
Nothing is sent and nobody is chased until the owner acts. Once sent, it is an ordinary invoice
and paying it counts like any other.

**5. Open orders and bookings** come over as history only. They are 6 months old or more.

**Not moved:** the old ledger (it repeats the invoices and receipts, and does not agree with
them), saved carts, visitor logs, WhatsApp messages and old staff pay.

## How it would run

Like round 1: one migration, a dry run for each business, one approval, then an undo. Undo
works until an owner has marked an unpaid invoice. If a customer asks for their details to be
deleted, their name and number go from the history too.

## Before the old project is switched off

- Three payment photos are copied over.
- Four unpaid invoices have an old online payment link. Those stop working with the old app.
- The team at each business has stopped entering records in the old app. The import can be run
  again to pick up anything newer.

## For Collins to decide

1. Keep old records as a read-only history, outside income and the score? Recommended: yes.
2. Let each owner decide on their own unpaid invoices? Recommended: yes.
