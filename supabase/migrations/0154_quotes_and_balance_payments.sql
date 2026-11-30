-- ---------------------------------------------------------------------------
-- 0154  Quotes, paying from the Balance, and paid is not running (round 5, K1)
--
-- The commercial kit (Balance, Pricing and Entitlements v2.0, section 6 and
-- 8): a business is quoted before any money moves, the price is held for
-- seven days, and the quote says what is included, what it does not do,
-- and the free way to do it yourself.
--
-- 1. The price book carries each offer's terms, its free alternative, and
--    how it is delivered: it switches on when paid, it waits for the
--    owner's approval (workflows, K5), or Ascend prepares it.
-- 2. ascend_quote: the price, lines and terms held for a business until a
--    stated time. Opening the same offer again while a quote is held
--    returns that quote, at the held price, even if the book has changed.
-- 3. balance_pots: the Balance as the kit shows it. Own money, sponsored
--    credit (Discover only, used first), and what live campaigns have
--    reserved. Own money never expires; sponsored credit that has ended is
--    not spendable. Spending is not recorded against one pot, so the split
--    follows the stated rule: promotion uses sponsored credit first, and
--    the oldest credit first.
-- 4. pay_ascend_quote: pay a held quote from the Balance (own money only;
--    sponsored credit is for Discover) or directly, which makes the order
--    that MoMo, card or a transfer then pays (0149, 0153).
-- 5. ascend_order keeps payment and delivery apart: paid, then awaiting
--    the owner's approval, being prepared, running, or delivered. A
--    receipt never claims delivery.
--
-- Reads: price_book_entry (0005, 0149), ascend_order, settle_ascend_order
-- (0149, 0153), balance_entry, sponsorship (0005, 0025), discover_campaign
-- (0026, 0147), require_permission (0081), risk_admin_check (0111),
-- audit_log (0001).
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 1. Terms, the free alternative and delivery on the price book
-- ---------------------------------------------------------------------------
alter table price_book_entry
  add column if not exists terms text[] not null default '{}',
  add column if not exists free_alternative text,
  add column if not exists free_alternative_href text,
  add column if not exists delivery text not null default 'switches_on';

alter table price_book_entry drop constraint if exists price_book_entry_delivery_check;
alter table price_book_entry add constraint price_book_entry_delivery_check
  check (delivery in ('switches_on', 'needs_approval', 'prepared'));
alter table price_book_entry drop constraint if exists price_book_entry_free_href_check;
alter table price_book_entry add constraint price_book_entry_free_href_check
  check (free_alternative_href is null or free_alternative_href ~ '^/[a-z0-9/_?=&-]{0,120}$');

update price_book_entry
   set terms = array['Does not renew. We remind you 30 days before it ends.',
                     'If it ends, every document keeps its number and you keep all your records.',
                     'Business details, TIN, footer and signature areas stay free.'],
       free_alternative = 'Keep the Classic look for free',
       free_alternative_href = '/documents/look'
 where sku = 'documents_plus_12m';

update price_book_entry
   set terms = array['Does not renew. We remind you 30 days before it ends.',
                     'Roles, permissions and refund approvals stay free without it.',
                     'Buying again before it ends adds the time from its end date.'],
       free_alternative = 'Keep running your team with the free roles',
       free_alternative_href = '/team'
 where sku in ('team_ops_5', 'team_ops_15', 'team_ops_30');

update price_book_entry
   set terms = array['Does not renew. We remind you 30 days before it ends.',
                     'Stock, expiry dates and warnings at each place stay free.',
                     'Buying again before it ends adds the time from its end date.'],
       free_alternative = 'Keep counting stock at each place for free',
       free_alternative_href = '/inventory'
 where sku = 'advanced_inventory_12m';

-- ---------------------------------------------------------------------------
-- 2. Quotes
-- ---------------------------------------------------------------------------
create table if not exists ascend_quote (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  reference text not null unique,
  price_book_entry_id uuid not null references price_book_entry(id),
  sku text not null,
  description text not null,
  lines jsonb not null default '[]'::jsonb,
  amount numeric(14,2) not null check (amount > 0),
  currency_code text not null default 'GHS',
  duration_days int,
  terms text[] not null default '{}',
  free_alternative text,
  free_alternative_href text,
  delivery text not null default 'switches_on',
  held_until timestamptz not null,
  status text not null default 'open' check (status in ('open', 'accepted', 'cancelled')),
  created_by uuid references business_membership(id),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references business_membership(id),
  funding text check (funding is null or funding in ('balance', 'direct')),
  order_id uuid references ascend_order(id)
);
create index if not exists ascend_quote_business on ascend_quote (business_id, created_at desc);
create index if not exists ascend_quote_open on ascend_quote (business_id, price_book_entry_id) where status = 'open';
alter table ascend_quote enable row level security;

create or replace function ascend_quote_reference()
returns text
language sql volatile
as $$
  select 'QT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
$$;

-- ---------------------------------------------------------------------------
-- 5 (columns first). Payment and delivery kept apart on the order
-- ---------------------------------------------------------------------------
alter table ascend_order
  add column if not exists quote_id uuid references ascend_quote(id),
  add column if not exists delivery_status text,
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references business_membership(id),
  add column if not exists delivered_at timestamptz;

