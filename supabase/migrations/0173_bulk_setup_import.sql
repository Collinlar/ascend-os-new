-- 0173: Bulk Setup part two (round 8, R5), from the December design
-- (Ascend Products and Setup, screens 23 and 24).
--
-- 1. setup_job keeps the owner's review (decisions), the approved import
--    manifest (versioned), the stock cut-off and the finished report.
--    setup_batch: the manifest cut into batches of up to 250 rows, each
--    imported once. catalogue_item.setup_job_id says which job made it.
-- 2. approve_setup_job(p): the manifest the owner approved, checked, with
--    capacity checked first. Nothing is created yet.
-- 3. import_setup_batch(p): the next batch, in one transaction. A batch
--    that is cut off leaves nothing behind and runs again from the start;
--    a batch that finished is never run twice. Each product created uses
--    one unit of Bulk Setup capacity (use_pack_unit, entity catalogue_item),
--    so a retry never charges twice. A row that can no longer come in (its
--    barcode, SKU or name arrived since the review) fails on its own and
--    uses nothing. Opening stock is one opening_balance movement per
--    product, dated at the owner's stock cut-off.
--
-- Prices are never guessed: the manifest carries only prices from the file
-- or typed by the owner, and rows held for a price are left out.
--
-- Tables and functions read (checked against 0001 to 0172):
--   setup_job, catalogue_item (business_id, kind, name, description,
--   category, sku, barcode, base_price, currency_code, average_cost,
--   track_stock, active), stock_movement (client_ref, business_id,
--   location_id, item_id, kind, quantity, unit_cost, reason,
--   actor_membership_id, occurred_at), event_outbox (as in
--   record_stock_movement, 0070), location (active), usage_pack,
--   units_left, use_pack_unit, require_permission, audit_log.
-- ---------------------------------------------------------------------------

-- 1. Tables ------------------------------------------------------------------------

alter table setup_job add column if not exists decisions jsonb not null default '{}';
alter table setup_job add column if not exists manifest jsonb not null default '[]';
alter table setup_job add column if not exists manifest_version int not null default 0;
alter table setup_job add column if not exists manifest_summary jsonb not null default '{}';
alter table setup_job add column if not exists cutoff_at timestamptz;
alter table setup_job add column if not exists approved_at timestamptz;
alter table setup_job add column if not exists approved_by uuid references business_membership(id);
alter table setup_job add column if not exists report jsonb not null default '{}';
alter table setup_job add column if not exists done_at timestamptz;

alter table catalogue_item add column if not exists setup_job_id uuid references setup_job(id);
create index if not exists catalogue_item_setup_job on catalogue_item (setup_job_id) where setup_job_id is not null;

create table if not exists setup_batch (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references setup_job(id),
  business_id uuid not null references business(id),
  manifest_version int not null,
  batch_no int not null,
  row_from int not null,
  row_to int not null,
  status text not null default 'pending',
  created int not null default 0,
  failed int not null default 0,
  failed_rows jsonb not null default '[]',
  stock_units numeric(16,3) not null default 0,
  done_at timestamptz,
  constraint setup_batch_status_check check (status in ('pending', 'done')),
  constraint setup_batch_range_check check (row_from >= 0 and row_to >= row_from)
);
create unique index if not exists setup_batch_once on setup_batch (job_id, manifest_version, batch_no);
alter table setup_batch enable row level security;

-- 2. Approving the manifest ------------------------------------------------------------

