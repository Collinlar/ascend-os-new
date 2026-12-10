-- ---------------------------------------------------------------------------
-- 0189  Part refunds and credits for days already held
-- (Package Builder, docs/planning/2026-12-package-builder/BUILD_ORDER.md, item 2)
--
-- 1. refund_package_line (platform admin): money back on one part of a paid
--    package or addition, not the whole order. Up to what the part cost,
--    across one or more refunds, to the Balance or sent back by Finance with
--    a reference (the ways record_ascend_refund takes, 0167).
--    - A pass still waiting to start, or work not done yet, is cancelled.
--    - A pass or pack that is on stays on, unless Ascend chooses to end it
--      now (end_part): the pass ends today, the pack's units stop today.
--    - Work already done keeps its state; the refund is money only.
--    Each refund is a row in package_line_refund (append-only). A partner's
--    commission on the order is reversed in the same proportion, so a
--    commission entry can now have more than one reversal, never more than
--    it earned. Activation commission is worked on what is left after part
--    refunds too.
--    An order with part refunds is refunded part by part from then on:
--    record_ascend_refund refuses it ('order_has_part_refunds'), and a part
--    of an order refunded whole cannot be refunded again.
-- 2. Credits for days already held. A package or addition quote with a pass
--    that starts at payment, for a product the business already pays for
--    (bought or sponsored) until a date inside the pass's term, takes the
--    days it already has off that part's price, pro rata: the part's price
--    times days already held over the term. The line says "Already yours
--    until {date}, GHS {credit} taken off", and the pass then runs its term
--    from the day it starts instead of after the end of what is held, so
--    the days are not paid for twice. Before, only a pass held for the whole
--    term was left out (0186); partial overlaps were extended from the end
--    with no credit. A pass that starts at go-live still runs on from what
--    is held: when it starts is not known at the quote. An addition (0188)
--    with a pass already held for the whole term is refused.
--    This is done as the quote is written (a trigger on ascend_quote), so
--    write_package_quote and write_change_quote apply it the same way, and
--    the floor is checked on the price before the credit.
--
-- Tables and functions read (checked against 0001 to 0188): package_line,
-- ascend_order (amount, status, kind, refunded_at, refunded_amount,
-- business_id, currency_code, reference), ascend_quote (lines, amount,
-- terms, package_version_id, change_of_order_id), entitlement (status,
-- expires_at, source, product_set_key), usage_pack (expires_at),
-- balance_entry (0005, 0167), commission_entry (0167, 0168),
-- risk_admin_check (0111), audit_log.
-- ---------------------------------------------------------------------------

alter table package_line add column if not exists refunded_amount numeric(14,2) not null default 0;
alter table package_line add column if not exists ended_at timestamptz;

create table if not exists package_line_refund (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null references package_line(id),
  order_id uuid not null references ascend_order(id),
  business_id uuid not null references business(id),
  amount numeric(14,2) not null check (amount > 0),
  way text not null check (way in ('balance', 'momo', 'bank_transfer', 'card')),
  reference text,
  reason text not null check (char_length(reason) between 8 and 300),
  ended_part boolean not null default false,
  cancelled_part boolean not null default false,
  balance_entry_id uuid references balance_entry(id),
  refunded_by uuid not null references person(id),
  created_at timestamptz not null default now(),
  check (way = 'balance' or char_length(coalesce(reference, '')) >= 4)
);
create index if not exists package_line_refund_line on package_line_refund (line_id);
create index if not exists package_line_refund_order on package_line_refund (order_id);
alter table package_line_refund enable row level security;
revoke all on package_line_refund from public, anon, authenticated;

create or replace function package_line_refund_fixed()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  raise exception 'package_line_refund is append-only';
end;
$fn$;
drop trigger if exists package_line_refund_fixed on package_line_refund;
create trigger package_line_refund_fixed before update or delete on package_line_refund
  for each row execute function package_line_refund_fixed();

-- 1a. A commission entry may now be reversed more than once, never past what it earned.
drop index if exists commission_entry_one_reversal;
create index if not exists commission_entry_reversal on commission_entry (reversal_of) where reversal_of is not null;

create or replace function commission_reversal_within()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_earned numeric;
  v_back numeric;
