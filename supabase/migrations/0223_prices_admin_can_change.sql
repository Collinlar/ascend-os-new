-- ---------------------------------------------------------------------------
-- 0223  Prices and free allowances Ascend can change without a deploy
-- (Collins, 20 December 2026)
--
-- Every price already lives in price_book_entry, but the only way to change
-- one was an SQL update, and nothing kept what it was before. Free
-- allowances were written inside functions (the first 10 photo products,
-- ensure_smart_setup_trial, 0156). Now:
--
-- 1. set_price_book_entry(p): a platform admin changes an entry's price,
--    name, short description, or whether it is on sale, with a reason of at
--    least 8 characters. Every change is kept in price_book_change (before,
--    after, who, why, when; append-only) and in audit_log (price.changed).
--    A new price is for new orders and quotes only: an order already made
--    keeps its amount (ascend_order.amount, checked at payment, 0153), and a
--    quote keeps its own (ascend_quote.amount). managed_package carries every
--    package quote at the package's own price, so its price is not set here
--    and it cannot be taken off sale.
--
-- 2. Free allowances are platform settings (platform_setting, 0089), so an
--    admin changes them the same way, with a reason, audited:
--      free_smart_setup     photo products every business gets once (was 10,
--                           now 2, Collins 20 Dec)
--      free_barcode_codes   generated barcodes every business gets once (5;
--                           used from 0224)
--    A business's free pack is made the first time it is needed, with the
--    allowance of that day, and never changes after. Businesses that already
--    have their free 10 keep them (Collins: new businesses only); one that
--    never opened Smart Setup gets the new number.
--
-- 3. pack_capabilities(): the one list of what a pack of units can hold.
--    Paying (settle_ascend_order) used its own copy of the list, so a new
--    kind of pack would be paid for and never arrive. settle now reads the
--    helper; it is otherwise unchanged from 0176. barcode_codes is added for
--    0224.
--
-- Checked against 0001 to 0222: price_book_entry (0005, 0065, 0149, 0179),
-- platform_setting and its trigger (0089, unchanged since), record_audit,
-- usage_pack and its capability check (0176), ensure_smart_setup_trial and
-- units_left (0156), settle_ascend_order (0176, the latest),
-- record_purchase, risk_admin_check (0111), refuse_history_change (0072),
-- audit_log (business_id nullable, actor_person_id). Safe to run twice.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 3 first: what a pack can hold
-- ---------------------------------------------------------------------------
create or replace function pack_capabilities()
returns text[] language sql immutable as $$
  select array['smart_setup', 'whatsapp_sends', 'sms_sends', 'report_run', 'review_run',
               'bulk_setup', 'win_back_sends', 'barcode_codes']
$$;

alter table usage_pack drop constraint if exists usage_pack_capability_check;
alter table usage_pack add constraint usage_pack_capability_check
  check (capability = any (pack_capabilities()));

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
  v_cap text;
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
    -- K4: a pack of units, ready to use. R7b: any entry carrying units.
    -- 0223: the kinds of pack come from pack_capabilities().
    if v_entry.capacity is not null and jsonb_typeof(v_entry.capacity) = 'object' then
      select k into v_cap from jsonb_object_keys(v_entry.capacity) k
       where k = any (pack_capabilities()) limit 1;
      if v_cap is not null and coalesce((v_entry.capacity->>v_cap)::int, 0) > 0 then
        insert into usage_pack (business_id, capability, units, source, ascend_order_id, name, expires_at)
        values (v_order.business_id, v_cap, (v_entry.capacity->>v_cap)::int, 'purchase', v_order.id, v_entry.name,
                case when v_cap = 'bulk_setup' and v_entry.duration_days is not null
                     then now() + (v_entry.duration_days || ' days')::interval end)
        on conflict do nothing;
      end if;
    end if;
    v_delivery := case coalesce(v_entry.delivery, 'switches_on')
      when 'needs_approval' then 'awaiting_approval'
      when 'prepared' then 'preparing'
      else 'running' end;
    -- R7b: Customer Return is paid into a draft. Nothing is sent from it.
    if v_entry.product_set_key = 'customer_return' then
      insert into workflow (business_id, template_key, status, config, ascend_order_id)
      select v_order.business_id, 'customer.win_back', 'draft', t.default_config, v_order.id
        from workflow_template t where t.key = 'customer.win_back'
      on conflict do nothing;
    end if;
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
-- 2. Free allowances as platform settings
-- ---------------------------------------------------------------------------
alter table platform_setting drop constraint if exists platform_setting_key_check;
alter table platform_setting add constraint platform_setting_key_check
  check (key in ('authority_enforce', 'commerce_readers', 'free_smart_setup', 'free_barcode_codes'));