alter table ascend_order drop constraint if exists ascend_order_delivery_status_check;
alter table ascend_order add constraint ascend_order_delivery_status_check
  check (delivery_status is null or delivery_status in ('awaiting_approval', 'preparing', 'running', 'delivered'));

alter table ascend_order drop constraint if exists ascend_order_paid_with_check;
alter table ascend_order add constraint ascend_order_paid_with_check
  check (paid_with is null or paid_with in ('bank_transfer', 'momo', 'cash', 'card', 'momo_online', 'card_online', 'balance'));

-- Everything bought before this switched on when paid.
update ascend_order set delivery_status = 'running'
 where kind = 'purchase' and status = 'paid' and delivery_status is null;

-- A business opens an offer: the quote held for it, or a new one.
create or replace function create_ascend_quote(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_sku text := nullif(p->>'sku', '');
  v_entry price_book_entry%rowtype;
  v_quote ascend_quote%rowtype;
  v_length text;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);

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
                            duration_days, terms, free_alternative, free_alternative_href, delivery, held_until, created_by)
  values (v_business, ascend_quote_reference(), v_entry.id, v_entry.sku, v_entry.name,
          jsonb_build_array(jsonb_build_object('label', v_entry.name, 'amount', v_entry.amount, 'detail', v_length)),
          v_entry.amount, v_entry.currency_code, v_entry.duration_days, v_entry.terms,
          v_entry.free_alternative, v_entry.free_alternative_href, v_entry.delivery,
          now() + interval '7 days', v_actor)
  returning * into v_quote;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'ascend_quote.created', 'ascend_quote', v_quote.id,
          jsonb_build_object('reference', v_quote.reference, 'sku', v_sku, 'amount', v_quote.amount, 'held_until', v_quote.held_until));

  return to_jsonb(v_quote) || jsonb_build_object('existing', false);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 3. The Balance in its pots
