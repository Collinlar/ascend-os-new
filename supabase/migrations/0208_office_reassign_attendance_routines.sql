-- 0208: three Office pieces from the Office, People & Operations spec v1.0.
--
--   1. update_task: give a task to someone else or change when it is due
--      (6.1, 6.2). Owner or manager only, the task's earlier state kept in
--      an event and an audit entry, and a stale screen refused rather than
--      allowed to write over somebody else's change.
--   2. Attendance corrections (8.2; OE30): an owner or manager fixes a
--      forgotten check-out or adds missed hours, with a reason. The times
--      as first recorded are kept in attendance_correction; nothing is lost.
--   3. Routines (7): a checklist the business writes once and starts each
--      day. Each step of a day's run is an ordinary task (Work Core, no
--      second task ledger), linked to the run. Starting a run twice for the
--      same day gives the same run. Nothing here runs on a schedule:
--      automatic daily runs belong to Automation and are not in this file.
--
-- Tables touched (checked against the migrations, 0001 to 0207):
--   task (read, update assigned_membership_id, due_at, updated_at)
--   attendance_record (read, update check_in, check_out; insert, source
--     'correction')
--   attendance_correction (new)
--   routine, routine_run (new)
--   event_outbox, audit_log (insert)
-- Functions added: office_runs_the_place, update_task, correct_attendance,
--   save_routine, start_routine. Nothing existing is redefined.
-- Safe to run twice.

-- ---------------------------------------------------------------------------
-- Who runs the place: an active owner or manager of this business. The same
-- test the Office route uses for moving other people's work (0139).
-- ---------------------------------------------------------------------------
create or replace function office_runs_the_place(p_membership uuid, p_business uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from business_membership bm
    join role r on r.id = bm.role_id
    where bm.id = p_membership
      and bm.business_id = p_business
      and bm.status = 'active'
      and r.key in ('owner', 'manager')
  );
$$;

