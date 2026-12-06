-- 0176: Customer Return (round 8, R7b), from the December design (Ascend
-- Plans Web: Outcome packages and the Customer Return checkout).
--
-- Customer Return, GHS 265 for 90 days: one win-back campaign prepared,
-- a 90-day follow-up workflow, and 300 WhatsApp messages. Quote, paid, a
-- draft workflow, the owner's approval, running, with stop:
--
-- 1. price_book_entry.quote_lines: a quote can show what a package is made
--    of. create_ascend_quote (0155) uses them when they are there.
-- 2. Product set, capability and the price book entry, delivered only
--    after the owner approves (delivery 'needs_approval', 0154).
-- 3. win_back_sends: the 300 messages are a pack only this workflow uses,
--    one unit for each message that goes, given back if WhatsApp fails it
--    (0156). Invoice and booking reminders never draw on it, and the
--    workflow never charges the Balance: when the messages run out it stops.
-- 4. Paying creates the draft workflow (settle_ascend_order, 0172). Nothing
--    is sent from a draft. The generic approve paths refuse it: it is
--    approved on its own page, which approves the order with it and starts
--    the 90 days from that moment.
-- 5. Who it messages: regulars (two or more purchases) whose last purchase
--    is older than the owner's choice of 30, 60 or 90 days, who agreed to
--    hear from the business, have not opted out, and have a phone number.
--    queue_message checks consent, the daily cap and restrictions again.
-- 6. run_win_back, each relay tick: between 9am and 7pm only; one message,
--    then one follow-up after 14 days if the owner chose it, and none to a
--    customer who came back. It waits, sending nothing, until WhatsApp
--    approves the message. It ends 90 days after approval, or when the
--    messages are used, or when the owner stops it.
--
-- Tables read (checked against 0001 to 0175): price_book_entry, ascend_quote
-- (0154, 0155), offer_rule, offer_event (0155), usage_pack, usage_entry,
-- units_left, use_pack_unit (0156), workflow, workflow_template,
-- workflow_run, workflow_action (0157), ascend_order (0153, 0154),
-- record_purchase (0065), entitlement, customer (marketing_consent,
-- marketing_opt_out_at, phone_e164, display_name), commercial_transaction
-- (customer_id, status, occurred_at; 0082), message, message_template
-- (approval_status, 0027), messaging_daily_cap (0110), queue_message
-- (0156), require_permission (0081), audit_log.
-- ---------------------------------------------------------------------------

-- 1. Quote lines ------------------------------------------------------------------------

alter table price_book_entry add column if not exists quote_lines jsonb;

create or replace function create_ascend_quote(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_sku text := nullif(p->>'sku', '');
  v_from text := nullif(p->>'from', '');
  v_entry price_book_entry%rowtype;
  v_quote ascend_quote%rowtype;
  v_length text;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  if v_from is not null and not exists (select 1 from offer_rule where id = v_from) then
    v_from := null;
  end if;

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
                            duration_days, terms, free_alternative, free_alternative_href, delivery, held_until, created_by,
                            offer_rule_id)
  values (v_business, ascend_quote_reference(), v_entry.id, v_entry.sku, v_entry.name,
          -- R7b: what a package is made of, when the price book says so.
          coalesce(v_entry.quote_lines,
                   jsonb_build_array(jsonb_build_object('label', v_entry.name, 'amount', v_entry.amount, 'detail', v_length))),
          v_entry.amount, v_entry.currency_code, v_entry.duration_days, v_entry.terms,
          v_entry.free_alternative, v_entry.free_alternative_href, v_entry.delivery,
          now() + interval '7 days', v_actor, v_from)
  returning * into v_quote;

  if v_from is not null then
    insert into offer_event (business_id, rule_id, event, surface) values (v_business, v_from, 'selected', 'quote');
  end if;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'ascend_quote.created', 'ascend_quote', v_quote.id,
          jsonb_build_object('reference', v_quote.reference, 'sku', v_sku, 'amount', v_quote.amount,
                             'held_until', v_quote.held_until, 'from', v_from));

  return to_jsonb(v_quote) || jsonb_build_object('existing', false);
end;
$fn$;

-- 2. The package ------------------------------------------------------------------------

