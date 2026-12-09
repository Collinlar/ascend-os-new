-- ---------------------------------------------------------------------------
-- 0185  Documents Plus stops including recurring drafts for new buyers
--        (Commercial Simplification, E6)
--
-- Decided 9 December 2026 (Collins). Ascend Automation sells drafts since
-- 0184; Documents Plus is about how a document looks.
--
-- 1. Everyone holding Documents Plus when this runs keeps recurring drafts,
--    with no limit, until that Documents Plus ends: a separate product set,
--    documents_plus_drafts, granted with the same end date (and grace) as
--    the Documents Plus it came from. A renewal or a new Documents Plus
--    after this does not include drafts.
-- 2. Then the documents_plus row for automation.recurring_drafts is removed.
--    Order matters: the grant first, so nobody loses drafts in between.
-- 3. automation_slot_free (0184) gives the no-limit exception to the kept
--    grant instead of to any Documents Plus, so a later Plus buyer with
--    Automation gets Automation's three.
-- Safe to run twice: a business with a kept grant is not granted again.
--
-- Reads: entitlement (0005), product_set, product_set_capability (0149,
-- 0182), automation_slot_free (0184).
-- ---------------------------------------------------------------------------

insert into product_set (key, name, description) values
  ('documents_plus_drafts', 'Recurring drafts kept from Documents Plus',
   'Recurring invoice drafts for a business that had Documents Plus before drafts moved to Ascend Automation, until that Documents Plus ends.')
on conflict (key) do update set name = excluded.name, description = excluded.description;

insert into product_set_capability (product_set_key, capability_key, embedded) values
  ('documents_plus_drafts', 'automation.recurring_drafts', false)
on conflict (product_set_key, capability_key) do nothing;

insert into entitlement (business_id, product_set_key, source, status, starts_at, expires_at, grace_until, granted_by, grant_reason)
select p.business_id, 'documents_plus_drafts', 'support_grant', 'active', now(), p.expires_at, p.grace_until,
       'migration 0185', 'Recurring drafts kept from your Documents Plus until it ends'
  from (select distinct on (e.business_id) e.business_id, e.expires_at, e.grace_until
          from entitlement e
         where e.product_set_key = 'documents_plus' and e.status in ('active', 'grace') and e.starts_at <= now()
           and (e.expires_at is null or e.expires_at > now() or (e.grace_until is not null and e.grace_until > now()))
         order by e.business_id, e.expires_at desc nulls first) p
 where not exists (select 1 from entitlement k where k.business_id = p.business_id and k.product_set_key = 'documents_plus_drafts');

delete from product_set_capability
 where product_set_key = 'documents_plus' and capability_key = 'automation.recurring_drafts';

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
  -- Drafts kept from Documents Plus (0185) run without a limit until that
  -- Documents Plus ends. A Documents Plus bought later gives no drafts.
  if exists (select 1 from entitlement e
              where e.business_id = p_business and e.product_set_key = 'documents_plus_drafts'
                and e.status in ('active', 'grace') and e.starts_at <= now()
                and (e.expires_at is null or e.expires_at > now() or (e.grace_until is not null and e.grace_until > now()))) then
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

revoke all on function automation_slot_free(uuid, uuid, text) from public, anon, authenticated;
grant execute on function automation_slot_free(uuid, uuid, text) to service_role;
