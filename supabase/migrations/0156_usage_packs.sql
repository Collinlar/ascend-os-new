-- ---------------------------------------------------------------------------
-- 0156  Usage packs and Smart Setup units (round 5, K4)
--
-- A usage pack is prepaid capacity in units a person understands: products
-- set up from photos, WhatsApp or SMS messages. Balance, Pricing and
-- Entitlements v2.0 section 9.1: units are used only for what was
-- delivered and accepted, a failure gives the unit back, a pack pauses at
-- zero and never charges, and nothing renews by itself.
--
-- 1. The price book: AI Smart Setup starter, GHS 10 for 10 products
--    (approved price; units chosen here, see the plan), and Smart Setup 100
--    are bought here now. Message packs stay Coming until WhatsApp's
--    templates are approved, so nothing is sold that cannot be sent.
-- 2. usage_pack and usage_entry: each pack and every unit used or returned,
--    once per thing (a retry never uses a second unit).
-- 3. Every business gets its first 10 products from photos free, once
--    (ensure_smart_setup_trial), so nobody loses what they use today.
-- 4. use_pack_unit: the oldest-ending pack first, free and sponsored before
--    bought. A product saved from a photo suggestion uses one Smart Setup
--    unit; a suggestion rejected or retried uses none.
-- 5. Messages: queue_message (0112) draws on a message pack before the
--    Balance; a message the provider fails gives its unit back.
-- 6. settle_ascend_order (0154): paying for a pack creates it.
-- 7. T01 (still adding products one by one) goes live: Smart Setup can now
--    be delivered.
--
-- Reads: price_book_entry, ascend_order, settle_ascend_order (0154),
-- record_purchase (0065), entitlement, queue_message (0112), message,
-- in_session_window, messaging_daily_cap (0110), has_restriction (0112),
-- available_balance (0025), offer_rule (0155), audit_log (0001).
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 1. The price book
-- ---------------------------------------------------------------------------
insert into price_book_entry (country_code, sku, name, kind, amount, currency_code, duration_days, capacity,
                              section, blurb, offer_mode, product_set_key, sort, active,
                              terms, free_alternative, free_alternative_href, delivery)
values
  ('GH', 'smart_setup_10', 'AI Smart Setup, 10 products', 'capacity', 10, 'GHS', null, '{"smart_setup": 10}',
   'packs', 'Turn product photos into drafts you review', 'buy', null, 51, true,
   array['Only products you save use a unit. A suggestion you change or reject is free.',
         'Unused units stay yours. They do not expire.',
         'Adding products yourself stays free.'],
   'Keep adding products myself for free', '/products', 'switches_on')
on conflict (country_code, sku) do update
  set name = excluded.name, kind = excluded.kind, amount = excluded.amount, capacity = excluded.capacity,
      section = excluded.section, blurb = excluded.blurb, offer_mode = excluded.offer_mode, sort = excluded.sort,
      active = excluded.active, terms = excluded.terms, free_alternative = excluded.free_alternative,
      free_alternative_href = excluded.free_alternative_href, delivery = excluded.delivery;

update price_book_entry
   set name = 'AI Smart Setup, 100 products', offer_mode = 'buy', blurb = 'Turn 100 product photos into drafts you review',
       terms = array['Only products you save use a unit. A suggestion you change or reject is free.',
                     'Unused units stay yours. They do not expire.',
                     'Adding products yourself stays free.'],
       free_alternative = 'Keep adding products myself for free', free_alternative_href = '/products'
 where sku = 'smart_setup_100';

update price_book_entry
   set terms = array['Only messages that are sent use a unit. One the provider cannot deliver is given back.',
                     'Only to customers who agreed to hear from you.',
                     'Unused messages stay yours. They do not expire.']
 where sku in ('whatsapp_500', 'sms_1000');

