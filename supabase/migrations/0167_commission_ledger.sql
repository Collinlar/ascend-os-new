-- ---------------------------------------------------------------------------
-- 0167  Commission for outcomes (round 7, F4)
--
-- GTM and Commercial Operations Strategy v2.0, sections 11 and 12; Balance,
-- Pricing and Entitlements v2.0, cases B19 (registration alone earns
-- nothing) and B20 (a refund after payment claws back). Approved table,
-- decision 3 of the round 7 plan.
--
-- 1. commission_rule: per offer (sku), versioned. What the partner earns
--    when the business pays (acquisition) and when the work is delivered
--    (activation), each a percent of the order or a fixed amount, with an
--    optional cap per order across both. A new rate is a new version from
--    now on; an entry keeps the version it was earned under. No rule, no
--    commission.
-- 2. commission_entry: append-only. One acquisition and one activation per
--    order at most; a refund adds a reversal entry (negative), never an
--    edit. Money fields never change; only the payout steps move forward
--    (approved, paid: F5). Held for 14 days after qualifying; "payable" is
--    a held entry whose hold has passed.
-- 3. Qualifying, by trigger on ascend_order, so every way of paying and
--    delivering counts the same:
--    - acquisition when a purchase is paid, the business is credited to a
--      partner (0165) and the payment falls inside its 30-day window;
--    - activation when that order is delivered (the owner accepts a setup,
--      0161, or Ascend records a device delivered, 0154), on what is left
--      after any refund.
--    Top-ups never earn. Orders paid before the business was credited do
--    not earn.
-- 4. Refunds: record_ascend_refund (platform admin) records money going
--    back on a paid order, once, up to its amount, to the Balance or sent
--    back by Finance with a reference. Every commission entry on the order
--    gets a reversal in proportion. It does not switch off what was bought.
-- 5. set_commission_rule (platform admin): a new version of an offer's
--    rate, from now on.
--
-- Reads: ascend_order (0149, 0153, 0154), price_book_entry (0005),
-- business_attribution (0165), field_partner (0164), balance_entry (0005),
-- risk_admin_check (0111), audit_log (0001).
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 1. Rules
-- ---------------------------------------------------------------------------
create table if not exists commission_rule (
  id uuid primary key default gen_random_uuid(),
  sku text not null,
  version int not null,
  acquisition_kind text,
  acquisition_value numeric(14,2),
  activation_kind text,
  activation_value numeric(14,2),
  cap numeric(14,2),
  active_from timestamptz not null default now(),
  active_to timestamptz,
  note text,
  created_by uuid references person(id),
  created_at timestamptz not null default now(),
  unique (sku, version),
  constraint commission_rule_acq_check check (
    (acquisition_kind is null and acquisition_value is null)
    or (acquisition_kind = 'percent' and acquisition_value > 0 and acquisition_value <= 50)
    or (acquisition_kind = 'fixed' and acquisition_value > 0 and acquisition_value <= 5000)),
  constraint commission_rule_act_check check (
    (activation_kind is null and activation_value is null)
    or (activation_kind = 'percent' and activation_value > 0 and activation_value <= 50)
    or (activation_kind = 'fixed' and activation_value > 0 and activation_value <= 5000)),
  constraint commission_rule_cap_check check (cap is null or cap > 0),
  constraint commission_rule_period_check check (active_to is null or active_to >= active_from),
  constraint commission_rule_note_check check (note is null or char_length(note) <= 300)
);
create unique index if not exists commission_rule_one_current on commission_rule (sku) where active_to is null;
alter table commission_rule enable row level security;

