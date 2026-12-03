-- ---------------------------------------------------------------------------
-- 0159  Ask for help, get a quote (round 6, S1)
--
-- Setup and Migration PRD v2.0, sections 4, 9.1 and 12; Trigger and Offer
-- Catalogue T02, T03, T06 and T08. Until now every "by quote" offer was a
-- WhatsApp link, and nothing recorded the request. Now:
--
-- 1. setup_request: the owner says what they want ready, roughly how many
--    products, where the records are now, how many places, remote or a
--    visit. One open request per offer per business.
-- 2. Ascend writes the quote (write_setup_quote, platform admins only):
--    lines, what is included and not, what the owner provides, an estimate
--    written for this job (never a site-wide promise), held for a stated
--    number of days. It is an ordinary ascend_quote (0154), so it is paid
--    from the Balance or directly exactly like any other. A new quote for
--    the same request cancels the one before (requote, SET-19).
-- 3. Ascend can decline, with a reason the owner sees. The owner can
--    withdraw. A quote that lapses unpaid goes back to Ascend when the
--    owner asks again.
-- 4. Paying the quote marks the request accepted. Paying does not give
--    anyone access to the business (that is S2, with the owner's approval).
-- 5. The price book: setup is delivered by Ascend ('prepared'), as are
--    devices; two new offers priced by quote only (amount 0 means no
--    headline price): moving records in (T02) and another place (T08).
--    T02, T03, T06 and T08 go live. They are owner-initiated: never shown
--    as a proactive card, only where the owner looks for them.
--
-- Reads: price_book_entry (0005, 0149, 0154), ascend_quote (0154, 0155),
-- offer_rule and offer_event (0155), require_permission (0081),
-- risk_admin_check (0111), audit_log (0001).
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 5. The price book
-- ---------------------------------------------------------------------------
insert into price_book_entry (country_code, sku, name, kind, amount, currency_code, duration_days, capacity,
                              section, blurb, offer_mode, product_set_key, sort, active,
                              terms, free_alternative, free_alternative_href, delivery)
values
  ('GH', 'setup_migration', 'Move your records to Ascend', 'one_time', 0, 'GHS', null, null,
   'setup', 'From Excel or another system, checked with you before anything is saved', 'ask', null, 92, true,
   array['Ascend writes the scope and the price for your records before you pay.',
         'Nothing is saved until you approve the checked records. Missing stock or prices are shown as missing, never as zero.',
         'Your records stay yours. Ascend works in your business only when you approve it.'],
   'Add or import your records yourself for free', '/products/add', 'prepared'),
  ('GH', 'setup_location', 'Set up another place', 'one_time', 0, 'GHS', null, null,
   'setup', 'Stock, staff and tills for a new branch, under the same business', 'ask', null, 93, true,
   array['Ascend writes the scope and the price for your new place before you pay.',
         'The new place joins your business. It is never a second business.',
         'Devices, if you need them, are a separate line you can leave out.'],
   'Add the place yourself for free', '/team', 'prepared')
on conflict (country_code, sku) do update
  set name = excluded.name, kind = excluded.kind, section = excluded.section, blurb = excluded.blurb,
      offer_mode = excluded.offer_mode, sort = excluded.sort, active = excluded.active,
      terms = excluded.terms, free_alternative = excluded.free_alternative,
      free_alternative_href = excluded.free_alternative_href, delivery = excluded.delivery;

update price_book_entry
   set blurb = 'Ascend sets you up with you, remotely or with a visit',
       delivery = 'prepared',
       terms = array['Ascend writes the scope and the price for your business before you pay.',
                     'Your records stay yours. Ascend works in your business only when you approve it.',
                     'Basic help and fixing problems stay free.'],
       free_alternative = 'Set up yourself for free',
       free_alternative_href = '/products/add'
 where sku in ('setup_starter', 'setup_multi');

update price_book_entry
   set delivery = 'prepared',
       terms = array['Ascend confirms it works with your phone or till before you pay.',
                     'Warranty and support details come with the device.',
                     'Digital receipts stay free. A printer never unlocks anything.'],
       free_alternative = 'Keep sending digital receipts for free',
       free_alternative_href = '/sales'
 where sku = 'printer_58mm';

update price_book_entry
   set delivery = 'prepared',
       terms = array['Ascend confirms what fits your counter before you pay.',
                     'Warranty and support details come with the device.',
                     'Selling from a phone stays free.'],
       free_alternative = 'Keep selling from your phone for free',
       free_alternative_href = '/pos'
 where sku in ('smart_pos', 'counter_register');

-- ---------------------------------------------------------------------------
-- 1. Requests
-- ---------------------------------------------------------------------------
create table if not exists setup_request (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  reference text not null unique,
  price_book_entry_id uuid not null references price_book_entry(id),
  sku text not null,
  wants text[] not null default '{}',
  product_count text,
  records_now text,
  places int,
  delivery_way text,
  city text,
  note text,
  status text not null default 'new',
  offer_rule_id text references offer_rule(id),
  requested_by uuid references business_membership(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  asked_again_at timestamptz,
  handled_by uuid references person(id),
  handled_at timestamptz,
  decline_reason text,
  constraint setup_request_wants_check check (wants <@ array['sell_in_person', 'shop', 'services', 'documents',
                                                              'another_place', 'move_records', 'printing', 'device', 'bundle']::text[]),
  constraint setup_request_count_check check (product_count is null or product_count in ('under_50', '50_to_200', '200_to_1000', 'over_1000', 'not_sure')),
  constraint setup_request_records_check check (records_now is null or records_now in ('nowhere', 'paper', 'phone_photos', 'excel', 'another_system')),
  constraint setup_request_places_check check (places is null or places between 1 and 50),
  constraint setup_request_way_check check (delivery_way is null or delivery_way in ('remote', 'visit', 'either')),
  constraint setup_request_city_check check (city is null or char_length(city) <= 60),
  constraint setup_request_note_check check (note is null or char_length(note) <= 600),
  constraint setup_request_status_check check (status in ('new', 'quoted', 'accepted', 'declined', 'withdrawn')),
  constraint setup_request_reason_check check (decline_reason is null or char_length(decline_reason) <= 300)
);
create index if not exists setup_request_business on setup_request (business_id, created_at desc);
create index if not exists setup_request_open on setup_request (status, created_at) where status in ('new', 'quoted');
create unique index if not exists setup_request_one_open
  on setup_request (business_id, price_book_entry_id) where status in ('new', 'quoted');
alter table setup_request enable row level security;

create or replace function setup_request_reference()
returns text
language sql volatile
as $$
  select 'SR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
$$;

-- ---------------------------------------------------------------------------
-- 2 (columns). A quote Ascend wrote for a request
-- ---------------------------------------------------------------------------
alter table ascend_quote
  add column if not exists scope jsonb,
  add column if not exists setup_request_id uuid references setup_request(id),
  add column if not exists quoted_by uuid references person(id);
create index if not exists ascend_quote_setup_request on ascend_quote (setup_request_id) where setup_request_id is not null;

-- The owner asks. Asking again while a request is open returns it; asking
-- again after its quote lapsed sends it back to Ascend for a fresh quote.
create or replace function request_setup(p jsonb)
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
  v_req setup_request%rowtype;
  v_wants text[];
  v_live boolean;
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
  if v_entry.offer_mode <> 'ask' then
    raise exception 'not_by_quote: %', v_entry.offer_mode;
  end if;

  select * into v_req from setup_request
   where business_id = v_business and price_book_entry_id = v_entry.id and status in ('new', 'quoted')
   for update;
  if found then
    if v_req.status = 'quoted' then
      select exists (select 1 from ascend_quote
                      where setup_request_id = v_req.id and status = 'open' and held_until > now())
        into v_live;
      if not v_live then
        update setup_request set status = 'new', asked_again_at = now(), updated_at = now()
         where id = v_req.id
        returning * into v_req;
        insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
        values (v_business, v_actor, 'setup_request.asked_again', 'setup_request', v_req.id,
                jsonb_build_object('reference', v_req.reference));
      end if;
    end if;
    return to_jsonb(v_req) || jsonb_build_object('existing', true);
  end if;

  select coalesce(array_agg(distinct w), '{}') into v_wants
    from jsonb_array_elements_text(coalesce(p->'wants', '[]'::jsonb)) w;
  if v_entry.section = 'setup' and cardinality(v_wants) = 0 then
    raise exception 'say_what_you_want_ready';
  end if;
  if cardinality(v_wants) = 0 then
    v_wants := case v_entry.section when 'devices' then array['device'] when 'bundle' then array['bundle'] else '{}' end;
  end if;

  insert into setup_request (business_id, reference, price_book_entry_id, sku, wants, product_count, records_now, places,
                             delivery_way, city, note, offer_rule_id, requested_by)
  values (v_business, setup_request_reference(), v_entry.id, v_entry.sku, v_wants,
          nullif(p->>'product_count', ''), nullif(p->>'records_now', ''),
          nullif(p->>'places', '')::int, nullif(p->>'delivery_way', ''),
          nullif(btrim(coalesce(p->>'city', '')), ''), nullif(btrim(coalesce(p->>'note', '')), ''),
          v_from, v_actor)
  returning * into v_req;

  if v_from is not null then
    insert into offer_event (business_id, rule_id, event, surface) values (v_business, v_from, 'selected', 'request');
  end if;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'setup_request.created', 'setup_request', v_req.id,
          jsonb_build_object('reference', v_req.reference, 'sku', v_sku, 'wants', v_wants, 'from', v_from));

  return to_jsonb(v_req) || jsonb_build_object('existing', false);
end;
$fn$;

-- The owner withdraws an open request; its open quote goes with it.
create or replace function withdraw_setup_request(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_req setup_request%rowtype;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  select * into v_req from setup_request where id = (p->>'request_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  if v_req.status not in ('new', 'quoted') then
    raise exception 'request_not_open: %', v_req.status;
  end if;
  update ascend_quote set status = 'cancelled' where setup_request_id = v_req.id and status = 'open';
  update setup_request set status = 'withdrawn', updated_at = now() where id = v_req.id;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'setup_request.withdrawn', 'setup_request', v_req.id, jsonb_build_object('reference', v_req.reference));
  return jsonb_build_object('request_id', v_req.id, 'status', 'withdrawn');
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 2. Ascend writes the quote
-- ---------------------------------------------------------------------------
create or replace function write_setup_quote(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_req setup_request%rowtype;
  v_entry price_book_entry%rowtype;
  v_quote ascend_quote%rowtype;
  v_lines jsonb := '[]'::jsonb;
  v_line jsonb;
  v_amount numeric := 0;
  v_label text;
  v_detail text;
  v_each numeric;
  v_included text[];
  v_excluded text[];
  v_provides text[];
  v_estimate text := btrim(coalesce(p->>'estimate', ''));
  v_title text := nullif(btrim(coalesce(p->>'title', '')), '');
  v_days int := coalesce(nullif(p->>'held_days', '')::int, 7);
begin
  perform risk_admin_check(v_admin);
  select * into v_req from setup_request where id = (p->>'request_id')::uuid for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  if v_req.status not in ('new', 'quoted') then
    raise exception 'request_not_open: %', v_req.status;
  end if;
  select * into v_entry from price_book_entry where id = v_req.price_book_entry_id;

  if jsonb_typeof(p->'lines') is distinct from 'array' or jsonb_array_length(p->'lines') not between 1 and 8 then
    raise exception 'quote_needs_lines';
  end if;
  for v_line in select * from jsonb_array_elements(p->'lines') loop
    v_label := btrim(coalesce(v_line->>'label', ''));
    v_detail := nullif(btrim(coalesce(v_line->>'detail', '')), '');
    v_each := round(coalesce(nullif(v_line->>'amount', '')::numeric, -1), 2);
    if char_length(v_label) not between 2 and 80 or v_each < 0 or v_each > 100000 or char_length(coalesce(v_detail, '')) > 120 then
      raise exception 'quote_line_invalid';
    end if;
    v_amount := v_amount + v_each;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('label', v_label, 'amount', v_each, 'detail', v_detail));
  end loop;
  if v_amount <= 0 then
    raise exception 'quote_total_zero';
  end if;

  select coalesce(array_agg(btrim(x)) filter (where btrim(x) <> ''), '{}') into v_included from jsonb_array_elements_text(coalesce(p->'included', '[]'::jsonb)) x;
  select coalesce(array_agg(btrim(x)) filter (where btrim(x) <> ''), '{}') into v_excluded from jsonb_array_elements_text(coalesce(p->'excluded', '[]'::jsonb)) x;
  select coalesce(array_agg(btrim(x)) filter (where btrim(x) <> ''), '{}') into v_provides from jsonb_array_elements_text(coalesce(p->'owner_provides', '[]'::jsonb)) x;
  if cardinality(v_included) not between 1 and 12 or cardinality(v_excluded) > 12 or cardinality(v_provides) > 8
     or exists (select 1 from unnest(v_included || v_excluded || v_provides) s where char_length(s) > 160) then
    raise exception 'quote_scope_invalid';
  end if;
  if char_length(v_estimate) not between 3 and 120 or char_length(coalesce(v_title, '')) > 80 or v_days not between 1 and 14 then
    raise exception 'quote_scope_invalid';
  end if;

  -- A new quote replaces the one before: only one price is ever open.
  update ascend_quote set status = 'cancelled' where setup_request_id = v_req.id and status = 'open';

  insert into ascend_quote (business_id, reference, price_book_entry_id, sku, description, lines, amount, currency_code,
                            duration_days, terms, free_alternative, free_alternative_href, delivery, held_until,
                            created_by, offer_rule_id, scope, setup_request_id, quoted_by)
  values (v_req.business_id, ascend_quote_reference(), v_entry.id, v_entry.sku, coalesce(v_title, v_entry.name),
          v_lines, v_amount, v_entry.currency_code, v_entry.duration_days, v_entry.terms,
          v_entry.free_alternative, v_entry.free_alternative_href, v_entry.delivery,
          now() + (v_days || ' days')::interval, null, v_req.offer_rule_id,
          jsonb_build_object('included', to_jsonb(v_included), 'excluded', to_jsonb(v_excluded),
                             'owner_provides', to_jsonb(v_provides), 'estimate', v_estimate),
          v_req.id, v_admin)
  returning * into v_quote;

  update setup_request
     set status = 'quoted', handled_by = v_admin, handled_at = now(), asked_again_at = null, updated_at = now()
   where id = v_req.id;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_req.business_id, v_admin, 'setup_request.quoted', 'ascend_quote', v_quote.id,
          jsonb_build_object('request', v_req.reference, 'quote', v_quote.reference, 'amount', v_amount,
                             'held_until', v_quote.held_until));

  return to_jsonb(v_quote);
end;
$fn$;

-- 3. Ascend declines, with a reason the owner sees.
create or replace function decline_setup_request(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_reason text := btrim(coalesce(p->>'reason', ''));
  v_req setup_request%rowtype;
begin
  perform risk_admin_check(v_admin);
  if char_length(v_reason) not between 10 and 300 then
    raise exception 'say_why';
  end if;
  select * into v_req from setup_request where id = (p->>'request_id')::uuid for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  if v_req.status not in ('new', 'quoted') then
    raise exception 'request_not_open: %', v_req.status;
  end if;
  update ascend_quote set status = 'cancelled' where setup_request_id = v_req.id and status = 'open';
  update setup_request
     set status = 'declined', decline_reason = v_reason, handled_by = v_admin, handled_at = now(), updated_at = now()
   where id = v_req.id;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_req.business_id, v_admin, 'setup_request.declined', 'setup_request', v_req.id,
          jsonb_build_object('reference', v_req.reference, 'reason', v_reason));
  return jsonb_build_object('request_id', v_req.id, 'status', 'declined');
end;
$fn$;

-- 4. Accepting the quote (paid from the Balance, or an order made to pay
-- directly) accepts the request.
create or replace function setup_request_on_quote_accepted()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
begin
  if new.setup_request_id is not null and new.status = 'accepted' and old.status is distinct from 'accepted' then
    update setup_request set status = 'accepted', updated_at = now()
     where id = new.setup_request_id and status in ('new', 'quoted');
  end if;
  return new;
end;
$fn$;

drop trigger if exists setup_request_quote_accepted on ascend_quote;
create trigger setup_request_quote_accepted
  after update of status on ascend_quote
  for each row execute function setup_request_on_quote_accepted();

-- ---------------------------------------------------------------------------
-- 5. The owner-initiated offers go live (a paused one stays paused)
-- ---------------------------------------------------------------------------
update offer_rule set status = 'live', note = 'Owner-initiated: Ask for a quote (S1)', updated_at = now()
 where id in ('T02', 'T03', 'T06', 'T08') and status = 'waiting';

revoke all on function setup_request_reference() from public, anon, authenticated;
revoke all on function request_setup(jsonb) from public, anon, authenticated;
revoke all on function withdraw_setup_request(jsonb) from public, anon, authenticated;
revoke all on function write_setup_quote(jsonb) from public, anon, authenticated;
revoke all on function decline_setup_request(jsonb) from public, anon, authenticated;
revoke all on function setup_request_on_quote_accepted() from public, anon, authenticated;
grant execute on function request_setup(jsonb) to service_role;
grant execute on function withdraw_setup_request(jsonb) to service_role;
grant execute on function write_setup_quote(jsonb) to service_role;
grant execute on function decline_setup_request(jsonb) to service_role;