-- ---------------------------------------------------------------------------
-- 2. Packs and their units
-- ---------------------------------------------------------------------------
create table if not exists usage_pack (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  capability text not null check (capability in ('smart_setup', 'whatsapp_sends', 'sms_sends')),
  units int not null check (units > 0),
  source text not null check (source in ('purchase', 'trial', 'support_grant', 'sponsorship')),
  ascend_order_id uuid references ascend_order(id),
  name text not null,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists usage_pack_business on usage_pack (business_id, capability);
create unique index if not exists usage_pack_one_trial on usage_pack (business_id, capability) where source = 'trial';
create unique index if not exists usage_pack_one_per_order on usage_pack (ascend_order_id) where ascend_order_id is not null;
alter table usage_pack enable row level security;

create table if not exists usage_entry (
  id bigint generated always as identity primary key,
  pack_id uuid not null references usage_pack(id),
  business_id uuid not null references business(id),
  units int not null check (units <> 0),
  reason text not null check (reason in ('use', 'return')),
  entity_type text not null,
  entity_id uuid not null,
  at timestamptz not null default now()
);
-- Once per thing: a retry never uses a second unit, a return happens once.
create unique index if not exists usage_entry_once on usage_entry (business_id, entity_type, entity_id, reason);
create index if not exists usage_entry_pack on usage_entry (pack_id);
alter table usage_entry enable row level security;
revoke update, delete on usage_entry from public;

create or replace function pack_left(p_pack uuid)
returns int
language sql stable
set search_path = public, pg_temp
as $$
  select p.units + coalesce((select sum(e.units) from usage_entry e where e.pack_id = p.id), 0)::int
    from usage_pack p where p.id = p_pack;
$$;

create or replace function units_left(p_business uuid, p_capability text)
returns int
language sql stable
set search_path = public, pg_temp
as $$
  select coalesce(sum(greatest(0, pack_left(p.id))), 0)::int
    from usage_pack p
   where p.business_id = p_business and p.capability = p_capability
     and (p.expires_at is null or p.expires_at > now());
$$;

-- Every business's first 10 products from photos, free, once.
create or replace function ensure_smart_setup_trial(p_business uuid)
returns int
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
begin
  insert into usage_pack (business_id, capability, units, source, name)
  values (p_business, 'smart_setup', 10, 'trial', 'Your first 10 products from photos, free')
  on conflict do nothing;
  return units_left(p_business, 'smart_setup');
end;
$fn$;

-- Uses one unit for one thing. Returns the pack used, or used=false when
-- nothing is left (the caller decides what that means; it never charges).
create or replace function use_pack_unit(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_cap text := p->>'capability';
  v_type text := p->>'entity_type';
  v_entity uuid := (p->>'entity_id')::uuid;
  v_pack usage_pack%rowtype;
  v_done usage_entry%rowtype;
begin
  if v_type is null or v_type !~ '^[a-z_]{2,40}$' then
    raise exception 'entity_type_invalid';
  end if;
  select * into v_done from usage_entry
   where business_id = v_business and entity_type = v_type and entity_id = v_entity and reason = 'use';
  if found then
    return jsonb_build_object('used', true, 'pack_id', v_done.pack_id, 'duplicate', true);
  end if;
  perform pg_advisory_xact_lock(hashtext('packs:' || v_business::text || ':' || v_cap));
  select pk.* into v_pack
    from usage_pack pk
   where pk.business_id = v_business and pk.capability = v_cap
     and (pk.expires_at is null or pk.expires_at > now())
     and pack_left(pk.id) > 0
   order by pk.expires_at nulls last,
            case pk.source when 'sponsorship' then 0 when 'trial' then 1 when 'support_grant' then 2 else 3 end,
            pk.created_at
   limit 1;
  if not found then
    return jsonb_build_object('used', false, 'left', 0);
  end if;
  insert into usage_entry (pack_id, business_id, units, reason, entity_type, entity_id)
  values (v_pack.id, v_business, -1, 'use', v_type, v_entity);
  return jsonb_build_object('used', true, 'pack_id', v_pack.id, 'left', units_left(v_business, v_cap), 'duplicate', false);
end;
$fn$;

create or replace function return_pack_unit(p_business uuid, p_type text, p_entity uuid)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_used usage_entry%rowtype;
begin
  select * into v_used from usage_entry
   where business_id = p_business and entity_type = p_type and entity_id = p_entity and reason = 'use';
  if not found then
    return false;
  end if;
  insert into usage_entry (pack_id, business_id, units, reason, entity_type, entity_id)
  values (v_used.pack_id, p_business, 1, 'return', p_type, p_entity)
  on conflict do nothing;
  return found;
end;
$fn$;

-- A message the provider could not deliver gives its unit back, once,
-- however its failure arrives (0107's delivery report or an attempt).
create or replace function message_returns_pack_unit()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
begin
  if new.status::text in ('failed', 'bounced') and old.status::text not in ('failed', 'bounced') then
    perform return_pack_unit(new.business_id, 'message', new.id);
  end if;
  return new;
end;
$fn$;

drop trigger if exists message_returns_pack_unit on message;
create trigger message_returns_pack_unit after update of status on message
  for each row execute function message_returns_pack_unit();

-- ---------------------------------------------------------------------------
-- 5. Messages draw on a message pack before the Balance (0112's
--    queue_message, with the pack step; everything else as it was).
-- ---------------------------------------------------------------------------
create or replace function queue_message(p jsonb)
returns jsonb
language plpgsql security definer
as $$
declare
  v_template message_template%rowtype;
  v_customer customer%rowtype;
  v_business_name text;
  v_body text;
  v_pair record;
  v_balance numeric;
  v_message uuid;
  v_entry uuid;
  v_service_key text;
  v_recipient text;
  v_in_window boolean;
  v_use_template boolean;
  v_vars jsonb;
  v_client_ref text := p->>'client_ref';
  v_existing message%rowtype;
  v_cap text;
  v_from_pack boolean := false;
  v_used jsonb;
begin
  if v_client_ref is not null then
    select * into v_existing from message where client_ref = v_client_ref and business_id = (p->>'business_id')::uuid;
    if found then
      return jsonb_build_object('message_id', v_existing.id, 'status', v_existing.status, 'duplicate', true);
    end if;
  end if;

  select * into v_template from message_template
  where key = p->>'template_key' and active;
  if not found then
    raise exception 'unknown_template';
  end if;

  v_service_key := 'messaging.' || v_template.key;

  if nullif(p->>'customer_id', '') is not null then
    select * into v_customer from customer where id = (p->>'customer_id')::uuid;
  end if;

  v_recipient := coalesce(p->>'recipient', v_customer.phone_e164, '');

  if v_template.purpose = 'marketing' then
    if v_customer.id is null
       or not coalesce(v_customer.marketing_consent, false)
       or v_customer.marketing_opt_out_at is not null then
      insert into message (
        client_ref, business_id, customer_id, template_key, channel, purpose,
        recipient, rendered_body, status, failure_reason,
        source_entity_type, source_entity_id
      ) values (
        v_client_ref, (p->>'business_id')::uuid, v_customer.id, v_template.key,
        v_template.channel, v_template.purpose, v_recipient, '', 'blocked_no_consent',
        'customer has not agreed to marketing messages',
        p->>'source_entity_type', nullif(p->>'source_entity_id', '')::uuid
      )
      returning id into v_message;
      return jsonb_build_object('message_id', v_message, 'status', 'blocked_no_consent', 'duplicate', false);
    end if;
  end if;

  -- The daily marketing cap (0110): refused and recorded, never charged.
  if v_template.purpose::text = 'marketing'
     and (select count(*) from message m
           where m.business_id = (p->>'business_id')::uuid and m.purpose::text = 'marketing'
             and m.status::text in ('queued', 'sent', 'delivered', 'read')
             and m.created_at >= date_trunc('day', now()))
         >= messaging_daily_cap((p->>'business_id')::uuid) then
    insert into message (
      client_ref, business_id, customer_id, template_key, channel, purpose,
      recipient, rendered_body, status, failure_reason,
      source_entity_type, source_entity_id
    ) values (
      v_client_ref, (p->>'business_id')::uuid, v_customer.id, v_template.key,
      v_template.channel, v_template.purpose, v_recipient, '', 'blocked_limit',
      'the daily limit of ' || messaging_daily_cap((p->>'business_id')::uuid) || ' marketing messages has been reached',
      p->>'source_entity_type', nullif(p->>'source_entity_id', '')::uuid
    )
    returning id into v_message;
    return jsonb_build_object('message_id', v_message, 'status', 'blocked_limit', 'duplicate', false);
  end if;

  -- A marketing restriction from a risk case (0112): refused and recorded, never charged.
  if v_template.purpose::text = 'marketing' and has_restriction((p->>'business_id')::uuid, 'marketing_messages') then
    insert into message (
      client_ref, business_id, customer_id, template_key, channel, purpose,
      recipient, rendered_body, status, failure_reason,
      source_entity_type, source_entity_id
    ) values (
      v_client_ref, (p->>'business_id')::uuid, v_customer.id, v_template.key,
      v_template.channel, v_template.purpose, v_recipient, '', 'blocked_restricted',
      'marketing messages are paused for this business by Ascend',
      p->>'source_entity_type', nullif(p->>'source_entity_id', '')::uuid
    )
    returning id into v_message;
    return jsonb_build_object('message_id', v_message, 'status', 'blocked_restricted', 'duplicate', false);
  end if;

  select name into v_business_name from business where id = (p->>'business_id')::uuid;

  v_vars := coalesce(p->'variables', '{}'::jsonb)
    || jsonb_build_object(
         'business_name', coalesce(v_business_name, ''),
         'customer_name', coalesce(v_customer.display_name, 'there')
       );

  if v_template.channel = 'whatsapp' then
    v_in_window := in_session_window((p->>'business_id')::uuid, v_recipient);
    v_use_template := not v_in_window;

    if v_use_template and v_template.approval_status <> 'approved' then
      insert into message (
        client_ref, business_id, customer_id, template_key, channel, purpose,
        recipient, rendered_body, status, failure_reason,
        source_entity_type, source_entity_id, sent_in_session, used_template, variables
      ) values (
        v_client_ref, (p->>'business_id')::uuid, v_customer.id, v_template.key,
        v_template.channel, v_template.purpose, v_recipient, '', 'failed',
        'WhatsApp will not deliver this outside a customer conversation until the template is approved',
        p->>'source_entity_type', nullif(p->>'source_entity_id', '')::uuid,
        false, true, v_vars
      )
      returning id into v_message;
      return jsonb_build_object('message_id', v_message, 'status', 'failed',
                                'reason', 'template_not_approved', 'duplicate', false);
    end if;
  else
    v_in_window := null;
    v_use_template := false;
  end if;

  v_body := v_template.body;
  for v_pair in select key, value from jsonb_each_text(v_vars)
  loop
    v_body := replace(v_body, '{{' || v_pair.key || '}}', coalesce(v_pair.value, ''));
  end loop;
  v_body := regexp_replace(v_body, '\{\{[a-z_]+\}\}', '', 'g');

  -- K4: a message pack for this channel pays before the Balance.
  v_cap := case v_template.channel::text when 'whatsapp' then 'whatsapp_sends' when 'sms' then 'sms_sends' else null end;
  if v_template.unit_cost > 0 and v_cap is not null then
    v_from_pack := units_left((p->>'business_id')::uuid, v_cap) > 0;
  end if;

  if v_template.unit_cost > 0 and not v_from_pack then
    v_balance := available_balance((p->>'business_id')::uuid, v_service_key);

    if v_balance < v_template.unit_cost then
      insert into message (
        client_ref, business_id, customer_id, template_key, channel, purpose,
        recipient, rendered_body, status, cost, failure_reason,
        source_entity_type, source_entity_id, sent_in_session, used_template, variables
      ) values (
        v_client_ref, (p->>'business_id')::uuid, v_customer.id, v_template.key,
        v_template.channel, v_template.purpose, v_recipient, v_body,
        'blocked_no_balance', v_template.unit_cost,
        'not enough Ascend Balance to send this message',
        p->>'source_entity_type', nullif(p->>'source_entity_id', '')::uuid,
        v_in_window, v_use_template, v_vars
      )
      returning id into v_message;
      return jsonb_build_object('message_id', v_message, 'status', 'blocked_no_balance', 'duplicate', false);
    end if;
  end if;

  insert into message (
    client_ref, business_id, customer_id, template_key, channel, purpose,
    recipient, rendered_body, status, cost,
    source_entity_type, source_entity_id, sent_in_session, used_template, variables
  ) values (
    v_client_ref, (p->>'business_id')::uuid, v_customer.id, v_template.key,
    v_template.channel, v_template.purpose, v_recipient, v_body, 'queued',
    case when v_from_pack then 0 else v_template.unit_cost end,
    p->>'source_entity_type', nullif(p->>'source_entity_id', '')::uuid,
    v_in_window, v_use_template, v_vars
  )
  returning id into v_message;

  if v_from_pack then
    v_used := use_pack_unit(jsonb_build_object('business_id', p->>'business_id', 'capability', v_cap,
                                               'entity_type', 'message', 'entity_id', v_message));
    -- The last unit went to another send a moment ago: the Balance pays,
    -- if it can; otherwise the message is held, never charged.
    if not coalesce((v_used->>'used')::boolean, false) then
      v_from_pack := false;
      if available_balance((p->>'business_id')::uuid, v_service_key) < v_template.unit_cost then
        update message set status = 'blocked_no_balance', cost = v_template.unit_cost,
               failure_reason = 'not enough Ascend Balance to send this message'
         where id = v_message;
        return jsonb_build_object('message_id', v_message, 'status', 'blocked_no_balance', 'duplicate', false);
      end if;
      update message set cost = v_template.unit_cost where id = v_message;
    end if;
  end if;

  if v_template.unit_cost > 0 and not v_from_pack then
    insert into balance_entry (
      business_id, kind, amount, currency_code, service_key,
      source_entity_type, source_entity_id
    ) values (
      (p->>'business_id')::uuid, 'deduction', -1 * v_template.unit_cost, 'GHS',
      v_service_key, 'message', v_message
    )
    returning id into v_entry;

    update message set balance_entry_id = v_entry where id = v_message;
  end if;

  return jsonb_build_object(
    'message_id', v_message,
    'status', 'queued',
    'as_template', v_use_template,
    'from_pack', v_from_pack,
    'duplicate', false
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Paying for a pack creates it (0154's settle, plus the pack).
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
    -- K4: a pack of units, ready to use.
    if v_entry.kind = 'capacity' and v_entry.capacity is not null then
      select k into v_cap from jsonb_object_keys(v_entry.capacity) k
       where k in ('smart_setup', 'whatsapp_sends', 'sms_sends') limit 1;
      if v_cap is not null and coalesce((v_entry.capacity->>v_cap)::int, 0) > 0 then
        insert into usage_pack (business_id, capability, units, source, ascend_order_id, name)
        values (v_order.business_id, v_cap, (v_entry.capacity->>v_cap)::int, 'purchase', v_order.id, v_entry.name)
        on conflict do nothing;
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
-- 7. T01 goes live, unless Ascend paused it.
-- ---------------------------------------------------------------------------
update offer_rule set status = 'live', note = 'Smart Setup can be delivered (K4)', updated_at = now()
 where id = 'T01' and status = 'waiting';

revoke all on function pack_left(uuid) from public, anon, authenticated;
revoke all on function units_left(uuid, text) from public, anon, authenticated;
revoke all on function ensure_smart_setup_trial(uuid) from public, anon, authenticated;
revoke all on function use_pack_unit(jsonb) from public, anon, authenticated;
revoke all on function return_pack_unit(uuid, text, uuid) from public, anon, authenticated;
revoke all on function settle_ascend_order(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function pack_left(uuid) to service_role;
grant execute on function units_left(uuid, text) to service_role;
grant execute on function ensure_smart_setup_trial(uuid) to service_role;
grant execute on function use_pack_unit(jsonb) to service_role;
grant execute on function return_pack_unit(uuid, text, uuid) to service_role;
grant execute on function settle_ascend_order(uuid, text, text, uuid) to service_role;
