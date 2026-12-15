-- 0212: Customers, the gaps left inside E1 to E4 (Customers, CRM & Customer
-- Lifecycle Experience spec v1.0).
--
--   1. An offer goes only to a customer whose agreement was recorded with how
--      they gave it (marketing_permission). queue_message asks it when the
--      offer is written; hold_marketing_without_permission asks again just
--      before the sender picks messages up. Saying no stops offers already
--      waiting to go, and gives back what they cost.
--   2. Saying no for a customer who was never asked leaves a dated record of
--      who recorded it (consent_record.kind = 'refusal').
--   3. update_customer_details: corrections to name, phone and email, with
--      the change in the audit log. Invoices and receipts already issued keep
--      the details they were issued with (document_party_snapshot).
--   4. move_followup: the person a follow-up belongs to may move its day.
--   5. A follow-up can say what it is about (an overdue invoice, a quotation
--      waiting for an answer), so a suggestion is never added twice.
--
-- Columns read (checked against live): consent_record (id, business_id,
-- customer_id, purpose, channel, source, evidence, granted_at, withdrawn_at,
-- withdrawn_source, scope); customer (id, business_id, display_name,
-- phone_e164, email, organisation_name, marketing_consent,
-- marketing_opt_out_at, updated_at, phone_normalised); message (id,
-- business_id, customer_id, channel, purpose, status, failure_reason,
-- balance_entry_id, cost); balance_entry (business_id, kind, amount,
-- currency_code, service_key, source_entity_type, source_entity_id,
-- reversal_of); document (id, business_id, customer_id, number,
-- issued_snapshot); task (id, business_id, title, status, assigned_membership_id,
-- due_at, source_entity_type, source_entity_id, created_by, updated_at);
-- audit_log; event_outbox; commercial_transaction (business_id, customer_id,
-- occurred_at, status) for win_back_customers.

-- ---------------------------------------------------------------------------
-- 1. Who may be sent an offer
-- ---------------------------------------------------------------------------
alter table consent_record add column if not exists kind text not null default 'grant';
do $$ begin
  alter table consent_record add constraint consent_record_kind_known check (kind in ('grant', 'refusal'));
exception when duplicate_object then null; end $$;

-- opted_out, not_opted_in, needs_checking or opted_in: the same reading as
-- customer_relationships (0210), per customer, and for a channel when one is
-- given. An agreement recorded for email is not an agreement to WhatsApp.
create or replace function marketing_permission(p_customer uuid, p_channel text default null)
returns text
language sql stable security definer
set search_path = public, pg_temp
as $fn$
  select case
           when c.id is null then 'not_opted_in'
           when c.marketing_opt_out_at is not null then 'opted_out'
           when g.id is null then case when c.marketing_consent then 'needs_checking' else 'not_opted_in' end
           when g.source = 'shop_checkout' or coalesce(g.evidence, '{}'::jsonb) ? 'method' then
             case when p_channel is null or g.channel is null or g.channel = p_channel then 'opted_in' else 'not_opted_in' end
           else 'needs_checking'
         end
    from (select p_customer as id) k
    left join customer c on c.id = k.id
    left join lateral (
      select r.id, r.source, r.evidence, r.channel
        from consent_record r
       where r.customer_id = k.id and r.purpose = 'marketing'
         and r.kind = 'grant' and r.withdrawn_at is null
       order by r.granted_at desc
       limit 1
    ) g on true
$fn$;

revoke all on function marketing_permission(uuid, text) from public, anon, authenticated;
grant execute on function marketing_permission(uuid, text) to service_role;

