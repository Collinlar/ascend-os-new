-- ---------------------------------------------------------------------------
-- 0184  Ascend Automation goes on sale (Commercial Simplification, E6)
--
-- Decided 9 December 2026 (Collins): GHS 40 for 30 days, three workflows
-- running at once.
--
-- 1. automation_30d is sold (offer_mode 'buy', in the 'run' section) with
--    capacity {"workflows": 3}. The price is set only while the entry is
--    still 'coming', so a price changed by hand later is kept.
-- 2. A workflow template says whether it takes an Automation slot.
--    Recurring invoice drafts do. Invoice and booking reminders are free and
--    never do; Customer Return is paid on its own and never does.
-- 3. automation_slot_free refuses a fourth slot-taking workflow from
--    starting or resuming while three run (automation_slots_full). Pausing
--    or stopping one frees its slot. Manual work is never limited. A
--    business with Documents Plus keeps the drafts it had without a limit,
--    as before.
-- 4. approve_workflow and set_workflow_status are 0157's with only that
--    check added: when a workflow becomes active, not when running settings
--    are re-approved.
--
-- Reads: workflow, workflow_template (0157), price_book_entry,
-- has_documents_plus (0149), has_recurring_drafts (0182).
-- ---------------------------------------------------------------------------

update price_book_entry
   set offer_mode = 'buy', section = coalesce(section, 'run'), amount = 40, duration_days = 30,
       capacity = '{"workflows": 3}'::jsonb
 where sku = 'automation_30d' and country_code = 'GH' and offer_mode = 'coming';

alter table workflow_template add column if not exists automation_slot boolean not null default false;
update workflow_template set automation_slot = (key = 'invoice.recurring_draft');

create or replace function automation_slot_free(p_business uuid, p_workflow uuid, p_template text)
returns void
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_limit int;
  v_running int;
begin
  if not coalesce((select automation_slot from workflow_template where key = p_template), false) then
    return;
  end if;
  -- Documents Plus included drafts before Automation existed, with no limit.
  if has_documents_plus(p_business) then
    return;
  end if;
  select coalesce((capacity->>'workflows')::int, 3) into v_limit
    from price_book_entry where sku = 'automation_30d' and country_code = 'GH';
  v_limit := coalesce(v_limit, 3);
  select count(*) into v_running
    from workflow w join workflow_template t on t.key = w.template_key and t.automation_slot
   where w.business_id = p_business and w.status = 'active' and w.id <> p_workflow;
  if v_running >= v_limit then
    raise exception 'automation_slots_full';
  end if;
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
  -- A workflow that starts running takes an Automation slot (0184).
  if v_w.status <> 'active' then
    perform automation_slot_free(v_business, v_w.id, v_w.template_key);
  end if;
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
  -- Resuming takes an Automation slot again (0184).
  if v_to = 'active' then
    perform automation_slot_free(v_business, v_w.id, v_w.template_key);
  end if;
  update workflow set status = v_to, updated_at = now() where id = v_w.id;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'workflow.' || v_to, 'workflow', v_w.id, jsonb_build_object('from', v_w.status));
  return jsonb_build_object('workflow_id', v_w.id, 'status', v_to);
end;
$fn$;

revoke all on function automation_slot_free(uuid, uuid, text) from public, anon, authenticated;
revoke all on function approve_workflow(jsonb) from public, anon, authenticated;
revoke all on function set_workflow_status(jsonb) from public, anon, authenticated;
grant execute on function automation_slot_free(uuid, uuid, text) to service_role;
grant execute on function approve_workflow(jsonb) to service_role;
grant execute on function set_workflow_status(jsonb) to service_role;