begin
  if new.reversal_of is null then
    return new;
  end if;
  select amount into v_earned from commission_entry where id = new.reversal_of for update;
  select coalesce(sum(amount), 0) into v_back from commission_entry where reversal_of = new.reversal_of;
  if v_earned + v_back + new.amount < 0 then
    raise exception 'reversal_exceeds_entry';
  end if;
  return new;
end;
$fn$;
drop trigger if exists commission_reversal_within on commission_entry;
create trigger commission_reversal_within before insert on commission_entry
  for each row execute function commission_reversal_within();

-- 1b. Refunding one part ------------------------------------------------------

create or replace function refund_package_line(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_amount numeric := round(nullif(p->>'amount', '')::numeric, 2);
  v_way text := coalesce(nullif(p->>'way', ''), '');
  v_ref text := nullif(btrim(coalesce(p->>'reference', '')), '');
  v_reason text := btrim(coalesce(p->>'reason', ''));
  v_end boolean := coalesce((p->>'end_part')::boolean, false);
  v_line package_line%rowtype;
  v_order ascend_order%rowtype;
  v_left numeric;
  v_balance uuid;
  v_cancel boolean := false;
  v_ended boolean := false;
  v_back numeric;
  v_n int := 0;
  v_refund package_line_refund%rowtype;
  r commission_entry%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_line from package_line where id = (p->>'line_id')::uuid for update;
  if not found then
    raise exception 'part_not_found';
  end if;
  select * into v_order from ascend_order where id = v_line.order_id for update;
  if v_order.status <> 'paid' then
    raise exception 'order_not_paid';
  end if;
  if v_order.refunded_at is not null then
    raise exception 'already_refunded';
  end if;
  v_left := v_line.amount - v_line.refunded_amount;
  if v_amount is null or v_amount <= 0 or v_amount > v_left then
    raise exception 'refund_out_of_range: %', v_left;
  end if;
  if v_way not in ('balance', 'momo', 'bank_transfer', 'card') then
    raise exception 'refund_way_unknown';
  end if;
  if v_way <> 'balance' and (v_ref is null or char_length(v_ref) < 4) then
    raise exception 'reference_needed';
  end if;
  if char_length(v_reason) < 8 or char_length(v_reason) > 300 then
    raise exception 'say_why';
  end if;
  if v_end and not (v_line.status = 'active' and v_line.kind in ('pass', 'pack')) then
    -- Only something that is on can be ended.
    raise exception 'part_not_on';
  end if;

  if v_line.status in ('waiting', 'to_do') then
    -- Not started: cancelled with the refund.
    v_cancel := true;
    update package_line set status = 'cancelled', updated_at = now() where id = v_line.id;
  elsif v_end then
    v_ended := true;
    if v_line.kind = 'pass' and v_line.entitlement_id is not null then
      update entitlement set status = 'revoked', expires_at = now()
       where id = v_line.entitlement_id and status in ('active', 'grace');
    elsif v_line.kind = 'pack' and v_line.usage_pack_id is not null then
      update usage_pack set expires_at = now() where id = v_line.usage_pack_id and (expires_at is null or expires_at > now());
    end if;
    update package_line set status = 'cancelled', ended_at = now(), updated_at = now() where id = v_line.id;
  end if;
  update package_line set refunded_amount = refunded_amount + v_amount, updated_at = now() where id = v_line.id;

  if v_way = 'balance' then
    insert into balance_entry (business_id, kind, amount, currency_code, service_key, source_entity_type, source_entity_id)
    values (v_order.business_id, 'reversal', v_amount, v_order.currency_code, 'package_line.refund', 'ascend_order', v_order.id)
    returning id into v_balance;
  end if;

  insert into package_line_refund (line_id, order_id, business_id, amount, way, reference, reason, ended_part,
                                   cancelled_part, balance_entry_id, refunded_by)
  values (v_line.id, v_order.id, v_order.business_id, v_amount, v_way, case when v_way = 'balance' then null else v_ref end,
          v_reason, v_ended, v_cancel, v_balance, v_admin)
  returning * into v_refund;

  -- Clawback in proportion, as a whole-order refund does (0167).
  for r in select * from commission_entry e where e.order_id = v_order.id and e.reversal_of is null loop
    v_back := round(r.amount * v_amount / v_order.amount, 2);
    v_back := least(v_back, r.amount + coalesce((select sum(x.amount) from commission_entry x where x.reversal_of = r.id), 0));
    if v_back > 0 then
      insert into commission_entry (partner_id, business_id, order_id, rule_id, component, amount, order_amount,
                                    reversal_of, reason, hold_until)
      values (r.partner_id, r.business_id, r.order_id, r.rule_id, r.component, -1 * v_back, r.order_amount,
              r.id, 'Part refunded: ' || v_reason, now());
      insert into field_partner_event (partner_id, by_person, action, detail)
      values (r.partner_id, v_admin, 'commission.reversed',
              jsonb_build_object('entry', r.id, 'order', v_order.reference, 'amount', -1 * v_back, 'part', v_line.label));
      v_n := v_n + 1;
    end if;
  end loop;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_order.business_id, v_admin, 'package.part_refunded', 'package_line', v_line.id,
          jsonb_build_object('order', v_order.reference, 'part', v_line.label, 'amount', v_amount, 'way', v_way,
                             'refund_reference', v_ref, 'reason', v_reason, 'cancelled', v_cancel, 'ended', v_ended,
                             'commission_reversed', v_n));
  return to_jsonb(v_refund) || jsonb_build_object('commission_reversed', v_n);
