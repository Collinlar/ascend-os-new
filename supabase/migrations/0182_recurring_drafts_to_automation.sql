-- ---------------------------------------------------------------------------
-- 0182  Recurring invoice drafts move into Ascend Automation
--        (Commercial Simplification, E6)
--
-- Decided 9 December 2026 (Collins): recurring invoice drafts belong to
-- Automation, not to Documents Plus. Documents Plus is about how a document
-- looks; a draft prepared on a schedule is a job Ascend does for you.
--
-- 1. A capability of its own, automation.recurring_drafts, and a product
--    set, automation (Ascend Automation), that includes it.
-- 2. Documents Plus keeps covering it for now, so nobody who has it loses a
--    running draft and drafts stay obtainable while the Automation pass is
--    not on sale. When the pass goes on sale, remove the documents_plus row
--    below in a later migration; passes already held keep it to their end.
-- 3. automation_30d is seeded 'coming' (not sold): GHS 40 for 30 days is the
--    PRD's proposed test and is not approved. A price set by hand is kept.
-- 4. workflow_settings and run_workflows check has_recurring_drafts instead
--    of has_documents_plus for drafts only. Invoice reminder timing stays
--    with Documents Plus, and free reminders stay free.
--
-- Bodies copied from 0176 (workflow_settings) and 0157 (run_workflows), with
-- only the draft check and its held note changed.
-- Reads: capability, product_set, product_set_capability, price_book_entry,
-- business_capabilities (0149, 0179).
-- ---------------------------------------------------------------------------

insert into capability (key, name, owning_domain, class, description) values
  ('automation.recurring_drafts', 'Recurring invoice drafts', 'automation', 'optional',
   'An invoice draft prepared on the chosen day each month, for the owner to check and send')
on conflict (key) do nothing;

insert into product_set (key, name, description) values
  ('automation', 'Ascend Automation', 'Routine jobs Ascend repeats for you, each one running only the settings you approved.')
on conflict (key) do update set name = excluded.name, description = excluded.description;

insert into product_set_capability (product_set_key, capability_key, embedded) values
  ('automation', 'automation.recurring_drafts', false),
  ('documents_plus', 'automation.recurring_drafts', false)
on conflict (product_set_key, capability_key) do nothing;

insert into price_book_entry (country_code, sku, name, kind, amount, currency_code, duration_days, capacity,
                              section, blurb, offer_mode, product_set_key, sort, active,
                              terms, free_alternative, free_alternative_href, delivery,
                              presentation_family, visibility_mode, merchant_job_key)
values ('GH', 'automation_30d', 'Ascend Automation, 30 days', 'duration_pass', 40, 'GHS', 30, null,
        null, 'Make work easier: recurring invoice drafts and other routine jobs', 'coming', 'automation', 75, true,
        array['Does not renew. Ends 30 days after it starts.',
              'Nothing runs until you approve it, and you can pause or stop it any time.',
              'Invoice and booking reminders stay free.',
              'Drafts it prepared stay in Documents after it ends.'],
        'Keep using free reminders', '/automation', 'switches_on',
        'automation', 'intentional_browse', 'routine_work')
on conflict (country_code, sku) do nothing;

create or replace function has_recurring_drafts(p_business uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $fn$
  select exists (select 1 from business_capabilities(p_business) c where c.capability_key = 'automation.recurring_drafts');
$fn$;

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
    if not has_recurring_drafts(p_business) then raise exception 'needs_automation'; end if;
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
      if not has_recurring_drafts(w.business_id) then
        if not exists (select 1 from workflow_action where workflow_id = w.id and action_key = 'held:' || v_period) then
          insert into workflow_action (workflow_id, business_id, action_key) values (w.id, w.business_id, 'held:' || v_period);
          insert into workflow_run (workflow_id, business_id, outcome, held, note)
          values (w.id, w.business_id, 'held', 1, 'Recurring drafts are no longer included, so no draft was prepared. Your settings are kept.');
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

revoke all on function has_recurring_drafts(uuid) from public, anon, authenticated;
revoke all on function workflow_settings(text, jsonb, uuid) from public, anon, authenticated;
revoke all on function run_workflows(int) from public, anon, authenticated;
grant execute on function has_recurring_drafts(uuid) to service_role;
grant execute on function workflow_settings(text, jsonb, uuid) to service_role;
grant execute on function run_workflows(int) to service_role;