-- The approved pilot table (decision 3, 5 December 2026). Passes, Discover
-- and top-ups have no rule, so they earn nothing.
insert into commission_rule (sku, version, acquisition_kind, acquisition_value, activation_kind, activation_value, cap, note)
values
  ('setup_starter',    1, 'percent', 10, 'percent', 10, 300, 'Pilot rate approved 5 December 2026'),
  ('setup_multi',      1, 'percent', 10, 'percent', 10, 300, 'Pilot rate approved 5 December 2026'),
  ('setup_location',   1, 'percent', 10, 'percent', 10, 300, 'Pilot rate approved 5 December 2026'),
  ('setup_migration',  1, 'percent', 10, 'percent', 10, 300, 'Pilot rate approved 5 December 2026'),
  ('smart_pos',        1, 'fixed',  100, 'fixed',  100, null, 'Pilot rate approved 5 December 2026'),
  ('counter_register', 1, 'fixed',  150, 'fixed',  150, null, 'Pilot rate approved 5 December 2026'),
  ('printer_58mm',     1, 'fixed',   20, 'fixed',   20, null, 'Pilot rate approved 5 December 2026'),
  ('smart_setup_10',   1, 'percent', 10, null,     null, 25,  'Pilot rate approved 5 December 2026'),
  ('smart_setup_100',  1, 'percent', 10, null,     null, 25,  'Pilot rate approved 5 December 2026')
on conflict (sku, version) do nothing;

-- ---------------------------------------------------------------------------
-- 4 (columns first). A refund recorded on an order
-- ---------------------------------------------------------------------------
alter table ascend_order
  add column if not exists refunded_amount numeric(14,2),
  add column if not exists refunded_at timestamptz,
  add column if not exists refund_reason text,
  add column if not exists refund_way text,
  add column if not exists refund_reference text,
  add column if not exists refunded_by uuid references person(id);

alter table ascend_order drop constraint if exists ascend_order_refund_check;
alter table ascend_order add constraint ascend_order_refund_check check (
  (refunded_at is null and refunded_amount is null and refund_way is null)
  or (refunded_at is not null and refunded_amount > 0 and refunded_amount <= amount
      and refund_way in ('balance', 'momo', 'bank_transfer', 'card')
      and char_length(coalesce(refund_reason, '')) between 8 and 300));

-- ---------------------------------------------------------------------------
-- 2. Entries
-- ---------------------------------------------------------------------------
create table if not exists commission_entry (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references field_partner(id),
  business_id uuid not null references business(id),
  order_id uuid not null references ascend_order(id),
  rule_id uuid references commission_rule(id),
  component text not null,
  amount numeric(14,2) not null,
  order_amount numeric(14,2) not null,
  reversal_of uuid references commission_entry(id),
  reason text,
  status text not null default 'qualified',
  qualified_at timestamptz not null default now(),
  hold_until timestamptz not null,
  approved_at timestamptz,
  paid_at timestamptz,
  payout_id uuid,
  constraint commission_entry_component_check check (component in ('acquisition', 'activation')),
  constraint commission_entry_status_check check (status in ('qualified', 'approved', 'paid')),
  constraint commission_entry_sign_check check ((reversal_of is null and amount > 0) or (reversal_of is not null and amount < 0)),
  constraint commission_entry_reason_check check (reason is null or char_length(reason) <= 300)
);
create unique index if not exists commission_entry_one_per_order
  on commission_entry (order_id, component) where reversal_of is null;
create unique index if not exists commission_entry_one_reversal
  on commission_entry (reversal_of) where reversal_of is not null;
create index if not exists commission_entry_partner on commission_entry (partner_id, qualified_at desc);
create index if not exists commission_entry_business on commission_entry (business_id);
alter table commission_entry enable row level security;

-- Entries are never deleted, and what was earned never changes. The payout
-- steps only move forward.
create or replace function commission_entry_fixed()
returns trigger
language plpgsql
as $fn$
begin
  -- Only erase_history removes entries (test data, a data protection request).
  if tg_op = 'DELETE' then
    if coalesce(current_setting('ascend.history_erasure', true), '') = '' then
      raise exception 'commission_is_permanent';
    end if;
    return old;
  end if;
  if new.partner_id <> old.partner_id or new.business_id <> old.business_id or new.order_id <> old.order_id
     or new.rule_id is distinct from old.rule_id or new.component <> old.component or new.amount <> old.amount
     or new.order_amount <> old.order_amount or new.reversal_of is distinct from old.reversal_of
     or new.qualified_at <> old.qualified_at or new.hold_until <> old.hold_until then
    raise exception 'commission_is_permanent';
  end if;
  if (old.status = 'approved' and new.status = 'qualified') or (old.status = 'paid' and new.status <> 'paid') then
    raise exception 'commission_steps_only_move_forward';
  end if;
  return new;
