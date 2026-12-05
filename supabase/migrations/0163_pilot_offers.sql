-- ---------------------------------------------------------------------------
-- 0163  Pilot offers from a business's own records (round 6, S6)
--
-- Trigger and Offer Catalogue T09, T10, T12 and T24. The rules themselves
-- are in the app (lib/offers/engine.ts, lib/offers/signals.ts); this turns
-- them on and says where each may show. Round 5's caps still hold: at most
-- two different offers a day per business, 14 days hidden after a
-- dismissal, owners only, never on a till, receipt or customer page.
--
-- T09 Promote a best seller: Products and Services and billing. The product
--     with the most units sold in 30 days, on 3 or more days, in a business
--     with 10 or more sales on 5 or more days; stock to sell; a Discover
--     listing nothing is promoting. Opens a campaign for it.
-- T10 Slow stock: Inventory and Services and billing. Stock on hand,
--     listed over 60 days, unsold in 60 days, in a business with 60 days
--     and 20 sales of history; never expiring stock. A campaign, no custody
--     or commission (decision 6).
-- T12 Runs low repeatedly: Inventory and Services and billing. Down to its
--     low mark twice or more in 30 days; hidden while Stock Watch runs,
--     whose summary now lists these (decision 7).
-- T24 Catalogue refresh: owner-initiated only (Products, Import a
--     spreadsheet, S5). It has no card of its own.
--
-- A paused rule stays paused on a rerun.
-- Reads: offer_rule (0155).
-- ---------------------------------------------------------------------------

update offer_rule set surfaces = '{products,billing}', updated_at = now() where id = 'T09';
update offer_rule set surfaces = '{inventory,billing}', updated_at = now() where id = 'T10';
update offer_rule set surfaces = '{inventory,billing}', updated_at = now() where id = 'T12';

update offer_rule set status = 'live', note = 'Best seller with recorded sales, stock and a Discover listing (S6)', updated_at = now()
 where id = 'T09' and status = 'waiting';
update offer_rule set status = 'live', note = 'Unsold 60 days with enough history; a campaign, no custody (S6)', updated_at = now()
 where id = 'T10' and status = 'waiting';
update offer_rule set status = 'live', note = 'Ran low twice in 30 days; offers Stock Watch (S6)', updated_at = now()
 where id = 'T12' and status = 'waiting';
update offer_rule set status = 'live', note = 'Owner-initiated: Products, Import a spreadsheet (S5)', updated_at = now()
 where id = 'T24' and status = 'waiting';