-- Stop one offer that is still waiting to go: it is held as "no consent",
-- the Balance gets back what it was charged and a message pack its unit.
create or replace function stop_queued_marketing(p_message uuid, p_reason text)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_message message%rowtype;
begin
  select * into v_message from message where id = p_message for update;
  if not found or v_message.status::text <> 'queued' or v_message.purpose::text <> 'marketing' then
    return false;
  end if;
  update message set status = 'blocked_no_consent', failure_reason = p_reason where id = v_message.id;
  if v_message.balance_entry_id is not null then
    insert into balance_entry (business_id, kind, amount, currency_code, service_key,
                               source_entity_type, source_entity_id, reversal_of)
    values (v_message.business_id, 'reversal', v_message.cost, 'GHS',
            'messaging.refund', 'message', v_message.id, v_message.balance_entry_id);
  end if;
  perform return_pack_unit(v_message.business_id, 'message', v_message.id);
  return true;
end
$fn$;

revoke all on function stop_queued_marketing(uuid, text) from public, anon, authenticated;
grant execute on function stop_queued_marketing(uuid, text) to service_role;

-- The sender's last look: offers waiting to go whose customer no longer
-- has a recorded agreement for that channel are held, not sent.
create or replace function hold_marketing_without_permission(p_limit int default 500)
returns int
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_id uuid;
  v_n int := 0;
begin
  for v_id in
    select m.id from message m
     where m.status::text = 'queued' and m.purpose::text = 'marketing'
       and marketing_permission(m.customer_id, m.channel::text) <> 'opted_in'
     order by m.created_at
     limit greatest(1, least(coalesce(p_limit, 500), 5000))
  loop
    if stop_queued_marketing(v_id, 'held before sending: their agreement to offers is no longer on record for this channel') then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end
$fn$;

revoke all on function hold_marketing_without_permission(int) from public, anon, authenticated;
grant execute on function hold_marketing_without_permission(int) to service_role;

-- Saying no, however it arrives (the profile, a STOP reply, a support fix),
-- stops the offers already waiting for that customer.
create or replace function customer_said_no_stops_offers()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_id uuid;
begin
  if new.marketing_opt_out_at is not null and old.marketing_opt_out_at is null then
    for v_id in
      select id from message
       where customer_id = new.id and status::text = 'queued' and purpose::text = 'marketing'
    loop
      perform stop_queued_marketing(v_id, 'they said no to offers before it went');
    end loop;
  end if;
  return new;
end
$fn$;

drop trigger if exists customer_said_no_stops_offers on customer;
create trigger customer_said_no_stops_offers
  after update of marketing_opt_out_at on customer
  for each row execute function customer_said_no_stops_offers();