insert into product_set (key, name, description) values
  ('customer_return', 'Customer Return', 'Bring regulars back with follow-ups you approve.')
on conflict (key) do update set name = excluded.name, description = excluded.description;

insert into capability (key, name, owning_domain, class, description) values
  ('marketing.win_back', 'Customer Return follow-ups', 'messaging', 'optional', 'A win-back workflow to inactive regulars who agreed to hear from the business')
on conflict (key) do update set name = excluded.name, owning_domain = excluded.owning_domain,
  class = excluded.class, description = excluded.description;

insert into product_set_capability (product_set_key, capability_key, embedded) values
  ('customer_return', 'marketing.win_back', false)
on conflict (product_set_key, capability_key) do update set embedded = excluded.embedded;

alter table usage_pack drop constraint if exists usage_pack_capability_check;
alter table usage_pack add constraint usage_pack_capability_check
  check (capability in ('smart_setup', 'whatsapp_sends', 'sms_sends', 'report_run', 'review_run', 'bulk_setup', 'win_back_sends'));

insert into price_book_entry (country_code, sku, name, kind, amount, currency_code, duration_days, capacity,
                              section, blurb, offer_mode, product_set_key, sort, active,
                              terms, free_alternative, free_alternative_href, delivery, quote_lines)
values
  ('GH', 'customer_return_90d', 'Customer Return, 90 days', 'duration_pass', 265, 'GHS', 90, '{"win_back_sends": 300}',
   'bundle', 'Bring regulars back with follow-ups you approve', 'buy', 'customer_return', 5, true,
   array['Does not renew. Ends 90 days after you approve the workflow.',
         'Nothing is sent until you approve the message and who receives it.',
         'Only to customers who agreed to hear from you. Your Balance is never charged for these messages.'],
   'Keep following up with customers myself', '/customers', 'needs_approval',
   '[{"label": "Campaign preparation", "amount": 25, "detail": "One win-back campaign, prepared and checked"},
     {"label": "Follow-up workflow, 90 days", "amount": 90, "detail": "Starts only when you approve it"},
     {"label": "300 WhatsApp messages", "amount": 150, "detail": "Used only on approved sends"}]')
on conflict (country_code, sku) do update
  set name = excluded.name, kind = excluded.kind, amount = excluded.amount, duration_days = excluded.duration_days,
      capacity = excluded.capacity, section = excluded.section, blurb = excluded.blurb, offer_mode = excluded.offer_mode,
      product_set_key = excluded.product_set_key, sort = excluded.sort, active = excluded.active,
      terms = excluded.terms, free_alternative = excluded.free_alternative,
      free_alternative_href = excluded.free_alternative_href, delivery = excluded.delivery,
      quote_lines = excluded.quote_lines;

-- The messages. Marketing, so consent is checked at every send. Unit cost 0:
-- the pack pays, never the Balance. WhatsApp must approve them first.
insert into message_template (key, purpose, channel, country_code, body, unit_cost, provider_name, param_order)
values
  ('customer.win_back', 'marketing', 'whatsapp', 'GH',
   'Hello {{customer_name}}, it has been a while since we saw you at {{business_name}}. {{offer}} Reply STOP if you would rather not hear from us.',
   0, 'customer_win_back', array['customer_name', 'business_name', 'offer']),
  ('customer.win_back.follow_up', 'marketing', 'whatsapp', 'GH',
   'Hello {{customer_name}}, {{business_name}} here again. We would love to see you back. {{offer}} Reply STOP if you would rather not hear from us.',
   0, 'customer_win_back_follow_up', array['customer_name', 'business_name', 'offer'])
on conflict (key) do nothing;

-- 3 and 4. The workflow -----------------------------------------------------------------

insert into workflow_template (key, name, what_it_does, free, single, default_config) values
  ('customer.win_back', 'Customer Return',
   'Messages regulars who have not bought for a while and agreed to hear from you, then follows up once. Stops for anyone who comes back.',
   false, false, '{"inactive_days": 60, "follow_up": true, "offer": ""}')
on conflict (key) do update
  set name = excluded.name, what_it_does = excluded.what_it_does, free = excluded.free,
      single = excluded.single, default_config = excluded.default_config;

