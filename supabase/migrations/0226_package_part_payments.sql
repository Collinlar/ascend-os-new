-- ---------------------------------------------------------------------------
-- 0226  Paying for a package in parts (Collins, 21 Dec 2026)
--
-- Marie's Mart paid GHS 1,000 by MoMo towards Counter Enterprise (GHS 3,000).
-- Collins's decision: a package paid in parts switches on when it is paid in
-- full, never before, so Ascend gives no credit.
--
-- 1. ascend_order_part_payment: money Ascend received towards one waiting
--    order, with how it was paid and its reference (each reference once).
--    Append-only; erase_history can clear it for a throwaway business.
-- 2. part_payment_into (internal) and record_part_payment (platform admin):
--    record one payment. More than what is left is refused. The payment
--    that reaches the order's amount settles the order through
--    settle_ascend_order, the same step every payment uses, so the package
--    switches on, revenue counts the full price then, and the assignment
--    row becomes switched_on.
-- 3. part_paid_order_guard on ascend_order: an order holding part payments
--    cannot be cancelled, change its amount, or become paid before the
--    parts reach its amount. That covers every path that cancels or settles
--    a waiting order (Balance, online, reopening, sponsors) in one place.
-- 4. assign_package: a third way to switch on, how 'part_paid' (admins
--    only, one business at a time): the quote is accepted, the order waits,
--    and the first payment is recorded. package_assignment.paid_now and the
--    'part_paid' status are added; everything else is as 0225 wrote it.
-- 5. erase_history: as 0192, with ascend_order_part_payment added.
--
-- Checked against 0001 to 0225: ascend_order (0149: id, business_id, kind,
-- amount, currency_code, status, paid_with, payment_reference), settle_ascend_order
-- (0223), risk_admin_check (0111), refuse_history_change (0072),
-- package_assignment and package_assignment_business (0225), audit_log.
-- ---------------------------------------------------------------------------

create table if not exists ascend_order_part_payment (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references ascend_order(id),
  business_id uuid not null references business(id),
  amount numeric(14,2) not null check (amount > 0),
  paid_with text not null check (paid_with in ('bank_transfer', 'momo', 'cash', 'card')),
  reference text not null unique check (char_length(reference) between 3 and 80),
  recorded_by uuid not null references person(id),
  recorded_at timestamptz not null default now()
);
create index if not exists ascend_order_part_payment_order on ascend_order_part_payment (order_id, recorded_at);
create index if not exists ascend_order_part_payment_business on ascend_order_part_payment (business_id);
alter table ascend_order_part_payment enable row level security;
revoke all on ascend_order_part_payment from anon, authenticated;
drop trigger if exists ascend_order_part_payment_append_only on ascend_order_part_payment;
create trigger ascend_order_part_payment_append_only before update or delete on ascend_order_part_payment
  for each row execute function refuse_history_change();

-- An order with money already on it waits for the rest.
create or replace function part_paid_order_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_paid numeric;
begin
  if old.status <> 'waiting' then
    return new;
  end if;
  select coalesce(sum(amount), 0) into v_paid from ascend_order_part_payment where order_id = old.id;
  if v_paid = 0 then
    return new;
  end if;
  if new.status = 'cancelled' or new.amount is distinct from old.amount then
    raise exception 'order_has_part_payments: %', v_paid;
  end if;
  if new.status = 'paid' and v_paid < old.amount then
    raise exception 'order_part_paid: %', old.amount - v_paid;
  end if;
  return new;
end;
$fn$;
drop trigger if exists part_paid_order_guard on ascend_order;
create trigger part_paid_order_guard before update of status, amount on ascend_order
  for each row execute function part_paid_order_guard();

alter table package_assignment add column if not exists paid_now numeric(14,2) check (paid_now is null or paid_now > 0);
alter table package_assignment drop constraint if exists package_assignment_how_check;
alter table package_assignment add constraint package_assignment_how_check
  check (how is null or how in ('paid_outside', 'complimentary', 'part_paid'));
alter table package_assignment drop constraint if exists package_assignment_paid;
alter table package_assignment add constraint package_assignment_paid
  check (how not in ('paid_outside', 'part_paid') or how is null or (paid_with is not null and payment_reference is not null));