-- ---------------------------------------------------------------------------
create or replace function balance_pots(p_business uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_today date := (now() at time zone 'Africa/Accra')::date;
  v_total numeric := 0;
  v_credit_in numeric := 0;
  v_live_in numeric := 0;
  v_spend numeric := 0;
  v_expired_in numeric;
  v_spon numeric;
  v_expired_left numeric;
  v_own numeric;
  v_reserved numeric := 0;
  v_res_spon numeric;
  v_res_own numeric;
begin
  select coalesce(sum(amount), 0) into v_total from balance_entry where business_id = p_business;

  select coalesce(sum(e.amount), 0),
         coalesce(sum(e.amount) filter (where s.id is null or s.ends_at is null or s.ends_at >= v_today), 0)
    into v_credit_in, v_live_in
    from balance_entry e
    left join sponsorship s on s.id = e.sponsorship_id
   where e.business_id = p_business
     and e.kind in ('sponsor_credit', 'promo_credit')
     and (e.restricted_to is null
          or exists (select 1 from unnest(e.restricted_to) r where 'discover.click' like r || '%' or r like 'discover%'));

  select coalesce(-sum(amount), 0) into v_spend
    from balance_entry
   where business_id = p_business and kind = 'deduction' and service_key like 'discover%';

  -- Promotion spends the oldest credit first: ended credit was spent
  -- before the credit still running.
  v_expired_in := v_credit_in - v_live_in;
  v_spon := greatest(0, v_live_in - greatest(0, v_spend - v_expired_in));
  v_expired_left := greatest(0, v_expired_in - v_spend);
  v_spon := least(v_spon, greatest(0, v_total));
  v_own := greatest(0, v_total - v_spon - v_expired_left);

  -- What live and submitted campaigns may still spend.
  select coalesce(sum(greatest(0, budget - spent)), 0) into v_reserved
    from discover_campaign
   where business_id = p_business
     and (status = 'running' or (review_status = 'pending' and status <> 'ended'));
  v_reserved := least(v_reserved, v_spon + v_own);
  v_res_spon := least(v_reserved, v_spon);
  v_res_own := v_reserved - v_res_spon;

  return jsonb_build_object(
    'total', round(v_total, 2),
    'own', round(v_own, 2),
    'sponsored', round(v_spon, 2),
    'sponsored_ended', round(v_expired_left, 2),
    'reserved', round(v_reserved, 2),
    'own_available', round(greatest(0, v_own - v_res_own), 2),
    'sponsored_available', round(greatest(0, v_spon - v_res_spon), 2),
    'available', round(greatest(0, v_own - v_res_own) + greatest(0, v_spon - v_res_spon), 2)
  );
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Settling an order now sets how it is delivered (0153's settle, plus the
-- delivery state, and it keeps a Balance payment's entry).
-- ---------------------------------------------------------------------------
create or replace function settle_ascend_order(p_order uuid, p_with text, p_reference text, p_by uuid)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_order ascend_order%rowtype;
  v_entry price_book_entry%rowtype;
  v_result jsonb;
  v_purchase uuid;
  v_balance uuid;
  v_until timestamptz;
  v_delivery text;
begin
  select * into v_order from ascend_order where id = p_order for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if v_order.status <> 'waiting' then
    raise exception 'order_not_waiting: %', v_order.status;
  end if;

  if v_order.kind = 'top_up' then
    insert into balance_entry (business_id, kind, amount, currency_code, service_key, source_entity_type, source_entity_id)
    values (v_order.business_id, 'top_up', v_order.amount, v_order.currency_code, 'balance.top_up', 'ascend_order', v_order.id)
    returning id into v_balance;
  else
    select * into v_entry from price_book_entry where id = v_order.price_book_entry_id;
    v_result := record_purchase(jsonb_build_object(
      'business_id', v_order.business_id, 'sku', v_entry.sku,
      'product_set_key', coalesce(v_entry.product_set_key, '')));
    v_purchase := (v_result->>'purchase_id')::uuid;
    update purchase set amount = v_order.amount, description = v_order.description where id = v_purchase;
    if v_entry.product_set_key is not null and v_entry.duration_days is not null then
      select max(e.expires_at) into v_until
        from entitlement e
       where e.business_id = v_order.business_id and e.product_set_key = v_entry.product_set_key
         and e.source in ('purchase', 'sponsorship') and e.purchase_id is distinct from v_purchase
         and e.status in ('active', 'grace') and e.expires_at > now();
      if v_until is not null then
        update entitlement set starts_at = now(), expires_at = v_until + (v_entry.duration_days || ' days')::interval
         where purchase_id = v_purchase;
      end if;
    end if;
    v_delivery := case coalesce(v_entry.delivery, 'switches_on')
      when 'needs_approval' then 'awaiting_approval'
      when 'prepared' then 'preparing'
      else 'running' end;
  end if;

  update ascend_order
     set status = 'paid', paid_with = p_with, payment_reference = p_reference,
         recorded_by = p_by, recorded_at = now(),
         purchase_id = v_purchase, balance_entry_id = coalesce(v_balance, balance_entry_id),
         delivery_status = v_delivery,
         online_status = case when p_with in ('momo_online', 'card_online') then null else online_status end
   where id = v_order.id;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_order.business_id, p_by, 'ascend_order.paid', 'ascend_order', v_order.id,
          jsonb_build_object('reference', v_order.reference, 'amount', v_order.amount,
                             'paid_with', p_with, 'payment_reference', p_reference, 'recorded_by', p_by,
                             'delivery', v_delivery));

  return jsonb_build_object('order_id', v_order.id, 'reference', v_order.reference,
                            'purchase_id', v_purchase, 'balance_entry_id', v_balance, 'delivery', v_delivery);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 4. Paying a held quote
-- ---------------------------------------------------------------------------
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

  select * into v_waiting from ascend_order
   where business_id = v_business and price_book_entry_id = v_quote.price_book_entry_id and status = 'waiting'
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

-- ---------------------------------------------------------------------------
-- 5. The owner approves what waits for them; Ascend marks what it prepared
-- ---------------------------------------------------------------------------
create or replace function approve_ascend_order(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_order ascend_order%rowtype;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  select * into v_order from ascend_order where id = (p->>'order_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if v_order.status <> 'paid' or v_order.delivery_status is distinct from 'awaiting_approval' then
    raise exception 'order_not_awaiting_approval';
  end if;
  update ascend_order set delivery_status = 'running', approved_at = now(), approved_by = v_actor where id = v_order.id;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'ascend_order.approved', 'ascend_order', v_order.id, jsonb_build_object('reference', v_order.reference));
  return jsonb_build_object('order_id', v_order.id, 'delivery', 'running');
end;
$fn$;

create or replace function record_ascend_delivery(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_order ascend_order%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_order from ascend_order where id = (p->>'order_id')::uuid for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if v_order.status <> 'paid' or v_order.delivery_status is distinct from 'preparing' then
    raise exception 'order_not_preparing';
  end if;
  update ascend_order set delivery_status = 'delivered', delivered_at = now() where id = v_order.id;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_order.business_id, v_admin, 'ascend_order.delivered', 'ascend_order', v_order.id, jsonb_build_object('reference', v_order.reference));
  return jsonb_build_object('order_id', v_order.id, 'delivery', 'delivered');
end;
$fn$;

revoke all on function create_ascend_quote(jsonb) from public, anon, authenticated;
revoke all on function balance_pots(uuid) from public, anon, authenticated;
revoke all on function settle_ascend_order(uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function pay_ascend_quote(jsonb) from public, anon, authenticated;
revoke all on function approve_ascend_order(jsonb) from public, anon, authenticated;
revoke all on function record_ascend_delivery(jsonb) from public, anon, authenticated;
grant execute on function create_ascend_quote(jsonb) to service_role;
grant execute on function balance_pots(uuid) to service_role;
grant execute on function settle_ascend_order(uuid, text, text, uuid) to service_role;
grant execute on function pay_ascend_quote(jsonb) to service_role;
grant execute on function approve_ascend_order(jsonb) to service_role;
grant execute on function record_ascend_delivery(jsonb) to service_role;
