-- ---------------------------------------------------------------------------
-- 0216  Money: money in that is not a sale, bills beyond suppliers, and
--       receipt attachments (Ascend Money spec v1.0, sections 7, 9 and 7.2)
--
-- 1. Record money in (spec 7.1, 5.3 "Owner adds 500 personal capital",
--    MO17). Money that came into the business and is not a sale: money the
--    owner put in, a loan received, other income, money paid back to the
--    business. It is recorded money in on the cash basis and nothing else:
--    never revenue, never a sale, never profit (no 'earned' fact is written).
--
--      other_money_in          the record itself (one row per entry)
--      financial_event kind    'other_money_in', basis cash, direction in,
--                              source 'money', verification
--                              merchant_declared. Every reader that counts
--                              sales or money received from customers
--                              filters on kind (revenue_earned,
--                              money_received), so none of them counts it.
--      financial_category      applies_to gains 'money_in', with four
--                              standard Ghana categories, keys prefixed
--                              'in.' so they never collide with an expense
--                              key in the (country, key) index.
--
--    record_money_in(p jsonb)
--      p: business_id, actor_membership_id, idempotency_key, amount,
--         category (an 'in.' key), method, received_on (date, Accra),
--         location_id (null = business-wide), from_name, reference, note,
--         confirm_duplicate (boolean).
--      Needs payments.view (owner, manager, accountant), as Record expense
--      (0205). Same refusals as 0205 for amount, date, place and key.
--      A likely duplicate (same amount, category and day already recorded)
--      is refused with 'possible_duplicate' until confirm_duplicate is true,
--      so a real second entry of the same value is still possible (7.2).
--
-- 2. Bills to pay, phase two (spec 9). A bill is money the business owes
--    and has not paid: rent, electricity, a repairer. Recording one moves
--    no money and writes nothing to financial_event (MO24). Paying it, in
--    full or in part, records money out once, as an expense in the bill's
--    category, on the day it was paid (as stock paid for later does, 0134).
--
--      bill            payee, category (an expense key, never stock: stock
--                      deliveries are received in Inventory), amount, issued
--                      and due day, place, reference, note, state
--                      (outstanding | disputed | cancelled), and when and why
--                      it was cancelled. Paid, part paid and overdue are
--                      worked out from payments and the due day, never
--                      stored.
--      bill_payment    one row per payment recorded against a bill.
--
--    record_bill(p)          business_id, actor_membership_id,
--                            idempotency_key, payee, category, amount,
--                            issued_on, due_on, location_id, reference, note,
--                            confirm_duplicate. payments.view. A bill to the
--                            same payee for the same amount still open, or an
--                            unpaid stock delivery from a supplier of that
--                            name for that amount, is 'possible_duplicate'
--                            until confirmed (9.1).
--    record_bill_payment(p)  business_id, actor_membership_id, bill_id,
--                            idempotency_key, amount, method, paid_on,
--                            reference. payments.view. The bill is locked
--                            while its balance is worked out, so two payments
--                            at once can never pay more than is owed (MO30).
--                            Refuses a cancelled bill and more than is owed.
--    set_bill_state(p)       business_id, actor_membership_id, bill_id,
--                            action (dispute | undispute | cancel), note.
--                            Dispute and undispute: payments.view. Cancel:
--                            owner or manager (approvals.decide), with a
--                            reason; what was already paid stays paid and
--                            stays in money out.
--    Every bill action writes audit_log (record_audit, 0077).
--
--    Historical as-of (spec 4.1, MO05, MO06): a bill keeps its issued day,
--    each payment its paid day and a cancelled bill its cancelled_at, so what
--    was owed on an earlier day can be worked out from these rows. Nothing
--    here is ever updated except state, its note and the cancel fields.
--
-- 3. Receipt attachments (spec 7.2, 9, MO27). A photo or PDF of a receipt,
--    kept private in the storage bucket 'money-receipts' (no public read;
--    the server hands out short-lived signed links). Attaching a receipt
--    does not change how sure a record is: verification stays as it was.
--
--      money_attachment   owner_type (expense | bill | bill_payment |
--                         other_money_in), owner_id, storage_path,
--                         media_type (jpeg, webp, png, pdf), bytes, who and
--                         when; removed_at and removed_by when taken off.
--    attach_money_receipt(p)  business_id, actor_membership_id, owner_type,
--                             owner_id, storage_path, media_type, bytes.
--                             payments.view; the record must belong to the
--                             business (and to the member's places, when
--                             they are limited to some); at most five on one
--                             record; the path must sit in the business's
--                             own folder.
--    remove_money_receipt(p)  business_id, actor_membership_id,
--                             attachment_id. payments.view. Returns the path
--                             so the server can delete the file.
--
-- 4. The accountant export (financial_export, 0104) says "Money in, not a
--    sale" for the new kind and gives money in and bill payments a reference.
--
-- Tables and columns read: financial_event (0100, 0101, 0103),
-- financial_category (0101), business_membership (id, business_id,
-- location_scope), location (id, business_id), expense (id, business_id,
-- location_id), stock_receipt (id, business_id, supplier_id, supplier_name,
-- total_cost, 0125/0132), supplier (id, name, 0054),
-- require_permission (0081), record_audit (0077),
-- financial_category_for (0101), storage.buckets (Supabase).
-- Safe to run twice.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- The new kind and source on financial_event (kinds as in 0101, plus one).
-- ---------------------------------------------------------------------------
-- Whatever the live checks on kind and source are called, they go, so the
-- old list can never sit beside the new one and refuse the new values.
do $do$
declare
  r record;
