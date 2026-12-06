-- 0174: Supplier update (round 8, R6), from the December design (Ascend
-- Products and Setup, screen 26). A repeat file from a supplier, matched to
-- products already in the catalogue by SKU and barcode.
--
-- 1. catalogue_item.supplier_cost: the latest cost a supplier file gave,
--    with when. It is kept apart from average_cost, which receiving stock
--    keeps as the moving average of what stock on hand cost (0125): a new
--    price list does not change what the shelf already cost. average_cost
--    is filled from it only where it was empty.
-- 2. supplier_change: one row per product a supplier update changed, or
--    left for the owner to change by hand. It is the history of the update
--    and the thing capacity is used for, once each.
-- 3. setup_job keeps when its supplier update was applied and its report.
-- 4. apply_supplier_update(p): the cost changes the owner approved, with
--    the selling price rule they chose:
--      keep    selling prices stay exactly as they are;
--      margin  the selling price moves with the cost, so the margin stays,
--              rounded up to the next 10 pesewas; this needs prices.change,
--              and every new price goes into price_version as any price
--              change does (update_catalogue_item, 0077).
--    Each change uses one unit of Bulk Setup capacity. When capacity is
--    short the owner may apply what it covers and do the rest by hand,
--    free: those are listed, not applied. Unchanged rows, conflicts and new
--    products never use capacity here. Nothing is deleted or archived
--    because a file leaves a product out.
--
-- Tables and functions read (checked against 0001 to 0173):
--   setup_job (id, business_id, reference, status), catalogue_item (id,
--   business_id, name, base_price, average_cost, active), price_version
--   (item_id, price, effective_from, created_by), units_left,
--   use_pack_unit (entity_type, entity_id), require_permission, audit_log.
-- ---------------------------------------------------------------------------

-- 1. Columns and table ---------------------------------------------------------------

alter table catalogue_item add column if not exists supplier_cost numeric(14,4);
alter table catalogue_item add column if not exists supplier_cost_at timestamptz;

alter table setup_job add column if not exists update_applied_at timestamptz;
alter table setup_job add column if not exists update_applied_by uuid references business_membership(id);
alter table setup_job add column if not exists update_report jsonb not null default '{}';

create table if not exists supplier_change (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  job_id uuid not null references setup_job(id),
  item_id uuid not null references catalogue_item(id),
  line int,
  old_cost numeric(14,4),
  new_cost numeric(14,4) not null,
  old_price numeric(14,2),
  new_price numeric(14,2),
  rule text not null,
  status text not null,
  created_at timestamptz not null default now(),
  constraint supplier_change_rule_check check (rule in ('keep', 'margin')),
  constraint supplier_change_status_check check (status in ('applied', 'by_hand')),
  constraint supplier_change_cost_check check (new_cost >= 0)
);
create unique index if not exists supplier_change_once on supplier_change (job_id, item_id);
create index if not exists supplier_change_business on supplier_change (business_id, created_at desc);
alter table supplier_change enable row level security;

-- 2. Applying an update -------------------------------------------------------------------