end;
$fn$;

-- 2. Credits for days already held ---------------------------------------------

create or replace function package_quote_credits()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_lines jsonb := '[]'::jsonb;
  v_l jsonb;
  v_until timestamptz;
  v_days int;
  v_term int;
  v_credit numeric;
  v_total numeric := 0;
begin
  if new.package_version_id is null or jsonb_typeof(new.lines) is distinct from 'array' then
    return new;
  end if;
  for v_l in select * from jsonb_array_elements(new.lines) loop
    if v_l->>'kind' = 'pass' and v_l->>'starts' = 'payment' and v_l->>'product_set_key' is not null
       and nullif(v_l->>'duration_days', '') is not null then
      v_term := (v_l->>'duration_days')::int;
      select max(e.expires_at) into v_until
        from entitlement e
       where e.business_id = new.business_id and e.product_set_key = v_l->>'product_set_key'
         and e.source in ('purchase', 'sponsorship') and e.status in ('active', 'grace')
         and e.expires_at > now();
      if v_until is not null then
        v_days := ceil(extract(epoch from (v_until - now())) / 86400)::int;
        if v_days >= v_term then
          if new.change_of_order_id is not null then
            raise exception 'change_part_already_held: %', v_l->>'label';
          end if;
        else
          v_credit := round((v_l->>'amount')::numeric * v_days / v_term, 2);
          if v_credit > 0 then
            v_total := v_total + v_credit;
            v_l := v_l || jsonb_build_object(
              'amount', (v_l->>'amount')::numeric - v_credit,
              'credit', v_credit,
              'credited_until', v_until,
              'detail', coalesce(nullif(v_l->>'detail', '') || '. ', '')
                        || 'Already yours until ' || to_char(v_until at time zone 'Africa/Accra', 'FMDD Mon YYYY')
                        || ', GHS ' || trim(to_char(v_credit, case when v_credit = trunc(v_credit) then 'FM999G999G990' else 'FM999G999G990D00' end)) || ' taken off');
          end if;
        end if;
      end if;
    end if;
    v_lines := v_lines || jsonb_build_array(v_l);
  end loop;
  if v_total > 0 then
    new.lines := v_lines;
    new.amount := new.amount - v_total;
    new.terms := coalesce(new.terms, '{}'::text[])
      || ('Days you already have are taken off the price: GHS ' || trim(to_char(v_total, case when v_total = trunc(v_total) then 'FM999G999G990' else 'FM999G999G990D00' end)) || '.')::text;
  end if;
  return new;
end;
$fn$;
drop trigger if exists package_quote_credits on ascend_quote;
create trigger package_quote_credits before insert on ascend_quote
  for each row execute function package_quote_credits();

