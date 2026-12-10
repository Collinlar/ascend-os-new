-- ---------------------------------------------------------------------------
-- 0191  Milestones and blockers on a package's work
-- (Package Builder, docs/planning/2026-12-package-builder/BUILD_ORDER.md, item 3)
--
-- "Ready" and "accepted" were the only steps a package's work had. A real
-- migration of 1,500 products has stages and waits on the owner.
--
-- 1. Steps agreed in the version. A work part may name up to 8 steps
--    ("Products imported", "Prices checked"), each 2 to 60 characters,
--    checked by package_components. An approved version never changes, so
--    the steps are what was agreed; a quote, and an addition (0188), carries
--    them on its lines.
-- 2. When the package is paid, each work line's steps become rows in
--    package_milestone (a trigger on package_line, so every way of paying
--    and every addition does the same). Ascend ticks a step done, or undoes
--    a tick made by mistake, with tick_package_milestone (platform admin),
--    while the work is still to do. Each tick is in audit_log.
-- 3. Blockers. raise_package_blocker (platform admin) records what the work
--    is waiting for from the owner ("Your price list for the second shop"),
--    on the package or one piece of its work, with the day it started;
--    clear_package_blocker records when it was cleared and by whom. The
--    owner sees what is waiting on them on My Package, and since when. A
--    blocker is cleared by itself when the package is refunded whole or its
--    work is accepted.
--
-- Milestones and blockers go with their package: deleting a line or an
-- order removes them (test data, erasure); they are not money and not
-- history.
--
-- Tables and functions read (checked against 0001 to 0190): package_line
-- (id, order_id, package_order_id, quote_id, line_no, kind, status,
-- business_id), ascend_quote (lines), ascend_order (status, refunded_at,
-- delivered_at), risk_admin_check (0111), audit_log.
-- ---------------------------------------------------------------------------

-- 1. Steps on a work part ---------------------------------------------------------

create or replace function package_components(p_components jsonb, p_country text, p_go_live_alone boolean default false)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_out jsonb := '[]'::jsonb;
  v_c jsonb;
  v_kind text;
  v_entry price_book_entry%rowtype;
  v_qty int;
  v_label text;
  v_detail text;
  v_starts text;
  v_list numeric;
  v_cap text;
  v_units int;
  v_sets text[] := '{}';
  v_go_live boolean := false;
  v_work boolean := false;
  v_steps jsonb;
  v_step text;
