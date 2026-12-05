-- ---------------------------------------------------------------------------
-- 0162  Free import from a spreadsheet, checked first (round 6, S4)
--
-- Setup and Migration PRD v2.0, sections 7 and 10; SET-21, SET-22, SET-23,
-- SET-24, SET-25, SET-27. A business brings its products in from a CSV
-- (Excel and Google Sheets both save as CSV). The app reads the file and
-- checks it before anything is saved: new, already in your catalogue (by
-- SKU or barcode, or the same name, never merged), and problems. Missing
-- stock or prices are shown as missing, never as zero. The owner saves the
-- checked file; a changed file needs a new check (its hash differs).
--
-- 1. catalogue_import: one saved file per business per hash (saving the
--    same file twice returns the first save, so a replay creates nothing).
-- 2. catalogue_item.import_id: where an item came from.
-- 3. import_catalogue: creates the new products (never a Shop listing:
--    what shows in the Shop stays a choice), and their opening stock at one
--    place through record_stock_movement (0070), as merchant-declared
--    opening balances. Rows that became duplicates since the check are
--    skipped, not merged. Needs catalogue.manage, and inventory.manage when
--    any row carries stock.
-- 4. undo_catalogue_import: until any imported product has been sold
--    (a till sale, a shop order, or a commerce line), the import can be
--    undone: its stock is counted back to zero with a stated reason (the
--    stock history is append-only), and its products are switched off with
--    their barcodes freed, so a corrected file can come in again.
--    After a sale, history is never removed; the owner corrects products
--    one by one instead.
--
-- Free, and it uses no Smart Setup units.
-- Reads: catalogue_item (0002, 0119, 0131), location (0001),
-- record_stock_movement (0070), sale_line, shop_order_line (0003),
-- transaction_line (0082), require_permission (0081), audit_log (0001).
-- ---------------------------------------------------------------------------

create table if not exists catalogue_import (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  reference text not null unique,
  file_name text,
  file_hash text not null,
  location_id uuid references location(id),
  rows_in_file int not null default 0,
  created_count int not null default 0,
  skipped_count int not null default 0,
  stock_count int not null default 0,
  status text not null default 'saved',
  created_by uuid references business_membership(id),
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  undone_by uuid references business_membership(id),
  constraint catalogue_import_status_check check (status in ('saved', 'undone')),
  constraint catalogue_import_hash_check check (file_hash ~ '^[0-9a-f]{64}$'),
  constraint catalogue_import_name_check check (file_name is null or char_length(file_name) <= 120)
);
create index if not exists catalogue_import_business on catalogue_import (business_id, created_at desc);
create unique index if not exists catalogue_import_once
  on catalogue_import (business_id, file_hash) where status = 'saved';
alter table catalogue_import enable row level security;

alter table catalogue_item add column if not exists import_id uuid references catalogue_import(id);
create index if not exists catalogue_item_import on catalogue_item (import_id) where import_id is not null;

create or replace function catalogue_import_reference()
returns text
language sql volatile
as $$
  select 'IM-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
$$;

