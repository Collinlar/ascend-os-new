-- 0175: Services and billing, part one (round 8, R7a), from the December
-- design (Ascend Plans Web: Add to your business, Outcome packages).
--
-- 1. service_interest: "Tell me when" on a service that is coming soon.
--    One row per business and service; asking again changes nothing.
--    register_service_interest(p) records it for whoever manages the
--    business's settings, the same people who see offers.
-- 2. Protect My Business (GHS 60, 30 days), as drawn: a weekly review of
--    refunds, reversed and cancelled sales, stock written off or corrected,
--    and cash differences at the close of a shift. Product set, capability
--    and price book entry as Stock Watch and Business Pulse (0158). Its
--    summary is built by the relay into the report inbox, from the records
--    themselves; Needs attention on Home and approvals stay free.
--    report_snapshot takes the new kind.
--
-- Tables read (checked against 0001 to 0174): product_set, capability,
-- product_set_capability, price_book_entry (columns as in 0158),
-- report_snapshot (0158), require_permission (0081), audit_log.
-- ---------------------------------------------------------------------------

-- 1. Tell me when ----------------------------------------------------------------------

create table if not exists service_interest (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  service_key text not null,
  membership_id uuid references business_membership(id),
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  constraint service_interest_key_check check (service_key ~ '^[a-z][a-z0-9_]{1,40}$')
);
create unique index if not exists service_interest_once on service_interest (business_id, service_key);
create index if not exists service_interest_by_service on service_interest (service_key, created_at);
alter table service_interest enable row level security;

create or replace function register_service_interest(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_key text := lower(btrim(coalesce(p->>'service_key', '')));
  v_id uuid;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  if v_key !~ '^[a-z][a-z0-9_]{1,40}$' then raise exception 'service_invalid'; end if;
  insert into service_interest (business_id, service_key, membership_id)
  values (v_business, v_key, v_actor)
  on conflict (business_id, service_key) do nothing
  returning id into v_id;
  if v_id is not null then
    insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
    values (v_business, v_actor, 'service.interest', 'service_interest', v_id, jsonb_build_object('service', v_key));
  end if;
  return jsonb_build_object('service', v_key, 'new', v_id is not null);
end;
$fn$;

revoke all on function register_service_interest(jsonb) from public, anon, authenticated;
grant execute on function register_service_interest(jsonb) to service_role;

-- 2. Protect My Business -------------------------------------------------------------------

insert into product_set (key, name, description) values
  ('protect', 'Protect My Business', 'A weekly review of refunds, reversed sales, stock written off and cash differences.')
on conflict (key) do update set name = excluded.name, description = excluded.description;

insert into capability (key, name, owning_domain, class, description) values
  ('intelligence.protect', 'Protect My Business reviews', 'intelligence', 'optional', 'A weekly review of cash and stock exceptions in the report inbox')
on conflict (key) do update set name = excluded.name, owning_domain = excluded.owning_domain,
  class = excluded.class, description = excluded.description;

insert into product_set_capability (product_set_key, capability_key, embedded) values
  ('protect', 'intelligence.protect', false)
on conflict (product_set_key, capability_key) do update set embedded = excluded.embedded;

insert into price_book_entry (country_code, sku, name, kind, amount, currency_code, duration_days, capacity,
                              section, blurb, offer_mode, product_set_key, sort, active,
                              terms, free_alternative, free_alternative_href, delivery)
values
  ('GH', 'protect_30d', 'Protect My Business, 30 days', 'duration_pass', 60, 'GHS', 30, null,
   'grow', 'A weekly review of unusual refunds, reversed sales, stock changes and cash differences', 'buy', 'protect', 74, true,
   array['Does not renew. Ends 30 days after it starts.',
         'Needs attention on Home and approvals for refunds stay free without it.',
         'Only what was recorded on Ascend is reviewed, and the review says what it could not see.'],
   'Keep using Needs attention on Home for free', '/dashboard', 'switches_on')
on conflict (country_code, sku) do update
  set name = excluded.name, kind = excluded.kind, amount = excluded.amount, duration_days = excluded.duration_days,
      section = excluded.section, blurb = excluded.blurb, offer_mode = excluded.offer_mode,
      product_set_key = excluded.product_set_key, sort = excluded.sort, active = excluded.active,
      terms = excluded.terms, free_alternative = excluded.free_alternative,
      free_alternative_href = excluded.free_alternative_href, delivery = excluded.delivery;

alter table report_snapshot drop constraint if exists report_snapshot_kind_check;
alter table report_snapshot add constraint report_snapshot_kind_check
  check (kind in ('stock_watch', 'business_pulse', 'protect'));
