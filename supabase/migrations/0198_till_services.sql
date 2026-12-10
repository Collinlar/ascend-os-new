-- ---------------------------------------------------------------------------
-- 0198  Services at the till: one switch per business
--
-- The till loaded every active item with a price, services included, so a
-- shop's "Import Consultation" sat between the rice and the oil. A salon
-- or a repair shop does want its services at the counter; a shop usually
-- does not. business.till_shows_services holds the owner's choice:
--   null   follow the kind of business (business.archetype): services show
--          for appointment_service, field_service and professional_firm,
--          and for a business that has not said; not for walk_in_retail,
--          online_seller or multi_channel (lib/pos/till-services.ts)
--   true   services show at the till
--   false  services stay off the till
-- Only the till reads it. The Shop, invoices, quotes and bookings still see
-- every service. Nothing is deleted: switching back on shows them again on
-- each till's next sync.
--
-- Checked against 0001 (business, archetype) and 0002 (catalogue_item.kind).
-- ---------------------------------------------------------------------------

alter table business add column if not exists till_shows_services boolean;

comment on column business.till_shows_services is
  'Services at the till: null follows business.archetype, true shows them, false keeps them off. Till only.';
