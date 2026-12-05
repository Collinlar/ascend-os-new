-- ---------------------------------------------------------------------------
-- 0166  Setup by a field partner (round 7, F3)
--
-- GTM and Commercial Operations Strategy v2.0, sections 7 and 9; Setup and
-- Migration PRD v2.0, section 5. The round 6 operator assignment (0160)
-- takes a field partner as well as Ascend staff. Nothing about the owner's
-- side changes: the owner approves or declines, the role is the same fixed
-- setup_operator (products and stock only), access ends by itself, on
-- acceptance, or when the owner removes it.
--
-- 1. setup_assignment gains the partner (when the operator is one) and who
--    asked: Ascend, or the partner.
-- 2. propose_setup_operator: Ascend may name staff or an active partner.
-- 3. partner_ask_setup: a partner asks to do the setup of a business
--    credited to them (0165), inside its 30-day window, once its setup is
--    paid and being prepared, when nobody else is proposed or working.
--    partner_withdraw_setup: they take back an ask the owner has not
--    answered. Ascend can also withdraw it (withdraw_setup_operator).
-- 4. decide_setup_operator: a partner must still be active when the owner
--    approves.
-- 5. A partner paused or switched off loses access at once: their working
--    assignments stop (new status 'stopped') and the membership is removed;
--    unanswered ones are withdrawn.
--
-- Reads: setup_assignment, setup_operator_role and the membership guard
-- (0160), setup_request (0159), ascend_quote and ascend_order (0149, 0154),
-- field_partner (0164), business_attribution (0165), platform_admin (0011),
-- risk_admin_check (0111), require_permission (0081), audit_log (0001).
-- ---------------------------------------------------------------------------

alter table setup_assignment add column if not exists partner_id uuid references field_partner(id);
alter table setup_assignment add column if not exists asked_by text not null default 'ascend';
alter table setup_assignment drop constraint if exists setup_assignment_asked_by_check;
alter table setup_assignment add constraint setup_assignment_asked_by_check check (asked_by in ('ascend', 'partner'));
alter table setup_assignment drop constraint if exists setup_assignment_status_check;
alter table setup_assignment add constraint setup_assignment_status_check
  check (status in ('proposed', 'active', 'declined', 'revoked', 'withdrawn', 'ended', 'stopped'));
create index if not exists setup_assignment_partner on setup_assignment (partner_id, proposed_at desc) where partner_id is not null;

-- Who may be an operator: Ascend staff, or an active field partner. A
-- person with a partner record is always treated as a partner, so pausing
-- them always bites. Returns the partner id, or null for staff.
create or replace function setup_operator_partner(p_person uuid)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_partner field_partner%rowtype;
begin
  select * into v_partner from field_partner where person_id = p_person;
  if found then
    if v_partner.status <> 'active' then
      raise exception 'operator_partner_not_active';
    end if;
    return v_partner.id;
  end if;
  if not exists (select 1 from platform_admin where person_id = p_person and revoked_at is null) then
    raise exception 'operator_not_staff_or_partner';
  end if;
  return null;
end;
$fn$;

-- The paid order being prepared for an accepted request, or an exception.
create or replace function setup_request_paid_order(p_request uuid)
returns ascend_order
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_req setup_request%rowtype;
  v_order ascend_order%rowtype;
begin
  select * into v_req from setup_request where id = p_request;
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
  return v_order;
end;
$fn$;

-- Ascend proposes who does the work: staff or an active partner.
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
  v_partner uuid;
  v_row setup_assignment%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_req from setup_request where id = (p->>'request_id')::uuid for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  v_order := setup_request_paid_order(v_req.id);
  v_partner := setup_operator_partner(v_operator);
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

  insert into setup_assignment (business_id, setup_request_id, order_id, operator_person_id, partner_id, asked_by, days, note, proposed_by)
  values (v_req.business_id, v_req.id, v_order.id, v_operator, v_partner, 'ascend', v_days, v_note, v_admin)
  returning * into v_row;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_req.business_id, v_admin, 'setup_operator.proposed', 'setup_assignment', v_row.id,
          jsonb_build_object('request', v_req.reference, 'operator', v_operator, 'partner', v_partner, 'days', v_days));
  return to_jsonb(v_row);
end;
$fn$;