end;
$fn$;
drop trigger if exists commission_entry_fixed on commission_entry;
create trigger commission_entry_fixed before update or delete on commission_entry
  for each row execute function commission_entry_fixed();

-- ---------------------------------------------------------------------------
-- 3. Qualifying
-- ---------------------------------------------------------------------------
-- The amount one component earns on an order, within the cap.
create or replace function commission_amount(p_kind text, p_value numeric, p_base numeric, p_cap numeric, p_earned numeric)
returns numeric
language sql immutable
as $$
  select greatest(0, least(
    case p_kind when 'percent' then round(p_base * p_value / 100, 2)
                when 'fixed' then least(p_value, p_base)
                else 0 end,
    coalesce(p_cap - p_earned, 1e12)));
$$;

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

  v_base := v_order.amount - coalesce(v_order.refunded_amount, 0);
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

create or replace function ascend_order_commission()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    perform commission_qualify(new.id, 'acquisition');
  end if;
  if new.delivery_status = 'delivered' and old.delivery_status is distinct from 'delivered' then
    perform commission_qualify(new.id, 'acquisition');
    perform commission_qualify(new.id, 'activation');
  end if;
  return null;
end;
$fn$;
drop trigger if exists ascend_order_commission on ascend_order;
create trigger ascend_order_commission after update of status, delivery_status on ascend_order
  for each row execute function ascend_order_commission();