-- A credited pass runs its term from the day it starts, not after what is held.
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
begin
  select * into v_line from package_line where id = p_line for update;
  if not found or v_line.kind <> 'pass' or v_line.status <> 'waiting' then
    return null;
  end if;
  if v_purchase is null then
    select purchase_id into v_purchase from ascend_order where id = v_line.order_id;
  end if;
  select (q.lines -> (v_line.line_no - 1)) ? 'credited_until' into v_credited from ascend_quote q where q.id = v_line.quote_id;
  select max(e.expires_at) into v_until
    from entitlement e
   where e.business_id = v_line.business_id and e.product_set_key = v_line.product_set_key
     and e.source in ('purchase', 'sponsorship') and e.status in ('active', 'grace') and e.expires_at > now();
  insert into entitlement (business_id, product_set_key, source, purchase_id, status, capacity, grant_reason,
                           starts_at, expires_at)
  values (v_line.business_id, v_line.product_set_key, 'purchase', v_purchase, 'active', v_line.capacity,
          'package: ' || v_line.label, now(),
          case when coalesce(v_credited, false)
               then greatest(now() + (v_line.duration_days || ' days')::interval, coalesce(v_until, now()))
               else coalesce(v_until, now()) + (v_line.duration_days || ' days')::interval end)
  returning id into v_ent;
  update package_line
     set status = 'active', started_at = now(), start_reason = p_reason, entitlement_id = v_ent, updated_at = now()
   where id = v_line.id;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_line.business_id, null, 'package.part_started', 'package_line', v_line.id,
          jsonb_build_object('label', v_line.label, 'sku', v_line.sku, 'reason', p_reason, 'entitlement', v_ent,
                             'credited', coalesce(v_credited, false)));
  return v_ent;
end;
$fn$;

-- 3. Commission and whole-order refunds know about part refunds ------------------
-- Both unchanged from 0167 except where marked.

create or replace function commission_qualify(p_order uuid, p_component text)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_order ascend_order%rowtype;
  v_attr business_attribution%rowtype;
  v_sku text;
  v_rule commission_rule%rowtype;
  v_base numeric;
  v_earned numeric;
  v_amount numeric;
  v_id uuid;
begin
  select * into v_order from ascend_order where id = p_order;
  if not found or v_order.kind <> 'purchase' or v_order.status <> 'paid' or v_order.recorded_at is null then
    return null;
  end if;
  select * into v_attr from business_attribution where business_id = v_order.business_id;
  if not found or v_attr.partner_id is null then
    return null;
  end if;
  -- Paid inside the window, and after the business was credited.
  if v_order.recorded_at > v_attr.window_ends_at or v_order.recorded_at < v_attr.recorded_at then
    return null;
  end if;
  if exists (select 1 from commission_entry where order_id = p_order and component = p_component and reversal_of is null) then
    return null;
  end if;
  select sku into v_sku from price_book_entry where id = v_order.price_book_entry_id;
  select * into v_rule from commission_rule
   where sku = v_sku and active_from <= v_order.recorded_at and (active_to is null or active_to > v_order.recorded_at)
   order by version desc limit 1;
  if not found then
    return null;
  end if;

  v_base := v_order.amount - coalesce(v_order.refunded_amount, 0)
          - coalesce((select sum(r.amount) from package_line_refund r where r.order_id = v_order.id), 0);
  if v_base <= 0 then
    return null;
  end if;
  select coalesce(sum(amount), 0) into v_earned from commission_entry where order_id = p_order;
  if p_component = 'acquisition' then
    v_amount := commission_amount(v_rule.acquisition_kind, v_rule.acquisition_value, v_base, v_rule.cap, v_earned);
  else
    v_amount := commission_amount(v_rule.activation_kind, v_rule.activation_value, v_base, v_rule.cap, v_earned);
  end if;
  if coalesce(v_amount, 0) <= 0 then
    return null;
  end if;

  insert into commission_entry (partner_id, business_id, order_id, rule_id, component, amount, order_amount, hold_until)
  values (v_attr.partner_id, v_order.business_id, v_order.id, v_rule.id, p_component, v_amount, v_base, now() + interval '14 days')
  returning id into v_id;
  insert into field_partner_event (partner_id, action, detail)
  values (v_attr.partner_id, 'commission.qualified',
          jsonb_build_object('entry', v_id, 'order', v_order.reference, 'component', p_component, 'amount', v_amount));
  return v_id;
