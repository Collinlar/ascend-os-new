-- ---------------------------------------------------------------------------
-- 0155  Offer rules (round 5, K3)
--
-- One shared rule engine decides when a paid offer may be shown, the same
-- on every surface (Trigger and Offer Catalogue v1.0, COE v1.0):
--
-- 1. offer_rule: the 24 catalogue triggers (T01 to T24) and the three
--    offers approved in round 3 (A01 Documents Plus, A02 stock across
--    places, A03 the Team Pass), each with its offer, release, the surfaces
--    it may show on, and a status. Only 'live' rules are evaluated; a rule
--    whose service Ascend cannot deliver yet waits ('waiting'), and Ascend
--    can pause one ('paused') without a deploy.
-- 2. offer_event: what was shown, dismissed and chosen, for the Control
--    Center funnel (K7). record_offer_shown is the cap: at most two
--    different offers a day per business (Accra day), and nothing from a
--    paused rule. A dismissal hides an offer for 14 days on every device
--    (billing_suggestion_dismissal, 0149, read with its date).
-- 3. offer_signal: what the business told Ascend, such as a checkout
--    problem (T07: a dedicated till is suggested only when the team reports
--    trouble, never because sales are high).
-- 4. A quote remembers the offer that led to it.
--
-- Reads: billing_suggestion_dismissal (0149), ascend_quote,
-- create_ascend_quote (0154), require_permission (0081), location,
-- audit_log (0001).
-- ---------------------------------------------------------------------------

create table if not exists offer_rule (
  id text primary key check (id ~ '^[TA][0-9]{2}$'),
  offer_key text not null,
  title text not null,
  release text not null check (release in ('L', 'P', 'F')),
  status text not null default 'waiting' check (status in ('live', 'waiting', 'paused', 'retired')),
  surfaces text[] not null default '{}',
  dismiss_key text not null,
  cooldown_days int not null default 14 check (cooldown_days between 1 and 365),
  version int not null default 1,
  note text,
  updated_at timestamptz not null default now()
);
alter table offer_rule enable row level security;

