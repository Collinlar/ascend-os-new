-- ---------------------------------------------------------------------------
-- 0161  Done, and accepted (round 6, S3)
--
-- Setup and Migration PRD v2.0, section 9.3 (definition of done) and 15;
-- SET-20, SET-30. Ascend says the work is ready for the owner to check;
-- the owner sees a checklist read from the business itself (products with
-- prices, a published Shop with listings, services, places) and accepts it,
-- or asks for a correction in their own words. Accepting records delivery
-- on the order (0154) and ends the operator's access (0160) at once.
--
-- No test sales: Ascend has no way to mark a sale as a test, and a made-up
-- sale would reach the ledger and the Sustainability Score. The checklist
-- reads real state; the first real sale is counted when it happens.
--
-- 1. setup_request gains the delivery steps: ready (when, by whom, a note),
--    a correction asked for (when, the owner's words), accepted (when, by
--    whom).
-- 2. mark_setup_ready (platform admin): only for a paid request still being
--    prepared, and not already accepted.
-- 3. request_setup_correction (owner): only when it is marked ready.
-- 4. accept_setup (owner): only when it is marked ready. Records delivery,
--    ends any active operator access (assignment ended, membership removed).
--
-- Reads: setup_request (0159), setup_assignment and the operator membership
-- guard (0160), ascend_quote and ascend_order (0154), require_permission
-- (0081), risk_admin_check (0111), audit_log (0001).
-- ---------------------------------------------------------------------------

alter table setup_request
  add column if not exists ready_at timestamptz,
  add column if not exists ready_by uuid references person(id),
  add column if not exists ready_note text,
  add column if not exists correction_at timestamptz,
  add column if not exists correction_note text,
  add column if not exists delivered_at timestamptz,
  add column if not exists delivered_by uuid references business_membership(id);

alter table setup_request drop constraint if exists setup_request_ready_note_check;
alter table setup_request add constraint setup_request_ready_note_check
  check (ready_note is null or char_length(ready_note) <= 600);
alter table setup_request drop constraint if exists setup_request_correction_note_check;
alter table setup_request add constraint setup_request_correction_note_check
  check (correction_note is null or char_length(correction_note) <= 600);

-- The paid order behind an accepted request.
create or replace function setup_request_order(p_request uuid)
returns uuid
language sql stable security definer
set search_path = public, pg_temp
as $$
  select q.order_id from ascend_quote q
   where q.setup_request_id = p_request and q.status = 'accepted' and q.order_id is not null
   order by q.accepted_at desc nulls last limit 1;
$$;

-- 2. Ascend says it is ready for the owner to check.
create or replace function mark_setup_ready(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_note text := nullif(btrim(coalesce(p->>'note', '')), '');
  v_req setup_request%rowtype;
  v_order ascend_order%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_req from setup_request where id = (p->>'request_id')::uuid for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  if v_req.status <> 'accepted' then
    raise exception 'request_not_accepted: %', v_req.status;
  end if;
  if v_req.delivered_at is not null then
    raise exception 'already_delivered';
  end if;
  select * into v_order from ascend_order where id = setup_request_order(v_req.id);
  if not found or v_order.status <> 'paid' or v_order.delivery_status is distinct from 'preparing' then
    raise exception 'not_being_prepared';
  end if;
  if char_length(coalesce(v_note, '')) > 600 then
    raise exception 'note_too_long';
  end if;
  update setup_request
     set ready_at = now(), ready_by = v_admin, ready_note = v_note, updated_at = now()
   where id = v_req.id;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_req.business_id, v_admin, 'setup_request.ready', 'setup_request', v_req.id,
          jsonb_build_object('reference', v_req.reference, 'note', v_note));
  return jsonb_build_object('request_id', v_req.id, 'ready_at', now());
end;
$fn$;

-- 3. The owner asks for a correction, in their own words.
create or replace function request_setup_correction(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_note text := btrim(coalesce(p->>'note', ''));
  v_req setup_request%rowtype;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  if char_length(v_note) not between 5 and 600 then
    raise exception 'say_what_to_fix';
  end if;
  select * into v_req from setup_request where id = (p->>'request_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  if v_req.ready_at is null or v_req.delivered_at is not null then
    raise exception 'not_ready_to_check';
  end if;
  update setup_request
     set ready_at = null, correction_at = now(), correction_note = v_note, updated_at = now()
   where id = v_req.id;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'setup_request.correction', 'setup_request', v_req.id,
          jsonb_build_object('reference', v_req.reference, 'note', v_note));
  return jsonb_build_object('request_id', v_req.id, 'status', 'correction');
end;
$fn$;

-- 4. The owner accepts: delivered, and the operator's access ends now.
create or replace function accept_setup(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_req setup_request%rowtype;
  v_order uuid;
  v_ended int := 0;
  r record;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  select * into v_req from setup_request where id = (p->>'request_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  if v_req.ready_at is null or v_req.delivered_at is not null then
    raise exception 'not_ready_to_check';
  end if;
  v_order := setup_request_order(v_req.id);

  update setup_request set delivered_at = now(), delivered_by = v_actor, updated_at = now() where id = v_req.id;
  update ascend_order set delivery_status = 'delivered', delivered_at = now()
   where id = v_order and status = 'paid' and delivery_status = 'preparing';

  -- The assignment ends first, so removing the membership does not record
  -- it as removed from the team.
  for r in select id, membership_id from setup_assignment
            where setup_request_id = v_req.id and status in ('active', 'proposed') for update loop
    update setup_assignment
       set status = case when status = 'active' then 'ended' else 'withdrawn' end,
           ended_at = now(), end_reason = 'The owner accepted the work'
     where id = r.id;
    if r.membership_id is not null then
      update business_membership
         set status = 'removed', expires_at = least(coalesce(expires_at, now()), now()), updated_at = now()
       where id = r.membership_id and status <> 'removed';
    end if;
    v_ended := v_ended + 1;
  end loop;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'setup_request.accepted', 'setup_request', v_req.id,
          jsonb_build_object('reference', v_req.reference, 'order', v_order, 'access_ended', v_ended));
  return jsonb_build_object('request_id', v_req.id, 'status', 'delivered', 'access_ended', v_ended);
end;
$fn$;

revoke all on function setup_request_order(uuid) from public, anon, authenticated;
revoke all on function mark_setup_ready(jsonb) from public, anon, authenticated;
revoke all on function request_setup_correction(jsonb) from public, anon, authenticated;
revoke all on function accept_setup(jsonb) from public, anon, authenticated;
grant execute on function mark_setup_ready(jsonb) to service_role;
grant execute on function request_setup_correction(jsonb) to service_role;
grant execute on function accept_setup(jsonb) to service_role;
