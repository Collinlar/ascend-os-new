# Rollout check: Commercial Simplification

For commits `ef186ad` (Billing in two tabs), `8776121` (compact offers), `f4e8586` (Reports workspace and Ascend Intelligence), `9766b16` (Home and Inventory hooks), `140799e` (Automation workspace), `9b9e650` (drafts move into Automation), `3d207af` (Grow my business) and the measurement commit that adds this file.

The PRD (section 13) asks for three things before the simplified experience counts as released: the migrations in the right order, a working funnel in the Control Center, and guardrails agreed with Product and Finance before any experiment runs. This file covers all three. Tick each box as you go. If a screen does not match "You should see", note the step number and what you saw.

---

## 0. Migrations, in this order

Each one is safe to run after the deploy: the app works before it runs.

- [ ] **0180** `0180_offers_off_billing.sql`. Billing stops being an offer surface; four offers move to Devices, Products, Inventory and Reports.
- [ ] **0181** `0181_intelligence_on_sale.sql`. Ascend Intelligence goes on sale (GHS 60, 30 days, unless a price was set by hand); Sales & Stock and Complete stop selling, while passes already held keep running to their end date. The Customers tab in Reports switches on.
- [ ] **0182** `0182_recurring_drafts_to_automation.sql`. Recurring invoice drafts become part of Ascend Automation. Documents Plus keeps them for now. The Automation pass is listed as "coming" and is not sold.
- [ ] **0183** `0183_commercial_measurement.sql`. The experiment table (off), the arm on every offer event and quote, and where each quote started.

After each one, open the page it changes once: Find a service after 0180 and 0181, Automation after 0182, the Control Center's Offers page after 0183.

---

## 1. Merchant check, on a phone (375px) first

Use a throwaway business named **ZZ Rollout Check**. Remove it by id afterwards.

1. [ ] Sidebar: **Billing** opens **My Services**, with **Balance & Payments** beside it. No other tabs.
   You should see: "No additional services yet. Your everyday business tools are free." and **Explore services**.
2. [ ] **Explore services**: three rows, Growth, Intelligence, Automation.
   You should see: Intelligence priced "GHS 60 for 30 days" once 0181 has run; no grid, no "suggested for you".
3. [ ] **Grow my business** with nothing set up.
   You should see: "Who do you want to reach?" with free steps only (**Add your Shop**, **Open Customers**). No price.
4. [ ] **Reports**: tabs Overview, Sales, Customers, Finance (Inventory and Operations only when they apply).
   You should see: what happened first, then one Business Insights panel with one price and **Explore Intelligence**.
5. [ ] **Automation** (More, or from Explore).
   You should see: invoice reminders running and free, booking reminders not set up, recurring drafts saying they are part of Ascend Automation.
6. [ ] An offer card on Products, Inventory, Devices or Reports, if one qualifies.
   You should see: one card at most on the page, one action, **Why this?** folded, **Not for me** beside it.
7. [ ] No sideways scroll on any of these pages at 375px.

---

## 2. Control Center check

On **Offers and delivery**:

1. [ ] The offer table has **Shown** and **Withheld** columns.
   You should see: Shown counts different businesses, so a merchant who opens Products every day for a week counts once.
2. [ ] **Offers experiment (offers_v1)** says **Off**.
3. [ ] **Where purchases start** lists quotes made after 0183 as explore, reports, growth, find, my services, customer return, offer or direct. Older quotes show as "before tracking".
4. [ ] Open a quote from Explore's Intelligence row on the ZZ business, then reload this page.
   You should see: one more quote under **explore**, not paid.

---

## 3. Before switching the experiment on

Do not run `offers_v1` until every box here is ticked and the numbers are written in.

**Parked, 10 December 2026.** Collins decided to leave `offers_v1` off until there are real merchants to measure. On that date the live database held 31 businesses, and only one of them (CLASmart) was a real merchant; the other 30 were placeholders entered by hand. None had signed up in the previous three months, and offer cards had been shown to one business in the previous 30 days. A 10% holdout would have been about three businesses, so no result could mean anything.

Off means every business sees offers. Nothing is held back from anyone while it waits.

- [ ] Starting condition met: at least ____ real businesses (not placeholders or ZZ test businesses) signed up in the previous 30 days. Collins sets the number.

- [ ] Product and Finance agree the guardrails, written here:
  - Activation (first sale or first invoice within 14 days of sign-up) may not fall by more than ____ points in either arm.
  - Successful checkout (quotes paid of quotes with a payment started) may not fall below ____%.
  - Support contacts about purchases per 100 active businesses may not rise above ____.
  - Any entitlement given or taken wrongly: stop at once.
- [ ] Holdout size agreed: ____% (the table is seeded at 10). Run long enough for one full 30-day pass and its renewal window, so at least ____ days.
- [ ] Prices stay as they are during the run, so the result measures the experience and not the price.
- [ ] Someone named to read the Control Center weekly: ____.

To start it, in the Supabase SQL editor:

```sql
update commercial_experiment set status = 'running', started_at = now(), updated_at = now() where key = 'offers_v1';
```

Holdout businesses are chosen from their Business ID alone and keep their arm for the whole run. They lose only the offer cards Ascend puts in front of them; Explore, Grow my business, Find a service and buying all work the same.

---

## 4. Stopping or rolling back

- **Stop the experiment** (every business sees offers again at once):

  ```sql
  update commercial_experiment set status = 'stopped', stopped_at = now(), updated_at = now() where key = 'offers_v1';
  ```

- **Pause one offer**: on Offers and delivery, **Pause** beside the rule. New showings stop at once; what was bought is kept.
- **Stop selling Intelligence** without touching anyone who holds it:

  ```sql
  update price_book_entry set offer_mode = 'coming' where sku = 'intelligence_30d';
  ```

- Nothing here removes a right someone paid for. Passes, packs and running workflows keep their terms whatever is switched off.

---

## 5. Still waiting on a decision

- `offers_v1`: parked until the starting condition in section 3 is met, then the guardrail numbers.

Settled since this list was written:

- 0184 and 0185 ran on 9 December 2026. Documents Plus no longer includes recurring drafts for new buyers; holders at that point keep them until their Documents Plus ends.
- Managed packages (E7): the Package Builder is built and live (migrations 0186 to 0197). CLASmart bought the first package, Counter Starter, on 10 December 2026.
- Recorded expenses on the Finance tab (D4) are live. The per-business pilot flag (D5) was closed by Collins on 9 December 2026 and will not be built.
