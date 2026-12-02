-- ---------------------------------------------------------------------------
-- 0157  Workflows (round 5, K5)
--
-- Automation Engine v1.0: a workflow is a repeated job the owner can see,
-- approve, pause and stop, with a record of every run. Approved 2 December
-- 2026 (decision on K5):
--
-- 1. Invoice reminders: free, as every business has had since 0056 (weekly
--    for overdue invoices, up to 6), now visible, pausable and stoppable.
--    Documents Plus adds choosing the timing: how often, how many, a nudge
--    before the due date, and no sends after a set hour.
-- 2. Booking reminders: free, off until the owner approves them. One message
--    before each confirmed booking, checked at the moment of sending, so a
--    cancelled or moved booking never gets one.
-- 3. Recurring invoice drafts: with Documents Plus. On the chosen day a
--    draft is prepared from an invoice; the owner reviews and sends it.
--    Nothing is sent by itself.
--
-- A workflow runs only its approved settings. Changing them waits for a new
-- approval while the approved ones keep running. Messages are paid as
-- before (a pack, then the Balance), and a WhatsApp message outside a
-- customer conversation is held (not charged) until Meta approves the
-- template.
--
-- Reads: document, document_amounts (0086), document_reminder (0055),
-- customer, queue_message (0156), has_documents_plus (0149),
-- service_booking, catalogue_item, message_template (0015, 0027, 0057),
-- require_permission (0081), audit_log (0001).
-- ---------------------------------------------------------------------------

create table if not exists workflow_template (
  key text primary key,
  name text not null,
  what_it_does text not null,
  free boolean not null,
  single boolean not null,
  default_config jsonb not null default '{}'::jsonb
);
alter table workflow_template enable row level security;

insert into workflow_template (key, name, what_it_does, free, single, default_config) values
  ('invoice.reminders', 'Invoice reminders',
   'Reminds customers about unpaid invoices after the due date, by WhatsApp and email. Stops when the invoice is paid.',
   true, true, '{"every_days": 7, "max_reminders": 6, "before_due_days": 0, "quiet_after_hour": null}'),
  ('booking.reminders', 'Booking reminders',
   'Sends one reminder before each confirmed booking. A cancelled or moved booking never gets one.',
   true, true, '{"hours_before": 24}'),
  ('invoice.recurring_draft', 'Recurring invoice draft',
   'Prepares an invoice draft from one you sent before, on the day you choose. You review it and send it.',
   false, false, '{"day_of_month": 1}')
on conflict (key) do update
  set name = excluded.name, what_it_does = excluded.what_it_does, free = excluded.free,
      single = excluded.single, default_config = excluded.default_config;

