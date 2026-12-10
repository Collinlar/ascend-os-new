-- ---------------------------------------------------------------------------
-- 0192  What delivering a package costs Ascend
-- (Package Builder, docs/planning/2026-12-package-builder/BUILD_ORDER.md, item 4)
--
-- Margin needs the real cost of each package: operator days, travel,
-- devices, anything paid to someone else. Until now nothing recorded it.
--
-- 1. package_cost: one row per cost, against a paid package (the package's
--    own order; costs of its additions go on the package too): what kind
--    (operator time, travel, device, paid to someone else, other), what it
--    was, who did or supplied it, GHS, how many days for operator time, and
--    the day it was spent. Ascend's own figures: never shown to the owner,
--    and no owner-side screen or API reads this table.
-- 2. record_package_cost (platform admin) adds one. A cost is never edited:
--    a mistake is voided with a reason (void_package_cost) and recorded
--    again, so the history of what was claimed stays. Every add and void is
--    in audit_log.
-- 3. Like every other append-only table (0072, 0167, 0190), only
--    erase_history can delete rows (a throwaway test business, a data
--    protection request). erase_history takes 'package_cost' by business_id.
--
-- Tables and functions read (checked against 0001 to 0191): ascend_order
-- (status, kind, business_id, reference), package_line (package_order_id),
-- risk_admin_check (0111), audit_log, erase_history (0190).
-- ---------------------------------------------------------------------------

create table if not exists package_cost (
  id uuid primary key default gen_random_uuid(),
  package_order_id uuid not null references ascend_order(id),
  business_id uuid not null references business(id),
  kind text not null check (kind in ('operator_time', 'travel', 'device', 'third_party', 'other')),
  what text not null check (char_length(what) between 4 and 200),
  who text not null check (char_length(who) between 2 and 80),
  amount numeric(14,2) not null check (amount > 0 and amount <= 100000),
  days numeric(5,1) check (days is null or (days > 0 and days <= 365)),
  spent_on date not null,
  recorded_by uuid not null references person(id),
  recorded_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references person(id),
  void_reason text check (void_reason is null or char_length(void_reason) between 8 and 300),
  check ((voided_at is null and voided_by is null and void_reason is null)
         or (voided_at is not null and voided_by is not null and void_reason is not null))
);
create index if not exists package_cost_order on package_cost (package_order_id);
create index if not exists package_cost_business on package_cost (business_id);
alter table package_cost enable row level security;
revoke all on package_cost from public, anon, authenticated;

-- Never edited; voided once; deleted only by erase_history.
create or replace function package_cost_fixed()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if tg_op = 'DELETE' then
    if coalesce(current_setting('ascend.history_erasure', true), '') <> '' then
      return old;
    end if;
    raise exception 'package_cost is append-only';
  end if;
  if old.voided_at is null and new.voided_at is not null
     and (new.package_order_id, new.business_id, new.kind, new.what, new.who, new.amount, new.days, new.spent_on,
          new.recorded_by, new.recorded_at)
         is not distinct from
         (old.package_order_id, old.business_id, old.kind, old.what, old.who, old.amount, old.days, old.spent_on,
          old.recorded_by, old.recorded_at) then
    return new;
  end if;
  raise exception 'package_cost is append-only';
end;
$fn$;
drop trigger if exists package_cost_fixed on package_cost;
create trigger package_cost_fixed before update or delete on package_cost
  for each row execute function package_cost_fixed();

create or replace function record_package_cost(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_kind text := coalesce(nullif(p->>'kind', ''), '');
  v_what text := btrim(coalesce(p->>'what', ''));
  v_who text := btrim(coalesce(p->>'who', ''));
  v_amount numeric := round(nullif(p->>'amount', '')::numeric, 2);
  v_days numeric := round(nullif(p->>'days', '')::numeric, 1);
  v_on date := coalesce(nullif(p->>'spent_on', '')::date, (now() at time zone 'Africa/Accra')::date);
  v_order ascend_order%rowtype;
  v_c package_cost%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_order from ascend_order where id = (p->>'order_id')::uuid;
  if not found or v_order.status <> 'paid'
     or not exists (select 1 from package_line l where l.package_order_id = v_order.id) then
    raise exception 'package_not_paid';
  end if;
  if v_kind not in ('operator_time', 'travel', 'device', 'third_party', 'other') then
    raise exception 'cost_kind_unknown';
  end if;
  if char_length(v_what) not between 4 and 200 or char_length(v_who) not between 2 and 80 then
    raise exception 'cost_needs_words';
  end if;
  if v_amount is null or v_amount <= 0 or v_amount > 100000 then
    raise exception 'cost_out_of_range';
  end if;
  if v_days is not null and (v_days <= 0 or v_days > 365) then
    raise exception 'cost_out_of_range';
  end if;
  if v_on > (now() at time zone 'Africa/Accra')::date or v_on < (now() at time zone 'Africa/Accra')::date - 400 then
    raise exception 'cost_date_out_of_range';
  end if;
  insert into package_cost (package_order_id, business_id, kind, what, who, amount, days, spent_on, recorded_by)
  values (v_order.id, v_order.business_id, v_kind, v_what, v_who, v_amount, v_days, v_on, v_admin)
  returning * into v_c;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_order.business_id, v_admin, 'package.cost_recorded', 'package_cost', v_c.id,
          jsonb_build_object('order', v_order.reference, 'kind', v_kind, 'what', v_what, 'who', v_who, 'amount', v_amount));
  return to_jsonb(v_c);
end;
$fn$;

create or replace function void_package_cost(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_reason text := btrim(coalesce(p->>'reason', ''));
  v_c package_cost%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_c from package_cost where id = (p->>'cost_id')::uuid for update;
  if not found then
    raise exception 'cost_not_found';
  end if;
  if v_c.voided_at is not null then
    raise exception 'cost_already_voided';
  end if;
  if char_length(v_reason) not between 8 and 300 then
    raise exception 'say_why';
  end if;
  update package_cost set voided_at = now(), voided_by = v_admin, void_reason = v_reason
   where id = v_c.id returning * into v_c;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_c.business_id, v_admin, 'package.cost_voided', 'package_cost', v_c.id,
          jsonb_build_object('what', v_c.what, 'amount', v_c.amount, 'reason', v_reason));
  return to_jsonb(v_c);
end;
$fn$;

-- erase_history (0190) also takes 'package_cost'. Unchanged otherwise.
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
    'commission_entry', 'package_line_refund', 'package_cost'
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

revoke all on function package_cost_fixed() from public, anon, authenticated;
revoke all on function record_package_cost(jsonb) from public, anon, authenticated;
revoke all on function void_package_cost(jsonb) from public, anon, authenticated;
revoke all on function erase_history(jsonb) from public, anon, authenticated;
grant execute on function record_package_cost(jsonb) to service_role;
grant execute on function void_package_cost(jsonb) to service_role;
grant execute on function erase_history(jsonb) to service_role;
