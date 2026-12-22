-- 0232: changing someone's role picks a role of their own business
-- (Collins, 22 Dec 2026).
--
-- change_member_role (0077) looked the new role up by its key alone:
--   select id into v_role_id from role where key = p->>'role_key';
-- Every business has its own 'manager', 'cashier' and so on, so this took
-- whichever row came back first, often another business's. Seen on live on
-- 22 Dec: a CLASmart manager held Stale Shop's manager role, which stopped
-- that placeholder business from being deleted. Permissions were the same
-- (roles are never edited per business), so nobody gained or lost access.
--
-- Now: the business's own role with that key, or the shared template role
-- (business_id null) when the business has none, the same place
-- add_team_member takes roles from. Otherwise identical to 0077.
-- Safe to run twice.

create or replace function change_member_role(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_membership business_membership%rowtype;
  v_actor business_membership%rowtype;
  v_role_id uuid;
  v_current text;
  v_actor_role text;
begin
  select * into v_membership from business_membership
  where id = (p->>'membership_id')::uuid for update;
  if not found then
    raise exception 'member_not_found';
  end if;

  select * into v_actor from business_membership
  where id = (p->>'actor_membership_id')::uuid;
  if not found or v_actor.business_id <> v_membership.business_id then
    raise exception 'not_your_business';
  end if;

  -- 0077: changing what someone may do needs staff.manage or roles.change.
  -- The role rules below (only the owner makes managers, nobody changes the
  -- owner) still apply on top.
  perform require_permission(v_actor.id, v_membership.business_id, array['staff.manage', 'roles.change']);

  select key into v_actor_role from role where id = v_actor.role_id;
  if v_actor_role not in ('owner', 'manager') then
    raise exception 'not_allowed';
  end if;

  select key into v_current from role where id = v_membership.role_id;
  if v_current = 'owner' then
    raise exception 'cannot_change_the_owner';
  end if;
  -- Only an owner hands out the keys to the business.
  if p->>'role_key' = 'owner' then
    raise exception 'cannot_make_another_owner';
  end if;
  if p->>'role_key' = 'manager' and v_actor_role <> 'owner' then
    raise exception 'only_the_owner_makes_managers';
  end if;

  -- 0232: the business's own role, else the shared template.
  select id into v_role_id from role
   where key = p->>'role_key'
     and (business_id = v_membership.business_id or business_id is null)
   order by business_id nulls last
   limit 1;
  if v_role_id is null then
    raise exception 'unknown_role';
  end if;

  update business_membership
     set role_id = v_role_id, updated_at = now()
   where id = v_membership.id;

  insert into audit_log (
    business_id, actor_membership_id, action, entity_type, entity_id, detail
  ) values (
    v_membership.business_id, v_actor.id, 'staff.role.changed',
    'business_membership', v_membership.id,
    jsonb_build_object('was', v_current, 'now', p->>'role_key')
  );

  return jsonb_build_object('membership_id', v_membership.id, 'role', p->>'role_key');
end;
$fn$;

revoke all on function change_member_role(jsonb) from public, anon, authenticated;
grant execute on function change_member_role(jsonb) to service_role;
