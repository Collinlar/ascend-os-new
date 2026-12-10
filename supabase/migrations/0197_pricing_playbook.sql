-- ---------------------------------------------------------------------------
-- 0197  Margin targets for the Pricing Playbook
-- (Package Builder, docs/planning/2026-12-package-builder/BUILD_ORDER.md, item 10)
--
-- Control Center suggests a list price and a floor for a package's next
-- version from what delivering it has cost (package_cost, 0192) and two
-- numbers Collins sets here: the margin he wants at the list price and the
-- lowest margin he accepts at the floor. Both start empty, so nothing is
-- suggested until he sets them. It only suggests: a version is still drafted,
-- priced and approved by a person, with the same rules as before.
--
-- set_package_policy (0196) now changes only the numbers it is given, so
-- setting the margins never clears the discount limit, or the other way.
--
-- Checked against 0196: package_policy (id, approval_above_pct, updated_by,
-- updated_at), set_package_policy, risk_admin_check.
-- ---------------------------------------------------------------------------

alter table package_policy add column if not exists target_margin_pct numeric(5,2);
alter table package_policy add column if not exists floor_margin_pct numeric(5,2);
alter table package_policy drop constraint if exists package_policy_margins_check;
alter table package_policy add constraint package_policy_margins_check check (
  (target_margin_pct is null or target_margin_pct between 0 and 95)
  and (floor_margin_pct is null or floor_margin_pct between 0 and 95)
  and (target_margin_pct is null or floor_margin_pct is null or floor_margin_pct <= target_margin_pct)
);

create or replace function set_package_policy(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_old package_policy%rowtype;
  v_row package_policy%rowtype;
  v_pct numeric;
  v_target numeric;
  v_floor numeric;
begin
  perform risk_admin_check(v_admin);
  select * into v_old from package_policy where id for update;
  v_pct := case when p ? 'approval_above_pct' then round(nullif(p->>'approval_above_pct', '')::numeric, 2) else v_old.approval_above_pct end;
  v_target := case when p ? 'target_margin_pct' then round(nullif(p->>'target_margin_pct', '')::numeric, 2) else v_old.target_margin_pct end;
  v_floor := case when p ? 'floor_margin_pct' then round(nullif(p->>'floor_margin_pct', '')::numeric, 2) else v_old.floor_margin_pct end;
  if v_pct is not null and (v_pct < 0 or v_pct > 100) then
    raise exception 'policy_pct_out_of_range';
  end if;
  if (v_target is not null and (v_target < 0 or v_target > 95)) or (v_floor is not null and (v_floor < 0 or v_floor > 95)) then
    raise exception 'policy_margin_out_of_range';
  end if;
  if v_target is not null and v_floor is not null and v_floor > v_target then
    raise exception 'policy_floor_above_target';
  end if;
  update package_policy
     set approval_above_pct = v_pct, target_margin_pct = v_target, floor_margin_pct = v_floor,
         updated_by = v_admin, updated_at = now()
   where id
  returning * into v_row;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (null, v_admin, 'package.policy_set', 'package_policy', null,
          jsonb_build_object('approval_above_pct', v_pct, 'target_margin_pct', v_target, 'floor_margin_pct', v_floor,
                             'before', jsonb_build_object('approval_above_pct', v_old.approval_above_pct,
                                                          'target_margin_pct', v_old.target_margin_pct,
                                                          'floor_margin_pct', v_old.floor_margin_pct)));
  return to_jsonb(v_row);
end;
$fn$;

revoke all on function set_package_policy(jsonb) from public, anon, authenticated;
grant execute on function set_package_policy(jsonb) to service_role;