alter table package_assignment_business drop constraint if exists package_assignment_business_status_check;
alter table package_assignment_business add constraint package_assignment_business_status_check
  check (status in ('quoted', 'switched_on', 'refused', 'part_paid'));

-- One payment towards a waiting order. Not callable from outside: the
-- admin check is the caller's.
create or replace function part_payment_into(p_order uuid, p_amount numeric, p_with text, p_ref text, p_admin uuid)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_order ascend_order%rowtype;
  v_paid numeric;
  v_left numeric;
  v_amount numeric := round(coalesce(p_amount, 0), 2);
  v_ref text := nullif(btrim(coalesce(p_ref, '')), '');
begin
  select * into v_order from ascend_order where id = p_order for update;
  if not found then raise exception 'order_not_found'; end if;
  if v_order.status <> 'waiting' then raise exception 'order_not_waiting: %', v_order.status; end if;
  if v_order.kind = 'top_up' then raise exception 'not_for_top_ups'; end if;
  if p_with not in ('bank_transfer', 'momo', 'cash', 'card') then raise exception 'paid_with_unknown'; end if;
  if v_ref is null or char_length(v_ref) < 3 then raise exception 'reference_needed'; end if;
  if exists (select 1 from ascend_order_part_payment where reference = v_ref)
     or exists (select 1 from ascend_order where payment_reference = v_ref and status = 'paid') then
    raise exception 'reference_already_used';
  end if;
  select coalesce(sum(amount), 0) into v_paid from ascend_order_part_payment where order_id = v_order.id;
  v_left := v_order.amount - v_paid;
  if v_amount <= 0 then raise exception 'part_payment_needed'; end if;
  if v_amount > v_left then raise exception 'part_payment_too_much: %', v_left; end if;

  insert into ascend_order_part_payment (order_id, business_id, amount, paid_with, reference, recorded_by)
  values (v_order.id, v_order.business_id, v_amount, p_with, v_ref, p_admin);
  v_paid := v_paid + v_amount;
  v_left := v_order.amount - v_paid;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_order.business_id, p_admin, 'order.part_paid', 'ascend_order', v_order.id,
          jsonb_build_object('order', v_order.reference, 'amount', v_amount, 'paid', v_paid, 'left', v_left,
                             'paid_with', p_with, 'reference', v_ref, 'description', v_order.description));
  if v_left = 0 then
    perform settle_ascend_order(v_order.id, p_with, v_ref, p_admin);
    update package_assignment_business set status = 'switched_on' where order_id = v_order.id and status = 'part_paid';
  end if;
  return jsonb_build_object('order_id', v_order.id, 'reference', v_order.reference, 'amount', v_order.amount,
                            'paid', v_paid, 'left', v_left, 'settled', v_left = 0);
end;
$fn$;

