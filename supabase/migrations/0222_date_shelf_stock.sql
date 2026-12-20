-- ---------------------------------------------------------------------------
-- 0222  Expiry dates for stock already on the shelf (20 December 2026)
--
-- Found testing expiry (0137) on a live business: switching a product on
-- puts what is on the shelf in the "date not known" pool, and the only way
-- a date ever arrived was a new delivery through Receive stock. Stock that
-- was already there stayed undated for good, so nothing on the shelf could
-- ever show as expiring, and the feature looked broken.
--
-- date_shelf_stock(p) moves a quantity out of the unknown-date pool at one
-- place into a dated batch (with a batch number if the box has one). The
-- shelf does not change: no stock_movement is written, only batch
-- movements, and both sides of each move are written together, so the
-- batches still add up to the shelf. At most what the pool holds can be
-- dated.
--
--   p: business_id, actor_membership_id, item_id, location_id,
--      lines: [{quantity, expires_on (YYYY-MM-DD), batch_code}]  1 to 20
--
-- Owners and managers (inventory.manage), with inventory.expiry. One audit
-- row, inventory.expiry.dated.
--
-- Tables and functions read: stock_batch, stock_batch_movement,
-- stock_batch_for, stock_batch_left (0137), catalogue_item.tracks_expiry
-- (0137), location, require_permission (0081), business_capabilities
-- (0044), audit_log. Additive: no table changes. Safe to run twice.
-- ---------------------------------------------------------------------------

create or replace function date_shelf_stock(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_item catalogue_item%rowtype;
  v_location uuid := nullif(p->>'location_id', '')::uuid;
  v_pool uuid;
  v_pool_left numeric;
  v_line jsonb;
  v_qty numeric;
  v_date date;
  v_code text;
  v_total numeric := 0;
  v_batch uuid;
  v_moved int := 0;
begin
  perform require_permission(v_actor, v_business, array['inventory.manage']);
  perform 1 from business_capabilities(v_business) where capability_key = 'inventory.expiry';
  if not found then raise exception 'not_entitled'; end if;

  select * into v_item from catalogue_item where id = nullif(p->>'item_id', '')::uuid and business_id = v_business;
  if not found then raise exception 'item_not_found'; end if;
  if not v_item.tracks_expiry then raise exception 'not_tracking_expiry'; end if;
  perform 1 from location where id = v_location and business_id = v_business;
  if not found then raise exception 'place_not_found'; end if;

  if jsonb_typeof(p->'lines') is distinct from 'array'
     or jsonb_array_length(p->'lines') not between 1 and 20 then
    raise exception 'bad_request';
  end if;

  -- Every line is checked before anything is written.
  for v_line in select * from jsonb_array_elements(p->'lines') loop
    begin
      v_qty := (v_line->>'quantity')::numeric;
      v_date := (v_line->>'expires_on')::date;
    exception when others then
      raise exception 'bad_request';
    end;
    if v_qty is null or v_qty <= 0 or v_date is null
       or char_length(coalesce(v_line->>'batch_code', '')) > 60
       or v_date < date '2000-01-01' or v_date > current_date + interval '30 years' then
      raise exception 'bad_request';
    end if;
    v_total := v_total + v_qty;
  end loop;

  select id into v_pool from stock_batch
   where location_id = v_location and item_id = v_item.id and batch_code is null and expires_on is null
   order by created_at limit 1;
  if v_pool is null then raise exception 'nothing_undated'; end if;
  perform 1 from stock_batch where id = v_pool for update;
  v_pool_left := stock_batch_left(v_pool);
  if v_total > v_pool_left then
    raise exception 'more_than_undated: %', greatest(v_pool_left, 0);
  end if;

  for v_line in select * from jsonb_array_elements(p->'lines') loop
    v_qty := (v_line->>'quantity')::numeric;
    v_date := (v_line->>'expires_on')::date;
    v_code := nullif(btrim(coalesce(v_line->>'batch_code', '')), '');
    v_batch := stock_batch_for(v_business, v_location, v_item.id, v_code, v_date, v_item.average_cost);
    insert into stock_batch_movement (batch_id, quantity, note) values
      (v_pool, -v_qty, 'Dated: on the shelf, expires ' || to_char(v_date, 'DD Mon YYYY')),
      (v_batch, v_qty, 'Dated: was on the shelf with no date');
    v_moved := v_moved + 1;
  end loop;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'inventory.expiry.dated', 'catalogue_item', v_item.id,
          jsonb_build_object('location_id', v_location, 'quantity', v_total, 'lines', p->'lines'));

  return jsonb_build_object('item_id', v_item.id, 'dated', v_total, 'lines', v_moved,
                            'undated_left', v_pool_left - v_total);
end
$fn$;

revoke all on function date_shelf_stock(jsonb) from public, anon, authenticated;
grant execute on function date_shelf_stock(jsonb) to service_role;
