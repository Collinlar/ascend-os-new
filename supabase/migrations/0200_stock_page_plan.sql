-- ---------------------------------------------------------------------------
-- 0200  stock_page planned fresh on every call
--
-- Live on 10 Dec 2026, against a throwaway shop with 5,000 products at three
-- places, stock_page answered in about 450 ms, except that one call in four
-- ran into the 8 second statement timeout with exactly the same input. A
-- PL/pgSQL function keeps its query plans per connection; after five calls
-- Postgres may switch to one generic plan made without knowing the business,
-- the places or the search, and for this query that plan is very slow. The
-- Inventory page then said "We could not load your stock just now."
--
-- Two changes, same answers:
--   * plan_cache_mode = force_custom_plan on the function, so every call is
--     planned for its own business, places and search (a few milliseconds of
--     planning against seconds of a bad plan);
--   * product rows are built from per_place alone, without joining the
--     products back in a second time, which is the join the generic plan
--     got wrong.
--
-- Same input, same output, same grants as 0199.
-- ---------------------------------------------------------------------------

create or replace function stock_page(p jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public
set plan_cache_mode = force_custom_plan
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
    select it.id as item_id, it.name, it.category, it.sku, it.barcode, it.track_stock, it.low_stock_threshold, it.stock_enforcement,
      pl.id as location_id, pl.ord,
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
  -- One row a product, straight from per_place: no second pass over items.
  lines as (
    select pp.item_id as id, pp.name, pp.category, pp.sku, pp.barcode, pp.track_stock as tracked,
      pp.low_stock_threshold as low_at, pp.stock_enforcement as rule,
      sum(pp.on_hand) as on_hand, sum(pp.held) as held, sum(pp.available) as available,
      max(pp.last_at) as last_at,
      coalesce(bool_or(pp.low_at is not null and pp.available > 0 and pp.available <= pp.low_at), false) as low_somewhere,
      bool_or(pp.on_hand < 0) as below_somewhere,
      bool_or(pp.available <= 0) as out_at_one,
      jsonb_agg(jsonb_build_object(
        'location_id', pp.location_id, 'on_hand', pp.on_hand, 'held', pp.held,
        'available', pp.available, 'low_at', pp.low_at
      ) order by pp.ord) as at
    from per_place pp
    group by pp.item_id, pp.name, pp.category, pp.sku, pp.barcode, pp.track_stock, pp.low_stock_threshold, pp.stock_enforcement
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
