-- 0217: the next Office wave (Office, People & Operations spec v1.0).
--
--   1. Places on work and requests (4.2, 10; OE04, OE05, OE10). A task and
--      an approval request can belong to one place, or to the whole
--      business as before (null). Work handed out by a booking, an order,
--      a till shift or a routine takes that record's place; a request takes
--      its sale's or its expense's place, or the asker's only place. A
--      member limited to some places cannot decide a request, take work or
--      be given work at a place they do not reach.
--   2. Projects as their own view (6.3): an owner and a place on a project,
--      closing one only when nothing in it is still open (OE17), milestones
--      marked reached, tasks moved into or out of a project.
--   3. Schedule (8.3): planned shifts per person and place, drafted, then
--      published for a week; a change after publishing raises the revision
--      and asks the person to look again. Overlapping shifts are refused;
--      a shift over agreed time off needs a written reason (OE31).
--   4. Time off (8.3): a kind of leave on each request, and the person who
--      asked may withdraw a request nobody has decided yet.
--   5. Task comments (6.2).
--   6. Staff asking for their own attendance to be corrected (8.2; OE30).
--      The request is an ordinary approval (kind 'attendance'); approving it
--      runs correct_attendance as the decider, so the original times are
--      kept exactly as for a correction a manager makes. A record changed
--      since the request was made is not overwritten (9.2, no stale
--      authorisation).
--
-- Not here: automatic daily routine runs and stale-request reminders. Both
-- need Automation, which does not exist yet.
--
-- Tables touched (checked against the migrations, 0001 to 0216):
--   task (add location_id; read source_entity_type, source_entity_id,
--     assigned_membership_id, created_by, project_id, status, updated_at)
--   approval_request (add location_id; read kind, status, requested_by,
--     decided_by, source_entity_type, source_entity_id)
--   project (add owner_membership_id, location_id, closed_at; read status,
--     due_on, name, detail, customer_id, created_by, updated_at)
--   project_milestone (read, update reached_at; insert)
--   staff_time_off (add category; read status, starts_at, ends_at,
--     membership_id, approval_id)
--   expense (read approval_id, location_id), sale, shop_order,
--     service_booking, pos_shift (read location_id), routine, routine_run
--   business_membership (read status, location_scope, role_id), role (key),
--     location (id, business_id, active)
--   attendance_record (read), attendance_correction (via correct_attendance)
--   schedule_shift, task_comment, attendance_correction_request (new)
--   event_outbox, audit_log (insert)
-- Functions redefined: create_linked_task (0021), update_task (0208),
--   create_project (0062), request_time_off (0061). Each keeps its
--   signature and everything it did; the additions are marked.
-- Functions added: office_reaches, create_office_task, update_project,
--   set_milestone, save_shift, cancel_shift, publish_schedule,
--   acknowledge_shifts, withdraw_request, add_task_comment,
--   request_attendance_correction, and four trigger functions.
-- Safe to run twice.

