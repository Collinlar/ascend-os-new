-- ---------------------------------------------------------------------------
-- 0199  Stock, one page at a time
--
-- Inventory read every product, every balance and every hold of a business
-- and filtered, sorted and counted them in the app. Two things break that
-- for a supermarket with 5,000 products at three places:
--   * the API returns at most 1,000 rows a request, so products past the
--     first 1,000 (and balances past the first 1,000) silently went missing;
--   * every visit moved the whole catalogue to the server to show 50 rows.
--
-- stock_page(p) does the work where the data is. For one business and the
-- places the page is looking at it returns:
--   counts      products counted, low, out, held for Shop orders, not
--               counted, below zero and out at one place only, the units
--               held, and one product name for each (for "Rice is out")
--   categories  the categories in use, for the filter
--   total       how many products match the search, category and status
--   rows        one page of them, each with its quantities per place
--
-- The figures follow the Inventory display contract (Inventory Experience
-- spec 6.2) exactly as the page worked them out before:
--   on hand    sum of movements other than holds, per place
--   held       the open Shop hold: minus the sum of holds and releases,
--              never below zero, per place
--   available  on hand less held, so a hold is taken off once
--   low        counted, something to sell in all, and at one place at or
--              under that place's own mark (0135) or else the product's
--   out        counted and nothing to sell in all
--   below zero counted and on hand under zero at one place
-- Low and out never overlap. A service that is not counted is not stock and
-- is left out; nothing else changes.
--
-- p: business_id, location_ids (the places in view; others and inactive
-- ones are ignored), q (name, SKU or barcode), category, show (all, low,
-- out, held, untracked), sort (name, available, recent, urgency), limit
-- (1 to 200, default 50), offset, place_marks (false when the business has
-- no per-place marks to apply), item_id (one product).
--
-- Read only, service role only: the page decides who may see which places
-- before it asks.
--
-- Checked against 0002 (catalogue_item, stock_movement, location; holds are
-- the reservation and reservation_release kinds), 0135 (place_low_mark).
-- ---------------------------------------------------------------------------