create or replace function approve_setup_job(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_rows jsonb := coalesce(p->'rows', '[]'::jsonb);
  v_place uuid := nullif(p->>'location_id', '')::uuid;
  v_cutoff timestamptz := coalesce(nullif(p->>'cutoff_at', '')::timestamptz, now());
  v_job setup_job%rowtype;
  v_count int;
  v_left int;
  v_any_stock boolean;
  v_version int;
  v_size int := 250;
  v_batches int;
  v_bad int;
  i int;
begin
  perform require_permission(v_actor, v_business, array['catalogue.manage']);
  select * into v_job from setup_job where id = (p->>'job_id')::uuid and business_id = v_business for update;
  if not found then raise exception 'job_not_found'; end if;
  if v_job.status <> 'analysed' then raise exception 'job_not_open: %', v_job.status; end if;
  if jsonb_typeof(v_rows) <> 'array' or jsonb_array_length(v_rows) = 0 then raise exception 'nothing_to_import'; end if;
  v_count := jsonb_array_length(v_rows);
  if v_count > 10000 then raise exception 'too_many_rows'; end if;

  -- Every row checked again here: a name, a price that is a price, sane
  -- codes and numbers. A missing price is allowed only as null.
  select count(*) into v_bad
    from jsonb_array_elements(v_rows) x
   where char_length(btrim(coalesce(x->>'name', ''))) not between 2 and 120
      or (nullif(x->>'price', '') is not null and (x->>'price')::numeric <= 0)
      or (nullif(x->>'cost', '') is not null and (x->>'cost')::numeric < 0)
      or (nullif(x->>'stock', '') is not null and (x->>'stock')::numeric < 0)
      or char_length(coalesce(x->>'sku', '')) > 60 or char_length(coalesce(x->>'barcode', '')) > 60;
  if v_bad > 0 then raise exception 'rows_invalid: %', v_bad; end if;

  select exists (select 1 from jsonb_array_elements(v_rows) x where coalesce(nullif(x->>'stock', '')::numeric, 0) > 0) into v_any_stock;
  if v_any_stock then
    perform require_permission(v_actor, v_business, array['inventory.manage']);
    if v_place is null or not exists (select 1 from location where id = v_place and business_id = v_business and active) then
      raise exception 'choose_a_place_for_stock';
    end if;
  end if;
  if v_cutoff > now() + interval '5 minutes' then raise exception 'cutoff_in_future'; end if;
  if v_cutoff < now() - interval '60 days' then raise exception 'cutoff_too_old'; end if;

  perform pg_advisory_xact_lock(hashtext('bulk_setup:' || v_business::text));
  v_left := units_left(v_business, 'bulk_setup');
  if v_left < v_count then raise exception 'no_capacity: % %', v_count, v_left; end if;

  v_version := v_job.manifest_version + 1;
  v_batches := ceil(v_count::numeric / v_size)::int;
  update setup_job
     set status = 'importing', manifest = v_rows, manifest_version = v_version,
         manifest_summary = coalesce(p->'summary', '{}'::jsonb), decisions = coalesce(p->'decisions', decisions),
         location_id = case when v_any_stock then v_place else location_id end,
         cutoff_at = v_cutoff, approved_at = now(), approved_by = v_actor, updated_at = now()
   where id = v_job.id;
  for i in 0 .. v_batches - 1 loop
    insert into setup_batch (job_id, business_id, manifest_version, batch_no, row_from, row_to)
    values (v_job.id, v_business, v_version, i + 1, i * v_size, least(v_count, (i + 1) * v_size) - 1);
  end loop;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'setup_job.approved', 'setup_job', v_job.id,
          jsonb_build_object('reference', v_job.reference, 'version', v_version, 'rows', v_count,
                             'batches', v_batches, 'cutoff_at', v_cutoff, 'summary', coalesce(p->'summary', '{}'::jsonb)));
  return jsonb_build_object('id', v_job.id, 'version', v_version, 'rows', v_count, 'batches', v_batches);
end;
$fn$;

-- 3. Importing one batch ------------------------------------------------------------------