begin
  for r in select conname from pg_constraint
            where conrelid = 'public.financial_event'::regclass and contype = 'c'
              and (pg_get_constraintdef(oid) ~ '\(kind\s*=\s*ANY' or pg_get_constraintdef(oid) ~ '\(source\s*=\s*ANY')
  loop
    execute format('alter table public.financial_event drop constraint %I', r.conname);
  end loop;
  for r in select conname from pg_constraint
            where conrelid = 'public.financial_category'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ~ '\(applies_to\s*=\s*ANY'
  loop
    execute format('alter table public.financial_category drop constraint %I', r.conname);
  end loop;
end
$do$;
alter table financial_event drop constraint if exists financial_event_kind_check;
alter table financial_event add constraint financial_event_kind_check check (kind in (
  'revenue_earned', 'revenue_refunded', 'credit_given', 'sale_reversed', 'goods_returned',
  'money_received', 'payment_reversed', 'refund_paid',
  'expense', 'till_expense', 'provider_fee', 'settlement_received',
  'other_money_in'));
alter table financial_event drop constraint if exists financial_event_source_check;
alter table financial_event add constraint financial_event_source_check check (source in (
  'pos', 'shop', 'services', 'documents', 'payments', 'office', 'inventory', 'procurement', 'money'));

-- ---------------------------------------------------------------------------
-- Money-in categories.
-- ---------------------------------------------------------------------------
alter table financial_category drop constraint if exists financial_category_applies_to_check;
alter table financial_category add constraint financial_category_applies_to_check
  check (applies_to in ('expense', 'revenue', 'money_in'));

insert into financial_category (key, label, applies_to, country_code, sort_order) values
  ('in.owner_capital', 'Money the owner put in',          'money_in', 'GH', 10),
  ('in.loan',          'Loan received',                   'money_in', 'GH', 20),
  ('in.other_income',  'Other income',                    'money_in', 'GH', 30),
  ('in.money_back',    'Money paid back to the business', 'money_in', 'GH', 40)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 1. Money in that is not a sale.
-- ---------------------------------------------------------------------------
create table if not exists other_money_in (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  amount numeric(14,2) not null check (amount > 0),
  currency_code text not null default 'GHS',
  category text not null,
  method text not null check (method in ('cash', 'mobile_money', 'bank_transfer', 'card', 'other')),
  received_on date not null,
  location_id uuid references location(id),
  from_name text,
  reference text,
  note text,
  idempotency_key text not null,
  recorded_by uuid references business_membership(id),
  created_at timestamptz not null default now()
);
create unique index if not exists other_money_in_once on other_money_in (business_id, idempotency_key);
create index if not exists other_money_in_business on other_money_in (business_id, received_on);
alter table other_money_in enable row level security;
revoke all on other_money_in from anon, authenticated;

-- The moment a fact dated by day happened: now for today, noon Accra for an
-- earlier day (as 0205).
create or replace function money_day_at(p_day date)
returns timestamptz
language sql stable
set search_path = public, pg_temp
as $fn$
  select case when p_day = (now() at time zone 'Africa/Accra')::date then now()
              else (p_day::timestamp + time '12:00') at time zone 'Africa/Accra' end
$fn$;