-- ---------------------------------------------------------------------------
-- 4. Refunds and clawback
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- 5. A new rate, from now on
-- ---------------------------------------------------------------------------
create or replace function set_commission_rule(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_sku text := btrim(coalesce(p->>'sku', ''));
  v_acq_kind text := nullif(p->>'acquisition_kind', '');
  v_acq numeric := nullif(p->>'acquisition_value', '')::numeric;
  v_act_kind text := nullif(p->>'activation_kind', '');
  v_act numeric := nullif(p->>'activation_value', '')::numeric;
  v_cap numeric := nullif(p->>'cap', '')::numeric;
  v_note text := nullif(btrim(coalesce(p->>'note', '')), '');
  v_version int;
  v_row commission_rule%rowtype;
begin
  perform risk_admin_check(v_admin);
  if not exists (select 1 from price_book_entry where sku = v_sku) then
    raise exception 'offer_not_found';
  end if;
  if v_note is null or char_length(v_note) < 8 then
    raise exception 'say_why';
  end if;
  if v_acq_kind is null then v_acq := null; end if;
  if v_act_kind is null then v_act := null; end if;
  select coalesce(max(version), 0) + 1 into v_version from commission_rule where sku = v_sku;
  update commission_rule set active_to = now() where sku = v_sku and active_to is null;
  begin
    insert into commission_rule (sku, version, acquisition_kind, acquisition_value, activation_kind, activation_value, cap, note, created_by)
    values (v_sku, v_version, v_acq_kind, v_acq, v_act_kind, v_act, v_cap, v_note, v_admin)
    returning * into v_row;
  exception when check_violation then
    raise exception 'rate_out_of_range';
  end;
  -- Both components empty: the offer stops earning from now on.
  if v_acq_kind is null and v_act_kind is null then
    update commission_rule set active_to = now() where id = v_row.id;
  end if;
  return to_jsonb(v_row);
end;
$fn$;

revoke all on function commission_amount(text, numeric, numeric, numeric, numeric) from public, anon, authenticated;
revoke all on function commission_qualify(uuid, text) from public, anon, authenticated;
revoke all on function record_ascend_refund(jsonb) from public, anon, authenticated;
revoke all on function set_commission_rule(jsonb) from public, anon, authenticated;
grant execute on function record_ascend_refund(jsonb) to service_role;
grant execute on function set_commission_rule(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- erase_history (0137) learns commission_entry, by business.
-- ---------------------------------------------------------------------------
create or replace function erase_history(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_table text := p->>'table';
  v_business uuid := nullif(p->>'business_id', '')::uuid;
  v_reason text := nullif(btrim(coalesce(p->>'reason', '')), '');
  v_by text := nullif(btrim(coalesce(p->>'requested_by', '')), '');
  v_ids text[];
  v_count int;
  v_scope text;
begin
  if v_table is null or v_table not in (
    'stock_movement', 'ledger_entry', 'balance_entry', 'evidence_record',
    'score_result', 'audit_log', 'report_access_log',
    'transaction_line', 'commerce_adjustment', 'financial_event',
    'financial_period_change', 'risk_case_event',
    'stock_receipt', 'stock_receipt_line',
    'stock_count', 'stock_count_line',
    'stock_transfer', 'stock_transfer_line',
    'stock_order', 'stock_order_line',
    'stock_batch', 'stock_batch_movement',
    'commission_entry'
  ) then
    raise exception 'erase_history: not a protected history table: %', coalesce(v_table, '(none)');
  end if;
  if v_business is null then
    raise exception 'erase_history: business_id is required';
  end if;
  if v_reason is null or length(v_reason) < 10 then
    raise exception 'erase_history: say why, in at least 10 characters';
  end if;
  if v_by is null then
    raise exception 'erase_history: requested_by is required';
  end if;

  if jsonb_typeof(p->'ids') = 'array' then
    select array_agg(x) into v_ids from jsonb_array_elements_text(p->'ids') x;
  end if;

  -- Lasts until this transaction ends, and only this function sets it.
  perform set_config('ascend.history_erasure', v_reason, true);

  -- report_access_log has no business_id; it belongs to a business through
  -- the share that was viewed.
  if v_table = 'report_access_log' then
    v_scope := 'share_id in (select id from public.report_share where business_id = $1)';
  -- A receipt line belongs to a business through its receipt (0125).
  elsif v_table = 'stock_receipt_line' then
    v_scope := 'receipt_id in (select id from public.stock_receipt where business_id = $1)';
  -- A count line belongs to a business through its count (0129).
  elsif v_table = 'stock_count_line' then
    v_scope := 'count_id in (select id from public.stock_count where business_id = $1)';
  -- A transfer line belongs to a business through its transfer (0131).
  elsif v_table = 'stock_transfer_line' then
    v_scope := 'transfer_id in (select id from public.stock_transfer where business_id = $1)';
  -- A batch movement belongs to a business through its batch (0137).
  elsif v_table = 'stock_batch_movement' then
    v_scope := 'batch_id in (select id from public.stock_batch where business_id = $1)';
  -- An order line belongs to a business through its order (0132).
  elsif v_table = 'stock_order_line' then
    v_scope := 'document_id in (select document_id from public.stock_order where business_id = $1)';
  else
    v_scope := 'business_id = $1';
  end if;

  if v_ids is null then
    execute format('delete from public.%I where %s', v_table, v_scope)
      using v_business;
  else
    execute format('delete from public.%I where %s and id::text = any($2)', v_table, v_scope)
      using v_business, v_ids;
  end if;
  get diagnostics v_count = row_count;

  perform set_config('ascend.history_erasure', '', true);

  insert into audit_log (business_id, action, entity_type, detail)
  values (
    null, 'history.erased', v_table,
    jsonb_build_object(
      'business_id', v_business,
      'table', v_table,
      'rows', v_count,
      'ids', coalesce(to_jsonb(v_ids), 'null'::jsonb),
      'reason', v_reason,
      'requested_by', v_by
    )
  );

  return jsonb_build_object('table', v_table, 'erased', v_count);
end;
$$;

revoke all on function erase_history(jsonb) from public, anon, authenticated;
grant execute on function erase_history(jsonb) to service_role;
