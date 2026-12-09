-- ---------------------------------------------------------------------------
-- 0180 Offers appear where the need shows, never on Billing
-- (Commercial Simplification PRD, sections 5.4 and 6; epic E3).
--
-- Billing manages what a business has bought and no longer suggests
-- anything. Each offer rule keeps its other surfaces; four rules that lived
-- only on Billing move to the product where their need is understood:
--   T07 checkout problem   -> devices
--   T09 best seller        -> products
--   T10 slow stock         -> inventory
--   T16 Business Pulse     -> reports
-- Rules asked for by the merchant (setup, migration, printing, payments,
-- assisted workflows, growth help) are left with no proactive surface: they
-- are reached when the owner asks, from Explore or Find a service.
--
-- Only offer_rule.surfaces changes. Status, cooldowns and dismissals stay,
-- so a rule Ascend paused stays paused. Safe to run twice. The app shows
-- the four moved rules in their new places before this runs too.
--
-- Reads: offer_rule (0155).
-- ---------------------------------------------------------------------------

update offer_rule
   set surfaces = array_remove(surfaces, 'billing'), updated_at = now()
 where 'billing' = any(surfaces);

update offer_rule r
   set surfaces = r.surfaces || array[m.surface], updated_at = now()
  from (values ('T07', 'devices'), ('T09', 'products'), ('T10', 'inventory'), ('T16', 'reports')) as m(id, surface)
 where r.id = m.id and not (m.surface = any(r.surfaces));