create or replace function import_setup_batch(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_job setup_job%rowtype;
  v_batch setup_batch%rowtype;
  v_row jsonb;
  v_n int;
  v_name text;
  v_sku text;
  v_barcode text;
  v_price numeric;
  v_cost numeric;
  v_stock numeric;
  v_item uuid;
  v_used jsonb;
  v_created int := 0;
  v_failed int := 0;
  v_failed_rows jsonb := '[]'::jsonb;
  v_units numeric := 0;
  v_mv uuid;
  v_left int;
  v_need int;
  v_total int;
  v_done int;
  v_report jsonb;
begin
  perform require_permission(v_actor, v_business, array['catalogue.manage']);
  select * into v_job from setup_job where id = (p->>'job_id')::uuid and business_id = v_business for update;
  if not found then raise exception 'job_not_found'; end if;
  if v_job.status = 'done' then
    return jsonb_build_object('finished', true, 'report', v_job.report);
  end if;
  if v_job.status <> 'importing' then raise exception 'job_not_importing: %', v_job.status; end if;

  select * into v_batch from setup_batch
   where job_id = v_job.id and manifest_version = v_job.manifest_version and status = 'pending'
   order by batch_no limit 1 for update;

  if found then
    perform pg_advisory_xact_lock(hashtext('bulk_setup:' || v_business::text));
    v_need := v_batch.row_to - v_batch.row_from + 1;
    v_left := units_left(v_business, 'bulk_setup');
    -- Never part of a batch: either the capacity covers it, or nothing runs.
    if v_left < v_need then raise exception 'no_capacity: % %', v_need, v_left; end if;

    for v_n in v_batch.row_from .. v_batch.row_to loop
      v_row := v_job.manifest -> v_n;
      v_name := btrim(coalesce(v_row->>'name', ''));
      v_sku := nullif(btrim(coalesce(v_row->>'sku', '')), '');
      v_barcode := nullif(btrim(coalesce(v_row->>'barcode', '')), '');
      v_price := nullif(v_row->>'price', '')::numeric;
      v_cost := nullif(v_row->>'cost', '')::numeric;
      v_stock := nullif(v_row->>'stock', '')::numeric;
      begin
        if exists (select 1 from catalogue_item ci
                    where ci.business_id = v_business
                      and ((ci.active and ((v_sku is not null and ci.sku = v_sku) or lower(ci.name) = lower(v_name)))
                           or (v_barcode is not null and ci.barcode = v_barcode))) then
          raise exception 'already_here';
        end if;
        insert into catalogue_item (business_id, kind, name, description, category, sku, barcode, base_price, currency_code,
                                    average_cost, track_stock, setup_job_id)
        values (v_business, 'product', v_name,
                nullif(left(btrim(coalesce(v_row->>'description', '')), 500), ''),
                nullif(left(btrim(coalesce(v_row->>'category', '')), 60), ''),
                v_sku, v_barcode, v_price, 'GHS', v_cost, v_stock is not null,
                v_job.id)
        returning id into v_item;
        v_used := use_pack_unit(jsonb_build_object('business_id', v_business, 'capability', 'bulk_setup',
                                                   'entity_type', 'catalogue_item', 'entity_id', v_item));
        if not coalesce((v_used->>'used')::boolean, false) then raise exception 'no_capacity_left'; end if;
        if v_stock is not null and v_stock > 0 then
          insert into stock_movement (client_ref, business_id, location_id, item_id, kind, quantity, unit_cost, reason,
                                      actor_membership_id, occurred_at)
          values ('setup:' || v_job.id || ':' || v_job.manifest_version || ':' || v_n, v_business, v_job.location_id, v_item,
                  'opening_balance', v_stock, v_cost, 'Opening stock from ' || v_job.reference, v_actor, v_job.cutoff_at)
          returning id into v_mv;
          insert into event_outbox (event_type, business_id, location_id, actor_membership_id, channel, product_set,
                                    entity_type, entity_id, verification, payload, business_date)
          values ('inventory.movement.recorded', v_business, v_job.location_id, v_actor, 'business_mobile', 'pos',
                  'stock_movement', v_mv, 'merchant_declared',
                  jsonb_build_object('kind', 'opening_balance', 'quantity', v_stock, 'item', v_name),
                  (v_job.cutoff_at at time zone 'Africa/Accra')::date);
          v_units := v_units + v_stock;
        end if;
        v_created := v_created + 1;
      exception when others then
        v_failed := v_failed + 1;
        v_failed_rows := v_failed_rows || jsonb_build_array(jsonb_build_object(
          'line', v_row->>'line', 'name', v_name,
          'why', case when sqlerrm = 'already_here' then 'Already in your catalogue since the review'
                      when sqlerrm = 'no_capacity_left' then 'No capacity left'
                      else 'Could not be saved' end));
      end;
    end loop;

    update setup_batch
       set status = 'done', created = v_created, failed = v_failed, failed_rows = v_failed_rows,
           stock_units = v_units, done_at = now()
     where id = v_batch.id;
  end if;

  select count(*), count(*) filter (where status = 'done') into v_total, v_done
    from setup_batch where job_id = v_job.id and manifest_version = v_job.manifest_version;

  if v_done = v_total then
    select jsonb_build_object(
             'accepted', coalesce(sum(created), 0), 'failed', coalesce(sum(failed), 0),
             'failed_rows', coalesce(jsonb_agg(r) filter (where r is not null), '[]'::jsonb),
             'stock_units', coalesce(sum(units), 0), 'batches', v_total)
      into v_report
      from (select b.created, b.failed, b.stock_units as units, null::jsonb as r
              from setup_batch b where b.job_id = v_job.id and b.manifest_version = v_job.manifest_version
            union all
            select 0, 0, 0, fr from setup_batch b, jsonb_array_elements(b.failed_rows) fr
             where b.job_id = v_job.id and b.manifest_version = v_job.manifest_version) t;
    update setup_job set status = 'done', report = v_report, done_at = now(), updated_at = now() where id = v_job.id;
    insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
    values (v_business, v_actor, 'setup_job.imported', 'setup_job', v_job.id,
            jsonb_build_object('reference', v_job.reference, 'accepted', v_report->'accepted', 'failed', v_report->'failed',
                               'stock_units', v_report->'stock_units', 'batches', v_total));
    return jsonb_build_object('finished', true, 'done', v_done, 'total', v_total, 'report', v_report);
  end if;

  return jsonb_build_object('finished', false, 'done', v_done, 'total', v_total,
                            'batch', coalesce(v_batch.batch_no, 0), 'created', v_created, 'failed', v_failed);
end;
$fn$;

revoke all on function approve_setup_job(jsonb) from public, anon, authenticated;
revoke all on function import_setup_batch(jsonb) from public, anon, authenticated;
grant execute on function approve_setup_job(jsonb) to service_role;
grant execute on function import_setup_batch(jsonb) to service_role;