end;
$fn$;

create or replace function record_ascend_refund(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_amount numeric := nullif(p->>'amount', '')::numeric;
  v_way text := coalesce(nullif(p->>'way', ''), '');
  v_ref text := nullif(btrim(coalesce(p->>'reference', '')), '');
  v_reason text := btrim(coalesce(p->>'reason', ''));
  v_order ascend_order%rowtype;
  v_balance uuid;
  v_back numeric;
  v_n int := 0;
  r commission_entry%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_order from ascend_order where id = (p->>'order_id')::uuid for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if v_order.status <> 'paid' or v_order.kind <> 'purchase' then
    raise exception 'order_not_paid';
  end if;
  if v_order.refunded_at is not null then
    raise exception 'already_refunded';
  end if;
  if exists (select 1 from package_line_refund where order_id = v_order.id) then
    -- Refunded part by part from then on (0189).
    raise exception 'order_has_part_refunds';
  end if;
  if v_amount is null or v_amount <= 0 or v_amount > v_order.amount then
    raise exception 'refund_out_of_range';
  end if;
  if v_way not in ('balance', 'momo', 'bank_transfer', 'card') then
    raise exception 'refund_way_unknown';
  end if;
  if v_way <> 'balance' and (v_ref is null or char_length(v_ref) < 4) then
    raise exception 'reference_needed';
  end if;
  if char_length(v_reason) < 8 or char_length(v_reason) > 300 then
    raise exception 'say_why';
  end if;

  if v_way = 'balance' then
    insert into balance_entry (business_id, kind, amount, currency_code, service_key, source_entity_type, source_entity_id)
    values (v_order.business_id, 'reversal', v_amount, v_order.currency_code, 'ascend_order.refund', 'ascend_order', v_order.id)
    returning id into v_balance;
  end if;

  update ascend_order
     set refunded_amount = v_amount, refunded_at = now(), refund_reason = v_reason, refund_way = v_way,
         refund_reference = case when v_way = 'balance' then null else v_ref end, refunded_by = v_admin
   where id = v_order.id;

  -- Clawback: every entry on the order is reversed in proportion.
  for r in select * from commission_entry e
            where e.order_id = v_order.id and e.reversal_of is null
              and not exists (select 1 from commission_entry x where x.reversal_of = e.id) loop
    v_back := round(r.amount * v_amount / v_order.amount, 2);
    if v_back > 0 then
      insert into commission_entry (partner_id, business_id, order_id, rule_id, component, amount, order_amount,
                                    reversal_of, reason, hold_until)
      values (r.partner_id, r.business_id, r.order_id, r.rule_id, r.component, -1 * v_back, r.order_amount,
              r.id, 'Refunded: ' || v_reason, now());
      insert into field_partner_event (partner_id, by_person, action, detail)
      values (r.partner_id, v_admin, 'commission.reversed',
              jsonb_build_object('entry', r.id, 'order', v_order.reference, 'amount', -1 * v_back));
      v_n := v_n + 1;
    end if;
  end loop;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_order.business_id, v_admin, 'ascend_order.refunded', 'ascend_order', v_order.id,
          jsonb_build_object('reference', v_order.reference, 'amount', v_amount, 'way', v_way,
                             'refund_reference', v_ref, 'reason', v_reason, 'commission_reversed', v_n));
  return jsonb_build_object('order_id', v_order.id, 'refunded', v_amount, 'way', v_way,
                            'balance_entry_id', v_balance, 'commission_reversed', v_n);
end;
$fn$;

revoke all on function refund_package_line(jsonb) from public, anon, authenticated;
revoke all on function package_quote_credits() from public, anon, authenticated;
revoke all on function package_start_line(uuid, text, uuid) from public, anon, authenticated;
revoke all on function commission_reversal_within() from public, anon, authenticated;
revoke all on function commission_qualify(uuid, text) from public, anon, authenticated;
revoke all on function record_ascend_refund(jsonb) from public, anon, authenticated;
grant execute on function refund_package_line(jsonb) to service_role;
grant execute on function record_ascend_refund(jsonb) to service_role;