alter table workflow add column if not exists ascend_order_id uuid references ascend_order(id);
alter table workflow add column if not exists ends_at timestamptz;
create unique index if not exists workflow_one_per_order on workflow (ascend_order_id) where ascend_order_id is not null;

-- The owner's choices for a win-back, checked.
create or replace function win_back_settings(p_config jsonb)
returns jsonb
language plpgsql immutable
set search_path = public, pg_temp
as $fn$
declare
  v jsonb := '{"inactive_days": 60, "follow_up": true, "offer": ""}'::jsonb || coalesce(p_config, '{}'::jsonb);
  v_offer text := btrim(coalesce(v->>'offer', ''));
begin
  if coalesce(v->>'inactive_days', '') !~ '^(30|60|90)$' then raise exception 'inactive_days_invalid'; end if;
  if coalesce(v->>'follow_up', '') not in ('true', 'false') then raise exception 'follow_up_invalid'; end if;
  if length(v_offer) > 120 then raise exception 'offer_too_long'; end if;
  if v_offer ~ '[{}\r\n]' or v_offer ~ 'https?://' then raise exception 'offer_invalid'; end if;
  return jsonb_build_object('inactive_days', (v->>'inactive_days')::int, 'follow_up', (v->>'follow_up')::boolean, 'offer', v_offer);
end;
$fn$;

-- 0157's settings check, with the win-back refused: it is saved and
-- approved on its own page, never through the generic paths.
create or replace function workflow_settings(p_template text, p_config jsonb, p_business uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_def jsonb;
  v jsonb;
  v_doc document%rowtype;
begin
  if p_template = 'customer.win_back' then
    raise exception 'use_customer_return_page';
  end if;
  select default_config into v_def from workflow_template where key = p_template;
  if v_def is null then
    raise exception 'template_unknown';
  end if;
  v := v_def || coalesce(p_config, '{}'::jsonb);
  if p_template = 'invoice.reminders' then
    if (v->>'every_days')::int not between 3 and 30 then raise exception 'every_days_out_of_range'; end if;
    if (v->>'max_reminders')::int not between 1 and 6 then raise exception 'max_reminders_out_of_range'; end if;
    if (v->>'before_due_days')::int not between 0 and 3 then raise exception 'before_due_out_of_range'; end if;
    if v->>'quiet_after_hour' is not null and (v->>'quiet_after_hour')::int not between 12 and 23 then
      raise exception 'quiet_hour_out_of_range';
    end if;
    v := jsonb_build_object('every_days', (v->>'every_days')::int, 'max_reminders', (v->>'max_reminders')::int,
                            'before_due_days', (v->>'before_due_days')::int,
                            'quiet_after_hour', case when v->>'quiet_after_hour' is null then null else (v->>'quiet_after_hour')::int end);
    if v is distinct from v_def and not has_documents_plus(p_business) then
      raise exception 'timing_needs_documents_plus';
    end if;
  elsif p_template = 'booking.reminders' then
    if (v->>'hours_before')::int not between 2 and 48 then raise exception 'hours_before_out_of_range'; end if;
    v := jsonb_build_object('hours_before', (v->>'hours_before')::int);
  elsif p_template = 'invoice.recurring_draft' then
    if not has_documents_plus(p_business) then raise exception 'needs_documents_plus'; end if;
    if (v->>'day_of_month')::int not between 1 and 28 then raise exception 'day_out_of_range'; end if;
    select * into v_doc from document where id = nullif(v->>'source_document_id', '')::uuid and business_id = p_business;
    if not found or v_doc.type <> 'invoice' or v_doc.customer_id is null then
      raise exception 'source_invoice_not_found';
    end if;
    v := jsonb_build_object('day_of_month', (v->>'day_of_month')::int, 'source_document_id', v_doc.id);
  end if;
  return v;
end;
$fn$;

-- 0172's settle, with two additions: a pack of any paid entry that carries
-- units (Customer Return is a pass with messages), and the draft win-back.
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
    if v_entry.capacity is not null and jsonb_typeof(v_entry.capacity) = 'object' then
      select k into v_cap from jsonb_object_keys(v_entry.capacity) k
       where k in ('smart_setup', 'whatsapp_sends', 'sms_sends', 'report_run', 'review_run', 'bulk_setup', 'win_back_sends') limit 1;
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

-- 0154's approve, refusing an order whose workflow must be approved instead.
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
  if exists (select 1 from workflow where ascend_order_id = v_order.id) then
    raise exception 'approve_the_workflow';
  end if;
  update ascend_order set delivery_status = 'running', approved_at = now(), approved_by = v_actor where id = v_order.id;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'ascend_order.approved', 'ascend_order', v_order.id, jsonb_build_object('reference', v_order.reference));
  return jsonb_build_object('order_id', v_order.id, 'delivery', 'running');