-- 0089's checks, unchanged, with the two allowances added.
create or replace function platform_setting_checked()
returns trigger language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_unknown text[];
begin
  if tg_op = 'DELETE' then
    raise exception 'platform_setting: a switch is not deleted; set it to what you want instead';
  end if;
  if coalesce(length(btrim(new.reason)), 0) < 10 then
    raise exception 'platform_setting: say why it is changing, in at least 10 characters';
  end if;
  if coalesce(btrim(new.changed_by), '') = '' then
    raise exception 'platform_setting: changed_by is required';
  end if;
  if new.key = 'authority_enforce' then
    if jsonb_typeof(new.value) <> 'array' then
      raise exception 'platform_setting: authority_enforce is a list of groups, for example ["office","shop"]';
    end if;
    select array_agg(g) into v_unknown
      from jsonb_array_elements_text(new.value) g
     where g <> all (platform_known_groups());
    if v_unknown is not null then
      raise exception 'platform_setting: unknown group(s) %; known: %', v_unknown, platform_known_groups();
    end if;
  elsif new.key = 'commerce_readers' then
    if new.value not in ('"core"'::jsonb, '"compare"'::jsonb) then
      raise exception 'platform_setting: commerce_readers is "core" or "compare"';
    end if;
  elsif new.key in ('free_smart_setup', 'free_barcode_codes') then
    if jsonb_typeof(new.value) <> 'number' or (new.value)::numeric <> trunc((new.value)::numeric)
       or (new.value)::numeric not between 0 and 100 then
      raise exception 'platform_setting: % is a whole number from 0 to 100', new.key;
    end if;
  end if;
  new.changed_at := now();

  perform record_audit(jsonb_build_object(
    'action', 'platform_setting.changed',
    'entity_type', 'platform_setting',
    'detail', jsonb_build_object('key', new.key, 'changed_by', new.changed_by),
    'reason', new.reason,
    'before', case when tg_op = 'UPDATE' then old.value end,
    'after', new.value,
    'authorization_source', 'platform_operator'
  ));
  return new;
end $$;

insert into platform_setting (key, value, reason, changed_by)
select s.key, s.value, s.reason, 'Collins'
  from (values
    ('free_smart_setup', '2'::jsonb, 'Free photo products cut from 10 to 2 for new businesses, so a trial does not cost Ascend more than it should (20 Dec 2026)'),
    ('free_barcode_codes', '5'::jsonb, 'Five generated barcodes free to try, then a pack (20 Dec 2026)')
  ) as s(key, value, reason)
 where not exists (select 1 from platform_setting p where p.key = s.key);

-- The allowance of the day, 0 when it is missing or unreadable.
create or replace function free_allowance(p_capability text)
returns int language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce((select (value)::int from platform_setting
                    where key = case p_capability when 'smart_setup' then 'free_smart_setup'
                                                  when 'barcode_codes' then 'free_barcode_codes' end
                      and jsonb_typeof(value) = 'number'), 0)
$$;

-- A business's free pack of one kind, made once, the first time it is
-- needed. Returns what is left of that kind.
create or replace function ensure_free_pack(p_business uuid, p_capability text)
returns int
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_units int := free_allowance(p_capability);
begin
  if v_units > 0 and not exists (select 1 from usage_pack
                                  where business_id = p_business and capability = p_capability and source = 'trial') then
    insert into usage_pack (business_id, capability, units, source, name)
    values (p_business, p_capability, v_units, 'trial',
            case p_capability
              when 'smart_setup' then 'Your first ' || v_units || ' products from photos, free'
              when 'barcode_codes' then 'Your first ' || v_units || ' barcodes, free'
              else 'Free to try' end)
    on conflict do nothing;
  end if;
  return units_left(p_business, p_capability);
end;
$fn$;

-- Same name and answer as 0156, so every caller is unchanged; the number
-- now comes from free_smart_setup.
create or replace function ensure_smart_setup_trial(p_business uuid)
returns int
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
begin
  return ensure_free_pack(p_business, 'smart_setup');
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 1. Changing a price
-- ---------------------------------------------------------------------------
create table if not exists price_book_change (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references price_book_entry(id),
  sku text not null,
  changed_by uuid not null references person(id),
  reason text not null,
  before jsonb not null,
  after jsonb not null,
  at timestamptz not null default now()
);
create index if not exists price_book_change_entry on price_book_change (entry_id, at desc);
alter table price_book_change enable row level security;
revoke all on price_book_change from anon, authenticated;
drop trigger if exists price_book_change_append_only on price_book_change;
create trigger price_book_change_append_only before update or delete on price_book_change
  for each row execute function refuse_history_change();