create table if not exists workflow (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  template_key text not null references workflow_template(key),
  status text not null default 'draft' check (status in ('draft', 'active', 'paused', 'stopped')),
  -- What the owner last saved, and what was approved and runs.
  config jsonb not null default '{}'::jsonb,
  approved_config jsonb,
  approved_hash text,
  approved_by uuid references business_membership(id),
  approved_at timestamptz,
  next_run_at timestamptz,
  last_run_at timestamptz,
  created_by uuid references business_membership(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists workflow_single on workflow (business_id, template_key)
  where template_key in ('invoice.reminders', 'booking.reminders');
create index if not exists workflow_due on workflow (status, next_run_at);
alter table workflow enable row level security;

create table if not exists workflow_run (
  id bigint generated always as identity primary key,
  workflow_id uuid not null references workflow(id),
  business_id uuid not null references business(id),
  ran_at timestamptz not null default now(),
  outcome text not null check (outcome in ('done', 'held', 'failed')),
  done int not null default 0,
  held int not null default 0,
  note text
);
create index if not exists workflow_run_by on workflow_run (workflow_id, ran_at desc);
alter table workflow_run enable row level security;

-- Each thing a workflow does, once (a booking reminded, a month's draft).
create table if not exists workflow_action (
  id bigint generated always as identity primary key,
  workflow_id uuid not null references workflow(id),
  business_id uuid not null references business(id),
  action_key text not null,
  entity_id uuid,
  at timestamptz not null default now(),
  unique (workflow_id, action_key)
);
alter table workflow_action enable row level security;

-- ---------------------------------------------------------------------------
-- Settings, checked
-- ---------------------------------------------------------------------------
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
    -- Anything other than the free timing is Documents Plus.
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

-- The next day-of-month, at 07:00 in Accra, after now.
create or replace function workflow_next_monthly(p_day int)
returns timestamptz
language sql stable
as $$
  select min(t) from (
    select ((date_trunc('month', (now() at time zone 'Africa/Accra')) + (m || ' month')::interval
             + ((p_day - 1) || ' days')::interval + interval '7 hours') at time zone 'Africa/Accra') t
      from generate_series(0, 2) m
  ) x where t > now();
$$;

-- ---------------------------------------------------------------------------
-- The owner's actions
-- ---------------------------------------------------------------------------
create or replace function save_workflow(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_key text := p->>'template_key';
  v_tpl workflow_template%rowtype;
  v_config jsonb;
  v_w workflow%rowtype;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  select * into v_tpl from workflow_template where key = v_key;
  if not found then
    raise exception 'template_unknown';
  end if;
  v_config := workflow_settings(v_key, p->'config', v_business);

  if nullif(p->>'workflow_id', '') is not null then
    select * into v_w from workflow where id = (p->>'workflow_id')::uuid and business_id = v_business for update;
    if not found then
      raise exception 'workflow_not_found';
    end if;
  elsif v_tpl.single then
    select * into v_w from workflow where business_id = v_business and template_key = v_key for update;
  end if;

  if v_w.id is null then
    insert into workflow (business_id, template_key, status, config, created_by,
                          approved_config, approved_hash, approved_at)
    values (v_business, v_key,
            -- Invoice reminders have always run: the free timing stays on.
            case when v_key = 'invoice.reminders' then 'active' else 'draft' end,
            v_config, v_actor,
            case when v_key = 'invoice.reminders' then v_tpl.default_config end,
            case when v_key = 'invoice.reminders' then md5(v_tpl.default_config::text) end,
            case when v_key = 'invoice.reminders' then now() end)
    returning * into v_w;
  else
    update workflow set config = v_config, updated_at = now() where id = v_w.id returning * into v_w;
  end if;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'workflow.saved', 'workflow', v_w.id, jsonb_build_object('template', v_key, 'config', v_config));
  return jsonb_build_object('workflow_id', v_w.id, 'status', v_w.status,
                            'awaiting_approval', v_w.approved_hash is distinct from md5(v_config::text));
end;
$fn$;

create or replace function approve_workflow(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_w workflow%rowtype;
  v_config jsonb;
  v_next timestamptz;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  select * into v_w from workflow where id = (p->>'workflow_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'workflow_not_found';
  end if;
  -- What the owner looked at is what gets approved: a change since then
  -- needs a fresh look.
  if p ? 'expected_config' and v_w.config is distinct from (p->'expected_config') then
    raise exception 'settings_changed';
  end if;
  v_config := workflow_settings(v_w.template_key, v_w.config, v_business);
  v_next := case when v_w.template_key = 'invoice.recurring_draft'
                 then workflow_next_monthly((v_config->>'day_of_month')::int) else now() end;
  update workflow
     set config = v_config, approved_config = v_config, approved_hash = md5(v_config::text),
         approved_by = v_actor, approved_at = now(), status = 'active', next_run_at = v_next, updated_at = now()
   where id = v_w.id;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'workflow.approved', 'workflow', v_w.id, jsonb_build_object('config', v_config));
  return jsonb_build_object('workflow_id', v_w.id, 'status', 'active', 'next_run_at', v_next);
end;
$fn$;

create or replace function set_workflow_status(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_action text := p->>'action';
  v_w workflow%rowtype;
  v_to text;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  select * into v_w from workflow where id = (p->>'workflow_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'workflow_not_found';
  end if;
  v_to := case
    when v_action = 'pause' and v_w.status = 'active' then 'paused'
    when v_action = 'resume' and v_w.status = 'paused' and v_w.approved_config is not null then 'active'
    when v_action = 'stop' and v_w.status in ('active', 'paused', 'draft') then 'stopped'
    else null end;
  if v_to is null then
    raise exception 'cannot_%_from_%', v_action, v_w.status;
  end if;
  update workflow set status = v_to, updated_at = now() where id = v_w.id;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'workflow.' || v_to, 'workflow', v_w.id, jsonb_build_object('from', v_w.status));
  return jsonb_build_object('workflow_id', v_w.id, 'status', v_to);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 1. Invoice reminders (0105's run, now the business's workflow)
-- ---------------------------------------------------------------------------
create or replace function queue_payment_reminders(p_limit int default 50)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  r record;
  v_sent int := 0;
  v_skipped int := 0;
  v_any boolean;
  v_held boolean;
  v_result jsonb;
  v_sequence int;
  v_vars jsonb;
  v_message uuid;
  v_hour int := extract(hour from (now() at time zone 'Africa/Accra'))::int;
  v_counts jsonb := '{}'::jsonb;
  v_w uuid;
  k text;
begin
  for r in
    with cfg as (
      select b.id as business_id, w.id as workflow_id,
             coalesce(w.status, 'active') as wstatus,
             -- Documents Plus timing only while Documents Plus is on.
             case when w.approved_config is not null and has_documents_plus(b.id) then w.approved_config
                  else (select default_config from workflow_template where key = 'invoice.reminders') end as c
        from business b
        left join workflow w on w.business_id = b.id and w.template_key = 'invoice.reminders'
    )
    select d.id, d.business_id, d.customer_id, d.number, d.total, d.due_date, d.status as doc_status,
           c.display_name, c.phone_e164, c.email,
           coalesce(paid.amount, 0) as paid,
           coalesce(rem.n, 0) as reminders,
           rem.last_sent
    from document d
    join cfg on cfg.business_id = d.business_id
    join customer c on c.id = d.customer_id
    left join lateral (
      select coalesce(d.total, 0) - a.outstanding as amount from document_amounts(d.id) a
    ) paid on true
    left join lateral (
      select count(*)::int as n, max(sent_at) as last_sent
      from document_reminder dr
      where dr.document_id = d.id
    ) rem on true
    where d.type = 'invoice'
      and cfg.wstatus = 'active'
      and ((cfg.c->>'quiet_after_hour') is null or v_hour < (cfg.c->>'quiet_after_hour')::int)
      and (c.phone_e164 is not null or c.email is not null)
      and coalesce(d.total, 0) - coalesce(paid.amount, 0) > 0.005
      and coalesce(rem.n, 0) < (cfg.c->>'max_reminders')::int
      and (
        -- Overdue: every N days.
        (d.status = 'overdue'
         and (rem.last_sent is null or rem.last_sent < now() - ((cfg.c->>'every_days')::int || ' days')::interval))
        or
        -- A nudge before the due date (Documents Plus), once.
        ((cfg.c->>'before_due_days')::int > 0 and coalesce(rem.n, 0) = 0 and d.number is not null
         and d.status not in ('draft', 'pending_approval', 'change_requested', 'cancelled', 'superseded',
                              'rejected', 'expired', 'archived', 'refunded', 'paid', 'credited', 'overdue')
         and d.due_date = (now() at time zone 'Africa/Accra')::date + (cfg.c->>'before_due_days')::int)
      )
    order by d.due_date
    limit p_limit
  loop
    v_sequence := r.reminders + 1;
    v_any := false;
    v_held := false;
    v_message := null;

    v_vars := jsonb_build_object(
      'customer_name', coalesce(r.display_name, 'there'),
      'document_number', coalesce(r.number, ''),
      'amount', to_char(coalesce(r.total, 0) - r.paid, 'FM999,999,990.00'),
      'due_date', to_char(r.due_date, 'DD Mon YYYY'),
      'link', ''
    );

    begin
      if r.phone_e164 is not null then
        v_result := queue_message(jsonb_build_object(
          'business_id', r.business_id,
          'template_key', 'invoice.reminder',
          'customer_id', r.customer_id,
          'recipient', r.phone_e164,
          'source_entity_type', 'document',
          'source_entity_id', r.id,
          'client_ref', 'reminder:' || r.id::text || ':' || v_sequence::text,
          'variables', v_vars
        ));
        if not coalesce((v_result->>'duplicate')::boolean, false) then
          v_any := true;
          v_message := (v_result->>'message_id')::uuid;
          v_held := v_result->>'status' <> 'queued';
        end if;
      end if;

      if r.email is not null then
        v_result := queue_message(jsonb_build_object(
          'business_id', r.business_id,
          'template_key', 'invoice.reminder.email',
          'customer_id', r.customer_id,
          'recipient', r.email,
          'source_entity_type', 'document',
          'source_entity_id', r.id,
          'client_ref', 'reminder:' || r.id::text || ':' || v_sequence::text || ':email',
          'variables', v_vars
        ));
        if not coalesce((v_result->>'duplicate')::boolean, false) then
          v_any := true;
          v_message := coalesce(v_message, (v_result->>'message_id')::uuid);
          if v_result->>'status' = 'queued' then v_held := false; end if;
        end if;
      end if;

      if v_any then
        insert into document_reminder (document_id, business_id, message_id, sequence)
        values (r.id, r.business_id, v_message, v_sequence);
        v_sent := v_sent + 1;
        k := r.business_id::text;
        v_counts := jsonb_set(v_counts, array[k], jsonb_build_object(
          'done', coalesce((v_counts->k->>'done')::int, 0) + case when v_held then 0 else 1 end,
          'held', coalesce((v_counts->k->>'held')::int, 0) + case when v_held then 1 else 0 end));
      else
        v_skipped := v_skipped + 1;
      end if;
    exception when others then
      v_skipped := v_skipped + 1;
      insert into audit_log (business_id, action, entity_type, entity_id, detail)
      values (r.business_id, 'documents.reminder.failed', 'document', r.id,
              jsonb_build_object('error', sqlerrm));
    end;
  end loop;

  -- One run recorded per business that had reminders this tick, on its
  -- workflow (made the first time, at the free timing, as it always ran).
  for k in select jsonb_object_keys(v_counts) loop
    insert into workflow (business_id, template_key, status, config, approved_config, approved_hash, approved_at)
    select k::uuid, 'invoice.reminders', 'active', t.default_config, t.default_config, md5(t.default_config::text), now()
      from workflow_template t where t.key = 'invoice.reminders'
    on conflict do nothing;
    select id into v_w from workflow where business_id = k::uuid and template_key = 'invoice.reminders';
    insert into workflow_run (workflow_id, business_id, outcome, done, held, note)
    values (v_w, k::uuid,
            case when (v_counts->k->>'done')::int > 0 then 'done' else 'held' end,
            (v_counts->k->>'done')::int, (v_counts->k->>'held')::int,
            case when (v_counts->k->>'held')::int > 0
                 then 'Some WhatsApp reminders are held until WhatsApp approves the message. Nothing was charged for them.' end);
    update workflow set last_run_at = now() where id = v_w;
  end loop;

  return jsonb_build_object('queued', v_sent, 'skipped', v_skipped);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 2 and 3. Booking reminders and recurring drafts, each tick
-- ---------------------------------------------------------------------------
insert into message_template (key, purpose, channel, country_code, body, unit_cost, provider_name, param_order)
values
  ('booking.reminder', 'transactional', 'whatsapp', 'GH',
   'Hello {{customer_name}}, a reminder of your {{service_name}} with {{business_name}} on {{when}}. If you cannot make it, please let {{business_name}} know.',
   0.05, 'booking_reminder', array['customer_name', 'service_name', 'business_name', 'when'])
on conflict (key) do nothing;
insert into message_template (key, purpose, channel, country_code, subject, body, unit_cost)
values
  ('booking.reminder.email', 'transactional', 'email', 'GH',
   '{{business_name}}: your {{service_name}} on {{when}}',
   E'Hello {{customer_name}},\n\nThis is a reminder of your {{service_name}} with {{business_name}} on {{when}}.\n\nIf you cannot make it, please let {{business_name}} know.',
   0)
on conflict (key) do nothing;

create or replace function run_workflows(p_limit int default 100)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  w workflow%rowtype;
  b record;
  v_hour int := extract(hour from (now() at time zone 'Africa/Accra'))::int;
  v_done int;
  v_held int;
  v_result jsonb;
  v_vars jsonb;
  v_src document%rowtype;
  v_draft uuid;
  v_period text;
  v_total_done int := 0;
  v_terms int;
begin
  -- Booking reminders: only between 07:00 and 20:00 in Accra, and only for
  -- what is confirmed and still ahead at this moment.
  if v_hour between 7 and 19 then
    for w in select * from workflow where template_key = 'booking.reminders' and status = 'active' and approved_config is not null loop
      v_done := 0; v_held := 0;
      for b in
        select sb.id, sb.customer_id, sb.scheduled_start, c.display_name, c.phone_e164, c.email, ci.name as service_name
          from service_booking sb
          join customer c on c.id = sb.customer_id
          left join catalogue_item ci on ci.id = sb.item_id
         where sb.business_id = w.business_id
           and sb.status = 'confirmed'
           and sb.scheduled_start > now() + interval '1 hour'
           and sb.scheduled_start <= now() + ((w.approved_config->>'hours_before')::int || ' hours')::interval
           and (c.phone_e164 is not null or c.email is not null)
           and not exists (select 1 from workflow_action a where a.workflow_id = w.id and a.action_key = 'booking:' || sb.id::text)
         limit p_limit
      loop
        begin
          insert into workflow_action (workflow_id, business_id, action_key, entity_id)
          values (w.id, w.business_id, 'booking:' || b.id::text, b.id);
          v_vars := jsonb_build_object(
            'customer_name', coalesce(b.display_name, 'there'),
            'service_name', coalesce(b.service_name, 'booking'),
            'when', to_char(b.scheduled_start at time zone 'Africa/Accra', 'Dy DD Mon, HH24:MI'));
          v_result := null;
          if b.phone_e164 is not null then
            v_result := queue_message(jsonb_build_object(
              'business_id', w.business_id, 'template_key', 'booking.reminder', 'customer_id', b.customer_id,
              'recipient', b.phone_e164, 'source_entity_type', 'service_booking', 'source_entity_id', b.id,
              'client_ref', 'booking-reminder:' || b.id::text, 'variables', v_vars));
          end if;
          if b.email is not null then
            if v_result is null or v_result->>'status' <> 'queued' then
              v_result := queue_message(jsonb_build_object(
                'business_id', w.business_id, 'template_key', 'booking.reminder.email', 'customer_id', b.customer_id,
                'recipient', b.email, 'source_entity_type', 'service_booking', 'source_entity_id', b.id,
                'client_ref', 'booking-reminder:' || b.id::text || ':email', 'variables', v_vars));
            end if;
          end if;
          if v_result->>'status' = 'queued' then v_done := v_done + 1; else v_held := v_held + 1; end if;
        exception when others then
          v_held := v_held + 1;
          insert into audit_log (business_id, action, entity_type, entity_id, detail)
          values (w.business_id, 'workflow.booking_reminder.failed', 'service_booking', b.id, jsonb_build_object('error', sqlerrm));
        end;
      end loop;
      if v_done + v_held > 0 then
        insert into workflow_run (workflow_id, business_id, outcome, done, held, note)
        values (w.id, w.business_id, case when v_done > 0 then 'done' else 'held' end, v_done, v_held,
                case when v_held > 0 then 'Some reminders are held until WhatsApp approves the message. Nothing was charged for them.' end);
        update workflow set last_run_at = now() where id = w.id;
        v_total_done := v_total_done + v_done;
      end if;
    end loop;
  end if;

  -- Recurring invoice drafts: on the day, a draft the owner reviews and sends.
  for w in select * from workflow
            where template_key = 'invoice.recurring_draft' and status = 'active'
              and approved_config is not null and next_run_at <= now()
            limit p_limit loop
    v_period := to_char(now() at time zone 'Africa/Accra', 'YYYY-MM');
    begin
      if not has_documents_plus(w.business_id) then
        if not exists (select 1 from workflow_action where workflow_id = w.id and action_key = 'held:' || v_period) then
          insert into workflow_action (workflow_id, business_id, action_key) values (w.id, w.business_id, 'held:' || v_period);
          insert into workflow_run (workflow_id, business_id, outcome, held, note)
          values (w.id, w.business_id, 'held', 1, 'Documents Plus has ended, so no draft was prepared. Your settings are kept.');
        end if;
      else
        select * into v_src from document where id = (w.approved_config->>'source_document_id')::uuid and business_id = w.business_id;
        if not found or v_src.customer_id is null then
          insert into workflow_run (workflow_id, business_id, outcome, note)
          values (w.id, w.business_id, 'failed', 'The invoice it copies is no longer there. Choose another one.');
          update workflow set status = 'paused', updated_at = now() where id = w.id;
        elsif not exists (select 1 from workflow_action where workflow_id = w.id and action_key = 'draft:' || v_period) then
          v_terms := coalesce(v_src.due_date - (v_src.created_at at time zone 'Africa/Accra')::date, 14);
          insert into document (business_id, customer_id, type, status, currency_code, subtotal, tax_total, total,
                                lines, due_date, created_by, branding, source_entity_type, source_entity_id)
          values (w.business_id, v_src.customer_id, 'invoice', 'draft', v_src.currency_code, v_src.subtotal,
                  v_src.tax_total, v_src.total, v_src.lines,
                  (now() at time zone 'Africa/Accra')::date + greatest(0, least(v_terms, 90)),
                  w.approved_by, v_src.branding, 'workflow', w.id)
          returning id into v_draft;
          insert into workflow_action (workflow_id, business_id, action_key, entity_id)
          values (w.id, w.business_id, 'draft:' || v_period, v_draft);
          insert into workflow_run (workflow_id, business_id, outcome, done, note)
          values (w.id, w.business_id, 'done', 1, 'A draft is ready for you to check and send.');
          v_total_done := v_total_done + 1;
        end if;
      end if;
      update workflow set last_run_at = now(),
             next_run_at = workflow_next_monthly((w.approved_config->>'day_of_month')::int)
       where id = w.id;
    exception when others then
      insert into workflow_run (workflow_id, business_id, outcome, note)
      values (w.id, w.business_id, 'failed', left(sqlerrm, 200));
      update workflow set next_run_at = now() + interval '1 hour' where id = w.id;
    end;
  end loop;

  return jsonb_build_object('done', v_total_done);
end;
$fn$;

revoke all on function workflow_settings(text, jsonb, uuid) from public, anon, authenticated;
revoke all on function save_workflow(jsonb) from public, anon, authenticated;
revoke all on function approve_workflow(jsonb) from public, anon, authenticated;
revoke all on function set_workflow_status(jsonb) from public, anon, authenticated;
revoke all on function queue_payment_reminders(int) from public, anon, authenticated;
revoke all on function run_workflows(int) from public, anon, authenticated;
grant execute on function workflow_settings(text, jsonb, uuid) to service_role;
grant execute on function save_workflow(jsonb) to service_role;
grant execute on function approve_workflow(jsonb) to service_role;
grant execute on function set_workflow_status(jsonb) to service_role;
grant execute on function queue_payment_reminders(int) to service_role;
grant execute on function run_workflows(int) to service_role;