-- The member's places check shared by every action here: a member limited to
-- some places acts only for those places, never business-wide.
create or replace function money_place_allowed(p_actor uuid, p_business uuid, p_location uuid)
returns void
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_scope uuid[];
begin
  if p_location is not null and not exists (select 1 from location where id = p_location and business_id = p_business) then
    raise exception 'location_not_found';
  end if;
  select location_scope into v_scope from business_membership where id = p_actor;
  if v_scope is not null and cardinality(v_scope) > 0 and (p_location is null or not (p_location = any(v_scope))) then
    raise exception 'location_not_allowed';
  end if;
end
$fn$;

create or replace function money_amount(p_text text)
returns numeric
language plpgsql immutable
set search_path = public, pg_temp
as $fn$
declare
  v numeric;
begin
  begin
    v := p_text::numeric;
  exception when others then
    raise exception 'invalid_amount';
  end;
  if v is null or v <= 0 or v > 100000000 or v * 100 <> trunc(v * 100) then
    raise exception 'invalid_amount';
  end if;
  return v;
end
$fn$;

create or replace function money_day(p_text text, p_field text)
returns date
language plpgsql stable
set search_path = public, pg_temp
as $fn$
declare
  v_today date := (now() at time zone 'Africa/Accra')::date;
  v date;
begin
  begin
    v := coalesce(nullif(p_text, '')::date, v_today);
  exception when others then
    raise exception 'invalid_date';
  end;
  if v > v_today then raise exception 'date_in_future'; end if;
  if v < v_today - 366 then raise exception 'date_too_old'; end if;
  return v;
end
$fn$;