create or replace function set_price_book_entry(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := nullif(p->>'admin_person_id', '')::uuid;
  v_reason text := btrim(coalesce(p->>'reason', ''));
  v_entry price_book_entry%rowtype;
  v_amount numeric;
  v_name text;
  v_blurb text;
  v_active boolean;
  v_before jsonb;
  v_after jsonb;
  v_change uuid;
begin
  perform risk_admin_check(v_admin);
  if char_length(v_reason) < 8 then raise exception 'reason_needed'; end if;
  select * into v_entry from price_book_entry where id = nullif(p->>'entry_id', '')::uuid for update;
  if not found then raise exception 'entry_not_found'; end if;

  begin
    v_amount := case when p ? 'amount' then round((p->>'amount')::numeric, 2) else v_entry.amount end;
  exception when others then
    raise exception 'amount_out_of_range';
  end;
  v_name := case when p ? 'name' then btrim(p->>'name') else v_entry.name end;
  v_blurb := case when p ? 'blurb' then nullif(btrim(coalesce(p->>'blurb', '')), '') else v_entry.blurb end;
  v_active := case when p ? 'active' then (p->>'active')::boolean else v_entry.active end;

  if v_amount is null or v_amount < 0 or v_amount > 1000000 then raise exception 'amount_out_of_range'; end if;
  if v_name is null or char_length(v_name) not between 3 and 80 then raise exception 'name_invalid'; end if;
  if v_blurb is not null and char_length(v_blurb) > 160 then raise exception 'blurb_too_long'; end if;
  if v_entry.sku = 'managed_package' and (v_amount <> v_entry.amount or not v_active) then
    raise exception 'priced_by_each_package';
  end if;
  -- Something on sale to buy at once has a price.
  if v_active and v_entry.offer_mode = 'buy' and v_amount = 0 then raise exception 'buy_needs_a_price'; end if;

  v_before := jsonb_build_object('amount', v_entry.amount, 'name', v_entry.name, 'blurb', v_entry.blurb, 'active', v_entry.active);
  v_after := jsonb_build_object('amount', v_amount, 'name', v_name, 'blurb', v_blurb, 'active', v_active);
  if v_before = v_after then raise exception 'nothing_changed'; end if;

  update price_book_entry
     set amount = v_amount, name = v_name, blurb = v_blurb, active = v_active
   where id = v_entry.id;

  insert into price_book_change (entry_id, sku, changed_by, reason, before, after)
  values (v_entry.id, v_entry.sku, v_admin, v_reason, v_before, v_after)
  returning id into v_change;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (null, v_admin, 'price.changed', 'price_book_entry', v_entry.id,
          jsonb_build_object('sku', v_entry.sku, 'before', v_before, 'after', v_after, 'reason', v_reason,
                             'change_id', v_change));

  return jsonb_build_object('entry_id', v_entry.id, 'sku', v_entry.sku, 'change_id', v_change,
                            'before', v_before, 'after', v_after);
end;
$fn$;

-- Setting an allowance from the admin screen: the same as
-- set_platform_setting, for a platform admin, named in the record.
create or replace function set_free_allowance(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := nullif(p->>'admin_person_id', '')::uuid;
  v_key text := p->>'key';
  v_name text;
begin
  perform risk_admin_check(v_admin);
  if v_key not in ('free_smart_setup', 'free_barcode_codes') then raise exception 'setting_unknown'; end if;
  select coalesce(nullif(btrim(full_name), ''), 'An admin') into v_name from person where id = v_admin;
  return set_platform_setting(jsonb_build_object('key', v_key, 'value', p->'value',
                                                 'reason', p->>'reason', 'changed_by', v_name));
end;
$fn$;

revoke all on function free_allowance(text) from public, anon, authenticated;
revoke all on function ensure_free_pack(uuid, text) from public, anon, authenticated;
revoke all on function ensure_smart_setup_trial(uuid) from public, anon, authenticated;
revoke all on function set_price_book_entry(jsonb) from public, anon, authenticated;
revoke all on function set_free_allowance(jsonb) from public, anon, authenticated;
revoke all on function settle_ascend_order(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function free_allowance(text) to service_role;
grant execute on function ensure_free_pack(uuid, text) to service_role;
grant execute on function ensure_smart_setup_trial(uuid) to service_role;
grant execute on function set_price_book_entry(jsonb) to service_role;
grant execute on function set_free_allowance(jsonb) to service_role;
grant execute on function settle_ascend_order(uuid, text, text, uuid) to service_role;
