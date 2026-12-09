-- ---------------------------------------------------------------------------
-- 0183  Commercial measurement (Commercial Simplification, E8)
--
-- PRD section 13: measure qualified offer views to purchase, quote
-- abandonment and dismissals, assign any experiment by Business ID, and keep
-- a holdout. Most of the funnel is already recorded (0155): an offer shown
-- once per business a day, dismissed, chosen; a quote remembers the offer
-- that led to it, and its order says whether it was paid. This adds:
--
-- 1. commercial_experiment: one row per experiment. 'offers_v1' compares
--    businesses that see contextual offers with a holdout that does not.
--    Seeded 'off' with a 10% holdout: nothing changes until Ascend switches
--    it on (update commercial_experiment set status = 'running', started_at
--    = now() where key = 'offers_v1'), after Product and Finance agree the
--    guardrails (docs/checks/commercial-rollout.md).
-- 2. commercial_arm(business): 'offers' or 'holdout', from the Business ID
--    alone (never a person or a device), stable for the life of the
--    experiment. While it is not running every business is 'offers'.
-- 3. offer_event and ascend_quote record the arm at the time. A holdout
--    business's eligible offer is recorded as 'withheld' (once a day, like
--    'shown'), so both arms count qualified exposures the same way.
--    Explore, Growth, Find a service and buying stay the same for both arms:
--    the holdout only removes offers Ascend puts in front of a merchant.
-- 4. ascend_quote.entry: where the purchase started (offer, explore,
--    reports, growth, find, my_services, customer_return, direct), set by
--    the app on a new quote, first touch only.
--
-- Reads: offer_event, offer_rule (0155), ascend_quote (0154, 0155).
-- ---------------------------------------------------------------------------

create table if not exists commercial_experiment (
  key text primary key check (key ~ '^[a-z0-9_]{2,40}$'),
  status text not null default 'off' check (status in ('off', 'running', 'stopped')),
  holdout_percent int not null default 10 check (holdout_percent between 0 and 50),
  started_at timestamptz,
  stopped_at timestamptz,
  note text,
  updated_at timestamptz not null default now()
);
alter table commercial_experiment enable row level security;

insert into commercial_experiment (key, status, holdout_percent, note) values
  ('offers_v1', 'off', 10, 'Contextual offers against a holdout that sees none. Explore, Growth and buying unchanged for both.')
on conflict (key) do nothing;

create or replace function commercial_arm(p_business uuid, p_key text default 'offers_v1')
returns text
language sql stable security definer
set search_path = public, pg_temp
as $fn$
  select case
           when e.status = 'running'
            and (('x' || substr(md5(p_key || ':' || p_business::text), 1, 8))::bit(32)::bigint % 100) < e.holdout_percent
           then 'holdout'
           else 'offers'
         end
    from (select 1) one
    left join commercial_experiment e on e.key = p_key
$fn$;

alter table offer_event add column if not exists arm text;
alter table offer_event drop constraint if exists offer_event_event_check;
alter table offer_event add constraint offer_event_event_check
  check (event in ('shown', 'dismissed', 'selected', 'withheld'));
-- One withheld row per offer, business and day, as for shown.
create unique index if not exists offer_event_withheld_once on offer_event (business_id, rule_id, shown_on) where event = 'withheld';

alter table ascend_quote add column if not exists arm text;
alter table ascend_quote add column if not exists entry text;
alter table ascend_quote drop constraint if exists ascend_quote_entry_check;
alter table ascend_quote add constraint ascend_quote_entry_check
  check (entry is null or entry in ('offer', 'explore', 'reports', 'growth', 'find', 'my_services', 'customer_return', 'automation', 'direct'));

create or replace function stamp_commercial_arm()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
begin
  if new.arm is null then
    new.arm := commercial_arm(new.business_id);
  end if;
  return new;
end;
$fn$;

drop trigger if exists offer_event_arm on offer_event;
create trigger offer_event_arm before insert on offer_event for each row execute function stamp_commercial_arm();
drop trigger if exists ascend_quote_arm on ascend_quote;
create trigger ascend_quote_arm before insert on ascend_quote for each row execute function stamp_commercial_arm();

-- Unchanged from 0155 but for the holdout.
create or replace function record_offer_shown(p jsonb)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_rule text := p->>'rule_id';
  v_today date := (now() at time zone 'Africa/Accra')::date;
  v_status text;
  v_others int;
begin
  select status into v_status from offer_rule where id = v_rule;
  if v_status is distinct from 'live' then
    return false;
  end if;
  -- The holdout (0183): an eligible offer is noted once a day as withheld,
  -- never shown, so both arms count the same qualified exposures.
  if commercial_arm(v_business) = 'holdout' then
    insert into offer_event (business_id, rule_id, event, surface, shown_on)
    values (v_business, v_rule, 'withheld', left(coalesce(p->>'surface', ''), 30), v_today)
    on conflict do nothing;
    return false;
  end if;
  -- Already shown today: showing it again is the same offer, not a new one.
  if exists (select 1 from offer_event where business_id = v_business and rule_id = v_rule and event = 'shown' and shown_on = v_today) then
    return true;
  end if;
  perform pg_advisory_xact_lock(hashtext('offers:' || v_business::text));
  select count(distinct rule_id) into v_others
    from offer_event where business_id = v_business and event = 'shown' and shown_on = v_today;
  if v_others >= 2 then
    return false;
  end if;
  insert into offer_event (business_id, rule_id, event, surface, shown_on)
  values (v_business, v_rule, 'shown', left(coalesce(p->>'surface', ''), 30), v_today)
  on conflict do nothing;
  return true;
end;
$fn$;

revoke all on function commercial_arm(uuid, text) from public, anon, authenticated;
revoke all on function stamp_commercial_arm() from public, anon, authenticated;
revoke all on function record_offer_shown(jsonb) from public, anon, authenticated;
grant execute on function commercial_arm(uuid, text) to service_role;
grant execute on function record_offer_shown(jsonb) to service_role;