create or replace function stock_page(p jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_business uuid := nullif(p->>'business_id', '')::uuid;
  v_asked uuid[] := coalesce(array(select jsonb_array_elements_text(coalesce(p->'location_ids', '[]'::jsonb))::uuid), '{}');
  v_places uuid[];
  v_q text := nullif(btrim(coalesce(p->>'q', '')), '');
  v_like text;
  v_cat text := nullif(btrim(coalesce(p->>'category', '')), '');
  v_show text := coalesce(nullif(p->>'show', ''), 'all');
  v_sort text := coalesce(nullif(p->>'sort', ''), 'name');
  v_limit int := least(greatest(coalesce(nullif(p->>'limit', '')::int, 50), 1), 200);
  v_offset int := greatest(coalesce(nullif(p->>'offset', '')::int, 0), 0);
  v_marks boolean := coalesce(nullif(p->>'place_marks', '')::boolean, true);
  v_item uuid := nullif(p->>'item_id', '')::uuid;
  v_result jsonb;
begin
  if v_business is null then
    raise exception 'stock_page_needs_business';
  end if;
  if v_show not in ('all', 'low', 'out', 'held', 'untracked') then v_show := 'all'; end if;
  if v_sort not in ('name', 'available', 'recent', 'urgency') then v_sort := 'name'; end if;

  -- Only open places of this business, oldest first, as the page lists them.
  v_places := array(
    select l.id from location l
    where l.business_id = v_business and l.active and l.id = any(v_asked)
    order by l.created_at, l.id
  );
  if coalesce(array_length(v_places, 1), 0) = 0 then
    return jsonb_build_object('places', '[]'::jsonb, 'counts', null, 'categories', '[]'::jsonb, 'total', 0, 'rows', '[]'::jsonb);
  end if;

  if v_q is not null then
    v_like := '%' || replace(replace(replace(left(v_q, 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with items as (
    select i.id, i.name, i.category, i.sku, i.barcode, i.track_stock, i.low_stock_threshold, i.stock_enforcement
    from catalogue_item i
    where i.business_id = v_business
      and i.active
      and (i.track_stock or i.kind is distinct from 'service')
      and (v_item is null or i.id = v_item)
  ),
  places as (
    select u.id, u.ord from unnest(v_places) with ordinality as u(id, ord)
  ),
  bal as (
    select m.location_id, m.item_id,
      coalesce(sum(m.quantity) filter (where m.kind not in ('reservation', 'reservation_release')), 0) as on_hand,
      greatest(0, -coalesce(sum(m.quantity) filter (where m.kind in ('reservation', 'reservation_release')), 0)) as held,
      max(m.occurred_at) filter (where m.kind not in ('reservation', 'reservation_release')) as last_at
    from stock_movement m
    where m.business_id = v_business
      and m.variant_id is null
      and m.location_id = any(v_places)
      and (v_item is null or m.item_id = v_item)
    group by m.location_id, m.item_id
  ),
  per_place as (
    select it.id as item_id, pl.id as location_id, pl.ord,
      coalesce(b.on_hand, 0) as on_hand,
      coalesce(b.held, 0) as held,
      coalesce(b.on_hand, 0) - coalesce(b.held, 0) as available,
      coalesce(case when v_marks then plm.low_at end, it.low_stock_threshold) as low_at,
      b.last_at
    from items it
    cross join places pl
    left join bal b on b.item_id = it.id and b.location_id = pl.id
    left join place_low_mark plm on v_marks and plm.location_id = pl.id and plm.item_id = it.id
  ),
  lines as (
    select it.id, it.name, it.category, it.sku, it.barcode, it.track_stock as tracked,
      it.low_stock_threshold as low_at, it.stock_enforcement as rule,
      sum(pp.on_hand) as on_hand, sum(pp.held) as held, sum(pp.available) as available,
      max(pp.last_at) as last_at,
      coalesce(bool_or(pp.low_at is not null and pp.available > 0 and pp.available <= pp.low_at), false) as low_somewhere,
      bool_or(pp.on_hand < 0) as below_somewhere,
      bool_or(pp.available <= 0) as out_at_one,
      jsonb_agg(jsonb_build_object(
        'location_id', pp.location_id, 'on_hand', pp.on_hand, 'held', pp.held,
        'available', pp.available, 'low_at', pp.low_at
      ) order by pp.ord) as at
    from items it
    join per_place pp on pp.item_id = it.id
    group by it.id, it.name, it.category, it.sku, it.barcode, it.track_stock, it.low_stock_threshold, it.stock_enforcement
  ),
  classed as (
    select l.*,
      (l.tracked and l.available <= 0) as is_out,
      (l.tracked and l.available > 0 and l.low_somewhere) as is_low,
      (l.tracked and l.held > 0) as is_held,
      (l.tracked and l.below_somewhere) as is_below
    from lines l
  ),
  matched as (
    select c.* from classed c
    where (v_like is null or c.name ilike v_like or c.sku ilike v_like or c.barcode ilike v_like)
      and (v_cat is null or c.category = v_cat)
      and case v_show
            when 'low' then c.is_low
            when 'out' then c.is_out
            when 'held' then c.is_held
            when 'untracked' then not c.tracked
            else c.tracked or v_item is not null
          end
  ),
  ranked as (
    select m.*, row_number() over (
      order by
        case when v_sort = 'urgency' then case when m.is_below then 0 when m.is_out then 1 when m.is_low then 2 else 3 end end,
        case when v_sort = 'urgency' then m.last_at end desc nulls last,
        case when v_sort = 'available' then m.available end,
        case when v_sort = 'recent' then m.last_at end desc nulls last,
        lower(m.name), m.id
    ) as rn
    from matched m
  )
  select jsonb_build_object(
    'places', to_jsonb(v_places),
    'counts', (
      select jsonb_build_object(
        'counted', count(*) filter (where c.tracked),
        'low', count(*) filter (where c.is_low),
        'out', count(*) filter (where c.is_out),
        'held', count(*) filter (where c.is_held),
        'held_units', coalesce(sum(c.held) filter (where c.tracked), 0),
        'untracked', count(*) filter (where not c.tracked),
        'below_zero', count(*) filter (where c.is_below),
        'out_somewhere', case when array_length(v_places, 1) > 1
                           then count(*) filter (where c.tracked and not c.is_out and c.out_at_one) else 0 end,
        'first_low', min(c.name) filter (where c.is_low),
        'first_out', min(c.name) filter (where c.is_out),
        'first_below', min(c.name) filter (where c.is_below)
      ) from classed c
    ),
    'categories', (
      select coalesce(jsonb_agg(distinct c.category order by c.category), '[]'::jsonb)
      from classed c where c.category is not null and c.category <> ''
    ),
    'total', (select count(*) from matched),
    'rows', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'item_id', r.id, 'name', r.name, 'category', r.category, 'sku', r.sku, 'barcode', r.barcode,
        'tracked', r.tracked, 'low_at', r.low_at, 'rule', r.rule, 'last_moved_at', r.last_at,
        'on_hand', r.on_hand, 'held', r.held, 'available', r.available,
        'is_low', r.is_low, 'at', r.at
      ) order by r.rn), '[]'::jsonb)
      from ranked r where r.rn > v_offset and r.rn <= v_offset + v_limit
    )
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function stock_page(jsonb) from public, anon, authenticated;
grant execute on function stock_page(jsonb) to service_role;