begin
  if jsonb_typeof(p_components) is distinct from 'array' or jsonb_array_length(p_components) not between 1 and 12 then
    raise exception 'package_needs_parts';
  end if;
  for v_c in select * from jsonb_array_elements(p_components) loop
    v_kind := v_c->>'kind';
    v_detail := nullif(btrim(coalesce(v_c->>'detail', '')), '');
    if char_length(coalesce(v_detail, '')) > 120 then
      raise exception 'package_part_invalid';
    end if;
    if v_kind in ('pass', 'pack') then
      select * into v_entry from price_book_entry
       where country_code = p_country and sku = v_c->>'sku' and active and offer_mode = 'buy';
      if not found then
        raise exception 'package_part_not_on_sale: %', coalesce(v_c->>'sku', '');
      end if;
      v_label := coalesce(nullif(btrim(coalesce(v_c->>'label', '')), ''), v_entry.name);
      if char_length(v_label) not between 2 and 80 then
        raise exception 'package_part_invalid';
      end if;
      if v_kind = 'pass' then
        if v_entry.kind <> 'duration_pass' or v_entry.product_set_key is null or v_entry.duration_days is null then
          raise exception 'package_part_not_a_pass: %', v_entry.sku;
        end if;
        if v_entry.product_set_key = any (v_sets) then
          raise exception 'package_part_twice: %', v_entry.sku;
        end if;
        v_sets := v_sets || v_entry.product_set_key;
        v_starts := coalesce(nullif(v_c->>'starts', ''), 'payment');
        if v_starts not in ('payment', 'go_live') then
          raise exception 'package_part_invalid';
        end if;
        v_go_live := v_go_live or v_starts = 'go_live';
        v_out := v_out || jsonb_build_array(jsonb_build_object(
          'kind', 'pass', 'sku', v_entry.sku, 'quantity', 1, 'label', v_label, 'detail', v_detail,
          'starts', v_starts, 'product_set_key', v_entry.product_set_key, 'duration_days', v_entry.duration_days,
          'capacity', v_entry.capacity, 'list_amount', v_entry.amount));
      else
        v_qty := coalesce(nullif(v_c->>'quantity', '')::int, 1);
        if v_qty not between 1 and 20 then
          raise exception 'package_part_invalid';
        end if;
        v_cap := null;
        if v_entry.capacity is not null and jsonb_typeof(v_entry.capacity) = 'object' then
          select k into v_cap from jsonb_object_keys(v_entry.capacity) k
           where k in ('smart_setup', 'whatsapp_sends', 'sms_sends', 'report_run', 'review_run', 'bulk_setup', 'win_back_sends') limit 1;
        end if;
        v_units := coalesce((v_entry.capacity->>v_cap)::int, 0);
        if v_cap is null or v_units <= 0 or v_entry.kind <> 'capacity' then
          raise exception 'package_part_not_a_pack: %', v_entry.sku;
        end if;
        v_out := v_out || jsonb_build_array(jsonb_build_object(
          'kind', 'pack', 'sku', v_entry.sku, 'quantity', v_qty, 'label', v_label, 'detail', v_detail,
          'starts', 'payment', 'capability', v_cap, 'units', v_units * v_qty, 'duration_days', v_entry.duration_days,
          'list_amount', v_entry.amount * v_qty));
      end if;
    elsif v_kind = 'work' then
      v_label := btrim(coalesce(v_c->>'label', ''));
      -- 'amount' when drafted, 'list_amount' when a saved version is checked again.
      v_list := round(coalesce(nullif(v_c->>'amount', '')::numeric, nullif(v_c->>'list_amount', '')::numeric, -1), 2);
      if char_length(v_label) not between 2 and 80 or v_list < 0 or v_list > 100000 then
        raise exception 'package_part_invalid';
      end if;
      v_work := true;
      -- Named steps Ascend ticks as the work goes (0191): up to 8, each 2 to 60 characters.
      v_steps := '[]'::jsonb;
      if v_c ? 'milestones' then
        if jsonb_typeof(v_c->'milestones') <> 'array' or jsonb_array_length(v_c->'milestones') > 8 then
          raise exception 'package_part_invalid';
        end if;
        for v_step in select btrim(x) from jsonb_array_elements_text(v_c->'milestones') x loop
          if v_step = '' then
            continue;
          end if;
          if char_length(v_step) not between 2 and 60 or v_steps ? v_step then
            raise exception 'package_step_invalid';
          end if;
          v_steps := v_steps || to_jsonb(v_step);
        end loop;
      end if;
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'kind', 'work', 'quantity', 1, 'label', v_label, 'detail', v_detail, 'list_amount', v_list)
        || case when jsonb_array_length(v_steps) > 0 then jsonb_build_object('milestones', v_steps) else '{}'::jsonb end);
    else
      raise exception 'package_part_invalid';
    end if;
  end loop;
  if v_go_live and not v_work and not p_go_live_alone then
    -- A pass that waits for go-live needs work whose acceptance is the go-live.
    raise exception 'package_go_live_needs_work';
  end if;
  return v_out;
end;
$fn$;

-- 2. Steps become rows when the work is paid ---------------------------------------

create table if not exists package_milestone (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null references package_line(id) on delete cascade,
  business_id uuid not null references business(id),
  position int not null check (position between 1 and 8),
  name text not null check (char_length(name) between 2 and 60),
  done_at timestamptz,
  done_by uuid references person(id),
  created_at timestamptz not null default now(),
  unique (line_id, position)
);
create index if not exists package_milestone_business on package_milestone (business_id);
alter table package_milestone enable row level security;
revoke all on package_milestone from public, anon, authenticated;

create or replace function package_line_milestones()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_steps jsonb;
begin
  if new.kind <> 'work' then
    return new;
  end if;
  select q.lines -> (new.line_no - 1) -> 'milestones' into v_steps from ascend_quote q where q.id = new.quote_id;
  if jsonb_typeof(v_steps) = 'array' then
    insert into package_milestone (line_id, business_id, position, name)
    select new.id, new.business_id, o::int, s
      from jsonb_array_elements_text(v_steps) with ordinality as t(s, o)
     where o <= 8
    on conflict (line_id, position) do nothing;
  end if;
  return new;
end;
$fn$;
drop trigger if exists package_line_milestones on package_line;
create trigger package_line_milestones after insert on package_line
  for each row execute function package_line_milestones();

create or replace function tick_package_milestone(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_done boolean := coalesce((p->>'done')::boolean, true);
  v_m package_milestone%rowtype;
  v_line package_line%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_m from package_milestone where id = (p->>'milestone_id')::uuid for update;
  if not found then
    raise exception 'step_not_found';
  end if;
  select * into v_line from package_line where id = v_m.line_id;
  if v_line.status <> 'to_do' then
    -- Done, accepted or cancelled work keeps its steps as they were.
    raise exception 'work_not_open: %', v_line.status;
  end if;
  if v_done and v_m.done_at is null then
    update package_milestone set done_at = now(), done_by = v_admin where id = v_m.id returning * into v_m;
  elsif not v_done and v_m.done_at is not null then
    update package_milestone set done_at = null, done_by = null where id = v_m.id returning * into v_m;
  else
    return to_jsonb(v_m);
  end if;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_m.business_id, v_admin, case when v_done then 'package.step_done' else 'package.step_undone' end,
          'package_milestone', v_m.id, jsonb_build_object('step', v_m.name, 'part', v_line.label));
  return to_jsonb(v_m);