-- ---------------------------------------------------------------------------
-- 0. Does this member reach this place? A null place is the whole business,
--    which everyone on the team reaches. A null or empty location_scope
--    reaches every place (IDN-004).
-- ---------------------------------------------------------------------------
create or replace function office_reaches(p_membership uuid, p_location uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select p_location is null or exists (
    select 1 from business_membership bm
    where bm.id = p_membership
      and bm.status = 'active'
      and (bm.location_scope is null
           or cardinality(bm.location_scope) = 0
           or p_location = any (bm.location_scope))
  );
$$;

revoke all on function office_reaches(uuid, uuid) from public, anon, authenticated;
grant execute on function office_reaches(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 1. Places on tasks and approval requests
-- ---------------------------------------------------------------------------
alter table task add column if not exists location_id uuid references location(id);
create index if not exists task_location_idx on task (business_id, location_id) where location_id is not null;

alter table approval_request add column if not exists location_id uuid references location(id);
create index if not exists approval_location_idx on approval_request (business_id, location_id) where location_id is not null;

-- Work handed out by another record takes that record's place.
create or replace function task_location_from_source()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if new.location_id is null and new.source_entity_id is not null then
    new.location_id := case new.source_entity_type
      when 'shop_order' then (select location_id from shop_order where id = new.source_entity_id)
      when 'service_booking' then (select location_id from service_booking where id = new.source_entity_id)
      when 'pos_shift' then (select location_id from pos_shift where id = new.source_entity_id)
      when 'routine_run' then (
        select r.location_id from routine_run rr join routine r on r.id = rr.routine_id
        where rr.id = new.source_entity_id)
      else null
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists task_location_from_source_trg on task;
create trigger task_location_from_source_trg
  before insert on task
  for each row execute function task_location_from_source();

-- A request takes the place of what it is about, else the asker's only
-- place. A member who reaches every place asks for the whole business.
create or replace function approval_location_from_source()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_scope uuid[];
begin
  if new.location_id is null and new.source_entity_id is not null then
    new.location_id := case new.source_entity_type
      when 'sale' then (select location_id from sale where id = new.source_entity_id)
      when 'expense' then (select location_id from expense where id = new.source_entity_id)
      when 'attendance_correction_request' then (
        select a.location_id from attendance_correction_request q
        join attendance_record a on a.id = q.record_id
        where q.id = new.source_entity_id)
      else null
    end;
  end if;
  if new.location_id is null and tg_op = 'INSERT' then
    select location_scope into v_scope from business_membership where id = new.requested_by;
    if cardinality(v_scope) = 1 then
      new.location_id := v_scope[1];
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists approval_location_from_source_trg on approval_request;
create trigger approval_location_from_source_trg
  before insert or update of source_entity_id on approval_request
  for each row execute function approval_location_from_source();

-- Deciding a request at a place the decider does not reach is refused here,
-- whichever screen or route asked (spec 10; OE10).
create or replace function approval_decider_reaches()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if old.status = 'requested'
     and new.status in ('approved', 'rejected')
     and new.decided_by is not null
     and new.location_id is not null
     and not office_reaches(new.decided_by, new.location_id) then
    raise exception 'outside_your_places';
  end if;
  return new;
end;
$$;

drop trigger if exists approval_decider_reaches_trg on approval_request;
create trigger approval_decider_reaches_trg
  before update of status on approval_request
  for each row execute function approval_decider_reaches();

-- What is already recorded gets its place the same way. Only empty places
-- are filled; nothing a person chose is changed.
update task t
set location_id = case t.source_entity_type
    when 'shop_order' then (select location_id from shop_order where id = t.source_entity_id)
    when 'service_booking' then (select location_id from service_booking where id = t.source_entity_id)
    when 'pos_shift' then (select location_id from pos_shift where id = t.source_entity_id)
    when 'routine_run' then (
      select r.location_id from routine_run rr join routine r on r.id = rr.routine_id
      where rr.id = t.source_entity_id)
  end
where t.location_id is null
  and t.source_entity_id is not null
  and t.source_entity_type in ('shop_order', 'service_booking', 'pos_shift', 'routine_run');

update approval_request a
set location_id = s.location_id
from sale s
where a.location_id is null
  and a.source_entity_type = 'sale'
  and s.id = a.source_entity_id
  and s.location_id is not null;

update approval_request a
set location_id = x.location_id
from expense x
where a.location_id is null
  and x.approval_id = a.id
  and x.location_id is not null;

-- create_linked_task (0021) with one addition: location_id.
create or replace function create_linked_task(p jsonb)
returns jsonb
language plpgsql security definer
as $$
declare
  v_task uuid;
  v_existing uuid;
begin
  select id into v_existing from task
  where business_id = (p->>'business_id')::uuid
    and source_entity_type = p->>'source_entity_type'
    and source_entity_id = (p->>'source_entity_id')::uuid
    and title = p->>'title'
    and status <> 'cancelled';

  if v_existing is not null then
    return jsonb_build_object('task_id', v_existing, 'duplicate', true);
  end if;

  insert into task (
    business_id, project_id, title, detail, status,
    assigned_membership_id, due_at,
    source_entity_type, source_entity_id, created_by,
    location_id                                                  -- 0217
  ) values (
    (p->>'business_id')::uuid,
    nullif(p->>'project_id', '')::uuid,
    p->>'title',
    p->>'detail',
    'open',
    nullif(p->>'assigned_membership_id', '')::uuid,
    nullif(p->>'due_at', '')::timestamptz,
    p->>'source_entity_type',
    nullif(p->>'source_entity_id', '')::uuid,
    nullif(p->>'created_by', '')::uuid,
    nullif(p->>'location_id', '')::uuid                          -- 0217
  )
  returning id into v_task;

  return jsonb_build_object('task_id', v_task, 'duplicate', false);
end;
$$;

-- A task written by a person in Office, with its place and project checked.
-- p: business_id, actor_membership_id, title, detail, assigned_membership_id,
--    due_at, location_id ('' for the whole business), project_id.
-- Who may give work to a colleague is still the route's rule (owner or
-- manager); here: the place is this business's, the writer reaches it, and
-- so does the person it is given to.
create or replace function create_office_task(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_title text := btrim(coalesce(p->>'title', ''));
  v_location uuid := nullif(p->>'location_id', '')::uuid;
  v_assignee uuid := nullif(p->>'assigned_membership_id', '')::uuid;
  v_project uuid := nullif(p->>'project_id', '')::uuid;
begin
  if not exists (
    select 1 from business_membership where id = v_actor and business_id = v_business and status = 'active'
  ) then
    raise exception 'not_allowed';
  end if;
  if length(v_title) < 2 then
    raise exception 'task_needs_a_title';
  end if;
  if v_location is not null and not exists (
    select 1 from location where id = v_location and business_id = v_business and active
  ) then
    raise exception 'location_not_found';
  end if;
  if not office_reaches(v_actor, v_location) then
    raise exception 'outside_your_places';
  end if;
  if v_assignee is not null then
    if not exists (
      select 1 from business_membership where id = v_assignee and business_id = v_business and status = 'active'
    ) then
      raise exception 'not_on_this_team';
    end if;
    if not office_reaches(v_assignee, v_location) then
      raise exception 'not_at_this_place';
    end if;
  end if;
  if v_project is not null and not exists (
    select 1 from project where id = v_project and business_id = v_business and status = 'active'
  ) then
    raise exception 'project_not_found';
  end if;

  return create_linked_task(jsonb_build_object(
    'business_id', v_business,
    'title', v_title,
    'detail', nullif(btrim(coalesce(p->>'detail', '')), ''),
    'assigned_membership_id', coalesce(v_assignee::text, ''),
    'due_at', coalesce(p->>'due_at', ''),
    'created_by', v_actor,
    'location_id', coalesce(v_location::text, ''),
    'project_id', coalesce(v_project::text, '')
  ));
end;
$$;

revoke all on function create_office_task(jsonb) from public, anon, authenticated;
grant execute on function create_office_task(jsonb) to service_role;

-- update_task (0208) with three additions, marked: the task's place, its
-- project, and the place checks.
create or replace function update_task(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_task task%rowtype;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_assignee uuid;
  v_due timestamptz;
  v_location uuid;                                              -- 0217
  v_project uuid;                                               -- 0217
  v_change jsonb := '{}'::jsonb;
begin
  select * into v_task from task
  where id = (p->>'task_id')::uuid
    and business_id = (p->>'business_id')::uuid
  for update;
  if not found then
    raise exception 'task_not_found';
  end if;
  if not office_runs_the_place(v_actor, v_task.business_id) then
    raise exception 'not_allowed';
  end if;
  if v_task.status in ('done', 'cancelled') then
    raise exception 'task_closed';
  end if;
  -- Somebody else changed it since this screen loaded. Say so rather than
  -- write over their change (6.2, optimistic version check).
  if nullif(p->>'expected_updated_at', '') is not null
     and v_task.updated_at is distinct from (p->>'expected_updated_at')::timestamptz then
    raise exception 'task_changed';
  end if;
  -- 0217: a manager limited to some places changes only work there.
  if not office_reaches(v_actor, v_task.location_id) then
    raise exception 'outside_your_places';
  end if;

  v_assignee := v_task.assigned_membership_id;
  if p ? 'assigned_membership_id' then
    v_assignee := nullif(p->>'assigned_membership_id', '')::uuid;
    if v_assignee is not null and not exists (
      select 1 from business_membership
      where id = v_assignee and business_id = v_task.business_id and status = 'active'
    ) then
      raise exception 'not_on_this_team';
    end if;
    if v_assignee is distinct from v_task.assigned_membership_id then
      v_change := v_change || jsonb_build_object(
        'assignee', jsonb_build_object('from', v_task.assigned_membership_id, 'to', v_assignee));
    end if;
  end if;

  v_due := v_task.due_at;
  if p ? 'due_at' then
    v_due := nullif(p->>'due_at', '')::timestamptz;
    if v_due is distinct from v_task.due_at then
      v_change := v_change || jsonb_build_object(
        'due', jsonb_build_object('from', v_task.due_at, 'to', v_due));
    end if;
  end if;

  -- 0217: where the work is. '' is the whole business.
  v_location := v_task.location_id;
  if p ? 'location_id' then
    v_location := nullif(p->>'location_id', '')::uuid;
    if v_location is not null and not exists (
      select 1 from location where id = v_location and business_id = v_task.business_id and active
    ) then
      raise exception 'location_not_found';
    end if;
    if not office_reaches(v_actor, v_location) then
      raise exception 'outside_your_places';
    end if;
    if v_location is distinct from v_task.location_id then
      v_change := v_change || jsonb_build_object(
        'location', jsonb_build_object('from', v_task.location_id, 'to', v_location));
    end if;
  end if;
  if v_assignee is not null and not office_reaches(v_assignee, v_location) then
    raise exception 'not_at_this_place';
  end if;

  -- 0217: which project it belongs to. '' takes it out of one.
  v_project := v_task.project_id;
  if p ? 'project_id' then
    v_project := nullif(p->>'project_id', '')::uuid;
    if v_project is not null and not exists (
      select 1 from project where id = v_project and business_id = v_task.business_id and status = 'active'
    ) then
      raise exception 'project_not_found';
    end if;
    if v_project is distinct from v_task.project_id then
      v_change := v_change || jsonb_build_object(
        'project', jsonb_build_object('from', v_task.project_id, 'to', v_project));
    end if;
  end if;

  if v_change = '{}'::jsonb then
    return jsonb_build_object('task_id', v_task.id, 'unchanged', true, 'updated_at', v_task.updated_at);
  end if;

  update task
  set assigned_membership_id = v_assignee, due_at = v_due,
      location_id = v_location, project_id = v_project,            -- 0217
      updated_at = now()
  where id = v_task.id
  returning updated_at into v_task.updated_at;

  insert into event_outbox (
    event_type, business_id, location_id, actor_membership_id,
    channel, product_set, entity_type, entity_id, payload, business_date
  ) values (
    'office.task.updated', v_task.business_id, v_location, v_actor,
    coalesce(nullif(p->>'channel', ''), 'business_web'), 'office',
    'task', v_task.id, v_change, current_date
  );

  insert into audit_log (
    business_id, actor_membership_id, action, entity_type, entity_id, detail, before, after
  ) values (
    v_task.business_id, v_actor, 'task.updated', 'task', v_task.id, v_change,
    jsonb_build_object('assigned_membership_id', v_task.assigned_membership_id, 'due_at', v_task.due_at,
                       'location_id', v_task.location_id, 'project_id', v_task.project_id),
    jsonb_build_object('assigned_membership_id', v_assignee, 'due_at', v_due,
                       'location_id', v_location, 'project_id', v_project)
  );

  return jsonb_build_object('task_id', v_task.id, 'unchanged', false, 'updated_at', v_task.updated_at);
end;
$$;

revoke all on function update_task(jsonb) from public, anon, authenticated;
grant execute on function update_task(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Projects
-- ---------------------------------------------------------------------------
alter table project add column if not exists owner_membership_id uuid references business_membership(id);
alter table project add column if not exists location_id uuid references location(id);
alter table project add column if not exists closed_at timestamptz;

-- create_project (0062) with additions, marked: only an owner or a manager
-- starts one (it was open to any caller of the route), and it has an owner
-- and a place.
create or replace function create_project(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_project uuid;
  v_name text := btrim(coalesce(p->>'name', ''));
  v_milestone jsonb;
  v_order int := 0;
  v_business uuid := (p->>'business_id')::uuid;                         -- 0217
  v_actor uuid := nullif(p->>'created_by', '')::uuid;                    -- 0217
  v_owner uuid := coalesce(nullif(p->>'owner_membership_id', '')::uuid,  -- 0217
                           nullif(p->>'created_by', '')::uuid);
  v_location uuid := nullif(p->>'location_id', '')::uuid;                -- 0217
begin
  if length(v_name) < 2 then
    raise exception 'project_needs_a_name';
  end if;
  -- 0217
  if not office_runs_the_place(v_actor, v_business) then
    raise exception 'not_allowed';
  end if;
  if v_location is not null and not exists (
    select 1 from location where id = v_location and business_id = v_business and active
  ) then
    raise exception 'location_not_found';
  end if;
  if not office_reaches(v_actor, v_location) then
    raise exception 'outside_your_places';
  end if;
  if v_owner is not null and not exists (
    select 1 from business_membership where id = v_owner and business_id = v_business and status = 'active'
  ) then
    raise exception 'not_on_this_team';
  end if;

  insert into project (
    business_id, name, detail, customer_id, due_on, status, created_by,
    owner_membership_id, location_id                                      -- 0217
  ) values (
    v_business,
    v_name,
    nullif(btrim(coalesce(p->>'detail', '')), ''),
    nullif(p->>'customer_id', '')::uuid,
    nullif(p->>'due_on', '')::date,
    'active',
    v_actor,
    v_owner, v_location                                                   -- 0217
  )
  returning id into v_project;

  for v_milestone in select * from jsonb_array_elements(coalesce(p->'milestones', '[]'::jsonb))
  loop
    if btrim(coalesce(v_milestone->>'title', '')) <> '' then
      insert into project_milestone (project_id, business_id, title, due_on, sort_order)
      values (
        v_project,
        v_business,
        btrim(v_milestone->>'title'),
        nullif(v_milestone->>'due_on', '')::date,
        v_order
      );
      v_order := v_order + 1;
    end if;
  end loop;

  -- 0217
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'project.created', 'project', v_project,
          jsonb_build_object('name', v_name, 'milestones', v_order));

  return jsonb_build_object('project_id', v_project, 'milestones', v_order);
end;
$fn$;

revoke all on function create_project(jsonb) from public, anon, authenticated;
grant execute on function create_project(jsonb) to service_role;

-- p: business_id, actor_membership_id, project_id, and any of name, detail,
--    due_on, owner_membership_id, location_id, status ('active', 'done',
--    'cancelled'). An owner or a manager, or the project's own owner.
create or replace function update_project(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_row project%rowtype;
  v_new project%rowtype;
  v_status text;
  v_open int;
  v_unreached int;
begin
  select * into v_row from project where id = (p->>'project_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'project_not_found';
  end if;
  if not (office_runs_the_place(v_actor, v_business) or v_row.owner_membership_id = v_actor) then
    raise exception 'not_allowed';
  end if;
  if not office_reaches(v_actor, v_row.location_id) then
    raise exception 'outside_your_places';
  end if;
  v_new := v_row;

  if p ? 'name' then
    v_new.name := btrim(coalesce(p->>'name', ''));
    if length(v_new.name) < 2 then
      raise exception 'project_needs_a_name';
    end if;
  end if;
  if p ? 'detail' then v_new.detail := nullif(btrim(coalesce(p->>'detail', '')), ''); end if;
  if p ? 'due_on' then v_new.due_on := nullif(p->>'due_on', '')::date; end if;
  if p ? 'owner_membership_id' then
    v_new.owner_membership_id := nullif(p->>'owner_membership_id', '')::uuid;
    if v_new.owner_membership_id is not null and not exists (
      select 1 from business_membership where id = v_new.owner_membership_id and business_id = v_business and status = 'active'
    ) then
      raise exception 'not_on_this_team';
    end if;
  end if;
  if p ? 'location_id' then
    v_new.location_id := nullif(p->>'location_id', '')::uuid;
    if v_new.location_id is not null and not exists (
      select 1 from location where id = v_new.location_id and business_id = v_business and active
    ) then
      raise exception 'location_not_found';
    end if;
    if not office_reaches(v_actor, v_new.location_id) then
      raise exception 'outside_your_places';
    end if;
  end if;

  if p ? 'status' then
    v_status := p->>'status';
    if v_status not in ('active', 'done', 'cancelled') then
      raise exception 'status_invalid';
    end if;
    -- Not complete while anything in it is still open (6.3; OE17).
    if v_status = 'done' and v_row.status <> 'done' then
      select count(*) into v_open from task
      where project_id = v_row.id and status in ('open', 'in_progress', 'blocked');
      select count(*) into v_unreached from project_milestone
      where project_id = v_row.id and reached_at is null;
      if v_open > 0 or v_unreached > 0 then
        raise exception 'project_has_open_work';
      end if;
    end if;
    v_new.status := v_status;
    v_new.closed_at := case when v_status = 'active' then null
                            when v_status <> v_row.status then now()
                            else v_row.closed_at end;
  end if;

  update project
  set name = v_new.name, detail = v_new.detail, due_on = v_new.due_on,
      owner_membership_id = v_new.owner_membership_id, location_id = v_new.location_id,
      status = v_new.status, closed_at = v_new.closed_at, updated_at = now()
  where id = v_row.id;

  insert into event_outbox (
    event_type, business_id, location_id, actor_membership_id,
    channel, product_set, entity_type, entity_id, payload, business_date
  ) values (
    'office.project.updated', v_business, v_new.location_id, v_actor,
    coalesce(nullif(p->>'channel', ''), 'business_web'), 'office', 'project', v_row.id,
    jsonb_build_object('status', jsonb_build_object('from', v_row.status, 'to', v_new.status)),
    current_date
  );
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, before, after)
  values (
    v_business, v_actor, 'project.updated', 'project', v_row.id,
    jsonb_build_object('name', v_row.name, 'due_on', v_row.due_on, 'owner', v_row.owner_membership_id,
                       'location_id', v_row.location_id, 'status', v_row.status),
    jsonb_build_object('name', v_new.name, 'due_on', v_new.due_on, 'owner', v_new.owner_membership_id,
                       'location_id', v_new.location_id, 'status', v_new.status)
  );

  return jsonb_build_object('project_id', v_row.id, 'status', v_new.status);
end;
$$;

revoke all on function update_project(jsonb) from public, anon, authenticated;
grant execute on function update_project(jsonb) to service_role;

-- p: business_id, actor_membership_id, project_id, and either milestone_id
--    with reached (true/false), or title and due_on for a new milestone.
create or replace function set_milestone(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_row project%rowtype;
  v_id uuid := nullif(p->>'milestone_id', '')::uuid;
  v_title text := btrim(coalesce(p->>'title', ''));
  v_reached boolean;
begin
  select * into v_row from project where id = (p->>'project_id')::uuid and business_id = v_business;
  if not found then
    raise exception 'project_not_found';
  end if;
  if not (office_runs_the_place(v_actor, v_business) or v_row.owner_membership_id = v_actor) then
    raise exception 'not_allowed';
  end if;
  if not office_reaches(v_actor, v_row.location_id) then
    raise exception 'outside_your_places';
  end if;
  if v_row.status <> 'active' then
    raise exception 'project_closed';
  end if;

  if v_id is null then
    if length(v_title) < 2 then
      raise exception 'milestone_needs_a_title';
    end if;
    insert into project_milestone (project_id, business_id, title, due_on, sort_order)
    values (v_row.id, v_business, v_title, nullif(p->>'due_on', '')::date,
            coalesce((select max(sort_order) + 1 from project_milestone where project_id = v_row.id), 0))
    returning id into v_id;
    v_reached := false;
  else
    v_reached := coalesce((p->>'reached')::boolean, true);
    update project_milestone
    set reached_at = case when v_reached then coalesce(reached_at, now()) else null end
    where id = v_id and project_id = v_row.id;
    if not found then
      raise exception 'milestone_not_found';
    end if;
  end if;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'project.milestone', 'project', v_row.id,
          jsonb_build_object('milestone_id', v_id, 'reached', v_reached));

  return jsonb_build_object('milestone_id', v_id, 'reached', v_reached);
end;
$$;

revoke all on function set_milestone(jsonb) from public, anon, authenticated;
grant execute on function set_milestone(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Schedule: planned shifts
-- ---------------------------------------------------------------------------
create table if not exists schedule_shift (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  membership_id uuid not null references business_membership(id),
  location_id uuid references location(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  role_label text,
  note text,
  -- Drafted by a manager, seen by the person once published.
  status text not null default 'draft' check (status in ('draft', 'published', 'cancelled')),
  -- Each change is a new revision; a change after publishing asks the
  -- person to look again (acknowledged_at cleared).
  revision int not null default 1,
  published_at timestamptz,
  acknowledged_at timestamptz,
  -- A shift over agreed time off says why (OE31).
  leave_override_reason text,
  created_by uuid references business_membership(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists schedule_shift_business_idx on schedule_shift (business_id, starts_at);
create index if not exists schedule_shift_member_idx on schedule_shift (membership_id, starts_at);
alter table schedule_shift enable row level security;

-- p: business_id, actor_membership_id, shift_id ('' for a new one),
--    membership_id, location_id, starts_at, ends_at, role_label, note,
--    leave_override_reason.
create or replace function save_shift(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_id uuid := nullif(p->>'shift_id', '')::uuid;
  v_member uuid := nullif(p->>'membership_id', '')::uuid;
  v_location uuid := nullif(p->>'location_id', '')::uuid;
  v_starts timestamptz := nullif(p->>'starts_at', '')::timestamptz;
  v_ends timestamptz := nullif(p->>'ends_at', '')::timestamptz;
  v_override text := nullif(btrim(coalesce(p->>'leave_override_reason', '')), '');
  v_old schedule_shift%rowtype;
  v_pending boolean;
begin
  if not office_runs_the_place(v_actor, v_business) then
    raise exception 'not_allowed';
  end if;
  if v_member is null or not exists (
    select 1 from business_membership where id = v_member and business_id = v_business and status = 'active'
  ) then
    raise exception 'not_on_this_team';
  end if;
  if v_location is not null and not exists (
    select 1 from location where id = v_location and business_id = v_business and active
  ) then
    raise exception 'location_not_found';
  end if;
  if not office_reaches(v_actor, v_location) then
    raise exception 'outside_your_places';
  end if;
  if not office_reaches(v_member, v_location) then
    raise exception 'not_at_this_place';
  end if;
  if v_starts is null or v_ends is null then
    raise exception 'shift_needs_times';
  end if;
  if v_ends <= v_starts then
    raise exception 'shift_ends_before_it_starts';
  end if;
  if v_ends - v_starts > interval '16 hours' then
    raise exception 'shift_too_long';
  end if;

  if v_id is not null then
    select * into v_old from schedule_shift where id = v_id and business_id = v_business for update;
    if not found then
      raise exception 'shift_not_found';
    end if;
    if v_old.status = 'cancelled' then
      raise exception 'shift_cancelled';
    end if;
    if not office_reaches(v_actor, v_old.location_id) then
      raise exception 'outside_your_places';
    end if;
  end if;

  if exists (
    select 1 from schedule_shift s
    where s.membership_id = v_member
      and s.status <> 'cancelled'
      and s.id is distinct from v_id
      and s.starts_at < v_ends and s.ends_at > v_starts
  ) then
    raise exception 'shift_overlaps';
  end if;

  if exists (
    select 1 from staff_time_off t
    where t.membership_id = v_member and t.status = 'approved'
      and t.starts_at < v_ends and t.ends_at > v_starts
  ) then
    if v_override is null or length(v_override) < 3 then
      raise exception 'on_leave';
    end if;
  else
    v_override := null;
  end if;
  select exists (
    select 1 from staff_time_off t
    where t.membership_id = v_member and t.status = 'requested'
      and t.starts_at < v_ends and t.ends_at > v_starts
  ) into v_pending;

  if v_id is null then
    insert into schedule_shift (
      business_id, membership_id, location_id, starts_at, ends_at, role_label, note,
      leave_override_reason, created_by
    ) values (
      v_business, v_member, v_location, v_starts, v_ends,
      nullif(btrim(coalesce(p->>'role_label', '')), ''),
      nullif(btrim(coalesce(p->>'note', '')), ''),
      v_override, v_actor
    )
    returning id into v_id;
  else
    update schedule_shift
    set membership_id = v_member, location_id = v_location, starts_at = v_starts, ends_at = v_ends,
        role_label = nullif(btrim(coalesce(p->>'role_label', '')), ''),
        note = nullif(btrim(coalesce(p->>'note', '')), ''),
        leave_override_reason = v_override,
        revision = revision + 1, acknowledged_at = null, updated_at = now()
    where id = v_id;
    -- A published shift that changes tells the person (8.3).
    if v_old.status = 'published' then
      insert into event_outbox (
        event_type, business_id, location_id, actor_membership_id,
        channel, product_set, entity_type, entity_id, payload, business_date
      ) values (
        'office.schedule.changed', v_business, v_location, v_actor,
        coalesce(nullif(p->>'channel', ''), 'business_web'), 'office', 'schedule_shift', v_id,
        jsonb_build_object('for_membership', v_member, 'was_for', v_old.membership_id,
                           'revision', v_old.revision + 1),
        current_date
      );
    end if;
  end if;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, case when v_old.id is null then 'schedule.shift_added' else 'schedule.shift_changed' end,
          'schedule_shift', v_id,
          jsonb_build_object('for_membership', v_member, 'starts_at', v_starts, 'ends_at', v_ends,
                             'over_leave', v_override is not null));

  return jsonb_build_object('shift_id', v_id, 'leave_pending', v_pending, 'over_leave', v_override is not null);
end;
$$;

revoke all on function save_shift(jsonb) from public, anon, authenticated;
grant execute on function save_shift(jsonb) to service_role;

-- p: business_id, actor_membership_id, shift_id. Kept, marked cancelled.
create or replace function cancel_shift(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_old schedule_shift%rowtype;
begin
  if not office_runs_the_place(v_actor, v_business) then
    raise exception 'not_allowed';
  end if;
  select * into v_old from schedule_shift where id = (p->>'shift_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'shift_not_found';
  end if;
  if not office_reaches(v_actor, v_old.location_id) then
    raise exception 'outside_your_places';
  end if;
  if v_old.status = 'cancelled' then
    return jsonb_build_object('shift_id', v_old.id, 'unchanged', true);
  end if;
  update schedule_shift
  set status = 'cancelled', revision = revision + 1, acknowledged_at = null, updated_at = now()
  where id = v_old.id;
  if v_old.status = 'published' then
    insert into event_outbox (
      event_type, business_id, location_id, actor_membership_id,
      channel, product_set, entity_type, entity_id, payload, business_date
    ) values (
      'office.schedule.changed', v_business, v_old.location_id, v_actor,
      coalesce(nullif(p->>'channel', ''), 'business_web'), 'office', 'schedule_shift', v_old.id,
      jsonb_build_object('for_membership', v_old.membership_id, 'cancelled', true), current_date
    );
  end if;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'schedule.shift_cancelled', 'schedule_shift', v_old.id,
          jsonb_build_object('for_membership', v_old.membership_id));
  return jsonb_build_object('shift_id', v_old.id, 'unchanged', false);
end;
$$;

revoke all on function cancel_shift(jsonb) from public, anon, authenticated;
grant execute on function cancel_shift(jsonb) to service_role;

-- p: business_id, actor_membership_id, from_date, to_date (Accra days,
--    inclusive). Publishes every draft starting in those days at the places
--    the actor reaches. One event per person, for whoever tells them.
create or replace function publish_schedule(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_from date := (p->>'from_date')::date;
  v_to date := (p->>'to_date')::date;
  v_count int;
  v_people int;
  v_person record;
begin
  if not office_runs_the_place(v_actor, v_business) then
    raise exception 'not_allowed';
  end if;
  if v_from is null or v_to is null or v_to < v_from or v_to - v_from > 31 then
    raise exception 'dates_invalid';
  end if;

  update schedule_shift s
  set status = 'published', published_at = now(), acknowledged_at = null, updated_at = now()
  where s.business_id = v_business
    and s.status = 'draft'
    and (s.starts_at at time zone 'Africa/Accra')::date between v_from and v_to
    and office_reaches(v_actor, s.location_id);

  -- now() is this transaction's time, so it marks exactly what was just
  -- published.
  select count(*), count(distinct membership_id) into v_count, v_people
  from schedule_shift
  where business_id = v_business and status = 'published' and published_at = now();

  for v_person in
    select membership_id, count(*) as n from schedule_shift
    where business_id = v_business and status = 'published' and published_at = now()
    group by membership_id
  loop
    insert into event_outbox (
      event_type, business_id, actor_membership_id,
      channel, product_set, entity_type, entity_id, payload, business_date
    ) values (
      'office.schedule.published', v_business, v_actor,
      coalesce(nullif(p->>'channel', ''), 'business_web'), 'office',
      'business_membership', v_person.membership_id,
      jsonb_build_object('shifts', v_person.n, 'from', v_from, 'to', v_to), current_date
    );
  end loop;

  if v_count > 0 then
    insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
    values (v_business, v_actor, 'schedule.published', 'business', v_business,
            jsonb_build_object('from', v_from, 'to', v_to, 'shifts', v_count, 'people', v_people));
  end if;

  return jsonb_build_object('published', v_count, 'people', v_people);
end;
$$;

revoke all on function publish_schedule(jsonb) from public, anon, authenticated;
grant execute on function publish_schedule(jsonb) to service_role;

-- p: business_id, actor_membership_id, from_date, to_date. The person says
--    they have seen their published shifts in those days.
create or replace function acknowledge_shifts(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_count int;
begin
  if not exists (
    select 1 from business_membership where id = v_actor and business_id = v_business and status = 'active'
  ) then
    raise exception 'not_allowed';
  end if;
  update schedule_shift
  set acknowledged_at = now()
  where business_id = v_business
    and membership_id = v_actor
    and status in ('published', 'cancelled')
    and published_at is not null
    and acknowledged_at is null
    and (starts_at at time zone 'Africa/Accra')::date
        between (p->>'from_date')::date and (p->>'to_date')::date;
  get diagnostics v_count = row_count;
  return jsonb_build_object('acknowledged', v_count);
end;
$$;

revoke all on function acknowledge_shifts(jsonb) from public, anon, authenticated;
grant execute on function acknowledge_shifts(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Time off: a kind, and withdrawing a request
-- ---------------------------------------------------------------------------
alter table staff_time_off add column if not exists category text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'staff_time_off_category_known') then
    alter table staff_time_off add constraint staff_time_off_category_known
      check (category is null or category in ('annual', 'sick', 'family', 'unpaid', 'other'));
  end if;
end $$;

-- request_time_off (0061) with one addition, marked: the kind of leave.
create or replace function request_time_off(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_membership uuid := (p->>'membership_id')::uuid;
  v_starts timestamptz := (p->>'starts_at')::timestamptz;
  v_ends timestamptz := (p->>'ends_at')::timestamptz;
  v_reason text := nullif(btrim(coalesce(p->>'reason', '')), '');
  v_category text := nullif(p->>'category', '');                      -- 0217
  v_approval uuid;
  v_leave uuid;
begin
  if v_ends <= v_starts then
    raise exception 'leave_ends_before_it_starts';
  end if;
  -- 0217
  if v_category is not null and v_category not in ('annual', 'sick', 'family', 'unpaid', 'other') then
    raise exception 'leave_category_unknown';
  end if;

  -- Somebody already off on those days does not need to ask twice, and two
  -- overlapping approved absences for one person is a roster nobody can
  -- read.
  if exists (
    select 1 from staff_time_off t
    where t.membership_id = v_membership
      and t.status in ('requested', 'approved')
      and t.starts_at < v_ends
      and t.ends_at > v_starts
  ) then
    raise exception 'leave_overlaps_existing';
  end if;

  insert into approval_request (
    business_id, kind, requested_by, status, note
  ) values (
    v_business, 'leave', v_membership, 'requested', v_reason
  )
  returning id into v_approval;

  insert into staff_time_off (
    business_id, membership_id, starts_at, ends_at, reason,
    created_by, status, approval_id,
    category                                                         -- 0217
  ) values (
    v_business, v_membership, v_starts, v_ends, v_reason,
    v_membership, 'requested', v_approval,
    v_category                                                       -- 0217
  )
  returning id into v_leave;

  update approval_request
  set source_entity_type = 'staff_time_off', source_entity_id = v_leave
  where id = v_approval;

  return jsonb_build_object('time_off_id', v_leave, 'approval_id', v_approval);
end;
$fn$;

revoke all on function request_time_off(jsonb) from public, anon, authenticated;
grant execute on function request_time_off(jsonb) to service_role;

-- p: business_id, actor_membership_id, approval_id. The person who asked
--    takes back a request nobody has decided. Only time off and hours
--    corrections: a refund or a purchase has its own way back.
create or replace function withdraw_request(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_req approval_request%rowtype;
begin
  select * into v_req from approval_request
  where id = (p->>'approval_id')::uuid and business_id = (p->>'business_id')::uuid
  for update;
  if not found then
    raise exception 'approval_not_found';
  end if;
  if v_req.requested_by is distinct from v_actor then
    raise exception 'not_your_request';
  end if;
  if v_req.kind not in ('leave', 'attendance') then
    raise exception 'cannot_withdraw_this_kind';
  end if;
  if v_req.status <> 'requested' then
    raise exception 'already_decided';
  end if;
  update approval_request set status = 'cancelled' where id = v_req.id;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_req.business_id, v_actor, 'approval.withdrawn', 'approval_request', v_req.id,
          jsonb_build_object('kind', v_req.kind));
  return jsonb_build_object('approval_id', v_req.id, 'status', 'cancelled');
end;
$$;

revoke all on function withdraw_request(jsonb) from public, anon, authenticated;
grant execute on function withdraw_request(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Task comments
-- ---------------------------------------------------------------------------
create table if not exists task_comment (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  task_id uuid not null references task(id),
  membership_id uuid not null references business_membership(id),
  body text not null check (length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists task_comment_task_idx on task_comment (task_id, created_at);
create index if not exists task_comment_business_idx on task_comment (business_id);
alter table task_comment enable row level security;

-- p: business_id, task_id, actor_membership_id, body. An owner or manager
--    comments on any task they reach; anyone else on work that is theirs,
--    nobody's, or that they wrote.
create or replace function add_task_comment(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_body text := btrim(coalesce(p->>'body', ''));
  v_task task%rowtype;
  v_id uuid;
begin
  if not exists (
    select 1 from business_membership where id = v_actor and business_id = v_business and status = 'active'
  ) then
    raise exception 'not_allowed';
  end if;
  select * into v_task from task where id = (p->>'task_id')::uuid and business_id = v_business;
  if not found then
    raise exception 'task_not_found';
  end if;
  if not office_runs_the_place(v_actor, v_business)
     and v_task.assigned_membership_id is not null
     and v_task.assigned_membership_id <> v_actor
     and v_task.created_by is distinct from v_actor then
    raise exception 'not_your_task';
  end if;
  if not office_reaches(v_actor, v_task.location_id) then
    raise exception 'outside_your_places';
  end if;
  if length(v_body) = 0 then
    raise exception 'comment_empty';
  end if;
  if length(v_body) > 1000 then
    raise exception 'comment_too_long';
  end if;

  insert into task_comment (business_id, task_id, membership_id, body)
  values (v_business, v_task.id, v_actor, v_body)
  returning id into v_id;

  -- The event names the comment, not its words: a broad event carries no
  -- more than it needs (11.3).
  insert into event_outbox (
    event_type, business_id, location_id, actor_membership_id,
    channel, product_set, entity_type, entity_id, payload, business_date
  ) values (
    'office.task.commented', v_business, v_task.location_id, v_actor,
    coalesce(nullif(p->>'channel', ''), 'business_web'), 'office', 'task', v_task.id,
    jsonb_build_object('comment_id', v_id), current_date
  );

  return jsonb_build_object('comment_id', v_id);
end;
$$;

revoke all on function add_task_comment(jsonb) from public, anon, authenticated;
grant execute on function add_task_comment(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Asking for your own hours to be corrected
-- ---------------------------------------------------------------------------
create table if not exists attendance_correction_request (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  membership_id uuid not null references business_membership(id),
  -- Null when asking to add hours nothing recorded.
  record_id uuid references attendance_record(id),
  -- What the record said when the request was made; approval checks the
  -- record still says it.
  original_check_in timestamptz,
  original_check_out timestamptz,
  proposed_check_in timestamptz not null,
  proposed_check_out timestamptz,
  reason text not null,
  status text not null default 'requested'
    check (status in ('requested', 'approved', 'declined', 'cancelled')),
  approval_id uuid references approval_request(id),
  correction_id uuid references attendance_correction(id),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists attendance_request_business_idx on attendance_correction_request (business_id, status);
create index if not exists attendance_request_member_idx on attendance_correction_request (membership_id, created_at);
alter table attendance_correction_request enable row level security;

-- p: business_id, actor_membership_id, record_id ('' to add missed hours),
--    check_in, check_out ('' for still working), reason.
create or replace function request_attendance_correction(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_reason text := btrim(coalesce(p->>'reason', ''));
  v_in timestamptz := nullif(p->>'check_in', '')::timestamptz;
  v_out timestamptz := nullif(p->>'check_out', '')::timestamptz;
  v_record attendance_record%rowtype;
  v_req uuid;
  v_approval uuid;
begin
  if not exists (
    select 1 from business_membership where id = v_actor and business_id = v_business and status = 'active'
  ) then
    raise exception 'not_allowed';
  end if;
  if length(v_reason) < 3 then
    raise exception 'reason_needed';
  end if;
  if v_in is null then
    raise exception 'check_in_needed';
  end if;
  if v_out is not null and v_out <= v_in then
    raise exception 'out_before_in';
  end if;
  if v_in > now() + interval '5 minutes' or v_out > now() + interval '5 minutes' then
    raise exception 'in_the_future';
  end if;

  if nullif(p->>'record_id', '') is not null then
    select * into v_record from attendance_record
    where id = (p->>'record_id')::uuid and business_id = v_business;
    if not found then
      raise exception 'record_not_found';
    end if;
    if v_record.membership_id <> v_actor then
      raise exception 'not_your_record';
    end if;
    if v_record.check_in = v_in and v_record.check_out is not distinct from v_out then
      raise exception 'nothing_to_change';
    end if;
    if exists (
      select 1 from attendance_correction_request
      where record_id = v_record.id and status = 'requested'
    ) then
      raise exception 'already_asked';
    end if;
  end if;

  if exists (
    select 1 from attendance_record a
    where a.membership_id = v_actor
      and a.business_id = v_business
      and a.id is distinct from v_record.id
      and tstzrange(a.check_in, coalesce(a.check_out, 'infinity'::timestamptz), '[)')
          && tstzrange(v_in, coalesce(v_out, 'infinity'::timestamptz), '[)')
  ) then
    raise exception 'attendance_overlaps';
  end if;

  insert into attendance_correction_request (
    business_id, membership_id, record_id, original_check_in, original_check_out,
    proposed_check_in, proposed_check_out, reason
  ) values (
    v_business, v_actor, v_record.id, v_record.check_in, v_record.check_out,
    v_in, v_out, v_reason
  )
  returning id into v_req;

  insert into approval_request (
    business_id, kind, requested_by, status, note, source_entity_type, source_entity_id
  ) values (
    v_business, 'attendance', v_actor, 'requested', v_reason, 'attendance_correction_request', v_req
  )
  returning id into v_approval;

  update attendance_correction_request set approval_id = v_approval where id = v_req;

  insert into event_outbox (
    event_type, business_id, location_id, actor_membership_id,
    channel, product_set, entity_type, entity_id, payload, business_date
  ) values (
    'office.attendance.correction_requested', v_business, v_record.location_id, v_actor,
    coalesce(nullif(p->>'channel', ''), 'business_web'), 'office',
    'attendance_correction_request', v_req,
    jsonb_build_object('approval_id', v_approval, 'record_id', v_record.id), current_date
  );

  return jsonb_build_object('request_id', v_req, 'approval_id', v_approval);
end;
$$;

revoke all on function request_attendance_correction(jsonb) from public, anon, authenticated;
grant execute on function request_attendance_correction(jsonb) to service_role;

-- The decision carries through, as leave does (0061). Approving runs
-- correct_attendance as the person who decided, so only an owner or a
-- manager can approve it and the original times are kept the same way.
-- Anything it refuses (the record changed meanwhile, overlapping hours)
-- undoes the decision too: an approval that did nothing is not recorded.
create or replace function attendance_request_follows_approval()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_req attendance_correction_request%rowtype;
  v_record attendance_record%rowtype;
  v_result jsonb;
begin
  if new.kind <> 'attendance' or new.status = old.status then
    return null;
  end if;
  select * into v_req from attendance_correction_request where approval_id = new.id for update;
  if not found or v_req.status <> 'requested' then
    return null;
  end if;

  if new.status = 'approved' then
    if v_req.record_id is not null then
      select * into v_record from attendance_record where id = v_req.record_id;
      if v_record.check_in is distinct from v_req.original_check_in
         or v_record.check_out is distinct from v_req.original_check_out then
        raise exception 'attendance_changed';
      end if;
    end if;
    v_result := correct_attendance(jsonb_build_object(
      'business_id', v_req.business_id,
      'actor_membership_id', new.decided_by,
      'record_id', coalesce(v_req.record_id::text, ''),
      'membership_id', v_req.membership_id,
      'check_in', v_req.proposed_check_in,
      'check_out', coalesce(to_jsonb(v_req.proposed_check_out) #>> '{}', ''),
      'reason', v_req.reason
    ));
    update attendance_correction_request
    set status = 'approved',
        record_id = (v_result->>'record_id')::uuid,
        correction_id = (v_result->>'correction_id')::uuid,
        decided_at = now()
    where id = v_req.id;
  elsif new.status = 'rejected' then
    update attendance_correction_request set status = 'declined', decided_at = now() where id = v_req.id;
  elsif new.status = 'cancelled' then
    update attendance_correction_request set status = 'cancelled', decided_at = now() where id = v_req.id;
  end if;
  return null;
end;
$$;

drop trigger if exists attendance_request_follows_approval_trg on approval_request;
create trigger attendance_request_follows_approval_trg
  after update on approval_request
  for each row execute function attendance_request_follows_approval();