create or replace function record_part_payment(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := nullif(p->>'admin_person_id', '')::uuid;
begin
  perform risk_admin_check(v_admin);
  return part_payment_into(nullif(p->>'order_id', '')::uuid, nullif(p->>'amount', '')::numeric,
                           coalesce(p->>'paid_with', ''), p->>'payment_reference', v_admin);
end;
$fn$;

-- assign_package: 0225, with 'part_paid' (see 4 above).
create or replace function assign_package(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := nullif(p->>'admin_person_id', '')::uuid;
  v_mode text := p->>'mode';
  v_how text := nullif(p->>'how', '');
  v_paid_with text := nullif(p->>'paid_with', '');
  v_ref text := nullif(btrim(coalesce(p->>'payment_reference', '')), '');
  v_reason text := btrim(coalesce(p->>'reason', ''));
  v_estimate text := nullif(btrim(coalesce(p->>'estimate', '')), '');
  v_amount numeric := nullif(p->>'amount', '')::numeric;
  v_paid_now numeric := round(nullif(p->>'paid_now', '')::numeric, 2);
  v_part jsonb;
  v_version package_version%rowtype;
  v_template package_template%rowtype;
  v_entry price_book_entry%rowtype;
  v_ids uuid[];
  v_business uuid;
  v_prepared boolean;
  v_assignment package_assignment%rowtype;
  v_req uuid;
  v_quote jsonb;
  v_q ascend_quote%rowtype;
  v_order ascend_order%rowtype;
  v_results jsonb := '[]'::jsonb;
  v_err text;
begin
  if v_mode = 'switch_on' then
    perform risk_admin_check(v_admin);
  elsif v_mode = 'quote' then
    perform package_seller_check(v_admin);
  else
    raise exception 'mode_unknown';
  end if;
  if char_length(v_reason) not between 8 and 300 then raise exception 'reason_needed'; end if;
  if v_mode = 'switch_on' and v_how not in ('paid_outside', 'complimentary', 'part_paid') then raise exception 'how_unknown'; end if;
  if v_mode = 'quote' then v_how := null; v_paid_with := null; v_ref := null; end if;
  if v_how in ('paid_outside', 'part_paid') and (v_paid_with not in ('bank_transfer', 'momo', 'cash', 'card') or char_length(coalesce(v_ref, '')) < 3) then
    raise exception 'payment_needed';
  end if;
  if v_how not in ('paid_outside', 'part_paid') or v_how is null then v_paid_with := null; v_ref := null; end if;
  -- 0226: part of the price paid already; the rest is recorded as it comes.
  if v_how = 'part_paid' and coalesce(v_paid_now, 0) <= 0 then raise exception 'part_payment_needed'; end if;
  if v_how is distinct from 'part_paid' then v_paid_now := null; end if;

  select * into v_version from package_version where id = nullif(p->>'version_id', '')::uuid;
  if not found or v_version.status <> 'approved' then raise exception 'package_not_approved'; end if;
  select * into v_template from package_template where key = v_version.template_key;
  v_prepared := exists (select 1 from jsonb_array_elements(v_version.components) c
                         where c->>'kind' = 'work' or c->>'starts' = 'go_live');
  if v_prepared and v_estimate is null then raise exception 'estimate_needed'; end if;

  begin
    select array_agg(distinct x::uuid) into v_ids from jsonb_array_elements_text(p->'business_ids') x;
  exception when others then
    raise exception 'bad_request';
  end;
  if v_ids is null or cardinality(v_ids) not between 1 and 50 then raise exception 'businesses_1_to_50'; end if;
  if v_how = 'part_paid' and cardinality(v_ids) <> 1 then raise exception 'part_payment_one_business'; end if;
  if exists (select 1 from unnest(v_ids) i where not exists (select 1 from business b where b.id = i)) then
    raise exception 'business_not_found';
  end if;
  select * into v_entry from price_book_entry where sku = 'managed_package' and country_code = 'GH' and active;
  if not found then raise exception 'not_in_the_price_book: managed_package'; end if;

  insert into package_assignment (reference, version_id, mode, how, paid_with, payment_reference, amount, paid_now, reason, estimate, created_by)
  values ('PA-' || to_char(now() at time zone 'Africa/Accra', 'YYMMDD') || '-' || upper(substr(md5(gen_random_uuid()::text), 1, 5)),
          v_version.id, v_mode, v_how, v_paid_with, v_ref, v_amount, v_paid_now, v_reason, v_estimate, v_admin)
  returning * into v_assignment;

  foreach v_business in array v_ids loop
    begin
      v_req := null;
      if v_prepared then
        select id into v_req from setup_request
         where business_id = v_business and price_book_entry_id = v_entry.id and status in ('new', 'quoted')
         order by created_at desc limit 1;
        if v_req is null then
          insert into setup_request (business_id, reference, price_book_entry_id, sku, wants, note)
          values (v_business, setup_request_reference(), v_entry.id, v_entry.sku, array['bundle'],
                  left('Arranged by Ascend (' || v_assignment.reference || '): ' || v_reason, 600))
          returning id into v_req;
        end if;
      end if;

      v_quote := write_package_quote(jsonb_build_object(
        'admin_person_id', v_admin, 'business_id', v_business, 'version_id', v_version.id,
        'setup_request_id', v_req, 'amount', v_amount, 'estimate', v_estimate, 'held_days', 14, 'title', null));
      select * into v_q from ascend_quote where id = (v_quote->>'id')::uuid;

      if v_mode = 'switch_on' then
        insert into ascend_order (business_id, reference, kind, price_book_entry_id, description, amount, currency_code,
                                  requested_by, quote_id, paid_with)
        values (v_business, ascend_order_reference(), 'purchase', v_q.price_book_entry_id, v_q.description,
                case when v_how = 'complimentary' then 0 else v_q.amount end, v_q.currency_code, null, v_q.id,
                case when v_how = 'complimentary' then 'ascend_gift' end)
        returning * into v_order;
        update ascend_quote
           set status = 'accepted', accepted_at = now(), accepted_by = null, order_id = v_order.id,
               funding = case when v_how = 'complimentary' then 'ascend' else 'direct' end,
               terms = coalesce(terms, '{}'::text[])
                       || (case when v_how = 'complimentary' then 'Given by Ascend. There is nothing for you to pay.'
                                when v_how = 'part_paid' then 'Paid in parts to Ascend. It switches on when '
                                     || to_char(v_q.amount, 'FM999,999,990.00') || ' ' || v_q.currency_code || ' is paid in full.'
                                else 'Paid to Ascend outside the app, reference ' || v_ref || '.' end)::text
         where id = v_q.id;
        if v_how = 'part_paid' then
          insert into package_assignment_business (assignment_id, business_id, status, quote_id, order_id)
          values (v_assignment.id, v_business, 'part_paid', v_q.id, v_order.id);
          -- Settles, and marks the row switched on, if this already covers it.
          v_part := part_payment_into(v_order.id, v_paid_now, v_paid_with, v_ref, v_admin);
        else
          perform settle_ascend_order(v_order.id, coalesce(v_paid_with, 'ascend_gift'),
                                      coalesce(v_ref, v_assignment.reference), v_admin);
          insert into package_assignment_business (assignment_id, business_id, status, quote_id, order_id)
          values (v_assignment.id, v_business, 'switched_on', v_q.id, v_order.id);
        end if;
      else
        insert into package_assignment_business (assignment_id, business_id, status, quote_id)
        values (v_assignment.id, v_business, 'quoted', v_q.id);
      end if;

      insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
      values (v_business, v_admin, 'package.assigned', 'package_assignment', v_assignment.id,
              jsonb_build_object('assignment', v_assignment.reference, 'package', v_template.name, 'mode', v_mode,
                                 'how', v_how, 'quote', v_q.reference, 'amount', v_q.amount, 'paid_now', v_paid_now,
                                 'order', case when v_mode = 'switch_on' then v_order.reference end, 'reason', v_reason));
      v_results := v_results || jsonb_build_array(jsonb_build_object('business_id', v_business,
                     'status', case when v_how = 'part_paid' and not coalesce((v_part->>'settled')::boolean, false) then 'part_paid'
                                    when v_mode = 'switch_on' then 'switched_on' else 'quoted' end,
                     'quote', v_q.reference, 'amount', v_q.amount,
                     'paid', v_part->'paid', 'left', v_part->'left'));
    exception when others then
      get stacked diagnostics v_err = message_text;
      insert into package_assignment_business (assignment_id, business_id, status, refusal)
      values (v_assignment.id, v_business, 'refused', left(v_err, 300))
      on conflict (assignment_id, business_id) do nothing;
      v_results := v_results || jsonb_build_array(jsonb_build_object('business_id', v_business, 'status', 'refused', 'refusal', left(v_err, 300)));
    end;
  end loop;

  return jsonb_build_object('assignment_id', v_assignment.id, 'reference', v_assignment.reference, 'results', v_results);
end;
$fn$;

-- erase_history: 0192, with ascend_order_part_payment.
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
    'commission_entry', 'package_line_refund', 'package_cost',
    'ascend_order_part_payment'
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


revoke all on function part_paid_order_guard() from public, anon, authenticated;
revoke all on function part_payment_into(uuid, numeric, text, text, uuid) from public, anon, authenticated;
revoke all on function record_part_payment(jsonb) from public, anon, authenticated;
grant execute on function record_part_payment(jsonb) to service_role;
revoke all on function assign_package(jsonb) from public, anon, authenticated;
grant execute on function assign_package(jsonb) to service_role;
revoke all on function erase_history(jsonb) from public, anon, authenticated;
