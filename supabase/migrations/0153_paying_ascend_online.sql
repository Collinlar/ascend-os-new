-- ---------------------------------------------------------------------------
-- 0153  Paying Ascend in the app (round 3, P5)
--
-- A business pays Ascend for something it asked for (an ascend_order, 0149)
-- by MoMo or card through Ascend's own Paystack account. This is Ascend's
-- own revenue into Ascend's own account: no merchant's money and no
-- subaccounts are involved (Paystack brief, section 9).
--
-- 1. start_ascend_order_online: a business member starts paying a waiting
--    order; the order keeps the reference sent to Paystack.
-- 2. pay_ascend_order_online: Paystack's confirmation (the webhook, or
--    Ascend asking Paystack) settles the order exactly as an admin
--    recording a transfer does: the thing switches on, or the top-up
--    reaches the Balance. Only for the amount asked, in GHS, once.
-- 3. fail_ascend_order_online: a payment Paystack says failed or was
--    abandoned; the order stays waiting, to pay again or by transfer.
-- 4. settle_ascend_order: what both an admin recording a transfer and an
--    online payment do, in one place. record_ascend_payment (0149) now
--    calls it.
--
-- Reads: ascend_order, record_ascend_payment (0149), record_purchase
-- (0065), entitlement, price_book_entry, balance_entry (0005),
-- require_permission (0081), risk_admin_check (0111), audit_log (0001).
-- ---------------------------------------------------------------------------

alter table ascend_order
  add column if not exists provider_reference text,
  add column if not exists provider_transaction_id text,
  add column if not exists online_started_at timestamptz,
  add column if not exists online_status text,
  add column if not exists online_note text;

alter table ascend_order drop constraint if exists ascend_order_online_status_check;
alter table ascend_order add constraint ascend_order_online_status_check
  check (online_status is null or online_status in ('started', 'failed', 'abandoned', 'needs_a_person'));
create unique index if not exists ascend_order_provider_reference on ascend_order (provider_reference) where provider_reference is not null;

alter table ascend_order drop constraint if exists ascend_order_paid_with_check;
alter table ascend_order add constraint ascend_order_paid_with_check
  check (paid_with is null or paid_with in ('bank_transfer', 'momo', 'cash', 'card', 'momo_online', 'card_online'));

-- ---------------------------------------------------------------------------
-- What settling an order does, in one place.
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
  end if;

  update ascend_order
     set status = 'paid', paid_with = p_with, payment_reference = p_reference,
         recorded_by = p_by, recorded_at = now(),
         purchase_id = v_purchase, balance_entry_id = v_balance,
         online_status = case when p_with in ('momo_online', 'card_online') then null else online_status end
   where id = v_order.id;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_order.business_id, p_by, 'ascend_order.paid', 'ascend_order', v_order.id,
          jsonb_build_object('reference', v_order.reference, 'amount', v_order.amount,
                             'paid_with', p_with, 'payment_reference', p_reference, 'recorded_by', p_by));

  return jsonb_build_object('order_id', v_order.id, 'reference', v_order.reference,
                            'purchase_id', v_purchase, 'balance_entry_id', v_balance);
end;
$fn$;