insert into offer_rule (id, offer_key, title, release, status, surfaces, dismiss_key, note) values
  ('T01', 'setup.ai_starter',           'Still adding products one by one',          'L', 'waiting', '{products,billing}', 'T01', 'Smart Setup packs arrive in K4'),
  ('T02', 'setup.migration',            'Moving records from Excel or another system','L', 'waiting', '{billing}', 'T02', 'Merchant-initiated; quote through the Account Manager'),
  ('T03', 'setup.assisted',             'Setup with an Ascend operator',             'L', 'waiting', '{billing}', 'T03', 'Merchant-initiated; on Add to your business'),
  ('T04', 'growth.discover_starter',    'Your Shop is live',                         'L', 'live',    '{shop,billing}', 'T04', null),
  ('T05', 'payments.activation',        'Accept digital payments',                   'L', 'waiting', '{billing}', 'T05', 'Customer payments wait for the Paystack follow-ups'),
  ('T06', 'infrastructure.print_kit',   'Printed receipts',                          'L', 'waiting', '{billing}', 'T06', 'Merchant-initiated; on Add to your business'),
  ('T07', 'infrastructure.pos_consult', 'A checkout problem your team reported',     'L', 'live',    '{billing}', 'T07', null),
  ('T08', 'setup.location',             'Setting up another place',                  'L', 'waiting', '{billing}', 'T08', 'Merchant-initiated'),
  ('T09', 'growth.product_campaign',    'Promote a best seller',                     'P', 'waiting', '{billing}', 'T09', null),
  ('T10', 'growth.clearance',           'Slow stock',                                'P', 'waiting', '{billing}', 'T10', null),
  ('T11', 'intelligence.stock_watch',   'Stock Watch',                               'P', 'waiting', '{inventory,billing}', 'T11', 'Stock Watch arrives in K6'),
  ('T12', 'intelligence.reorder_watch', 'Replenishment Watch',                       'P', 'waiting', '{inventory,billing}', 'T12', null),
  ('T13', 'automation.invoice_followup','Invoice follow-up',                         'P', 'waiting', '{documents,billing}', 'T13', 'The workflow arrives in K5'),
  ('T14', 'automation.booking_reminders','Booking reminders',                        'P', 'waiting', '{billing}', 'T14', 'The workflow arrives in K5'),
  ('T15', 'growth.reactivation',        'Customer Return',                           'P', 'waiting', '{customers,billing}', 'T15', 'Sold once Meta approves the WhatsApp template'),
  ('T16', 'intelligence.business_pulse','Scheduled Business Pulse',                  'P', 'waiting', '{billing}', 'T16', 'Business Pulse arrives in K6'),
  ('T17', 'assistant.repeat_task',      'Repeat AI task',                            'P', 'waiting', '{}', 'T17', 'The Assistant is a later round'),
  ('T18', 'automation.assisted_workflow','Assisted workflow setup',                  'P', 'waiting', '{billing}', 'T18', null),
  ('T19', 'protection.monitoring',      'Protect My Business',                       'P', 'waiting', '{billing}', 'T19', 'Out of this round'),
  ('T20', 'infrastructure.assurance',   'Device maintenance',                        'P', 'waiting', '{billing}', 'T20', null),
  ('T21', 'services.formalization',     'Professional assistance',                   'F', 'waiting', '{}', 'T21', 'Future'),
  ('T22', 'credibility.readiness_pack', 'Readiness preparation',                     'F', 'waiting', '{}', 'T22', 'Future'),
  ('T23', 'growth.assisted_consult',    'Growth consultation',                       'P', 'waiting', '{billing}', 'T23', null),
  ('T24', 'setup.catalogue_refresh',    'Catalogue refresh',                         'P', 'waiting', '{products,billing}', 'T24', null),
  ('A01', 'documents.plus',             'Your logo and colour on every invoice',     'L', 'live',    '{documents,billing}', 'documents_plus', 'Approved in round 3'),
  ('A02', 'inventory.multi_location',   'Move stock between your places',            'L', 'live',    '{inventory,billing}', 'multi_location', 'Approved in round 3'),
  ('A03', 'office.team_pass',           'Approvals, attendance and leave',           'L', 'live',    '{team,billing}', 'office_pass', 'Approved in round 3')
on conflict (id) do update
  set offer_key = excluded.offer_key, title = excluded.title, release = excluded.release,
      surfaces = excluded.surfaces, dismiss_key = excluded.dismiss_key, note = excluded.note,
      updated_at = now();
-- A rerun never switches a rule Ascend paused back on.

create table if not exists offer_event (
  id bigint generated always as identity primary key,
  business_id uuid not null references business(id),
  rule_id text not null references offer_rule(id),
  event text not null check (event in ('shown', 'dismissed', 'selected')),
  surface text,
  shown_on date not null default ((now() at time zone 'Africa/Accra')::date),
  at timestamptz not null default now()
);
create index if not exists offer_event_business_day on offer_event (business_id, shown_on);
create index if not exists offer_event_rule on offer_event (rule_id, event, at);
-- One shown row per offer, business and day: a refresh is not a new showing.
create unique index if not exists offer_event_shown_once on offer_event (business_id, rule_id, shown_on) where event = 'shown';
alter table offer_event enable row level security;

-- The cap, decided in one place. True when the offer may show now.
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

