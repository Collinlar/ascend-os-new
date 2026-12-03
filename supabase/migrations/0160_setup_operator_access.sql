-- ---------------------------------------------------------------------------
-- 0160  Operator access the owner approves (round 6, S2)
--
-- Setup and Migration PRD v2.0, section 5 and 9.2; SET-16, SET-17, SET-18.
-- After a setup quote is paid, Ascend names one of its own staff to do the
-- work. Paying never grants access: the owner sees who, what they may do
-- and until when, and approves or declines. Approval creates a time-limited
-- membership with the fixed setup_operator role; the owner can remove it at
-- any time; it ends by itself at its end date (at most 14 days).
--
-- 1. The setup_operator role: catalogue.manage and inventory.manage only.
--    So an operator adds and edits products and services, sets the price of
--    a product they create, and counts and receives stock. Changing the
--    price of an existing product needs prices.change, which the owner
--    keeps. Never money, payments, payouts, staff, roles, customers,
--    exports, settings or buying (those permissions are not in the role,
--    and the app keeps an operator to a short list of pages and routes).
-- 2. setup_assignment: proposed by a platform admin, decided by someone
--    who may authorise outside access (external_access.authorize: the
--    owner, not a manager), revoked by them, withdrawn by Ascend.
-- 3. Operators are Ascend staff (platform_admin, admin or moderator) this
--    round; field partners can use the same assignment later.
--
-- Reads: setup_request (0159), ascend_order (0149, 0154), role and
-- business_membership (0001, 0074), platform_admin (0011), require_permission
-- (0081), risk_admin_check (0111), audit_log (0001).
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 1. The role (a template, copied into a business when first needed)
-- ---------------------------------------------------------------------------
insert into role (business_id, key, name, permissions)
values (null, 'setup_operator', 'Ascend operator', '["catalogue.manage", "inventory.manage"]')
on conflict (business_id, key) do nothing;
-- The unique key treats null business_id as distinct, so make the template
-- single by hand on a rerun.
delete from role r
 where r.business_id is null and r.key = 'setup_operator'
   and r.id <> (select min(id::text)::uuid from role where business_id is null and key = 'setup_operator');
update role set name = 'Ascend operator', permissions = '["catalogue.manage", "inventory.manage"]'
 where key = 'setup_operator';

-- ---------------------------------------------------------------------------
-- 2. Assignments
-- ---------------------------------------------------------------------------
create table if not exists setup_assignment (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  setup_request_id uuid not null references setup_request(id),
  order_id uuid references ascend_order(id),
  operator_person_id uuid not null references person(id),
  days int not null,
  note text,
  status text not null default 'proposed',
  proposed_by uuid not null references person(id),
  proposed_at timestamptz not null default now(),
  decided_by uuid references business_membership(id),
  decided_at timestamptz,
  membership_id uuid references business_membership(id),
  ends_at timestamptz,
  ended_at timestamptz,
  end_reason text,
  constraint setup_assignment_days_check check (days between 1 and 14),
  constraint setup_assignment_note_check check (note is null or char_length(note) <= 300),
  constraint setup_assignment_status_check check (status in ('proposed', 'active', 'declined', 'revoked', 'withdrawn', 'ended'))
);
create index if not exists setup_assignment_business on setup_assignment (business_id, proposed_at desc);
create index if not exists setup_assignment_request on setup_assignment (setup_request_id);
create unique index if not exists setup_assignment_one_open
  on setup_assignment (setup_request_id) where status in ('proposed', 'active');
alter table setup_assignment enable row level security;

-- The business's own copy of the role.
create or replace function setup_operator_role(p_business uuid)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_role uuid;
begin
  select id into v_role from role where business_id = p_business and key = 'setup_operator';
  if v_role is null then
    insert into role (business_id, key, name, permissions)
    values (p_business, 'setup_operator', 'Ascend operator', '["catalogue.manage", "inventory.manage"]')
    on conflict (business_id, key) do nothing
    returning id into v_role;
    if v_role is null then
      select id into v_role from role where business_id = p_business and key = 'setup_operator';
    end if;
  end if;
  return v_role;
end;
$fn$;