-- ---------------------------------------------------------------------------
-- 2. record_consent (0066), with how a withdrawal came and a record of a
--    no from someone who never agreed. Granting is as it was.
-- ---------------------------------------------------------------------------
create or replace function record_consent(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_customer uuid := (p->>'customer_id')::uuid;
  v_business uuid := (p->>'business_id')::uuid;
  v_purpose text := coalesce(nullif(p->>'purpose', ''), 'marketing');
  v_granted boolean := coalesce((p->>'granted')::boolean, true);
  v_source text := coalesce(nullif(p->>'source', ''), 'merchant_recorded');
  v_record uuid;
begin
  if v_customer is null or v_business is null then
    raise exception 'customer_and_business_required';
  end if;

  if v_granted then
    select id into v_record
    from consent_record
    where customer_id = v_customer and purpose = v_purpose and kind = 'grant' and withdrawn_at is null
    limit 1;

    if v_record is null then
      insert into consent_record (
        business_id, customer_id, purpose, channel, source, evidence
      ) values (
        v_business, v_customer, v_purpose,
        nullif(p->>'channel', ''),
        v_source,
        coalesce(p->'evidence', '{}'::jsonb)
      )
      returning id into v_record;
    end if;
  else
    update consent_record
       set withdrawn_at = now(),
           withdrawn_source = v_source,
           evidence = case when p ? 'evidence'
                           then evidence || jsonb_build_object('withdrawal', p->'evidence')
                           else evidence end
     where customer_id = v_customer
       and purpose = v_purpose
       and kind = 'grant'
       and withdrawn_at is null
    returning id into v_record;

    -- Nothing was standing: they were never asked, or said no before. The
    -- no is still worth a dated record of who wrote it down, unless one is
    -- already there for this opt-out.
    if v_record is null and not exists (
      select 1 from consent_record r join customer c on c.id = r.customer_id
       where r.customer_id = v_customer and r.purpose = v_purpose and r.kind = 'refusal'
         and c.marketing_opt_out_at is not null and r.granted_at >= c.marketing_opt_out_at
    ) then
      insert into consent_record (
        business_id, customer_id, purpose, channel, source, evidence, kind,
        granted_at, withdrawn_at, withdrawn_source
      ) values (
        v_business, v_customer, v_purpose, nullif(p->>'channel', ''), v_source,
        coalesce(p->'evidence', '{}'::jsonb), 'refusal', now(), now(), v_source
      )
      returning id into v_record;
    end if;
  end if;

  if v_purpose = 'marketing' then
    update customer
       set marketing_consent = v_granted,
           marketing_opt_out_at = case when v_granted then null else coalesce(marketing_opt_out_at, now()) end,
           updated_at = now()
     where id = v_customer;
  end if;

  return jsonb_build_object('consent_id', v_record, 'purpose', v_purpose, 'granted', v_granted);
end;
$fn$;

revoke all on function record_consent(jsonb) from public, anon, authenticated;
grant execute on function record_consent(jsonb) to service_role;

-- 0066's guard for the flag set directly reads standing grants only.
create or replace function consent_flag_leaves_a_record()
returns trigger
language plpgsql
as $fn$
begin
  if new.marketing_consent = old.marketing_consent then
    return new;
  end if;
  if new.marketing_consent then
    if not exists (
      select 1 from consent_record
      where customer_id = new.id and purpose = 'marketing' and kind = 'grant' and withdrawn_at is null
    ) then
      insert into consent_record (business_id, customer_id, purpose, source, evidence)
      values (new.business_id, new.id, 'marketing', 'flag_set_directly',
              jsonb_build_object('note', 'recorded by trigger in 0066'));
    end if;
  else
    update consent_record
       set withdrawn_at = now()
     where customer_id = new.id and purpose = 'marketing' and kind = 'grant' and withdrawn_at is null;
  end if;
  return new;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 1, continued. queue_message (0156), asking marketing_permission instead of
-- the flag. Everything else exactly as 0156 left it.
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

  -- 0212: an offer goes only to a customer whose agreement was recorded with
  -- how they gave it, for this channel. The old flag alone is not enough.
  if v_template.purpose = 'marketing' then
    if v_customer.id is null
       or marketing_permission(v_customer.id, v_template.channel::text) <> 'opted_in' then
      insert into message (
        client_ref, business_id, customer_id, template_key, channel, purpose,
        recipient, rendered_body, status, failure_reason,
        source_entity_type, source_entity_id
      ) values (
        v_client_ref, (p->>'business_id')::uuid, v_customer.id, v_template.key,
        v_template.channel, v_template.purpose, v_recipient, '', 'blocked_no_consent',
        case marketing_permission(v_customer.id, v_template.channel::text)
          when 'needs_checking' then 'their agreement to offers was recorded without how they gave it; check with them first'
          when 'opted_out' then 'they said no to offers'
          else 'customer has not agreed to marketing messages' end,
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
-- 3. Correcting a customer's details
-- ---------------------------------------------------------------------------
-- What an issued document said about its customer, frozen the first time
-- the customer's details change after it was issued. Invoices, receipts and
-- their links read this first, so a corrected name never rewrites a
-- document the customer already has.
create table if not exists document_party_snapshot (
  document_id uuid primary key references document(id) on delete cascade,
  business_id uuid not null references business(id),
  customer_id uuid references customer(id) on delete set null,
  display_name text,
  phone_e164 text,
  email text,
  organisation_name text,
  frozen_at timestamptz not null default now()
);
create index if not exists document_party_snapshot_customer on document_party_snapshot (customer_id);
alter table document_party_snapshot enable row level security;

-- p: business_id, actor_membership_id, customer_id, expected_updated_at,
--    and any of display_name, phone_e164 ('' to clear), email ('' to clear).
-- The phone arrives already in +233 form (lib/auth/phone.ts).
create or replace function update_customer_details(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_old customer%rowtype;
  v_name text;
  v_phone text;
  v_email text;
  v_other uuid;
  v_change jsonb := '{}'::jsonb;
  v_frozen int := 0;
begin
  if not exists (select 1 from business_membership
                  where id = v_actor and business_id = v_business and status = 'active') then
    raise exception 'not_allowed';
  end if;
  select * into v_old from customer
   where id = nullif(p->>'customer_id', '')::uuid and business_id = v_business
   for update;
  if not found then raise exception 'customer_not_found'; end if;
  if nullif(p->>'expected_updated_at', '') is not null
     and v_old.updated_at is distinct from (p->>'expected_updated_at')::timestamptz then
    raise exception 'customer_changed';
  end if;

  v_name := case when p ? 'display_name' then btrim(coalesce(p->>'display_name', '')) else v_old.display_name end;
  v_phone := case when p ? 'phone_e164' then nullif(btrim(coalesce(p->>'phone_e164', '')), '') else v_old.phone_e164 end;
  v_email := case when p ? 'email' then nullif(lower(btrim(coalesce(p->>'email', ''))), '') else v_old.email end;

  if length(coalesce(v_name, '')) < 2 then raise exception 'name_needed'; end if;
  if length(v_name) > 120 then raise exception 'name_too_long'; end if;
  if v_email is not null and v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'email_incomplete'; end if;

  if v_phone is not null and normalise_phone(v_phone) is distinct from v_old.phone_normalised then
    select id into v_other from customer
     where business_id = v_business and phone_normalised = normalise_phone(v_phone) and id <> v_old.id
     limit 1;
    if v_other is not null then
      raise exception 'phone_in_use' using detail = v_other::text;
    end if;
  end if;

  if v_name is distinct from v_old.display_name then
    v_change := v_change || jsonb_build_object('display_name', jsonb_build_object('from', v_old.display_name, 'to', v_name));
  end if;
  if v_phone is distinct from v_old.phone_e164 then
    v_change := v_change || jsonb_build_object('phone_e164', jsonb_build_object('from', v_old.phone_e164, 'to', v_phone));
  end if;
  if v_email is distinct from v_old.email then
    v_change := v_change || jsonb_build_object('email', jsonb_build_object('from', v_old.email, 'to', v_email));
  end if;
  if v_change = '{}'::jsonb then
    return jsonb_build_object('customer_id', v_old.id, 'unchanged', true, 'updated_at', v_old.updated_at);
  end if;

  insert into document_party_snapshot (document_id, business_id, customer_id, display_name, phone_e164, email, organisation_name)
  select d.id, d.business_id, v_old.id, v_old.display_name, v_old.phone_e164, v_old.email, v_old.organisation_name
    from document d
   where d.business_id = v_business and d.customer_id = v_old.id and d.number is not null
  on conflict (document_id) do nothing;
  get diagnostics v_frozen = row_count;

  update customer
     set display_name = v_name, phone_e164 = v_phone, email = v_email, updated_at = now()
   where id = v_old.id
  returning updated_at into v_old.updated_at;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'customer.details_changed', 'customer', v_old.id,
          jsonb_build_object('change', v_change, 'documents_kept_as_issued', v_frozen));

  insert into event_outbox (event_type, business_id, actor_membership_id, channel, product_set,
                            entity_type, entity_id, payload, business_date)
  values ('customer.details.changed', v_business, v_actor, 'business_web', 'customers',
          'customer', v_old.id, jsonb_build_object('fields', (select jsonb_agg(k) from jsonb_object_keys(v_change) k)),
          current_date);

  return jsonb_build_object('customer_id', v_old.id, 'unchanged', false, 'updated_at', v_old.updated_at,
                            'documents_kept_as_issued', v_frozen);
end
$fn$;

revoke all on function update_customer_details(jsonb) from public, anon, authenticated;
grant execute on function update_customer_details(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Moving a follow-up's day
-- ---------------------------------------------------------------------------
-- p: business_id, actor_membership_id, task_id, due_at ('' for no day),
--    expected_updated_at. The person it belongs to may move it; so may an
--    owner or manager. An unassigned one, whoever wrote it. Office's
--    update_task stays the way to give it to someone else.
create or replace function move_followup(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_task task%rowtype;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_due timestamptz := nullif(p->>'due_at', '')::timestamptz;
  v_change jsonb;
begin
  select * into v_task from task
   where id = nullif(p->>'task_id', '')::uuid and business_id = (p->>'business_id')::uuid
     and source_entity_type = 'customer'
   for update;
  if not found then raise exception 'task_not_found'; end if;
  if not exists (select 1 from business_membership
                  where id = v_actor and business_id = v_task.business_id and status = 'active') then
    raise exception 'not_allowed';
  end if;
  -- coalesce: with nobody assigned, a bare comparison is null and would let
  -- anyone through.
  if not coalesce(office_runs_the_place(v_actor, v_task.business_id)
                  or v_task.assigned_membership_id = v_actor
                  or (v_task.assigned_membership_id is null and v_task.created_by = v_actor), false) then
    raise exception 'someone_elses';
  end if;
  if v_task.status in ('done', 'cancelled') then raise exception 'task_closed'; end if;
  if nullif(p->>'expected_updated_at', '') is not null
     and v_task.updated_at is distinct from (p->>'expected_updated_at')::timestamptz then
    raise exception 'task_changed';
  end if;
  if v_due is not distinct from v_task.due_at then
    return jsonb_build_object('task_id', v_task.id, 'unchanged', true, 'updated_at', v_task.updated_at);
  end if;

  v_change := jsonb_build_object('due', jsonb_build_object('from', v_task.due_at, 'to', v_due));
  update task set due_at = v_due, updated_at = now() where id = v_task.id
  returning updated_at into v_task.updated_at;

  insert into event_outbox (event_type, business_id, actor_membership_id, channel, product_set,
                            entity_type, entity_id, payload, business_date)
  values ('office.task.updated', v_task.business_id, v_actor, 'business_web', 'customers',
          'task', v_task.id, v_change, current_date);
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_task.business_id, v_actor, 'task.updated', 'task', v_task.id, v_change);

  return jsonb_build_object('task_id', v_task.id, 'unchanged', false, 'updated_at', v_task.updated_at);
end
$fn$;

revoke all on function move_followup(jsonb) from public, anon, authenticated;
grant execute on function move_followup(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 5. What a follow-up is about
-- ---------------------------------------------------------------------------
alter table task add column if not exists about_entity_type text;
alter table task add column if not exists about_entity_id uuid;
create index if not exists task_about on task (business_id, about_entity_type, about_entity_id)
  where about_entity_id is not null;

-- create_followup (0210), taking about_type and about_id. An open
-- follow-up already about the same invoice or quotation is the one returned.
create or replace function create_followup(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_customer uuid;
  v_title text := btrim(coalesce(p->>'title', ''));
  v_due timestamptz := nullif(p->>'due_at', '')::timestamptz;
  v_about_type text := nullif(p->>'about_type', '');
  v_about uuid := nullif(p->>'about_id', '')::uuid;
  v_assignee uuid;
  v_task uuid;
begin
  if not exists (select 1 from business_membership
                  where id = v_actor and business_id = v_business and status = 'active') then
    raise exception 'not_allowed';
  end if;
  select id into v_customer from customer
   where id = nullif(p->>'customer_id', '')::uuid and business_id = v_business;
  if v_customer is null then raise exception 'customer_not_found'; end if;
  if length(v_title) < 2 then raise exception 'followup_needs_a_reason'; end if;
  if length(v_title) > 200 then v_title := left(v_title, 200); end if;

  if v_about is not null then
    if v_about_type is distinct from 'document' then raise exception 'about_unknown'; end if;
    if not exists (select 1 from document where id = v_about and business_id = v_business and customer_id = v_customer) then
      raise exception 'about_not_found';
    end if;
  else
    v_about_type := null;
  end if;

  if p ? 'assigned_membership_id' then
    v_assignee := nullif(p->>'assigned_membership_id', '')::uuid;
  else
    v_assignee := v_actor;
  end if;
  if v_assignee is not null then
    if not exists (select 1 from business_membership
                    where id = v_assignee and business_id = v_business and status = 'active') then
      raise exception 'not_on_this_team';
    end if;
    if v_assignee <> v_actor and not office_runs_the_place(v_actor, v_business) then
      raise exception 'only_managers_assign';
    end if;
  end if;

  select id into v_task from task
   where business_id = v_business and source_entity_type = 'customer' and source_entity_id = v_customer
     and status in ('open', 'in_progress', 'blocked')
     and (case when v_about is not null
               then about_entity_id = v_about
               else title = v_title and due_at is not distinct from v_due end)
   limit 1;
  if v_task is not null then
    return jsonb_build_object('task_id', v_task, 'duplicate', true);
  end if;

  insert into task (business_id, title, detail, status, assigned_membership_id, due_at,
                    source_entity_type, source_entity_id, created_by, about_entity_type, about_entity_id)
  values (v_business, v_title, nullif(btrim(coalesce(p->>'detail', '')), ''), 'open', v_assignee, v_due,
          'customer', v_customer, v_actor, v_about_type, v_about)
  returning id into v_task;

  insert into event_outbox (event_type, business_id, actor_membership_id, channel, product_set,
                            entity_type, entity_id, payload, business_date)
  values ('customer.followup.created', v_business, v_actor, 'business_web', 'customers',
          'task', v_task, jsonb_build_object('customer_id', v_customer, 'due_at', v_due, 'assignee', v_assignee,
                                             'about', case when v_about is null then null
                                                           else jsonb_build_object('type', v_about_type, 'id', v_about) end),
          current_date);

  return jsonb_build_object('task_id', v_task, 'duplicate', false);
end
$fn$;

revoke all on function create_followup(jsonb) from public, anon, authenticated;
grant execute on function create_followup(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 1, continued. Customer Return (0176) counts as reachable only the people
-- queue_message will now send to, so the number Growth shows is the number
-- that gets the message.
-- ---------------------------------------------------------------------------
create or replace function win_back_customers(p_business uuid, p_days int)
returns table (customer_id uuid, display_name text, phone text, last_bought timestamptz, purchases int, reachable boolean)
language sql stable security definer
set search_path = public, pg_temp
as $$
  with bought as (
    select ct.customer_id, max(ct.occurred_at) as last_bought, count(*)::int as purchases
      from commercial_transaction ct
     where ct.business_id = p_business and ct.customer_id is not null
       and ct.status in ('confirmed', 'partially_fulfilled', 'fulfilled', 'completed', 'partially_refunded')
     group by ct.customer_id
  )
  select c.id, c.display_name, c.phone_e164, b.last_bought, b.purchases,
         (c.phone_e164 is not null and marketing_permission(c.id, 'whatsapp') = 'opted_in') as reachable
    from bought b join customer c on c.id = b.customer_id and c.business_id = p_business
   where b.purchases >= 2 and b.last_bought < now() - (p_days || ' days')::interval;
$$;