revoke all on function office_runs_the_place(uuid, uuid) from public, anon, authenticated;
grant execute on function office_runs_the_place(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 1. update_task
--
-- p: business_id, task_id, actor_membership_id, expected_updated_at
--    (optional), and either or both of assigned_membership_id ('' gives it
--    to nobody) and due_at ('' clears it). A key that is absent is left as
--    it is.
-- ---------------------------------------------------------------------------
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

  if v_change = '{}'::jsonb then
    return jsonb_build_object('task_id', v_task.id, 'unchanged', true, 'updated_at', v_task.updated_at);
  end if;

  update task
  set assigned_membership_id = v_assignee, due_at = v_due, updated_at = now()
  where id = v_task.id
  returning updated_at into v_task.updated_at;

  insert into event_outbox (
    event_type, business_id, actor_membership_id,
    channel, product_set, entity_type, entity_id, payload, business_date
  ) values (
    'office.task.updated', v_task.business_id, v_actor,
    coalesce(nullif(p->>'channel', ''), 'business_web'), 'office',
    'task', v_task.id, v_change, current_date
  );

  insert into audit_log (
    business_id, actor_membership_id, action, entity_type, entity_id, detail, before, after
  ) values (
    v_task.business_id, v_actor, 'task.updated', 'task', v_task.id, v_change,
    jsonb_build_object('assigned_membership_id', v_task.assigned_membership_id, 'due_at', v_task.due_at),
    jsonb_build_object('assigned_membership_id', v_assignee, 'due_at', v_due)
  );

  return jsonb_build_object('task_id', v_task.id, 'unchanged', false, 'updated_at', v_task.updated_at);
end;
$$;

revoke all on function update_task(jsonb) from public, anon, authenticated;
grant execute on function update_task(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Attendance corrections
-- ---------------------------------------------------------------------------
create table if not exists attendance_correction (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  record_id uuid not null references attendance_record(id),
  membership_id uuid not null references business_membership(id),
  -- What the record said before this correction. Null in both for hours
  -- that were added because nothing had been recorded.
  original_check_in timestamptz,
  original_check_out timestamptz,
  corrected_check_in timestamptz not null,
  corrected_check_out timestamptz,
  reason text not null,
  corrected_by uuid not null references business_membership(id),
  created_at timestamptz not null default now()
);
create index if not exists attendance_correction_record_idx on attendance_correction(record_id);
create index if not exists attendance_correction_business_idx on attendance_correction(business_id, created_at);
alter table attendance_correction enable row level security;

-- p: business_id, actor_membership_id, reason, check_in, check_out ('' for
--    still checked in), and either record_id (fix a record) or
--    membership_id (add hours nothing recorded).
create or replace function correct_attendance(p jsonb)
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
  v_member uuid;
  v_owner boolean;
  v_correction uuid;
begin
  if not office_runs_the_place(v_actor, v_business) then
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
    where id = (p->>'record_id')::uuid and business_id = v_business
    for update;
    if not found then
      raise exception 'record_not_found';
    end if;
    v_member := v_record.membership_id;
  else
    v_member := nullif(p->>'membership_id', '')::uuid;
    if v_member is null or not exists (
      select 1 from business_membership where id = v_member and business_id = v_business
    ) then
      raise exception 'not_on_this_team';
    end if;
  end if;

  -- A manager does not correct their own hours; the owner may, because a
  -- business with one owner has nobody above them (9.2, sole operator).
  select exists (
    select 1 from business_membership bm join role r on r.id = bm.role_id
    where bm.id = v_actor and r.key = 'owner'
  ) into v_owner;
  if v_member = v_actor and not v_owner then
    raise exception 'not_your_own';
  end if;

  -- Two sessions for one person cannot cover the same time. Flagged, never
  -- merged quietly (8.2).
  if exists (
    select 1 from attendance_record a
    where a.membership_id = v_member
      and a.business_id = v_business
      and a.id is distinct from v_record.id
      and tstzrange(a.check_in, coalesce(a.check_out, 'infinity'::timestamptz), '[)')
          && tstzrange(v_in, coalesce(v_out, 'infinity'::timestamptz), '[)')
  ) then
    raise exception 'attendance_overlaps';
  end if;

  if v_record.id is null then
    insert into attendance_record (client_ref, business_id, membership_id, check_in, check_out, source)
    values (
      'corr:' || gen_random_uuid()::text, v_business, v_member, v_in, v_out, 'correction'
    )
    returning * into v_record;
    insert into attendance_correction (
      business_id, record_id, membership_id, original_check_in, original_check_out,
      corrected_check_in, corrected_check_out, reason, corrected_by
    ) values (v_business, v_record.id, v_member, null, null, v_in, v_out, v_reason, v_actor)
    returning id into v_correction;
  else
    insert into attendance_correction (
      business_id, record_id, membership_id, original_check_in, original_check_out,
      corrected_check_in, corrected_check_out, reason, corrected_by
    ) values (
      v_business, v_record.id, v_member, v_record.check_in, v_record.check_out,
      v_in, v_out, v_reason, v_actor
    )
    returning id into v_correction;
    update attendance_record set check_in = v_in, check_out = v_out where id = v_record.id;
  end if;

  insert into event_outbox (
    event_type, business_id, location_id, actor_membership_id,
    channel, product_set, entity_type, entity_id, payload, business_date
  ) values (
    'office.attendance.corrected', v_business, v_record.location_id, v_actor,
    coalesce(nullif(p->>'channel', ''), 'business_web'), 'office',
    'attendance_record', v_record.id,
    jsonb_build_object('correction_id', v_correction, 'for_membership', v_member), current_date
  );
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (
    v_business, v_actor, 'attendance.corrected', 'attendance_record', v_record.id,
    jsonb_build_object('for_membership', v_member, 'reason', v_reason, 'correction_id', v_correction)
  );

  return jsonb_build_object('record_id', v_record.id, 'correction_id', v_correction);
end;
$$;

revoke all on function correct_attendance(jsonb) from public, anon, authenticated;
grant execute on function correct_attendance(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Routines
-- ---------------------------------------------------------------------------
create table if not exists routine (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  name text not null,
  location_id uuid references location(id),
  assigned_membership_id uuid references business_membership(id),
  steps jsonb not null default '[]',
  -- Each edit is a new revision. A run keeps the revision it was started
  -- with, so changing the routine never rewrites a past day (7).
  revision int not null default 1,
  active boolean not null default true,
  created_by uuid references business_membership(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists routine_business_idx on routine(business_id, active);
alter table routine enable row level security;

create table if not exists routine_run (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  routine_id uuid not null references routine(id),
  revision int not null,
  run_date date not null,
  name text not null,
  steps jsonb not null,
  started_by uuid references business_membership(id),
  created_at timestamptz not null default now(),
  -- One run per routine per day, however many times it is started.
  unique (routine_id, run_date)
);
create index if not exists routine_run_business_idx on routine_run(business_id, run_date);
alter table routine_run enable row level security;

-- p: business_id, actor_membership_id, routine_id ('' for a new one), name,
--    steps (array of text), location_id, assigned_membership_id, active.
create or replace function save_routine(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_name text := btrim(coalesce(p->>'name', ''));
  v_steps jsonb;
  v_assignee uuid := nullif(p->>'assigned_membership_id', '')::uuid;
  v_location uuid := nullif(p->>'location_id', '')::uuid;
  v_id uuid := nullif(p->>'routine_id', '')::uuid;
  v_count int;
begin
  if not office_runs_the_place(v_actor, v_business) then
    raise exception 'not_allowed';
  end if;
  if length(v_name) < 2 then
    raise exception 'routine_needs_a_name';
  end if;
  select coalesce(jsonb_agg(s), '[]'::jsonb), count(*) into v_steps, v_count
  from (
    select btrim(x) as s
    from jsonb_array_elements_text(coalesce(p->'steps', '[]'::jsonb)) with ordinality as t(x, n)
    where btrim(x) <> ''
    order by n
  ) q;
  if v_count = 0 then
    raise exception 'routine_needs_steps';
  end if;
  if v_count > 30 then
    raise exception 'routine_too_long';
  end if;
  -- Each step becomes a task named after it, so two steps with the same
  -- words would be one task.
  if (select count(distinct lower(s)) from jsonb_array_elements_text(v_steps) s) <> v_count then
    raise exception 'routine_steps_repeat';
  end if;
  if v_assignee is not null and not exists (
    select 1 from business_membership where id = v_assignee and business_id = v_business and status = 'active'
  ) then
    raise exception 'not_on_this_team';
  end if;
  if v_location is not null and not exists (
    select 1 from location where id = v_location and business_id = v_business
  ) then
    raise exception 'location_not_found';
  end if;

  if v_id is null then
    insert into routine (business_id, name, location_id, assigned_membership_id, steps, created_by)
    values (v_business, v_name, v_location, v_assignee, v_steps, v_actor)
    returning id into v_id;
  else
    update routine
    set name = v_name, location_id = v_location, assigned_membership_id = v_assignee,
        steps = v_steps,
        active = coalesce((p->>'active')::boolean, active),
        revision = revision + 1, updated_at = now()
    where id = v_id and business_id = v_business;
    if not found then
      raise exception 'routine_not_found';
    end if;
  end if;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'routine.saved', 'routine', v_id,
          jsonb_build_object('name', v_name, 'steps', v_count));

  return jsonb_build_object('routine_id', v_id);
end;
$$;

revoke all on function save_routine(jsonb) from public, anon, authenticated;
grant execute on function save_routine(jsonb) to service_role;

-- p: business_id, actor_membership_id, routine_id, run_date (business-local
--    day, Accra; defaults to today there).
--
-- Anyone on the team may start the day's run: the person opening the shop
-- is often not the owner. Each step becomes a task given to the routine's
-- person, due at the end of that day, linked to the run. A second start of
-- the same day returns the first run and makes nothing new.
create or replace function start_routine(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_routine routine%rowtype;
  v_day date := coalesce(nullif(p->>'run_date', '')::date, (now() at time zone 'Africa/Accra')::date);
  v_run uuid;
  v_step text;
  v_due timestamptz;
begin
  if not exists (
    select 1 from business_membership
    where id = v_actor and business_id = v_business and status = 'active'
  ) then
    raise exception 'not_allowed';
  end if;
  select * into v_routine from routine where id = (p->>'routine_id')::uuid and business_id = v_business;
  if not found then
    raise exception 'routine_not_found';
  end if;
  if not v_routine.active then
    raise exception 'routine_paused';
  end if;

  insert into routine_run (business_id, routine_id, revision, run_date, name, steps, started_by)
  values (v_business, v_routine.id, v_routine.revision, v_day, v_routine.name, v_routine.steps, v_actor)
  on conflict (routine_id, run_date) do nothing
  returning id into v_run;

  if v_run is null then
    select id into v_run from routine_run where routine_id = v_routine.id and run_date = v_day;
    return jsonb_build_object('run_id', v_run, 'duplicate', true);
  end if;

  v_due := ((v_day + 1)::timestamp at time zone 'Africa/Accra') - interval '1 minute';
  for v_step in select jsonb_array_elements_text(v_routine.steps) loop
    perform create_linked_task(jsonb_build_object(
      'business_id', v_business,
      'title', v_step,
      'detail', v_routine.name,
      'assigned_membership_id', coalesce(v_routine.assigned_membership_id::text, ''),
      'due_at', v_due,
      'source_entity_type', 'routine_run',
      'source_entity_id', v_run,
      'created_by', v_actor
    ));
  end loop;

  insert into event_outbox (
    event_type, business_id, location_id, actor_membership_id,
    channel, product_set, entity_type, entity_id, payload, business_date
  ) values (
    'office.routine.started', v_business, v_routine.location_id, v_actor,
    coalesce(nullif(p->>'channel', ''), 'business_web'), 'office',
    'routine_run', v_run,
    jsonb_build_object('routine_id', v_routine.id, 'revision', v_routine.revision,
                       'steps', jsonb_array_length(v_routine.steps)),
    v_day
  );

  return jsonb_build_object('run_id', v_run, 'duplicate', false);
end;
$$;

revoke all on function start_routine(jsonb) from public, anon, authenticated;
grant execute on function start_routine(jsonb) to service_role;