-- 0149's admin recording, now through the one settle.
create or replace function record_ascend_payment(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_with text := coalesce(nullif(p->>'paid_with', ''), 'bank_transfer');
  v_ref text := nullif(btrim(coalesce(p->>'payment_reference', '')), '');
  v_order uuid;
begin
  perform risk_admin_check(v_admin);
  if v_with not in ('bank_transfer', 'momo', 'cash', 'card') then
    raise exception 'paid_with_unknown';
  end if;
  if v_ref is null or length(v_ref) < 4 then
    raise exception 'reference_needed';
  end if;
  if exists (select 1 from ascend_order where payment_reference = v_ref and status = 'paid') then
    raise exception 'reference_already_used';
  end if;

  if nullif(p->>'order_id', '') is not null then
    v_order := (p->>'order_id')::uuid;
    if not exists (select 1 from ascend_order where id = v_order) then
      raise exception 'order_not_found';
    end if;
  else
    if nullif(p->>'business_id', '') is null or coalesce((p->>'top_up_amount')::numeric, 0) <= 0
       or (p->>'top_up_amount')::numeric > 50000 then
      raise exception 'top_up_out_of_range';
    end if;
    insert into ascend_order (business_id, reference, kind, description, amount)
    values ((p->>'business_id')::uuid, ascend_order_reference(), 'top_up', 'Ascend Balance top-up',
            round((p->>'top_up_amount')::numeric, 2))
    returning id into v_order;
  end if;

  return settle_ascend_order(v_order, v_with, v_ref, v_admin);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Paying online
-- ---------------------------------------------------------------------------
create or replace function start_ascend_order_online(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_ref text := nullif(p->>'reference', '');
  v_order ascend_order%rowtype;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  if v_ref is null or v_ref !~ '^ascpay_[a-z0-9_]{8,60}$' then
    raise exception 'reference_invalid';
  end if;
  select * into v_order from ascend_order where id = (p->>'order_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if v_order.status <> 'waiting' then
    raise exception 'order_not_waiting: %', v_order.status;
  end if;
  -- A new attempt replaces the last; a payment confirmed for the old
  -- reference is still matched through the audit trail by a person.
  update ascend_order
     set provider_reference = v_ref, online_started_at = now(), online_status = 'started', online_note = null
   where id = v_order.id;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'ascend_order.online_started', 'ascend_order', v_order.id,
          jsonb_build_object('reference', v_order.reference, 'provider_reference', v_ref, 'replaced', v_order.provider_reference));
  return jsonb_build_object('order_id', v_order.id, 'amount', v_order.amount, 'currency_code', v_order.currency_code,
                            'reference', v_order.reference);
end;
$fn$;

create or replace function pay_ascend_order_online(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_ref text := p->>'reference';
  v_amount numeric := nullif(p->>'amount', '')::numeric;
  v_currency text := coalesce(nullif(p->>'currency_code', ''), 'GHS');
  v_method text := coalesce(nullif(p->>'method', ''), 'mobile_money');
  v_txn text := nullif(p->>'provider_transaction_id', '');
  v_order ascend_order%rowtype;
begin
  select * into v_order from ascend_order where provider_reference = v_ref for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  update ascend_order set provider_transaction_id = coalesce(v_txn, provider_transaction_id) where id = v_order.id;
  if v_order.status = 'paid' then
    return jsonb_build_object('order_id', v_order.id, 'duplicate', true);
  end if;
  -- Money arrived for an order that no longer wants it, or for a different
  -- amount: never switch anything on by guesswork. A person settles it.
  if v_order.status <> 'waiting' or v_amount is null or v_amount <> v_order.amount or v_currency <> v_order.currency_code then
    update ascend_order
       set online_status = 'needs_a_person',
           online_note = format('Paystack confirmed %s %s for an order %s at %s %s',
                                v_currency, coalesce(v_amount::text, 'an unknown amount'), v_order.status, v_order.currency_code, v_order.amount)
     where id = v_order.id;
    insert into audit_log (business_id, action, entity_type, entity_id, detail)
    values (v_order.business_id, 'ascend_order.online_mismatch', 'ascend_order', v_order.id,
            jsonb_build_object('reference', v_order.reference, 'provider_reference', v_ref, 'amount', v_amount, 'currency', v_currency, 'status', v_order.status));
    return jsonb_build_object('order_id', v_order.id, 'needs_a_person', true);
  end if;
  return settle_ascend_order(v_order.id, case when v_method = 'card' then 'card_online' else 'momo_online' end,
                             coalesce(v_txn, v_ref), null);
end;
$fn$;

create or replace function fail_ascend_order_online(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_status text := case when p->>'status' = 'abandoned' then 'abandoned' else 'failed' end;
begin
  update ascend_order
     set online_status = v_status, online_note = left(coalesce(p->>'note', ''), 200)
   where provider_reference = p->>'reference' and status = 'waiting';
  return jsonb_build_object('status', v_status, 'changed', found);
end;
$fn$;

revoke all on function settle_ascend_order(uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function record_ascend_payment(jsonb) from public, anon, authenticated;
revoke all on function start_ascend_order_online(jsonb) from public, anon, authenticated;
revoke all on function pay_ascend_order_online(jsonb) from public, anon, authenticated;
revoke all on function fail_ascend_order_online(jsonb) from public, anon, authenticated;
grant execute on function settle_ascend_order(uuid, text, text, uuid) to service_role;
grant execute on function record_ascend_payment(jsonb) to service_role;
grant execute on function start_ascend_order_online(jsonb) to service_role;
grant execute on function pay_ascend_order_online(jsonb) to service_role;
grant execute on function fail_ascend_order_online(jsonb) to service_role;
