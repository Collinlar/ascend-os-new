-- ---------------------------------------------------------------------------
-- 0195  Packages a sponsor pays for
-- (Package Builder, docs/planning/2026-12-package-builder/BUILD_ORDER.md, item 8)
--
-- A bank or a programme pays for a number of packages for its businesses.
-- Ascend gives one to a business; the owner accepts it and pays nothing; the
-- sponsor's money, already received, pays the order.
--
-- 1. sponsor_contract: the sponsor (an institution, 0005), the programme, an
--    approved package version, how many packages, the price of each (between
--    the version's floor and list price), the setup it is filed under, the
--    last day packages can be given, and what happens when a package ends,
--    in words the owner reads before accepting.
-- 2. sponsor_payment: money received from the sponsor. Never edited; a
--    mistake is voided once with a reason, and only while what is left
--    still covers the packages given.
-- 3. allocate_sponsored_package (platform admin) gives one to a business:
--    only within the number of packages and the money received (packages
--    accepted and offers still open count against both), one live offer per
--    business per contract. It writes the package quote (write_package_quote,
--    on the business's open setup request or a new one), held 14 days, marked
--    with the contract and saying who pays and what happens at the end.
-- 4. accept_sponsored_quote, for the owner: the order is created and settled
--    from the sponsor's money (paid_with 'sponsor'), so the parts switch on
--    exactly as a paid package's do, as entitlements with source
--    'sponsorship'. A sponsorship row (0025) records the sponsor, what it
--    funds and the plan for the end. pay_ascend_quote refuses a sponsored
--    quote, so the owner never pays for it by mistake.
-- 5. withdraw_sponsored_offer (platform admin) takes back an offer not yet
--    accepted, with a reason.
-- 6. Money for a sponsored package is settled with the sponsor, never refunded
--    to the owner: a part refund or a whole refund of a sponsored order is
--    refused (sponsored_no_refund).
--
-- Checked against 0001 to 0194: institution (name, kind, country_code),
-- sponsorship (institution_id, cohort_id, business_id, funded_product_sets,
-- transition_plan, status, starts_at), ascend_order (paid_with check from
-- 0153, kind, status, quote_id, refunded_at), ascend_quote (funding check
-- from 0154, status, held_until, terms, setup_request_id), setup_request
-- (0159), write_package_quote (0186), pay_ascend_quote (0188),
-- package_start_line (0193), settle_ascend_order (0176), package_line_refund
-- (0189), risk_admin_check (0111), require_permission (0077).
-- ---------------------------------------------------------------------------

alter table ascend_order drop constraint if exists ascend_order_paid_with_check;
alter table ascend_order add constraint ascend_order_paid_with_check
  check (paid_with is null or paid_with in ('bank_transfer', 'momo', 'cash', 'card', 'momo_online', 'card_online', 'sponsor'));
alter table ascend_quote drop constraint if exists ascend_quote_funding_check;
alter table ascend_quote add constraint ascend_quote_funding_check
  check (funding is null or funding in ('balance', 'direct', 'sponsor'));

create table if not exists sponsor_contract (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  institution_id uuid not null references institution(id),
  programme text not null check (char_length(programme) between 2 and 80),
  version_id uuid not null references package_version(id),
  packages int not null check (packages between 1 and 1000),
  price_each numeric(14,2) not null check (price_each > 0),
  setup_sku text not null,
  allocate_until date not null,
  transition text not null check (char_length(transition) between 20 and 400),
  created_by uuid not null references person(id),
  created_at timestamptz not null default now()
);
alter table sponsor_contract enable row level security;
revoke all on sponsor_contract from public, anon, authenticated;

alter table ascend_quote add column if not exists sponsor_contract_id uuid references sponsor_contract(id) on delete set null;

create table if not exists sponsor_payment (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references sponsor_contract(id) on delete cascade,
  amount numeric(14,2) not null check (amount > 0 and amount <= 10000000),
  way text not null check (way in ('bank_transfer', 'momo', 'cheque')),
  reference text not null check (char_length(reference) between 3 and 80),
  received_on date not null,
  recorded_by uuid not null references person(id),
  recorded_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references person(id),
  void_reason text check (void_reason is null or char_length(void_reason) between 8 and 300),
  check ((voided_at is null) = (voided_by is null) and (voided_at is null) = (void_reason is null))
);
create index if not exists sponsor_payment_contract on sponsor_payment (contract_id);
alter table sponsor_payment enable row level security;
revoke all on sponsor_payment from public, anon, authenticated;

create or replace function sponsor_payment_fixed()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if tg_op = 'UPDATE' and old.voided_at is null and new.voided_at is not null
     and (new.contract_id, new.amount, new.way, new.reference, new.received_on, new.recorded_by, new.recorded_at)
         is not distinct from
         (old.contract_id, old.amount, old.way, old.reference, old.received_on, old.recorded_by, old.recorded_at) then
    return new;
  end if;
  -- Removed only with its contract (which no business may still hold a package from) or under history erasure.
  if tg_op = 'DELETE' and (coalesce(current_setting('ascend.history_erasure', true), '') <> ''
                           or not exists (select 1 from sponsor_contract where id = old.contract_id)) then
    return old;
  end if;
  raise exception 'sponsor_payment is append-only';
end;
$fn$;
drop trigger if exists sponsor_payment_fixed on sponsor_payment;
create trigger sponsor_payment_fixed before update or delete on sponsor_payment
  for each row execute function sponsor_payment_fixed();

create table if not exists sponsor_allocation (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references sponsor_contract(id),
  business_id uuid not null references business(id) on delete cascade,
  quote_id uuid not null unique references ascend_quote(id) on delete cascade,
  order_id uuid references ascend_order(id) on delete cascade,
  status text not null default 'offered' check (status in ('offered', 'accepted', 'withdrawn')),
  allocated_by uuid not null references person(id),
  allocated_at timestamptz not null default now(),
  accepted_at timestamptz,
  withdrawn_at timestamptz,
  withdraw_reason text,
  check ((status = 'accepted') = (order_id is not null and accepted_at is not null)),
  check ((status = 'withdrawn') = (withdrawn_at is not null and withdraw_reason is not null))
);
create index if not exists sponsor_allocation_contract on sponsor_allocation (contract_id);
create index if not exists sponsor_allocation_business on sponsor_allocation (business_id);
alter table sponsor_allocation enable row level security;
revoke all on sponsor_allocation from public, anon, authenticated;

-- What a contract has received, and what its packages take: accepted ones
-- at what was paid, offers still open at their quoted price.
create or replace function sponsor_contract_figures(p_contract uuid)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $fn$
  select jsonb_build_object(
    'received', coalesce((select sum(amount) from sponsor_payment where contract_id = p_contract and voided_at is null), 0),
    'spent', coalesce((select sum(o.amount) from sponsor_allocation a join ascend_order o on o.id = a.order_id
                        where a.contract_id = p_contract and a.status = 'accepted'), 0),
    'held', coalesce((select sum(q.amount) from sponsor_allocation a join ascend_quote q on q.id = a.quote_id
                       where a.contract_id = p_contract and a.status = 'offered' and q.status = 'open' and q.held_until > now()), 0),
    'accepted', (select count(*) from sponsor_allocation where contract_id = p_contract and status = 'accepted'),
    'open', (select count(*) from sponsor_allocation a join ascend_quote q on q.id = a.quote_id
              where a.contract_id = p_contract and a.status = 'offered' and q.status = 'open' and q.held_until > now()))
$fn$;

create or replace function create_sponsor_contract(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_inst uuid := nullif(p->>'institution_id', '')::uuid;
  v_version package_version%rowtype;
  v_price numeric := round(nullif(p->>'price_each', '')::numeric, 2);
  v_until date := nullif(p->>'allocate_until', '')::date;
  v_c sponsor_contract%rowtype;
begin
  perform risk_admin_check(v_admin);
  if v_inst is null then
    if char_length(btrim(coalesce(p->>'institution_name', ''))) not between 2 and 80
       or coalesce(p->>'institution_kind', '') not in ('bank', 'insurer', 'development_org', 'government', 'association', 'corporate') then
      raise exception 'sponsor_needs_name_and_kind';
    end if;
    insert into institution (name, kind, country_code) values (btrim(p->>'institution_name'), p->>'institution_kind', 'GH')
    returning id into v_inst;
  elsif not exists (select 1 from institution where id = v_inst) then
    raise exception 'sponsor_not_found';
  end if;
  select * into v_version from package_version where id = (p->>'version_id')::uuid;
  if not found or v_version.status <> 'approved' then
    raise exception 'package_not_approved';
  end if;
  if v_price is null or v_price < v_version.floor_amount then
    raise exception 'package_below_floor: %', v_version.floor_amount;
  end if;
  if v_price > v_version.list_amount then
    raise exception 'package_above_list: %', v_version.list_amount;
  end if;
  if not exists (select 1 from price_book_entry where sku = nullif(p->>'setup_sku', '') and country_code = 'GH' and active and offer_mode = 'ask') then
    raise exception 'not_in_the_price_book: %', coalesce(p->>'setup_sku', '');
  end if;
  if v_until is null or v_until < (now() at time zone 'Africa/Accra')::date or v_until > (now() at time zone 'Africa/Accra')::date + 730 then
    raise exception 'sponsor_date_out_of_range';
  end if;
  insert into sponsor_contract (reference, institution_id, programme, version_id, packages, price_each, setup_sku,
                                allocate_until, transition, created_by)
  values ('SC-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), v_inst, btrim(coalesce(p->>'programme', '')),
          v_version.id, (p->>'packages')::int, v_price, p->>'setup_sku', v_until, btrim(coalesce(p->>'transition', '')), v_admin)
  returning * into v_c;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (null, v_admin, 'sponsor.contract_created', 'sponsor_contract', v_c.id,
          jsonb_build_object('reference', v_c.reference, 'institution', v_inst, 'packages', v_c.packages, 'price_each', v_price));
  return to_jsonb(v_c);
end;
$fn$;

create or replace function record_sponsor_payment(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_on date := coalesce(nullif(p->>'received_on', '')::date, (now() at time zone 'Africa/Accra')::date);
  v_row sponsor_payment%rowtype;
begin
  perform risk_admin_check(v_admin);
  if not exists (select 1 from sponsor_contract where id = (p->>'contract_id')::uuid) then
    raise exception 'sponsor_contract_not_found';
  end if;
  if v_on > (now() at time zone 'Africa/Accra')::date or v_on < (now() at time zone 'Africa/Accra')::date - 400 then
    raise exception 'sponsor_date_out_of_range';
  end if;
  insert into sponsor_payment (contract_id, amount, way, reference, received_on, recorded_by)
  values ((p->>'contract_id')::uuid, round((p->>'amount')::numeric, 2), p->>'way', btrim(coalesce(p->>'reference', '')), v_on, v_admin)
  returning * into v_row;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (null, v_admin, 'sponsor.payment_recorded', 'sponsor_payment', v_row.id,
          jsonb_build_object('contract', v_row.contract_id, 'amount', v_row.amount, 'way', v_row.way, 'reference', v_row.reference));
  return to_jsonb(v_row);
end;
$fn$;

create or replace function void_sponsor_payment(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_reason text := btrim(coalesce(p->>'reason', ''));
  v_row sponsor_payment%rowtype;
  v_f jsonb;
begin
  perform risk_admin_check(v_admin);
  select * into v_row from sponsor_payment where id = (p->>'payment_id')::uuid;
  if not found then
    raise exception 'sponsor_payment_not_found';
  end if;
  perform 1 from sponsor_contract where id = v_row.contract_id for update;
  if v_row.voided_at is not null then
    raise exception 'sponsor_payment_voided';
  end if;
  if char_length(v_reason) not between 8 and 300 then
    raise exception 'say_why';
  end if;
  v_f := sponsor_contract_figures(v_row.contract_id);
  if (v_f->>'received')::numeric - v_row.amount < (v_f->>'spent')::numeric + (v_f->>'held')::numeric then
    raise exception 'sponsor_funds_in_use';
  end if;
  update sponsor_payment set voided_at = now(), voided_by = v_admin, void_reason = v_reason where id = v_row.id returning * into v_row;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (null, v_admin, 'sponsor.payment_voided', 'sponsor_payment', v_row.id,
          jsonb_build_object('amount', v_row.amount, 'reason', v_reason));
  return to_jsonb(v_row);
end;
$fn$;

create or replace function allocate_sponsored_package(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_business uuid := (p->>'business_id')::uuid;
  v_c sponsor_contract%rowtype;
  v_inst institution%rowtype;
  v_f jsonb;
  v_req uuid;
  v_entry price_book_entry%rowtype;
  v_quote jsonb;
  v_q ascend_quote%rowtype;
  v_a sponsor_allocation%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_c from sponsor_contract where id = (p->>'contract_id')::uuid for update;
  if not found then
    raise exception 'sponsor_contract_not_found';
  end if;
  if v_c.allocate_until < (now() at time zone 'Africa/Accra')::date then
    raise exception 'sponsor_contract_closed';
  end if;
  if not exists (select 1 from business where id = v_business and country_code = 'GH') then
    raise exception 'business_not_found';
  end if;
  if exists (select 1 from sponsor_allocation a join ascend_quote q on q.id = a.quote_id
              where a.contract_id = v_c.id and a.business_id = v_business
                and (a.status = 'accepted' or (a.status = 'offered' and q.status = 'open' and q.held_until > now()))) then
    raise exception 'sponsor_already_given';
  end if;
  v_f := sponsor_contract_figures(v_c.id);
  if (v_f->>'accepted')::int + (v_f->>'open')::int >= v_c.packages then
    raise exception 'sponsor_contract_full';
  end if;
  if (v_f->>'spent')::numeric + (v_f->>'held')::numeric + v_c.price_each > (v_f->>'received')::numeric then
    raise exception 'sponsor_funds_short: %', (v_f->>'received')::numeric - (v_f->>'spent')::numeric - (v_f->>'held')::numeric;
  end if;
  select * into v_inst from institution where id = v_c.institution_id;

  -- The work is accepted on a setup request (0161): the business's open one, or a new one.
  select id into v_req from setup_request where business_id = v_business and status in ('new', 'quoted')
   order by created_at desc limit 1;
  if v_req is null then
    select * into v_entry from price_book_entry where sku = v_c.setup_sku and country_code = 'GH' and active;
    insert into setup_request (business_id, reference, price_book_entry_id, sku, wants)
    values (v_business, setup_request_reference(), v_entry.id, v_entry.sku, array['bundle'])
    returning id into v_req;
  end if;

  v_quote := write_package_quote(jsonb_build_object(
    'admin_person_id', v_admin, 'business_id', v_business, 'version_id', v_c.version_id, 'setup_request_id', v_req,
    'amount', v_c.price_each, 'estimate', nullif(btrim(coalesce(p->>'estimate', '')), ''), 'held_days', 14,
    'title', null));
  update ascend_quote
     set sponsor_contract_id = v_c.id,
         terms = coalesce(terms, '{}'::text[])
                 || ('Paid for by ' || v_inst.name || ' (' || v_c.programme || '). There is nothing for you to pay.')::text
                 || ('When it ends: ' || v_c.transition)::text
   where id = (v_quote->>'id')::uuid
  returning * into v_q;
  insert into sponsor_allocation (contract_id, business_id, quote_id, allocated_by)
  values (v_c.id, v_business, v_q.id, v_admin)
  returning * into v_a;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_business, v_admin, 'sponsor.package_given', 'sponsor_allocation', v_a.id,
          jsonb_build_object('contract', v_c.reference, 'quote', v_q.reference, 'amount', v_q.amount));
  return jsonb_build_object('allocation_id', v_a.id, 'quote_id', v_q.id, 'reference', v_q.reference, 'amount', v_q.amount);
end;
$fn$;

create or replace function withdraw_sponsored_offer(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_reason text := btrim(coalesce(p->>'reason', ''));
  v_a sponsor_allocation%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_a from sponsor_allocation where id = (p->>'allocation_id')::uuid for update;
  if not found then
    raise exception 'sponsor_offer_not_found';
  end if;
  if v_a.status <> 'offered' then
    raise exception 'sponsor_offer_not_open';
  end if;
  if char_length(v_reason) not between 8 and 300 then
    raise exception 'say_why';
  end if;
  update ascend_quote set status = 'cancelled' where id = v_a.quote_id and status = 'open';
  update sponsor_allocation set status = 'withdrawn', withdrawn_at = now(), withdraw_reason = v_reason
   where id = v_a.id returning * into v_a;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_a.business_id, v_admin, 'sponsor.offer_withdrawn', 'sponsor_allocation', v_a.id, jsonb_build_object('reason', v_reason));
  return to_jsonb(v_a);
end;
$fn$;

-- The owner accepts the package a sponsor pays for.
create or replace function accept_sponsored_quote(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_q ascend_quote%rowtype;
  v_c sponsor_contract%rowtype;
  v_a sponsor_allocation%rowtype;
  v_f jsonb;
  v_order ascend_order%rowtype;
  v_settled jsonb;
  v_sets text[];
  v_sp uuid;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  select * into v_q from ascend_quote where id = (p->>'quote_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'quote_not_found';
  end if;
  if v_q.sponsor_contract_id is null then
    raise exception 'quote_not_sponsored';
  end if;
  if v_q.status <> 'open' then
    raise exception 'quote_not_open: %', v_q.status;
  end if;
  if v_q.held_until <= now() then
    raise exception 'quote_expired';
  end if;
  select * into v_c from sponsor_contract where id = v_q.sponsor_contract_id for update;
  select * into v_a from sponsor_allocation where quote_id = v_q.id and status = 'offered' for update;
  if not found then
    raise exception 'sponsor_offer_not_open';
  end if;
  -- Held when it was given; checked again, money before access.
  v_f := sponsor_contract_figures(v_c.id);
  if (v_f->>'spent')::numeric + v_q.amount > (v_f->>'received')::numeric then
    raise exception 'sponsor_funds_short: %', (v_f->>'received')::numeric - (v_f->>'spent')::numeric;
  end if;

  insert into ascend_order (business_id, reference, kind, price_book_entry_id, description, amount, currency_code,
                            requested_by, quote_id)
  values (v_business, ascend_order_reference(), 'purchase', v_q.price_book_entry_id, v_q.description,
          v_q.amount, v_q.currency_code, v_actor, v_q.id)
  returning * into v_order;
  update ascend_quote set status = 'accepted', accepted_at = now(), accepted_by = v_actor, funding = 'sponsor', order_id = v_order.id
   where id = v_q.id;
  v_settled := settle_ascend_order(v_order.id, 'sponsor', v_c.reference, null);
  update sponsor_allocation set status = 'accepted', accepted_at = now(), order_id = v_order.id where id = v_a.id;

  -- The sponsorship as 0025 keeps it: who funds what, and the plan for the end.
  select coalesce(array_agg(distinct l->>'product_set_key') filter (where l->>'product_set_key' is not null), '{}')
    into v_sets from jsonb_array_elements(v_q.lines) l;
  select id into v_sp from sponsorship where business_id = v_business and institution_id = v_c.institution_id
     and cohort_id is null and status = 'active' limit 1;
  if v_sp is null then
    insert into sponsorship (institution_id, business_id, funded_product_sets, transition_plan)
    values (v_c.institution_id, v_business, v_sets, jsonb_build_object('contract', v_c.reference, 'says', v_c.transition));
  else
    update sponsorship set funded_product_sets = (select array_agg(distinct x) from unnest(funded_product_sets || v_sets) x),
                           transition_plan = jsonb_build_object('contract', v_c.reference, 'says', v_c.transition)
     where id = v_sp;
  end if;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'sponsor.package_accepted', 'ascend_quote', v_q.id,
          jsonb_build_object('reference', v_q.reference, 'order', v_order.reference, 'contract', v_c.reference, 'amount', v_q.amount));
  return jsonb_build_object('order_id', v_order.id, 'reference', v_order.reference, 'delivery', v_settled->>'delivery');
end;
$fn$;

-- Money for a sponsored package is settled with the sponsor, not refunded to the owner.
create or replace function sponsored_no_refund()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if tg_table_name = 'package_line_refund' then
    if exists (select 1 from package_line l join ascend_order o on o.id = l.order_id
                where l.id = new.line_id and o.paid_with = 'sponsor') then
      raise exception 'sponsored_no_refund';
    end if;
  elsif old.refunded_at is null and new.refunded_at is not null and old.paid_with = 'sponsor' then
    raise exception 'sponsored_no_refund';
  end if;
  return new;
end;
$fn$;
drop trigger if exists sponsored_no_refund on package_line_refund;
create trigger sponsored_no_refund before insert on package_line_refund
  for each row execute function sponsored_no_refund();
drop trigger if exists sponsored_no_refund on ascend_order;
create trigger sponsored_no_refund before update of refunded_at on ascend_order
  for each row execute function sponsored_no_refund();

-- pay_ascend_quote (0188), refusing a sponsored quote. Unchanged otherwise.
create or replace function pay_ascend_quote(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_funding text := coalesce(nullif(p->>'funding', ''), 'direct');
  v_quote ascend_quote%rowtype;
  v_waiting ascend_order%rowtype;
  v_order ascend_order%rowtype;
  v_pots jsonb;
  v_entry uuid;
  v_settled jsonb;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  if v_funding not in ('balance', 'direct') then
    raise exception 'funding_unknown';
  end if;

  select * into v_quote from ascend_quote
   where id = (p->>'quote_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'quote_not_found';
  end if;
  if v_quote.status <> 'open' then
    raise exception 'quote_not_open: %', v_quote.status;
  end if;
  if v_quote.held_until <= now() then
    raise exception 'quote_expired';
  end if;
  -- 0195: a sponsor pays a sponsored package; the owner accepts it instead.
  if v_quote.sponsor_contract_id is not null then
    raise exception 'quote_sponsored';
  end if;

  select * into v_waiting from ascend_order
   where business_id = v_business and price_book_entry_id = v_quote.price_book_entry_id and status = 'waiting'
     -- Every package and change shares one price book entry (0186, 0188):
     -- only an order for this very quote is reused, never another package's.
     and (v_quote.package_version_id is null or quote_id = v_quote.id)
   for update;

  if v_funding = 'direct' then
    if found then
      -- A payment already under way keeps its order and its amount.
      if v_waiting.online_status in ('started', 'needs_a_person') then
        raise exception 'order_waiting: %', v_waiting.reference;
      end if;
      update ascend_order
         set amount = v_quote.amount, description = v_quote.description, quote_id = v_quote.id, requested_at = now()
       where id = v_waiting.id
      returning * into v_order;
    else
      insert into ascend_order (business_id, reference, kind, price_book_entry_id, description, amount, currency_code,
                                requested_by, quote_id)
      values (v_business, ascend_order_reference(), 'purchase', v_quote.price_book_entry_id, v_quote.description,
              v_quote.amount, v_quote.currency_code, v_actor, v_quote.id)
      returning * into v_order;
    end if;
    update ascend_quote set status = 'accepted', accepted_at = now(), accepted_by = v_actor, funding = 'direct', order_id = v_order.id
     where id = v_quote.id;
    insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
    values (v_business, v_actor, 'ascend_quote.accepted', 'ascend_quote', v_quote.id,
            jsonb_build_object('reference', v_quote.reference, 'order', v_order.reference, 'funding', 'direct', 'amount', v_order.amount));
    return jsonb_build_object('order_id', v_order.id, 'reference', v_order.reference, 'amount', v_order.amount,
                              'funding', 'direct', 'paid', false);
  end if;

  -- From the Balance. One spend at a time per business, so two taps or two
  -- devices cannot spend the same money twice.
  perform pg_advisory_xact_lock(hashtext('balance:' || v_business::text));

  if found then
    if v_waiting.online_status in ('started', 'needs_a_person') then
      raise exception 'order_waiting: %', v_waiting.reference;
    end if;
    update ascend_order set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Paid from the Balance instead'
     where id = v_waiting.id;
  end if;

  v_pots := balance_pots(v_business);
  if (v_pots->>'own_available')::numeric < v_quote.amount then
    raise exception 'balance_short: %', v_pots->>'own_available';
  end if;

  insert into ascend_order (business_id, reference, kind, price_book_entry_id, description, amount, currency_code,
                            requested_by, quote_id)
  values (v_business, ascend_order_reference(), 'purchase', v_quote.price_book_entry_id, v_quote.description,
          v_quote.amount, v_quote.currency_code, v_actor, v_quote.id)
  returning * into v_order;

  insert into balance_entry (business_id, kind, amount, currency_code, service_key, source_entity_type, source_entity_id)
  values (v_business, 'deduction', -v_quote.amount, v_quote.currency_code, 'billing.' || v_quote.sku, 'ascend_order', v_order.id)
  returning id into v_entry;
  update ascend_order set balance_entry_id = v_entry where id = v_order.id;

  v_settled := settle_ascend_order(v_order.id, 'balance', v_order.reference, null);

  update ascend_quote set status = 'accepted', accepted_at = now(), accepted_by = v_actor, funding = 'balance', order_id = v_order.id
   where id = v_quote.id;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'ascend_quote.paid_from_balance', 'ascend_quote', v_quote.id,
          jsonb_build_object('reference', v_quote.reference, 'order', v_order.reference, 'amount', v_quote.amount,
                             'balance_entry', v_entry));

  return jsonb_build_object('order_id', v_order.id, 'reference', v_order.reference, 'amount', v_order.amount,
                            'funding', 'balance', 'paid', true, 'delivery', v_settled->>'delivery');
end;
$fn$;

-- package_start_line (0193): a sponsored package's passes are sponsorships. Unchanged otherwise.
create or replace function package_start_line(p_line uuid, p_reason text, p_purchase uuid default null)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_line package_line%rowtype;
  v_purchase uuid := p_purchase;
  v_until timestamptz;
  v_credited boolean := false;
  v_ent uuid;
  v_places uuid[];
begin
  select * into v_line from package_line where id = p_line for update;
  if not found or v_line.kind <> 'pass' or v_line.status <> 'waiting' then
    return null;
  end if;
  if v_purchase is null then
    select purchase_id into v_purchase from ascend_order where id = v_line.order_id;
  end if;
  select (q.lines -> (v_line.line_no - 1)) ? 'credited_until',
         case when jsonb_typeof((q.lines -> (v_line.line_no - 1)) -> 'places') = 'array'
              then array(select jsonb_array_elements_text((q.lines -> (v_line.line_no - 1)) -> 'places')::uuid) end
    into v_credited, v_places
    from ascend_quote q where q.id = v_line.quote_id;
  select max(e.expires_at) into v_until
    from entitlement e
   where e.business_id = v_line.business_id and e.product_set_key = v_line.product_set_key
     and e.source in ('purchase', 'sponsorship') and e.status in ('active', 'grace') and e.expires_at > now()
     and (e.location_ids is null or (v_places is not null and v_places <@ e.location_ids));
  insert into entitlement (business_id, product_set_key, source, purchase_id, status, capacity, grant_reason,
                           starts_at, expires_at, location_ids)
  values (v_line.business_id, v_line.product_set_key,
          -- 0195: a package a sponsor paid for is a sponsorship, as the Balance and offers read it.
          case when exists (select 1 from ascend_order o join ascend_quote q on q.id = o.quote_id
                            where o.id = v_line.order_id and q.sponsor_contract_id is not null)
               then 'sponsorship'::entitlement_source else 'purchase'::entitlement_source end,
          v_purchase, 'active', v_line.capacity,
          'package: ' || v_line.label, now(),
          case when coalesce(v_credited, false)
               then greatest(now() + (v_line.duration_days || ' days')::interval, coalesce(v_until, now()))
               else coalesce(v_until, now()) + (v_line.duration_days || ' days')::interval end,
          v_places)
  returning id into v_ent;
  update package_line
     set status = 'active', started_at = now(), start_reason = p_reason, entitlement_id = v_ent, updated_at = now()
   where id = v_line.id;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_line.business_id, null, 'package.part_started', 'package_line', v_line.id,
          jsonb_build_object('label', v_line.label, 'sku', v_line.sku, 'reason', p_reason, 'entitlement', v_ent,
                             'credited', coalesce(v_credited, false), 'places', v_places));
  return v_ent;
end;
$fn$;

revoke all on function sponsor_contract_figures(uuid) from public, anon, authenticated;
revoke all on function create_sponsor_contract(jsonb) from public, anon, authenticated;
revoke all on function record_sponsor_payment(jsonb) from public, anon, authenticated;
revoke all on function void_sponsor_payment(jsonb) from public, anon, authenticated;
revoke all on function allocate_sponsored_package(jsonb) from public, anon, authenticated;
revoke all on function withdraw_sponsored_offer(jsonb) from public, anon, authenticated;
revoke all on function accept_sponsored_quote(jsonb) from public, anon, authenticated;
revoke all on function pay_ascend_quote(jsonb) from public, anon, authenticated;
revoke all on function package_start_line(uuid, text, uuid) from public, anon, authenticated;
grant execute on function sponsor_contract_figures(uuid) to service_role;
grant execute on function create_sponsor_contract(jsonb) to service_role;
grant execute on function record_sponsor_payment(jsonb) to service_role;
grant execute on function void_sponsor_payment(jsonb) to service_role;
grant execute on function allocate_sponsored_package(jsonb) to service_role;
grant execute on function withdraw_sponsored_offer(jsonb) to service_role;
grant execute on function accept_sponsored_quote(jsonb) to service_role;
grant execute on function pay_ascend_quote(jsonb) to service_role;
