-- ---------------------------------------------------------------------------
-- 0205  Money: Record expense (Ascend Money spec v1.0, section 7, M3)
--
-- "+ Record expense" on Money lets an owner, manager or accountant write
-- down money the business has already spent, for free. It does not create a
-- second expense record: it is a front door to Office's own expense table
-- and submit_expense (0021), so the business's approval rule still applies
-- exactly as it does in Office. What Money adds is what Office never took:
--
--   expense.method           how it was paid (cash, mobile_money,
--                            bank_transfer, card, other)
--   expense.payee            who was paid, as typed
--   expense.reference        a receipt or MoMo reference, as typed
--   expense.idempotency_key  one key per tap of "Record this expense", so a
--                            retry after a timeout returns the first record
--                            instead of writing a second (MO22)
--
-- record_money_expense(p jsonb)
--   p: business_id, actor_membership_id, idempotency_key, amount, method,
--      category, paid_on (date, Accra), location_id (null = business-wide),
--      payee, reference, note.
--   Needs payments.view (owner, manager, accountant). Never Office's paid
--   capability: recording your own spending is never sold.
--   A member limited to some places records only for those places.
--   Refuses: amount not above zero or with more than 2 decimals, a date in
--   the future or more than a year back, a place not in the business, a key
--   used before for a different amount.
--   When no approval is needed the money out is written to financial_event
--   at once, dated the day it was paid (noon Accra for an earlier day, now
--   for today), with the method and payee. Office's projector (0101) dates
--   an expense by when it was typed and has no method, and at commit it
--   finds this row already there (on conflict do nothing), so the expense
--   is counted once. An expense waiting for approval is projected by 0101
--   when approved, as before.
--   No money is moved and no provider is called.
--
-- Tables and columns read: expense (0004, 0021), business_membership
-- (location_scope), location (id, business_id), financial_event (0100),
-- submit_expense (0021), financial_category_for (0101), require_permission
-- (0081).
-- Safe to run twice.
-- ---------------------------------------------------------------------------

alter table expense add column if not exists method text;
alter table expense add column if not exists payee text;
alter table expense add column if not exists reference text;
alter table expense add column if not exists idempotency_key text;

do $do$
begin
  if not exists (select 1 from pg_constraint where conname = 'expense_method_check') then
    alter table expense add constraint expense_method_check
      check (method is null or method in ('cash', 'mobile_money', 'bank_transfer', 'card', 'other'));
  end if;
end
$do$;

create unique index if not exists expense_idempotency_once
  on expense (business_id, idempotency_key) where idempotency_key is not null;

create or replace function record_money_expense(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := nullif(p->>'business_id', '')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_key text := nullif(btrim(coalesce(p->>'idempotency_key', '')), '');
  v_method text := nullif(btrim(coalesce(p->>'method', '')), '');
  v_loc uuid := nullif(p->>'location_id', '')::uuid;
  v_payee text := left(nullif(btrim(coalesce(p->>'payee', '')), ''), 120);
  v_ref text := left(nullif(btrim(coalesce(p->>'reference', '')), ''), 80);
  v_note text := left(nullif(btrim(coalesce(p->>'note', '')), ''), 500);
  v_today date := (now() at time zone 'Africa/Accra')::date;
  v_amount numeric;
  v_day date;
  v_scope uuid[];
  v_category text;
  v_detail text;
  v_old expense%rowtype;
  v_res jsonb;
  v_expense uuid;
  v_needs boolean;
begin
  perform require_permission(v_actor, v_business, array['payments.view']);
  if v_key is null or length(v_key) > 80 then raise exception 'idempotency_key_required'; end if;

  begin
    v_amount := (p->>'amount')::numeric;
  exception when others then
    raise exception 'invalid_amount';
  end;
  if v_amount is null or v_amount <= 0 or v_amount > 100000000 or v_amount * 100 <> trunc(v_amount * 100) then
    raise exception 'invalid_amount';
  end if;

  -- The same tap again: the first record, never a second one.
  select * into v_old from expense where business_id = v_business and idempotency_key = v_key;
  if found then
    if v_old.amount <> v_amount then raise exception 'idempotency_key_reused'; end if;
    return jsonb_build_object('expense_id', v_old.id, 'approval_id', v_old.approval_id,
                              'needs_approval', v_old.approval_id is not null, 'already', true);
  end if;

  if v_method is null or v_method not in ('cash', 'mobile_money', 'bank_transfer', 'card', 'other') then
    raise exception 'payment_method_required';
  end if;

  begin
    v_day := coalesce(nullif(p->>'paid_on', '')::date, v_today);
  exception when others then
    raise exception 'invalid_date';
  end;
  if v_day > v_today then raise exception 'date_in_future'; end if;
  if v_day < v_today - 366 then raise exception 'date_too_old'; end if;

  if v_loc is not null and not exists (select 1 from location where id = v_loc and business_id = v_business) then
    raise exception 'location_not_found';
  end if;
  select location_scope into v_scope from business_membership where id = v_actor;
  if v_scope is not null and cardinality(v_scope) > 0 and (v_loc is null or not (v_loc = any(v_scope))) then
    raise exception 'location_not_allowed';
  end if;

  v_category := financial_category_for(v_business, nullif(btrim(coalesce(p->>'category', '')), ''));
  v_detail := coalesce(v_note, v_payee, (select label from financial_category where key = v_category
                                           and (business_id is null or business_id = v_business)
                                         order by business_id nulls last limit 1));

  v_res := submit_expense(jsonb_build_object(
    'business_id', v_business, 'membership_id', v_actor, 'amount', v_amount, 'currency_code', 'GHS',
    'category', v_category, 'detail', v_detail, 'business_date', v_day, 'location_id', v_loc));
  v_expense := (v_res->>'expense_id')::uuid;
  v_needs := coalesce((v_res->>'needs_approval')::boolean, false);

  update expense set method = v_method, payee = v_payee, reference = v_ref, idempotency_key = v_key
   where id = v_expense;

  if not v_needs then
    insert into financial_event (business_id, source, source_type, source_id, kind, basis, direction, amount,
                                 currency_code, category, location_id, counterparty, method, verification,
                                 occurred_at, detail)
    values (v_business, 'office', 'expense', v_expense, 'expense', 'cash', 'out', v_amount, 'GHS',
            v_category, v_loc, v_payee, v_method, 'merchant_declared',
            case when v_day = v_today then now()
                 else (v_day::timestamp + time '12:00') at time zone 'Africa/Accra' end,
            jsonb_strip_nulls(jsonb_build_object(
              'business_date', v_day, 'detail', v_detail, 'note', v_note, 'reference', v_ref,
              'recorded_by', v_actor, 'recorded_in', 'money',
              'category_as_entered', nullif(btrim(coalesce(p->>'category', '')), ''))))
    on conflict (source_type, source_id, kind) do nothing;
  end if;

  return jsonb_build_object('expense_id', v_expense, 'approval_id', v_res->'approval_id',
                            'needs_approval', v_needs, 'already', false);
end
$fn$;
revoke all on function record_money_expense(jsonb) from public, anon, authenticated;
grant execute on function record_money_expense(jsonb) to service_role;