-- 3. Save the checked rows.
create or replace function import_catalogue(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_hash text := lower(coalesce(p->>'file_hash', ''));
  v_location uuid := nullif(p->>'location_id', '')::uuid;
  v_rows jsonb := coalesce(p->'rows', '[]'::jsonb);
  v_import catalogue_import%rowtype;
  v_row jsonb;
  v_n int := 0;
  v_name text;
  v_sku text;
  v_barcode text;
  v_price numeric;
  v_cost numeric;
  v_stock numeric;
  v_item uuid;
  v_created int := 0;
  v_skipped int := 0;
  v_stocked int := 0;
  v_any_stock boolean;
begin
  perform require_permission(v_actor, v_business, array['catalogue.manage']);
  if jsonb_typeof(v_rows) <> 'array' or jsonb_array_length(v_rows) = 0 then
    raise exception 'nothing_to_import';
  end if;
  if jsonb_array_length(v_rows) > 2000 then
    raise exception 'too_many_rows';
  end if;
  select exists (select 1 from jsonb_array_elements(v_rows) x where nullif(x->>'stock', '') is not null) into v_any_stock;
  if v_any_stock then
    perform require_permission(v_actor, v_business, array['inventory.manage']);
    if v_location is null or not exists (select 1 from location where id = v_location and business_id = v_business and active) then
      raise exception 'choose_a_place_for_stock';
    end if;
  end if;

  -- The same file saved again returns the first save.
  select * into v_import from catalogue_import where business_id = v_business and file_hash = v_hash and status = 'saved';
  if found then
    return to_jsonb(v_import) || jsonb_build_object('existing', true);
  end if;

  insert into catalogue_import (business_id, reference, file_name, file_hash, location_id, rows_in_file, created_by)
  values (v_business, catalogue_import_reference(), nullif(left(btrim(coalesce(p->>'file_name', '')), 120), ''), v_hash,
          case when v_any_stock then v_location end,
          coalesce(nullif(p->>'rows_in_file', '')::int, jsonb_array_length(v_rows)), v_actor)
  returning * into v_import;

  for v_row in select * from jsonb_array_elements(v_rows) loop
    v_n := v_n + 1;
    v_name := btrim(coalesce(v_row->>'name', ''));
    v_sku := nullif(btrim(coalesce(v_row->>'sku', '')), '');
    v_barcode := nullif(btrim(coalesce(v_row->>'barcode', '')), '');
    v_price := nullif(v_row->>'price', '')::numeric;
    v_cost := nullif(v_row->>'cost', '')::numeric;
    v_stock := nullif(v_row->>'stock', '')::numeric;
    if char_length(v_name) not between 2 and 120 or (v_price is not null and v_price <= 0)
       or (v_cost is not null and v_cost < 0) or (v_stock is not null and v_stock < 0)
       or char_length(coalesce(v_sku, '')) > 60 or char_length(coalesce(v_barcode, '')) > 60 then
      raise exception 'row_invalid: %', v_n;
    end if;
    -- Already here since the check: skipped, never merged.
    -- A barcode is unique in the business even on a switched-off product
    -- (0035), so any product holding it counts.
    if exists (select 1 from catalogue_item ci
                where ci.business_id = v_business
                  and ((ci.active and ((v_sku is not null and ci.sku = v_sku) or lower(ci.name) = lower(v_name)))
                       or (v_barcode is not null and ci.barcode = v_barcode))) then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    insert into catalogue_item (business_id, kind, name, description, category, sku, barcode, base_price, currency_code,
                                average_cost, import_id)
    values (v_business, 'product', v_name,
            nullif(left(btrim(coalesce(v_row->>'description', '')), 500), ''),
            nullif(left(btrim(coalesce(v_row->>'category', '')), 60), ''),
            v_sku, v_barcode, v_price, 'GHS', v_cost, v_import.id)
    returning id into v_item;
    v_created := v_created + 1;

    if v_stock is not null and v_stock > 0 then
      perform record_stock_movement(jsonb_build_object(
        'business_id', v_business, 'location_id', v_location, 'item_id', v_item,
        'kind', 'opening_balance', 'quantity', v_stock::text,
        'unit_cost', coalesce(v_cost::text, ''),
        'reason', 'Opening stock from ' || v_import.reference,
        'actor_membership_id', v_actor,
        'client_ref', 'import:' || v_import.id || ':' || v_n));
      v_stocked := v_stocked + 1;
    end if;
  end loop;

  update catalogue_import
     set created_count = v_created, skipped_count = v_skipped, stock_count = v_stocked
   where id = v_import.id
  returning * into v_import;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'catalogue.imported', 'catalogue_import', v_import.id,
          jsonb_build_object('reference', v_import.reference, 'created', v_created, 'skipped', v_skipped,
                             'stock', v_stocked, 'file', v_import.file_name, 'hash', v_hash));

  return to_jsonb(v_import) || jsonb_build_object('existing', false);
end;
$fn$;

-- 4. Undo, until anything from it has been sold.
create or replace function undo_catalogue_import(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_import catalogue_import%rowtype;
  v_sold int;
  r record;
begin
  perform require_permission(v_actor, v_business, array['catalogue.manage']);
  select * into v_import from catalogue_import where id = (p->>'import_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'import_not_found';
  end if;
  if v_import.status <> 'saved' then
    raise exception 'import_not_saved: %', v_import.status;
  end if;

  select count(distinct ci.id) into v_sold
    from catalogue_item ci
   where ci.import_id = v_import.id
     and (exists (select 1 from sale_line sl where sl.item_id = ci.id)
          or exists (select 1 from shop_order_line ol where ol.item_id = ci.id)
          or exists (select 1 from transaction_line tl where tl.item_id = ci.id));
  if v_sold > 0 then
    raise exception 'already_sold: %', v_sold;
  end if;

  if v_import.stock_count > 0 then
    perform require_permission(v_actor, v_business, array['inventory.manage']);
    -- Count each place's stock back to zero, with the reason on record.
    for r in select distinct sm.item_id, sm.location_id
               from stock_movement sm join catalogue_item ci on ci.id = sm.item_id
              where ci.import_id = v_import.id loop
      perform record_stock_movement(jsonb_build_object(
        'business_id', v_business, 'location_id', r.location_id, 'item_id', r.item_id,
        'kind', 'count_correction', 'counted_quantity', '0',
        'reason', 'Import ' || v_import.reference || ' undone',
        'actor_membership_id', v_actor,
        'client_ref', 'import-undo:' || v_import.id || ':' || r.item_id || ':' || r.location_id));
    end loop;
  end if;

  -- Switched off, and their barcodes freed (barcodes are unique even on a
  -- switched-off product), so the corrected file can be imported again.
  update catalogue_item set active = false, barcode = null, updated_at = now() where import_id = v_import.id;
  update catalogue_import set status = 'undone', undone_at = now(), undone_by = v_actor where id = v_import.id;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'catalogue.import_undone', 'catalogue_import', v_import.id,
          jsonb_build_object('reference', v_import.reference, 'products', v_import.created_count));
  return jsonb_build_object('import_id', v_import.id, 'status', 'undone');
end;
$fn$;

revoke all on function catalogue_import_reference() from public, anon, authenticated;
revoke all on function import_catalogue(jsonb) from public, anon, authenticated;
revoke all on function undo_catalogue_import(jsonb) from public, anon, authenticated;
grant execute on function import_catalogue(jsonb) to service_role;
grant execute on function undo_catalogue_import(jsonb) to service_role;