end;
$fn$;

-- 5. Who it messages ----------------------------------------------------------------------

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
         (coalesce(c.marketing_consent, false) and c.marketing_opt_out_at is null and c.phone_e164 is not null) as reachable
    from bought b join customer c on c.id = b.customer_id and c.business_id = p_business
   where b.purchases >= 2 and b.last_bought < now() - (p_days || ' days')::interval;
$$;

-- The owner's draft: change the choices while it is still a draft.
create or replace function save_win_back(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_w workflow%rowtype;
  v_config jsonb;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  select * into v_w from workflow
   where id = (p->>'workflow_id')::uuid and business_id = v_business and template_key = 'customer.win_back' for update;
  if not found then
    raise exception 'workflow_not_found';
  end if;
  if v_w.status <> 'draft' then
    raise exception 'not_a_draft';
  end if;
  v_config := win_back_settings(p->'config');
  update workflow set config = v_config, updated_at = now() where id = v_w.id;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'workflow.saved', 'workflow', v_w.id, jsonb_build_object('template', 'customer.win_back', 'config', v_config));
  return jsonb_build_object('workflow_id', v_w.id, 'config', v_config);
end;
$fn$;

-- Approve and turn on: the order with it, and the 90 days from now.
create or replace function approve_win_back(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_w workflow%rowtype;
  v_order ascend_order%rowtype;
  v_config jsonb;
  v_ends timestamptz := now() + interval '90 days';
  v_reach int;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  select * into v_w from workflow
   where id = (p->>'workflow_id')::uuid and business_id = v_business and template_key = 'customer.win_back' for update;
  if not found then
    raise exception 'workflow_not_found';
  end if;
  if v_w.status <> 'draft' then
    raise exception 'not_a_draft';
  end if;
  -- What the owner looked at is what gets approved.
  if p ? 'expected_config' and win_back_settings(v_w.config) is distinct from win_back_settings(p->'expected_config') then
    raise exception 'settings_changed';
  end if;
  select * into v_order from ascend_order where id = v_w.ascend_order_id for update;
  if not found or v_order.status <> 'paid' or v_order.delivery_status is distinct from 'awaiting_approval' then
    raise exception 'order_not_awaiting_approval';
  end if;
  v_config := win_back_settings(v_w.config);
  select count(*) filter (where reachable)::int into v_reach from win_back_customers(v_business, (v_config->>'inactive_days')::int);

  update workflow
     set config = v_config, approved_config = v_config, approved_hash = md5(v_config::text),
         approved_by = v_actor, approved_at = now(), status = 'active', next_run_at = now(),
         ends_at = v_ends, updated_at = now()
   where id = v_w.id;
  update ascend_order set delivery_status = 'running', approved_at = now(), approved_by = v_actor where id = v_order.id;
  -- The 90 days run from approval, not payment.
  if v_order.purchase_id is not null then
    update entitlement set starts_at = now(), expires_at = v_ends where purchase_id = v_order.purchase_id;
  end if;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'workflow.approved', 'workflow', v_w.id,
          jsonb_build_object('template', 'customer.win_back', 'config', v_config, 'reachable_now', v_reach,
                             'order', v_order.reference, 'ends_at', v_ends));
  return jsonb_build_object('workflow_id', v_w.id, 'status', 'active', 'ends_at', v_ends, 'reachable', v_reach);
end;
$fn$;

-- 6. Running ----------------------------------------------------------------------------------