create or replace function record_money_in(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := nullif(p->>'business_id', '')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_key text := nullif(btrim(coalesce(p->>'idempotency_key', '')), '');
  v_method text := nullif(btrim(coalesce(p->>'method', '')), '');
  v_category text := nullif(btrim(coalesce(p->>'category', '')), '');
  v_loc uuid := nullif(p->>'location_id', '')::uuid;
  v_from text := left(nullif(btrim(coalesce(p->>'from_name', '')), ''), 120);
  v_ref text := left(nullif(btrim(coalesce(p->>'reference', '')), ''), 80);
  v_note text := left(nullif(btrim(coalesce(p->>'note', '')), ''), 500);
  v_confirm boolean := coalesce((p->>'confirm_duplicate')::boolean, false);
  v_amount numeric;
  v_day date;
  v_old other_money_in%rowtype;
  v_id uuid;
begin
  perform require_permission(v_actor, v_business, array['payments.view']);
  if v_key is null or length(v_key) > 80 then raise exception 'idempotency_key_required'; end if;
  v_amount := money_amount(p->>'amount');

  select * into v_old from other_money_in where business_id = v_business and idempotency_key = v_key;
  if found then
    if v_old.amount <> v_amount then raise exception 'idempotency_key_reused'; end if;
    return jsonb_build_object('money_in_id', v_old.id, 'already', true);
  end if;

  if v_method is null or v_method not in ('cash', 'mobile_money', 'bank_transfer', 'card', 'other') then
    raise exception 'payment_method_required';
  end if;
  if v_category is null or not exists (
    select 1 from financial_category c
     where c.key = v_category and c.applies_to = 'money_in' and c.active
       and (c.business_id = v_business
            or (c.business_id is null
                and c.country_code = coalesce((select country_code from business where id = v_business), 'GH')))) then
    raise exception 'money_in_category_required';
  end if;
  v_day := money_day(p->>'received_on', 'received_on');
  perform money_place_allowed(v_actor, v_business, v_loc);

  if not v_confirm and exists (
    select 1 from other_money_in
     where business_id = v_business and amount = v_amount and category = v_category and received_on = v_day) then
    raise exception 'possible_duplicate';
  end if;

  insert into other_money_in (business_id, amount, category, method, received_on, location_id, from_name,
                              reference, note, idempotency_key, recorded_by)
  values (v_business, v_amount, v_category, v_method, v_day, v_loc, v_from, v_ref, v_note, v_key, v_actor)
  returning id into v_id;

  insert into financial_event (business_id, source, source_type, source_id, kind, basis, direction, amount,
                               currency_code, category, location_id, counterparty, method, verification,
                               occurred_at, detail)
  values (v_business, 'money', 'other_money_in', v_id, 'other_money_in', 'cash', 'in', v_amount, 'GHS',
          v_category, v_loc, v_from, v_method, 'merchant_declared', money_day_at(v_day),
          jsonb_strip_nulls(jsonb_build_object('business_date', v_day, 'note', v_note, 'reference', v_ref,
                                               'recorded_by', v_actor, 'recorded_in', 'money', 'not_revenue', true)))
  on conflict (source_type, source_id, kind) do nothing;

  perform record_audit(jsonb_build_object(
    'business_id', v_business, 'actor_membership_id', v_actor, 'action', 'money.money_in_recorded',
    'entity_type', 'other_money_in', 'entity_id', v_id,
    'after', jsonb_build_object('amount', v_amount, 'category', v_category, 'method', v_method, 'received_on', v_day)));

  return jsonb_build_object('money_in_id', v_id, 'already', false);
end
$fn$;

-- ---------------------------------------------------------------------------
-- 2. Bills.
-- ---------------------------------------------------------------------------
create table if not exists bill (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  payee text not null,
  category text not null,
  amount numeric(14,2) not null check (amount > 0),
  currency_code text not null default 'GHS',
  issued_on date not null,
  due_on date,
  location_id uuid references location(id),
  reference text,
  note text,
  state text not null default 'outstanding' check (state in ('outstanding', 'disputed', 'cancelled')),
  state_note text,
  cancelled_at timestamptz,
  cancelled_by uuid references business_membership(id),
  idempotency_key text not null,
  created_by uuid references business_membership(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bill_due_after_issue check (due_on is null or due_on >= issued_on),
  constraint bill_cancel_has_time check ((state = 'cancelled') = (cancelled_at is not null))
);
create unique index if not exists bill_once on bill (business_id, idempotency_key);
create index if not exists bill_business_open on bill (business_id, due_on) where state <> 'cancelled';
alter table bill enable row level security;
revoke all on bill from anon, authenticated;

create table if not exists bill_payment (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  bill_id uuid not null references bill(id),
  amount numeric(14,2) not null check (amount > 0),
  method text not null check (method in ('cash', 'mobile_money', 'bank_transfer', 'card', 'other')),
  paid_on date not null,
  reference text,
  idempotency_key text not null,
  recorded_by uuid references business_membership(id),
  created_at timestamptz not null default now()
);
create unique index if not exists bill_payment_once on bill_payment (business_id, idempotency_key);
create index if not exists bill_payment_bill on bill_payment (bill_id);
alter table bill_payment enable row level security;
revoke all on bill_payment from anon, authenticated;

create or replace function record_bill(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := nullif(p->>'business_id', '')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_key text := nullif(btrim(coalesce(p->>'idempotency_key', '')), '');
  v_payee text := left(nullif(btrim(coalesce(p->>'payee', '')), ''), 120);
  v_loc uuid := nullif(p->>'location_id', '')::uuid;
  v_ref text := left(nullif(btrim(coalesce(p->>'reference', '')), ''), 80);
  v_note text := left(nullif(btrim(coalesce(p->>'note', '')), ''), 500);
  v_confirm boolean := coalesce((p->>'confirm_duplicate')::boolean, false);
  v_amount numeric;
  v_issued date;
  v_due date;
  v_category text;
  v_old bill%rowtype;
  v_id uuid;
begin
  perform require_permission(v_actor, v_business, array['payments.view']);
  if v_key is null or length(v_key) > 80 then raise exception 'idempotency_key_required'; end if;
  v_amount := money_amount(p->>'amount');

  select * into v_old from bill where business_id = v_business and idempotency_key = v_key;
  if found then
    if v_old.amount <> v_amount then raise exception 'idempotency_key_reused'; end if;
    return jsonb_build_object('bill_id', v_old.id, 'already', true);
  end if;

  if v_payee is null then raise exception 'payee_required'; end if;
  if nullif(btrim(coalesce(p->>'category', '')), '') is null then raise exception 'category_required'; end if;
  v_category := financial_category_for(v_business, p->>'category');
  if v_category = 'stock_purchases' then raise exception 'stock_goes_through_inventory'; end if;
  v_issued := money_day(p->>'issued_on', 'issued_on');
  begin
    v_due := nullif(p->>'due_on', '')::date;
  exception when others then
    raise exception 'invalid_due_date';
  end;
  if v_due is not null and v_due < v_issued then raise exception 'due_before_issue'; end if;
  if v_due is not null and v_due > v_issued + 731 then raise exception 'invalid_due_date'; end if;
  perform money_place_allowed(v_actor, v_business, v_loc);

  if not v_confirm then
    if exists (
      select 1 from bill b
       where b.business_id = v_business and b.state <> 'cancelled' and b.amount = v_amount
         and lower(b.payee) = lower(v_payee)
         and b.amount > coalesce((select sum(x.amount) from bill_payment x where x.bill_id = b.id), 0)) then
      raise exception 'possible_duplicate: bill';
    end if;
    if exists (
      select 1 from stock_receipt r
       where r.business_id = v_business and r.total_cost = v_amount
         and lower(btrim(coalesce((select s.name from supplier s where s.id = r.supplier_id), r.supplier_name, ''))) = lower(v_payee)
         -- Unpaid: no money out for it yet (stock_receipt is append-only,
         -- so a delivery paid later keeps paid = false; 0134).
         and not exists (select 1 from financial_event e
                          where e.source_type = 'stock_receipt' and e.source_id = r.id and e.kind = 'expense')) then
      raise exception 'possible_duplicate: stock_delivery';
    end if;
  end if;

  insert into bill (business_id, payee, category, amount, issued_on, due_on, location_id, reference, note,
                    idempotency_key, created_by)
  values (v_business, v_payee, v_category, v_amount, v_issued, v_due, v_loc, v_ref, v_note, v_key, v_actor)
  returning id into v_id;

  perform record_audit(jsonb_build_object(
    'business_id', v_business, 'actor_membership_id', v_actor, 'action', 'money.bill_recorded',
    'entity_type', 'bill', 'entity_id', v_id,
    'after', jsonb_build_object('payee', v_payee, 'amount', v_amount, 'category', v_category,
                                'issued_on', v_issued, 'due_on', v_due)));

  return jsonb_build_object('bill_id', v_id, 'already', false);
end
$fn$;

create or replace function record_bill_payment(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := nullif(p->>'business_id', '')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_bill_id uuid := nullif(p->>'bill_id', '')::uuid;
  v_key text := nullif(btrim(coalesce(p->>'idempotency_key', '')), '');
  v_method text := nullif(btrim(coalesce(p->>'method', '')), '');
  v_ref text := left(nullif(btrim(coalesce(p->>'reference', '')), ''), 80);
  v_amount numeric;
  v_day date;
  v_bill bill%rowtype;
  v_old bill_payment%rowtype;
  v_paid numeric;
  v_id uuid;
begin
  perform require_permission(v_actor, v_business, array['payments.view']);
  if v_key is null or length(v_key) > 80 then raise exception 'idempotency_key_required'; end if;
  v_amount := money_amount(p->>'amount');

  select * into v_old from bill_payment where business_id = v_business and idempotency_key = v_key;
  if found then
    if v_old.amount <> v_amount or v_old.bill_id is distinct from v_bill_id then raise exception 'idempotency_key_reused'; end if;
    return jsonb_build_object('bill_payment_id', v_old.id, 'already', true);
  end if;

  -- Locked: a second payment at the same moment waits and then sees this one.
  select * into v_bill from bill where id = v_bill_id and business_id = v_business for update;
  if not found then raise exception 'bill_not_found'; end if;
  if v_bill.state = 'cancelled' then raise exception 'bill_cancelled'; end if;
  perform money_place_allowed(v_actor, v_business, v_bill.location_id);
  if v_method is null or v_method not in ('cash', 'mobile_money', 'bank_transfer', 'card', 'other') then
    raise exception 'payment_method_required';
  end if;
  v_day := money_day(p->>'paid_on', 'paid_on');

  select coalesce(sum(amount), 0) into v_paid from bill_payment where bill_id = v_bill.id;
  if v_amount > v_bill.amount - v_paid then raise exception 'more_than_owed'; end if;

  insert into bill_payment (business_id, bill_id, amount, method, paid_on, reference, idempotency_key, recorded_by)
  values (v_business, v_bill.id, v_amount, v_method, v_day, v_ref, v_key, v_actor)
  returning id into v_id;

  insert into financial_event (business_id, source, source_type, source_id, kind, basis, direction, amount,
                               currency_code, category, location_id, counterparty, method, verification,
                               occurred_at, detail)
  values (v_business, 'money', 'bill_payment', v_id, 'expense', 'cash', 'out', v_amount, v_bill.currency_code,
          v_bill.category, v_bill.location_id, v_bill.payee, v_method, 'merchant_declared', money_day_at(v_day),
          jsonb_strip_nulls(jsonb_build_object('business_date', v_day, 'bill_id', v_bill.id,
                                               'reference', coalesce(v_ref, v_bill.reference),
                                               'recorded_by', v_actor, 'recorded_in', 'money', 'paid_later', true)))
  on conflict (source_type, source_id, kind) do nothing;

  update bill set updated_at = now() where id = v_bill.id;

  perform record_audit(jsonb_build_object(
    'business_id', v_business, 'actor_membership_id', v_actor, 'action', 'money.bill_paid',
    'entity_type', 'bill', 'entity_id', v_bill.id,
    'after', jsonb_build_object('bill_payment_id', v_id, 'amount', v_amount, 'method', v_method, 'paid_on', v_day,
                                'left_to_pay', v_bill.amount - v_paid - v_amount)));

  return jsonb_build_object('bill_payment_id', v_id, 'left_to_pay', v_bill.amount - v_paid - v_amount, 'already', false);
end
$fn$;

create or replace function set_bill_state(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := nullif(p->>'business_id', '')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_action text := p->>'action';
  v_note text := left(nullif(btrim(coalesce(p->>'note', '')), ''), 500);
  v_bill bill%rowtype;
  v_next text;
begin
  if v_action is null or v_action not in ('dispute', 'undispute', 'cancel') then raise exception 'unknown_action'; end if;
  perform require_permission(v_actor, v_business,
    case when v_action = 'cancel' then array['approvals.decide'] else array['payments.view'] end);
  select * into v_bill from bill where id = nullif(p->>'bill_id', '')::uuid and business_id = v_business for update;
  if not found then raise exception 'bill_not_found'; end if;
  perform money_place_allowed(v_actor, v_business, v_bill.location_id);
  if v_bill.state = 'cancelled' then raise exception 'bill_cancelled'; end if;

  if v_action = 'cancel' then
    if v_note is null or length(v_note) < 5 then raise exception 'reason_required'; end if;
    update bill set state = 'cancelled', state_note = v_note, cancelled_at = now(), cancelled_by = v_actor, updated_at = now()
     where id = v_bill.id;
    v_next := 'cancelled';
  elsif v_action = 'dispute' then
    update bill set state = 'disputed', state_note = v_note, updated_at = now() where id = v_bill.id;
    v_next := 'disputed';
  else
    update bill set state = 'outstanding', state_note = v_note, updated_at = now() where id = v_bill.id;
    v_next := 'outstanding';
  end if;

  perform record_audit(jsonb_build_object(
    'business_id', v_business, 'actor_membership_id', v_actor, 'action', 'money.bill_' || v_next,
    'entity_type', 'bill', 'entity_id', v_bill.id, 'reason', v_note,
    'before', jsonb_build_object('state', v_bill.state), 'after', jsonb_build_object('state', v_next)));

  return jsonb_build_object('bill_id', v_bill.id, 'state', v_next);
end
$fn$;

-- ---------------------------------------------------------------------------
-- 3. Receipt attachments.
-- ---------------------------------------------------------------------------
create table if not exists money_attachment (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  owner_type text not null check (owner_type in ('expense', 'bill', 'bill_payment', 'other_money_in')),
  owner_id uuid not null,
  storage_path text not null unique,
  media_type text not null check (media_type in ('image/jpeg', 'image/webp', 'image/png', 'application/pdf')),
  bytes int not null check (bytes > 0 and bytes <= 5000000),
  uploaded_by uuid references business_membership(id),
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references business_membership(id)
);
create index if not exists money_attachment_owner on money_attachment (business_id, owner_type, owner_id) where removed_at is null;
alter table money_attachment enable row level security;
revoke all on money_attachment from anon, authenticated;

create or replace function attach_money_receipt(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := nullif(p->>'business_id', '')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_type text := p->>'owner_type';
  v_owner uuid := nullif(p->>'owner_id', '')::uuid;
  v_path text := nullif(btrim(coalesce(p->>'storage_path', '')), '');
  v_media text := p->>'media_type';
  v_bytes int;
  v_loc uuid;
  v_found boolean;
  v_id uuid;
begin
  perform require_permission(v_actor, v_business, array['payments.view']);
  if v_type is null or v_type not in ('expense', 'bill', 'bill_payment', 'other_money_in') then raise exception 'unknown_record'; end if;
  if v_path is null or v_path not like v_business::text || '/%' or v_path like '%..%' then raise exception 'invalid_path'; end if;
  if v_media is null or v_media not in ('image/jpeg', 'image/webp', 'image/png', 'application/pdf') then raise exception 'unsupported_file'; end if;
  begin
    v_bytes := (p->>'bytes')::int;
  exception when others then
    raise exception 'unsupported_file';
  end;
  if v_bytes is null or v_bytes <= 0 or v_bytes > 5000000 then raise exception 'file_too_large'; end if;

  if v_type = 'expense' then
    select true, location_id into v_found, v_loc from expense where id = v_owner and business_id = v_business;
  elsif v_type = 'bill' then
    select true, location_id into v_found, v_loc from bill where id = v_owner and business_id = v_business;
  elsif v_type = 'bill_payment' then
    select true, b.location_id into v_found, v_loc from bill_payment x join bill b on b.id = x.bill_id
     where x.id = v_owner and x.business_id = v_business;
  else
    select true, location_id into v_found, v_loc from other_money_in where id = v_owner and business_id = v_business;
  end if;
  if not coalesce(v_found, false) then raise exception 'record_not_found'; end if;
  perform money_place_allowed(v_actor, v_business, v_loc);

  if (select count(*) from money_attachment
       where business_id = v_business and owner_type = v_type and owner_id = v_owner and removed_at is null) >= 5 then
    raise exception 'too_many_receipts';
  end if;

  insert into money_attachment (business_id, owner_type, owner_id, storage_path, media_type, bytes, uploaded_by)
  values (v_business, v_type, v_owner, v_path, v_media, v_bytes, v_actor)
  returning id into v_id;

  perform record_audit(jsonb_build_object(
    'business_id', v_business, 'actor_membership_id', v_actor, 'action', 'money.receipt_attached',
    'entity_type', v_type, 'entity_id', v_owner,
    'after', jsonb_build_object('attachment_id', v_id, 'media_type', v_media, 'bytes', v_bytes)));

  return jsonb_build_object('attachment_id', v_id);
end
$fn$;

create or replace function remove_money_receipt(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := nullif(p->>'business_id', '')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_a money_attachment%rowtype;
begin
  perform require_permission(v_actor, v_business, array['payments.view']);
  select * into v_a from money_attachment
   where id = nullif(p->>'attachment_id', '')::uuid and business_id = v_business and removed_at is null
   for update;
  if not found then raise exception 'receipt_not_found'; end if;
  update money_attachment set removed_at = now(), removed_by = v_actor where id = v_a.id;
  perform record_audit(jsonb_build_object(
    'business_id', v_business, 'actor_membership_id', v_actor, 'action', 'money.receipt_removed',
    'entity_type', v_a.owner_type, 'entity_id', v_a.owner_id,
    'before', jsonb_build_object('attachment_id', v_a.id, 'media_type', v_a.media_type)));
  return jsonb_build_object('attachment_id', v_a.id, 'storage_path', v_a.storage_path);
end
$fn$;

-- ---------------------------------------------------------------------------
-- financial_export (0104), with two counted substitutions: the words for
-- 'other_money_in' ("Money in, not a sale"), and a reference for money in and
-- for a bill payment (the reference typed, else a short id). Nothing else
-- changes; financial_export_csv reads it as before.
-- ---------------------------------------------------------------------------
create or replace function financial_export(p_business uuid, p_period date)
returns table (
  fact_id uuid, happened_on date, reported_period date, belongs_to_period date,
  kind text, kind_label text, basis text, direction text,
  amount numeric, signed_amount numeric, currency_code text,
  category text, category_label text,
  reference text, transaction_reference text,
  customer text, counterparty text, location text, method text,
  verification text, verification_label text, reverses_fact_id uuid, source text)
language sql stable security definer
set search_path = public, pg_temp
as $fn$
  select e.id,
         e.occurred_at::date,
         financial_event_period(e.reported_period, e.occurred_at),
         nullif(e.detail->>'belongs_to_period', '')::date,
         e.kind,
         case e.kind
           when 'revenue_earned' then 'Revenue earned'
           when 'revenue_refunded' then 'Revenue refunded'
           when 'credit_given' then 'Credit note'
           when 'sale_reversed' then 'Sale reversed'
           when 'goods_returned' then 'Goods returned'
           when 'money_received' then 'Money received'
           when 'payment_reversed' then 'Payment reversed'
           when 'refund_paid' then 'Refund paid'
           when 'expense' then 'Expense'
           when 'till_expense' then 'Paid out of the till'
           when 'provider_fee' then 'Provider fee'
           when 'settlement_received' then 'Payout to bank'
           when 'other_money_in' then 'Money in, not a sale'
           else e.kind end,
         e.basis, e.direction,
         e.amount,
         case when e.basis = 'transfer' then null
              when e.direction = 'in' then e.amount else -e.amount end,
         e.currency_code,
         e.category,
         coalesce((select c.label from financial_category c
                    where c.key = e.category and (c.business_id = e.business_id or c.business_id is null)
                    order by c.business_id nulls last limit 1), e.category),
         -- The fact's own reference.
         case e.source_type
           when 'commercial_transaction' then financial_reference(t.origin_type, t.origin_id)
           when 'commerce_adjustment' then
             (select case j.source_type
                       when 'document' then financial_reference('document', j.source_id)
                       when 'sale' then (select 'Receipt ' || s.receipt_number from sale s where s.id = j.source_id)
                       when 'payment' then (select 'Refund ' || coalesce(p.provider_reference, upper(left(p.id::text, 8)))
                                              from payment p where p.id = j.source_id)
                     end
                from commerce_adjustment j where j.id = e.source_id)
           when 'payment' then (select coalesce(p.provider_reference, 'Payment ' || upper(left(p.id::text, 8)))
                                  from payment p where p.id = e.source_id)
           when 'settlement' then (select 'Payout ' || s.provider_reference from settlement s where s.id = e.source_id)
           when 'expense' then 'Expense ' || upper(left(e.source_id::text, 8))
           when 'till_expense' then 'Till ' || coalesce(e.detail->>'reason', upper(left(e.source_id::text, 8)))
           when 'other_money_in' then coalesce(e.detail->>'reference', 'Money in ' || upper(left(e.source_id::text, 8)))
           when 'bill_payment' then coalesce(e.detail->>'reference', 'Bill ' || upper(left(coalesce(e.detail->>'bill_id', e.source_id::text), 8)))
         end,
         financial_reference(t.origin_type, t.origin_id),
         cu.display_name,
         e.counterparty,
         l.name,
         e.method,
         e.verification,
         case e.verification
           when 'merchant_declared' then 'Recorded by the business'
           when 'system_recorded' then 'Recorded by Ascend'
           when 'customer_confirmed' then 'Confirmed by the customer'
           when 'payment_verified' then 'Confirmed by the payment provider'
           when 'institution_verified' then 'Confirmed by an institution'
         end,
         e.reversal_of,
         e.source
    from financial_event e
    left join commercial_transaction t on t.id = e.transaction_id
    left join customer cu on cu.id = e.customer_id
    left join location l on l.id = e.location_id
   where e.business_id = p_business
     and financial_event_period(e.reported_period, e.occurred_at) = date_trunc('month', p_period)::date
   order by e.occurred_at, e.recorded_at, e.id
$fn$;

-- The private bucket for receipts. Only where Supabase storage exists.
do $do$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public)
    values ('money-receipts', 'money-receipts', false)
    on conflict (id) do nothing;
  end if;
end
$do$;

revoke all on function money_day_at(date) from public, anon, authenticated;
revoke all on function money_place_allowed(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function money_amount(text) from public, anon, authenticated;
revoke all on function money_day(text, text) from public, anon, authenticated;
revoke all on function record_money_in(jsonb) from public, anon, authenticated;
revoke all on function record_bill(jsonb) from public, anon, authenticated;
revoke all on function record_bill_payment(jsonb) from public, anon, authenticated;
revoke all on function set_bill_state(jsonb) from public, anon, authenticated;
revoke all on function attach_money_receipt(jsonb) from public, anon, authenticated;
revoke all on function remove_money_receipt(jsonb) from public, anon, authenticated;
grant execute on function money_day_at(date) to service_role;
grant execute on function money_place_allowed(uuid, uuid, uuid) to service_role;
grant execute on function money_amount(text) to service_role;
grant execute on function money_day(text, text) to service_role;
grant execute on function record_money_in(jsonb) to service_role;
grant execute on function record_bill(jsonb) to service_role;
grant execute on function record_bill_payment(jsonb) to service_role;
grant execute on function set_bill_state(jsonb) to service_role;
grant execute on function attach_money_receipt(jsonb) to service_role;
grant execute on function remove_money_receipt(jsonb) to service_role;