create or replace function record_offer_event(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_event text := p->>'event';
begin
  if v_event not in ('dismissed', 'selected') then
    raise exception 'event_unknown';
  end if;
  if not exists (select 1 from offer_rule where id = p->>'rule_id') then
    raise exception 'rule_unknown';
  end if;
  insert into offer_event (business_id, rule_id, event, surface)
  values ((p->>'business_id')::uuid, p->>'rule_id', v_event, left(coalesce(p->>'surface', ''), 30));
  return jsonb_build_object('recorded', true);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 3. What the business told Ascend
-- ---------------------------------------------------------------------------
create table if not exists offer_signal (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  kind text not null check (kind in ('checkout_friction')),
  location_id uuid references location(id),
  note text not null check (length(btrim(note)) between 3 and 300),
  created_by uuid references business_membership(id),
  created_at timestamptz not null default now()
);
create index if not exists offer_signal_business on offer_signal (business_id, kind, created_at desc);
alter table offer_signal enable row level security;

create or replace function report_offer_signal(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_place uuid := nullif(p->>'location_id', '')::uuid;
  v_id uuid;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  if v_place is not null and not exists (select 1 from location where id = v_place and business_id = v_business) then
    raise exception 'location_not_found';
  end if;
  insert into offer_signal (business_id, kind, location_id, note, created_by)
  values (v_business, coalesce(nullif(p->>'kind', ''), 'checkout_friction'), v_place, btrim(p->>'note'), v_actor)
  returning id into v_id;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'offer_signal.reported', 'offer_signal', v_id, jsonb_build_object('kind', p->>'kind', 'location_id', v_place));
  return jsonb_build_object('signal_id', v_id);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 4. The offer that led to a quote
-- ---------------------------------------------------------------------------
alter table ascend_quote add column if not exists offer_rule_id text references offer_rule(id);

-- 0154's create_ascend_quote, plus the offer it came from ('from'), which
-- is recorded as chosen once, when the quote is first made.
create or replace function create_ascend_quote(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_sku text := nullif(p->>'sku', '');
  v_from text := nullif(p->>'from', '');
  v_entry price_book_entry%rowtype;
  v_quote ascend_quote%rowtype;
  v_length text;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  if v_from is not null and not exists (select 1 from offer_rule where id = v_from) then
    v_from := null;
  end if;

  select pbe.* into v_entry
    from price_book_entry pbe join business b on b.id = v_business
   where pbe.sku = v_sku and pbe.country_code = b.country_code and pbe.active;
  if not found then
    raise exception 'not_in_the_price_book: %', v_sku;
  end if;
  if v_entry.offer_mode <> 'buy' then
    raise exception 'not_for_sale_here: %', v_entry.offer_mode;
  end if;

  select * into v_quote from ascend_quote
   where business_id = v_business and price_book_entry_id = v_entry.id
     and status = 'open' and held_until > now()
   order by created_at desc limit 1;
  if found then
    return to_jsonb(v_quote) || jsonb_build_object('existing', true);
  end if;

  v_length := case
    when v_entry.duration_days = 365 then '12 months'
    when v_entry.duration_days = 182 then '6 months'
    when v_entry.duration_days = 30 then '30 days'
    when v_entry.duration_days is not null then v_entry.duration_days || ' days'
    else null end;

  insert into ascend_quote (business_id, reference, price_book_entry_id, sku, description, lines, amount, currency_code,
                            duration_days, terms, free_alternative, free_alternative_href, delivery, held_until, created_by,
                            offer_rule_id)
  values (v_business, ascend_quote_reference(), v_entry.id, v_entry.sku, v_entry.name,
          jsonb_build_array(jsonb_build_object('label', v_entry.name, 'amount', v_entry.amount, 'detail', v_length)),
          v_entry.amount, v_entry.currency_code, v_entry.duration_days, v_entry.terms,
          v_entry.free_alternative, v_entry.free_alternative_href, v_entry.delivery,
          now() + interval '7 days', v_actor, v_from)
  returning * into v_quote;

  if v_from is not null then
    insert into offer_event (business_id, rule_id, event, surface) values (v_business, v_from, 'selected', 'quote');
  end if;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'ascend_quote.created', 'ascend_quote', v_quote.id,
          jsonb_build_object('reference', v_quote.reference, 'sku', v_sku, 'amount', v_quote.amount,
                             'held_until', v_quote.held_until, 'from', v_from));

  return to_jsonb(v_quote) || jsonb_build_object('existing', false);
end;
$fn$;

revoke all on function record_offer_shown(jsonb) from public, anon, authenticated;
revoke all on function record_offer_event(jsonb) from public, anon, authenticated;
revoke all on function report_offer_signal(jsonb) from public, anon, authenticated;
revoke all on function create_ascend_quote(jsonb) from public, anon, authenticated;
grant execute on function record_offer_shown(jsonb) to service_role;
grant execute on function record_offer_event(jsonb) to service_role;
grant execute on function report_offer_signal(jsonb) to service_role;
grant execute on function create_ascend_quote(jsonb) to service_role;