-- A partner asks to do the setup of a business they brought.
create or replace function partner_ask_setup(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_person uuid := (p->>'partner_person_id')::uuid;
  v_days int := coalesce(nullif(p->>'days', '')::int, 7);
  v_note text := nullif(btrim(coalesce(p->>'note', '')), '');
  v_partner field_partner%rowtype;
  v_req setup_request%rowtype;
  v_order ascend_order%rowtype;
  v_attr business_attribution%rowtype;
  v_row setup_assignment%rowtype;
begin
  select * into v_partner from field_partner where person_id = v_person;
  if not found then
    raise exception 'not_a_partner';
  end if;
  if v_partner.status <> 'active' then
    raise exception 'operator_partner_not_active';
  end if;
  select * into v_req from setup_request where id = (p->>'request_id')::uuid for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  select * into v_attr from business_attribution where business_id = v_req.business_id;
  if not found or v_attr.partner_id is distinct from v_partner.id then
    raise exception 'not_your_business';
  end if;
  if v_attr.handed_off_at is not null or v_attr.window_ends_at <= now() then
    raise exception 'window_ended';
  end if;
  v_order := setup_request_paid_order(v_req.id);
  if exists (select 1 from business_membership bm join role r on r.id = bm.role_id
              where bm.business_id = v_req.business_id and bm.person_id = v_person
                and r.key <> 'setup_operator' and bm.status <> 'removed') then
    raise exception 'operator_already_in_this_business';
  end if;
  if v_days not between 1 and 14 then
    raise exception 'days_out_of_range';
  end if;
  -- Never replaces what Ascend proposed, or someone already working.
  if exists (select 1 from setup_assignment where setup_request_id = v_req.id and status in ('proposed', 'active')) then
    raise exception 'assignment_already_open';
  end if;

  insert into setup_assignment (business_id, setup_request_id, order_id, operator_person_id, partner_id, asked_by, days, note, proposed_by)
  values (v_req.business_id, v_req.id, v_order.id, v_person, v_partner.id, 'partner', v_days, v_note, v_person)
  returning * into v_row;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_req.business_id, v_person, 'setup_operator.asked_by_partner', 'setup_assignment', v_row.id,
          jsonb_build_object('request', v_req.reference, 'agent_code', v_partner.agent_code, 'days', v_days));
  return to_jsonb(v_row);
end;
$fn$;

-- The partner takes back an ask the owner has not answered.
create or replace function partner_withdraw_setup(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_person uuid := (p->>'partner_person_id')::uuid;
  v_row setup_assignment%rowtype;
begin
  select * into v_row from setup_assignment where id = (p->>'assignment_id')::uuid for update;
  if not found or v_row.operator_person_id <> v_person or v_row.partner_id is null then
    raise exception 'assignment_not_found';
  end if;
  if v_row.status <> 'proposed' then
    raise exception 'assignment_not_proposed: %', v_row.status;
  end if;
  update setup_assignment set status = 'withdrawn', ended_at = now(), end_reason = 'Withdrawn by the partner' where id = v_row.id;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_row.business_id, v_person, 'setup_operator.withdrawn_by_partner', 'setup_assignment', v_row.id, '{}'::jsonb);
  return jsonb_build_object('assignment_id', v_row.id, 'status', 'withdrawn');
end;
$fn$;

-- The owner lets the operator in, or does not. Unchanged except who may be
-- an operator: staff, or a partner still active.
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

  if v_row.partner_id is not null then
    if not exists (select 1 from field_partner where id = v_row.partner_id and status = 'active') then
      raise exception 'operator_partner_not_active';
    end if;
  elsif not exists (select 1 from platform_admin where person_id = v_row.operator_person_id and revoked_at is null) then
    raise exception 'operator_not_ascend_staff';
  end if;
  if exists (select 1 from business_membership bm join role r on r.id = bm.role_id
              where bm.business_id = v_business and bm.person_id = v_row.operator_person_id
                and r.key <> 'setup_operator' and bm.status <> 'removed') then
    raise exception 'operator_already_in_this_business';
  end if;

  v_role := setup_operator_role(v_business);
  v_ends := now() + (v_row.days || ' days')::interval;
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
          jsonb_build_object('operator', v_row.operator_person_id, 'partner', v_row.partner_id, 'membership', v_member, 'ends_at', v_ends));
  return jsonb_build_object('assignment_id', v_row.id, 'status', 'active', 'membership_id', v_member, 'ends_at', v_ends);
end;
$fn$;

-- A partner paused or switched off stops at once, everywhere.
create or replace function field_partner_stops_access()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_a record;
  v_reason text;
begin
  if new.status = 'active' or old.status <> 'active' then
    return new;
  end if;
  v_reason := case when new.status = 'paused' then 'Ascend paused this partner' else 'Ascend switched this partner off' end;
  for v_a in select * from setup_assignment where partner_id = new.id and status in ('proposed', 'active') for update loop
    if v_a.status = 'active' then
      update setup_assignment set status = 'stopped', ended_at = now(), end_reason = v_reason where id = v_a.id;
      update business_membership set status = 'removed', expires_at = least(coalesce(expires_at, now()), now()), updated_at = now()
       where id = v_a.membership_id and status <> 'removed';
    else
      update setup_assignment set status = 'withdrawn', ended_at = now(), end_reason = v_reason where id = v_a.id;
    end if;
    insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
    values (v_a.business_id, null, 'setup_operator.stopped', 'setup_assignment', v_a.id,
            jsonb_build_object('agent_code', new.agent_code, 'partner_status', new.status, 'was', v_a.status));
  end loop;
  return new;
end;
$fn$;

drop trigger if exists field_partner_stops_access on field_partner;
create trigger field_partner_stops_access after update of status on field_partner
  for each row execute function field_partner_stops_access();

revoke all on function setup_operator_partner(uuid) from public, anon, authenticated;
revoke all on function setup_request_paid_order(uuid) from public, anon, authenticated;
revoke all on function propose_setup_operator(jsonb) from public, anon, authenticated;
revoke all on function partner_ask_setup(jsonb) from public, anon, authenticated;
revoke all on function partner_withdraw_setup(jsonb) from public, anon, authenticated;
revoke all on function decide_setup_operator(jsonb) from public, anon, authenticated;
grant execute on function propose_setup_operator(jsonb) to service_role;
grant execute on function partner_ask_setup(jsonb) to service_role;
grant execute on function partner_withdraw_setup(jsonb) to service_role;
grant execute on function decide_setup_operator(jsonb) to service_role;