-- Ascend proposes who does the work, for how many days.
create or replace function propose_setup_operator(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_operator uuid := (p->>'operator_person_id')::uuid;
  v_days int := coalesce(nullif(p->>'days', '')::int, 7);
  v_note text := nullif(btrim(coalesce(p->>'note', '')), '');
  v_req setup_request%rowtype;
  v_order ascend_order%rowtype;
  v_row setup_assignment%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_req from setup_request where id = (p->>'request_id')::uuid for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  if v_req.status <> 'accepted' then
    raise exception 'request_not_accepted: %', v_req.status;
  end if;
  select o.* into v_order
    from ascend_quote q join ascend_order o on o.id = q.order_id
   where q.setup_request_id = v_req.id and q.status = 'accepted'
   order by q.accepted_at desc limit 1;
  if not found or v_order.status <> 'paid' then
    raise exception 'not_paid_yet';
  end if;
  if v_order.delivery_status is distinct from 'preparing' then
    raise exception 'not_being_prepared: %', coalesce(v_order.delivery_status, 'none');
  end if;
  if not exists (select 1 from platform_admin where person_id = v_operator and revoked_at is null) then
    raise exception 'operator_not_ascend_staff';
  end if;
  if exists (select 1 from business_membership bm join role r on r.id = bm.role_id
              where bm.business_id = v_req.business_id and bm.person_id = v_operator
                and r.key <> 'setup_operator' and bm.status <> 'removed') then
    raise exception 'operator_already_in_this_business';
  end if;
  if v_days not between 1 and 14 then
    raise exception 'days_out_of_range';
  end if;
  if exists (select 1 from setup_assignment where setup_request_id = v_req.id and status = 'active') then
    raise exception 'operator_already_working';
  end if;

  -- A new proposal replaces one the owner has not answered yet.
  update setup_assignment set status = 'withdrawn', ended_at = now(), end_reason = 'Replaced by a new proposal'
   where setup_request_id = v_req.id and status = 'proposed';

  insert into setup_assignment (business_id, setup_request_id, order_id, operator_person_id, days, note, proposed_by)
  values (v_req.business_id, v_req.id, v_order.id, v_operator, v_days, v_note, v_admin)
  returning * into v_row;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_req.business_id, v_admin, 'setup_operator.proposed', 'setup_assignment', v_row.id,
          jsonb_build_object('request', v_req.reference, 'operator', v_operator, 'days', v_days));
  return to_jsonb(v_row);
end;
$fn$;

-- Ascend withdraws a proposal the owner has not answered.
create or replace function withdraw_setup_operator(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_row setup_assignment%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_row from setup_assignment where id = (p->>'assignment_id')::uuid for update;
  if not found then
    raise exception 'assignment_not_found';
  end if;
  if v_row.status <> 'proposed' then
    raise exception 'assignment_not_proposed: %', v_row.status;
  end if;
  update setup_assignment set status = 'withdrawn', ended_at = now(), end_reason = 'Withdrawn by Ascend' where id = v_row.id;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_row.business_id, v_admin, 'setup_operator.withdrawn', 'setup_assignment', v_row.id, '{}'::jsonb);
  return jsonb_build_object('assignment_id', v_row.id, 'status', 'withdrawn');
end;
$fn$;