create or replace function apply_supplier_update(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_rule text := coalesce(nullif(p->>'rule', ''), 'keep');
  v_partial boolean := coalesce((p->>'partial')::boolean, false);
  v_changes jsonb := coalesce(p->'changes', '[]'::jsonb);
  v_job setup_job%rowtype;
  v_item catalogue_item%rowtype;
  v_x jsonb;
  v_count int;
  v_left int;
  v_n int := 0;
  v_applied int := 0;
  v_by_hand int := 0;
  v_unchanged int := 0;
  v_prices int := 0;
  v_new numeric(14,4);
  v_old numeric(14,4);
  v_price numeric(14,2);
  v_change uuid;
  v_used jsonb;
  v_report jsonb;
begin
  perform require_permission(v_actor, v_business, array['catalogue.manage']);
  if v_rule not in ('keep', 'margin') then raise exception 'rule_invalid'; end if;
  if v_rule = 'margin' then
    perform require_permission(v_actor, v_business, array['prices.change']);
  end if;
  select * into v_job from setup_job where id = (p->>'job_id')::uuid and business_id = v_business for update;
  if not found then raise exception 'job_not_found'; end if;
  if v_job.status not in ('analysed', 'done') then raise exception 'job_not_open: %', v_job.status; end if;
  if v_job.update_applied_at is not null then raise exception 'update_already_applied'; end if;
  if jsonb_typeof(v_changes) <> 'array' or jsonb_array_length(v_changes) = 0 then raise exception 'nothing_to_update'; end if;
  v_count := jsonb_array_length(v_changes);
  if v_count > 10000 then raise exception 'too_many_rows'; end if;
  if exists (
    select 1 from jsonb_array_elements(v_changes) x
     where nullif(x->>'new_cost', '') is null or (x->>'new_cost')::numeric < 0 or (x->>'new_cost')::numeric > 1000000000
  ) then raise exception 'rows_invalid'; end if;
  if (select count(distinct x->>'item_id') from jsonb_array_elements(v_changes) x) <> v_count then
    raise exception 'rows_invalid';
  end if;

  perform pg_advisory_xact_lock(hashtext('bulk_setup:' || v_business::text));
  v_left := units_left(v_business, 'bulk_setup');
  if v_left < v_count and not v_partial then raise exception 'no_capacity: % %', v_count, v_left; end if;

  for v_x in select value from jsonb_array_elements(v_changes) loop
    select * into v_item from catalogue_item
     where id = (v_x->>'item_id')::uuid and business_id = v_business and active
       for update;
    if not found then raise exception 'item_not_found'; end if;
    v_new := round((v_x->>'new_cost')::numeric, 4);
    v_old := coalesce(v_item.supplier_cost, v_item.average_cost);
    -- Already at this cost (changed since the review): nothing to do, no charge.
    if v_old is not null and abs(v_old - v_new) < 0.005 then
      v_unchanged := v_unchanged + 1;
      continue;
    end if;
    v_price := v_item.base_price;
    if v_rule = 'margin' and v_item.base_price is not null and v_old is not null and v_old > 0 then
      v_price := ceil(round(v_item.base_price * v_new / v_old, 4) * 10) / 10;
      if v_price <= 0 then v_price := v_item.base_price; end if;
    end if;
    v_n := v_n + 1;

    insert into supplier_change (business_id, job_id, item_id, line, old_cost, new_cost, old_price, new_price, rule, status)
    values (v_business, v_job.id, v_item.id, nullif(v_x->>'line', '')::int, v_old, v_new, v_item.base_price,
            case when v_price is distinct from v_item.base_price then v_price end, v_rule, 'by_hand')
    returning id into v_change;

    if v_applied < v_left then
      v_used := use_pack_unit(jsonb_build_object('business_id', v_business, 'capability', 'bulk_setup',
                                                 'entity_type', 'supplier_change', 'entity_id', v_change));
    else
      v_used := jsonb_build_object('used', false);
    end if;
    if coalesce((v_used->>'used')::boolean, false) then
      update supplier_change set status = 'applied' where id = v_change;
      update catalogue_item
         set supplier_cost = v_new, supplier_cost_at = now(),
             average_cost = coalesce(average_cost, v_new),
             base_price = v_price, updated_at = now()
       where id = v_item.id;
      if v_price is distinct from v_item.base_price then
        insert into price_version (item_id, price, effective_from, created_by) values (v_item.id, v_price, now(), v_actor);
        v_prices := v_prices + 1;
      end if;
      v_applied := v_applied + 1;
    else
      v_by_hand := v_by_hand + 1;
    end if;
  end loop;

  v_report := jsonb_build_object('applied', v_applied, 'by_hand', v_by_hand, 'unchanged_since', v_unchanged,
                                 'prices_changed', v_prices, 'rule', v_rule,
                                 'new', coalesce(p->'summary'->'new', '0'::jsonb),
                                 'unchanged', coalesce(p->'summary'->'unchanged', '0'::jsonb),
                                 'conflicts', coalesce(p->'summary'->'conflicts', '[]'::jsonb));
  update setup_job
     set update_applied_at = now(), update_applied_by = v_actor, update_report = v_report, updated_at = now()
   where id = v_job.id;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'setup_job.supplier_update', 'setup_job', v_job.id,
          jsonb_build_object('reference', v_job.reference, 'applied', v_applied, 'by_hand', v_by_hand,
                             'prices_changed', v_prices, 'rule', v_rule));
  return v_report;
end;
$fn$;

revoke all on function apply_supplier_update(jsonb) from public, anon, authenticated;
grant execute on function apply_supplier_update(jsonb) to service_role;