create or replace function run_win_back(p_limit int default 50)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  w workflow%rowtype;
  c record;
  v_hour int := extract(hour from (now() at time zone 'Africa/Accra'))::int;
  v_today text := to_char(now() at time zone 'Africa/Accra', 'YYYY-MM-DD');
  v_left int;
  v_room int;
  v_done int;
  v_held int;
  v_back int;
  v_result jsonb;
  v_note text;
  v_total int := 0;
  v_approved boolean;
begin
  for w in select * from workflow where template_key = 'customer.win_back' and status = 'active' and approved_config is not null loop
    begin
      v_done := 0; v_held := 0; v_back := 0; v_note := null;

      if w.ends_at is not null and w.ends_at <= now() then
        update workflow set status = 'stopped', updated_at = now() where id = w.id;
        insert into workflow_run (workflow_id, business_id, outcome, note)
        values (w.id, w.business_id, 'done', 'Ended 90 days after you approved it. Unused messages stay yours.');
        continue;
      end if;

      -- Anyone messaged who has bought since: no follow-up, counted as back.
      insert into workflow_action (workflow_id, business_id, action_key, entity_id)
      select w.id, w.business_id, 'back:' || a.entity_id::text, a.entity_id
        from workflow_action a
       where a.workflow_id = w.id and a.action_key like 'first:%'
         and exists (select 1 from commercial_transaction ct
                      where ct.business_id = w.business_id and ct.customer_id = a.entity_id and ct.occurred_at > a.at
                        and ct.status in ('confirmed', 'partially_fulfilled', 'fulfilled', 'completed', 'partially_refunded'))
      on conflict do nothing;
      get diagnostics v_back = row_count;

      -- Sends only between 9am and 7pm in Accra.
      if v_hour between 9 and 18 then
        v_left := units_left(w.business_id, 'win_back_sends');
        select approval_status = 'approved' into v_approved from message_template where key = 'customer.win_back';
        if v_left <= 0 then
          update workflow set status = 'stopped', updated_at = now() where id = w.id;
          v_note := 'All the messages are used, so it stopped. Nothing more is charged.';
        elsif not coalesce(v_approved, false) then
          -- Waiting for WhatsApp: nothing sent, nothing used. Said once a day.
          if not exists (select 1 from workflow_action where workflow_id = w.id and action_key = 'held:' || v_today) then
            insert into workflow_action (workflow_id, business_id, action_key) values (w.id, w.business_id, 'held:' || v_today);
            v_held := 1;
            v_note := 'Waiting for WhatsApp to approve the message. Nothing was sent and no messages were used.';
          end if;
        else
          v_room := messaging_daily_cap(w.business_id) - (
            select count(*) from message m
             where m.business_id = w.business_id and m.purpose::text = 'marketing'
               and m.status::text in ('queued', 'sent', 'delivered', 'read')
               and m.created_at >= date_trunc('day', now()))::int;

          -- The first message, to each reachable inactive regular once.
          for c in
            select x.* from win_back_customers(w.business_id, (w.approved_config->>'inactive_days')::int) x
             where x.reachable
               and not exists (select 1 from workflow_action a where a.workflow_id = w.id and a.action_key = 'first:' || x.customer_id::text)
             order by x.last_bought desc
             limit greatest(0, least(p_limit, v_left, v_room))
          loop
            v_result := queue_message(jsonb_build_object(
              'business_id', w.business_id, 'template_key', 'customer.win_back', 'customer_id', c.customer_id,
              'recipient', c.phone, 'source_entity_type', 'workflow', 'source_entity_id', w.id,
              'client_ref', 'winback:' || w.id::text || ':first:' || c.customer_id::text || ':' || v_today,
              'variables', jsonb_build_object('offer', coalesce(w.approved_config->>'offer', ''))));
            if v_result->>'status' = 'queued' and not coalesce((v_result->>'duplicate')::boolean, false) then
              insert into workflow_action (workflow_id, business_id, action_key, entity_id)
              values (w.id, w.business_id, 'first:' || c.customer_id::text, c.customer_id);
              perform use_pack_unit(jsonb_build_object('business_id', w.business_id, 'capability', 'win_back_sends',
                                                       'entity_type', 'message', 'entity_id', v_result->>'message_id'));
              v_done := v_done + 1; v_left := v_left - 1; v_room := v_room - 1;
            else
              v_held := v_held + 1;
              v_note := 'Some messages were held and nothing was used for them. They are tried again later.';
              exit;
            end if;
          end loop;

          -- One follow-up, 14 days on, to anyone who has not come back.
          if (w.approved_config->>'follow_up')::boolean and v_left > 0 and v_room > 0 then
            for c in
              select a.entity_id as customer_id, cu.phone_e164 as phone
                from workflow_action a
                join customer cu on cu.id = a.entity_id
               where a.workflow_id = w.id and a.action_key like 'first:%' and a.at <= now() - interval '14 days'
                 and coalesce(cu.marketing_consent, false) and cu.marketing_opt_out_at is null and cu.phone_e164 is not null
                 and not exists (select 1 from workflow_action b where b.workflow_id = w.id
                                   and b.action_key in ('follow:' || a.entity_id::text, 'back:' || a.entity_id::text))
               order by a.at
               limit greatest(0, least(p_limit, v_left, v_room))
            loop
              v_result := queue_message(jsonb_build_object(
                'business_id', w.business_id, 'template_key', 'customer.win_back.follow_up', 'customer_id', c.customer_id,
                'recipient', c.phone, 'source_entity_type', 'workflow', 'source_entity_id', w.id,
                'client_ref', 'winback:' || w.id::text || ':follow:' || c.customer_id::text || ':' || v_today,
                'variables', jsonb_build_object('offer', coalesce(w.approved_config->>'offer', ''))));
              if v_result->>'status' = 'queued' and not coalesce((v_result->>'duplicate')::boolean, false) then
                insert into workflow_action (workflow_id, business_id, action_key, entity_id)
                values (w.id, w.business_id, 'follow:' || c.customer_id::text, c.customer_id);
                perform use_pack_unit(jsonb_build_object('business_id', w.business_id, 'capability', 'win_back_sends',
                                                         'entity_type', 'message', 'entity_id', v_result->>'message_id'));
                v_done := v_done + 1; v_left := v_left - 1; v_room := v_room - 1;
              else
                v_held := v_held + 1;
                v_note := 'Some messages were held and nothing was used for them. They are tried again later.';
                exit;
              end if;
            end loop;
          end if;
        end if;
      end if;

      if v_done + v_held + v_back > 0 or v_note is not null then
        insert into workflow_run (workflow_id, business_id, outcome, done, held, note)
        values (w.id, w.business_id, case when v_done > 0 or v_back > 0 then 'done' else 'held' end, v_done, v_held,
                concat_ws(' ', case when v_back > 0 then v_back || ' customer' || case when v_back = 1 then ' came' else 's came' end || ' back.' end, v_note));
        update workflow set last_run_at = now() where id = w.id;
        v_total := v_total + v_done;
      end if;
    exception when others then
      insert into workflow_run (workflow_id, business_id, outcome, note)
      values (w.id, w.business_id, 'failed', left(sqlerrm, 200));
    end;
  end loop;
  return jsonb_build_object('done', v_total);
end;
$fn$;

revoke all on function win_back_settings(jsonb) from public, anon, authenticated;
revoke all on function win_back_customers(uuid, int) from public, anon, authenticated;
revoke all on function save_win_back(jsonb) from public, anon, authenticated;
revoke all on function approve_win_back(jsonb) from public, anon, authenticated;
revoke all on function run_win_back(int) from public, anon, authenticated;
revoke all on function create_ascend_quote(jsonb) from public, anon, authenticated;
revoke all on function workflow_settings(text, jsonb, uuid) from public, anon, authenticated;
revoke all on function settle_ascend_order(uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function approve_ascend_order(jsonb) from public, anon, authenticated;
grant execute on function win_back_settings(jsonb) to service_role;
grant execute on function win_back_customers(uuid, int) to service_role;
grant execute on function save_win_back(jsonb) to service_role;
grant execute on function approve_win_back(jsonb) to service_role;
grant execute on function run_win_back(int) to service_role;
grant execute on function create_ascend_quote(jsonb) to service_role;
grant execute on function workflow_settings(text, jsonb, uuid) to service_role;
grant execute on function settle_ascend_order(uuid, text, text, uuid) to service_role;
grant execute on function approve_ascend_order(jsonb) to service_role;