-- The owner lets the operator in, or does not.
create or replace function decide_setup_operator(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_decision text := p->>'decision';
  v_row setup_assignment%rowtype;
  v_role uuid;
  v_member uuid;
  v_ends timestamptz;
begin
  perform require_permission(v_actor, v_business, array['external_access.authorize']);
  if v_decision not in ('approve', 'decline') then
    raise exception 'decision_unknown';
  end if;
  select * into v_row from setup_assignment where id = (p->>'assignment_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'assignment_not_found';
  end if;
  if v_row.status <> 'proposed' then
    raise exception 'assignment_not_proposed: %', v_row.status;
  end if;

  if v_decision = 'decline' then
    update setup_assignment set status = 'declined', decided_by = v_actor, decided_at = now() where id = v_row.id;
    insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
    values (v_business, v_actor, 'setup_operator.declined', 'setup_assignment', v_row.id, jsonb_build_object('operator', v_row.operator_person_id));
    return jsonb_build_object('assignment_id', v_row.id, 'status', 'declined');
  end if;

  -- Still Ascend staff, and not already in the business another way.
  if not exists (select 1 from platform_admin where person_id = v_row.operator_person_id and revoked_at is null) then
    raise exception 'operator_not_ascend_staff';
  end if;
  if exists (select 1 from business_membership bm join role r on r.id = bm.role_id
              where bm.business_id = v_business and bm.person_id = v_row.operator_person_id
                and r.key <> 'setup_operator' and bm.status <> 'removed') then
    raise exception 'operator_already_in_this_business';
  end if;

  v_role := setup_operator_role(v_business);
  v_ends := now() + (v_row.days || ' days')::interval;
  -- Only here may a membership take the operator role (the guard below).
  perform set_config('ascend.operator_grant', 'on', true);
  insert into business_membership (business_id, person_id, role_id, status, expires_at)
  values (v_business, v_row.operator_person_id, v_role, 'active', v_ends)
  on conflict (business_id, person_id) do update
    set role_id = excluded.role_id, status = 'active', expires_at = excluded.expires_at,
        location_scope = null, staff_pin_hash = null, updated_at = now()
  returning id into v_member;
  perform set_config('ascend.operator_grant', 'off', true);

  update setup_assignment
     set status = 'active', decided_by = v_actor, decided_at = now(), membership_id = v_member, ends_at = v_ends
   where id = v_row.id;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'setup_operator.approved', 'setup_assignment', v_row.id,
          jsonb_build_object('operator', v_row.operator_person_id, 'membership', v_member, 'ends_at', v_ends));
  return jsonb_build_object('assignment_id', v_row.id, 'status', 'active', 'membership_id', v_member, 'ends_at', v_ends);
end;
$fn$;

-- The owner removes the operator. Their membership stops at once.
create or replace function revoke_setup_operator(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_row setup_assignment%rowtype;
begin
  perform require_permission(v_actor, v_business, array['external_access.authorize']);
  select * into v_row from setup_assignment where id = (p->>'assignment_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'assignment_not_found';
  end if;
  if v_row.status <> 'active' then
    raise exception 'assignment_not_active: %', v_row.status;
  end if;
  update business_membership set status = 'removed', expires_at = least(coalesce(expires_at, now()), now()), updated_at = now()
   where id = v_row.membership_id;
  update setup_assignment set status = 'revoked', ended_at = now(), end_reason = 'Removed by the owner' where id = v_row.id;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'setup_operator.revoked', 'setup_assignment', v_row.id, jsonb_build_object('operator', v_row.operator_person_id));
  return jsonb_build_object('assignment_id', v_row.id, 'status', 'revoked');
end;
$fn$;

-- ---------------------------------------------------------------------------
-- The operator role is only ever given by the owner's approval above, and an
-- operator's membership can never be turned into another role (so the team
-- screens cannot make an operator a manager, or a cashier an operator).
-- Removing an operator from the team ends their assignment too.
-- ---------------------------------------------------------------------------
create or replace function setup_operator_membership_guard()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_new text;
  v_old text;
begin
  select key into v_new from role where id = new.role_id;
  if tg_op = 'UPDATE' then
    select key into v_old from role where id = old.role_id;
  end if;
  if v_old = 'setup_operator' and v_new is distinct from 'setup_operator' then
    raise exception 'operator_role_is_fixed';
  end if;
  if v_new = 'setup_operator' and v_old is distinct from 'setup_operator'
     and current_setting('ascend.operator_grant', true) is distinct from 'on' then
    raise exception 'operator_role_only_by_approval';
  end if;
  if tg_op = 'UPDATE' and v_old = 'setup_operator' and new.status = 'removed' and old.status <> 'removed' then
    update setup_assignment set status = 'revoked', ended_at = now(), end_reason = 'Removed from the team'
     where membership_id = new.id and status = 'active';
  end if;
  return new;
end;
$fn$;

drop trigger if exists setup_operator_membership_guard on business_membership;
create trigger setup_operator_membership_guard
  before insert or update of role_id, status on business_membership
  for each row execute function setup_operator_membership_guard();

-- What an operator did while working in a business, in the audit log under
-- their own membership (written by the app after each change they make).
-- No extra function: record_audit (0078) takes the actor membership.

revoke all on function setup_operator_role(uuid) from public, anon, authenticated;
revoke all on function propose_setup_operator(jsonb) from public, anon, authenticated;
revoke all on function withdraw_setup_operator(jsonb) from public, anon, authenticated;
revoke all on function decide_setup_operator(jsonb) from public, anon, authenticated;
revoke all on function revoke_setup_operator(jsonb) from public, anon, authenticated;
grant execute on function propose_setup_operator(jsonb) to service_role;
grant execute on function withdraw_setup_operator(jsonb) to service_role;
grant execute on function decide_setup_operator(jsonb) to service_role;
grant execute on function revoke_setup_operator(jsonb) to service_role;