end;
$fn$;

-- 3. Blockers -------------------------------------------------------------------------

create table if not exists package_blocker (
  id uuid primary key default gen_random_uuid(),
  package_order_id uuid not null references ascend_order(id) on delete cascade,
  line_id uuid references package_line(id) on delete cascade,
  business_id uuid not null references business(id),
  says text not null check (char_length(says) between 8 and 200),
  started_at timestamptz not null default now(),
  raised_by uuid references person(id),
  cleared_at timestamptz,
  cleared_by uuid references person(id),
  cleared_how text check (cleared_how is null or cleared_how in ('ascend', 'accepted', 'refunded'))
);
create index if not exists package_blocker_open on package_blocker (package_order_id) where cleared_at is null;
create index if not exists package_blocker_business on package_blocker (business_id);
alter table package_blocker enable row level security;
revoke all on package_blocker from public, anon, authenticated;

create or replace function raise_package_blocker(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_says text := btrim(coalesce(p->>'says', ''));
  v_order ascend_order%rowtype;
  v_line package_line%rowtype;
  v_b package_blocker%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_order from ascend_order where id = (p->>'order_id')::uuid;
  if not found or v_order.status <> 'paid' or v_order.refunded_at is not null
     or not exists (select 1 from package_line l where l.package_order_id = v_order.id) then
    raise exception 'package_not_paid';
  end if;
  if nullif(p->>'line_id', '') is not null then
    select * into v_line from package_line where id = (p->>'line_id')::uuid and package_order_id = v_order.id;
    if not found or v_line.kind <> 'work' then
      raise exception 'part_not_found';
    end if;
    if v_line.status <> 'to_do' then
      raise exception 'work_not_open: %', v_line.status;
    end if;
  end if;
  if char_length(v_says) not between 8 and 200 then
    raise exception 'say_what';
  end if;
  insert into package_blocker (package_order_id, line_id, business_id, says, raised_by)
  values (v_order.id, v_line.id, v_order.business_id, v_says, v_admin)
  returning * into v_b;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_order.business_id, v_admin, 'package.blocker_raised', 'package_blocker', v_b.id,
          jsonb_build_object('order', v_order.reference, 'says', v_says, 'part', v_line.label));
  return to_jsonb(v_b);
end;
$fn$;

create or replace function clear_package_blocker(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_b package_blocker%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_b from package_blocker where id = (p->>'blocker_id')::uuid for update;
  if not found then
    raise exception 'blocker_not_found';
  end if;
  if v_b.cleared_at is not null then
    return to_jsonb(v_b);
  end if;
  update package_blocker set cleared_at = now(), cleared_by = v_admin, cleared_how = 'ascend'
   where id = v_b.id returning * into v_b;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_b.business_id, v_admin, 'package.blocker_cleared', 'package_blocker', v_b.id,
          jsonb_build_object('says', v_b.says, 'days', extract(day from now() - v_b.started_at)::int));
  return to_jsonb(v_b);
end;
$fn$;

-- Accepted or refunded whole: nothing is waiting any more.
create or replace function package_blockers_close()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
begin
  if old.delivered_at is null and new.delivered_at is not null then
    update package_blocker set cleared_at = now(), cleared_how = 'accepted'
     where package_order_id = new.id and cleared_at is null;
  end if;
  if old.refunded_at is null and new.refunded_at is not null then
    update package_blocker set cleared_at = now(), cleared_how = 'refunded'
     where package_order_id = new.id and cleared_at is null;
  end if;
  return new;
end;
$fn$;
drop trigger if exists package_blockers_close on ascend_order;
create trigger package_blockers_close after update of delivered_at, refunded_at on ascend_order
  for each row execute function package_blockers_close();

revoke all on function package_components(jsonb, text, boolean) from public, anon, authenticated;
revoke all on function package_line_milestones() from public, anon, authenticated;
revoke all on function tick_package_milestone(jsonb) from public, anon, authenticated;
revoke all on function raise_package_blocker(jsonb) from public, anon, authenticated;
revoke all on function clear_package_blocker(jsonb) from public, anon, authenticated;
revoke all on function package_blockers_close() from public, anon, authenticated;
grant execute on function tick_package_milestone(jsonb) to service_role;
grant execute on function raise_package_blocker(jsonb) to service_role;
grant execute on function clear_package_blocker(jsonb) to service_role;
