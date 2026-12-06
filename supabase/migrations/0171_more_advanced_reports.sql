-- ---------------------------------------------------------------------------
-- 0171  The rest of the first advanced reports (round 8, R3)
--
-- The Advanced Reporting addendum, section 3: R-I03, R-I02, R-S01, R-S02,
-- R-F02 and R-B01, worked out by rules from the business's own records.
-- No AI and no forecasting (forecasts launch only after separate validation).
-- Every figure says what it covers; unknown is never shown as zero.
--
-- 1. The passes go on sale: all five Sales & Stock reports now exist.
--    Business Decision Review is sold alone at GHS 30, as drawn (a Ghana
--    price test, not an approved price), and is in Complete Business
--    Intelligence. A one-report unit (GHS 10) makes any other released report.
-- 2. usage_pack takes review_run; settle_ascend_order (copied whole from
--    0170) creates it on payment.
-- 3. Figures, read only, for one place or every place, the 90 days to as_of:
--      restock_figures            Replenishment priorities (R-I03)
--      stock_efficiency_figures   Stock efficiency (R-I02)
--      sales_performance_figures  Sales performance (R-S01), against the 90 days before
--      product_performance_figures Product performance (R-S02), against the 90 days before
--      receivables_figures        Receivables analysis (R-F02), as of today
--      decision_review_figures    Business Decision Review (R-B01), from the above
-- 4. make_report_run (0170) learns the new reports, the passes that cover each,
--    and the unit each uses.
--
-- Sales are counted as Home and Basic reports count them (0169): earned and
-- not draft, cancelled or reversed; refunds, credits and returns come off on
-- their day; a reversal only when its sale was earned before that day.
--
-- Tables and functions read (checked against 0001 to 0170):
--   commercial_transaction (earned_at, status, total, channel, location_id,
--   customer_id), commerce_adjustment, transaction_line (item_id, quantity,
--   line_total), catalogue_item (category, average_cost, base_price,
--   reorder_quantity, low_stock_threshold, do_not_reorder, created_at, kind,
--   track_stock), stock_balance, stock_movement, place_low_mark,
--   stock_order (document_id, location_id, status), stock_order_line
--   (document_id, item_id, ordered, received) (0132), location,
--   receivables_aging(uuid) (0102), expiry_report(uuid, int) (0137),
--   slow_stock_figures, report_coverage, use_pack_unit, require_permission.
-- ---------------------------------------------------------------------------

-- 1. Prices ---------------------------------------------------------------------

update price_book_entry set offer_mode = 'buy'
 where country_code = 'GH' and sku in ('reports_sales_stock_30d', 'reports_all_30d');

insert into price_book_entry (country_code, sku, name, kind, amount, currency_code, duration_days, capacity,
                              section, blurb, offer_mode, product_set_key, sort, active,
                              terms, free_alternative, free_alternative_href, delivery)
values
  ('GH', 'review_single', 'Business Decision Review', 'capacity', 30, 'GHS', null, '{"review_run": 1}',
   null, 'Your three priorities, each with its evidence and one action', 'buy', null, 93, true,
   array['Reports you get stay readable after the pass ends.',
         'If a report fails or we got something wrong, it is fixed at no charge.',
         'Your records, basic reports and raw exports stay free.'],
   'Keep using basic reports', '/reports', 'switches_on')
on conflict (country_code, sku) do update
  set name = excluded.name, kind = excluded.kind, amount = excluded.amount, duration_days = excluded.duration_days,
      capacity = excluded.capacity, section = excluded.section, blurb = excluded.blurb,
      offer_mode = excluded.offer_mode, product_set_key = excluded.product_set_key, sort = excluded.sort,
      active = excluded.active, terms = excluded.terms, free_alternative = excluded.free_alternative,
      free_alternative_href = excluded.free_alternative_href, delivery = excluded.delivery;

-- 2. A review unit ------------------------------------------------------------------

alter table usage_pack drop constraint if exists usage_pack_capability_check;
alter table usage_pack add constraint usage_pack_capability_check
  check (capability in ('smart_setup', 'whatsapp_sends', 'sms_sends', 'report_run', 'review_run'));

-- 3a. Replenishment priorities --------------------------------------------------------
--
-- Pace is units sold in the last 30 days, per day. Listed when it is selling
-- and is out, has 14 days of stock or less at that pace, or is at or under its
-- low mark counting what is on order. What to do, first match wins:
--   out   out of stock now        now   7 days or less
--   week  8 to 14 days            low   at or under its low mark
-- Suggested: its reorder quantity if set, else enough for 30 days at the pace,
-- less what is on hand and on order; none when what is coming covers 30 days.
-- Products marked do not reorder are counted apart and never suggested.

create or replace function restock_figures(p jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_place uuid := nullif(p->>'location_id', '')::uuid;
  v_to date := coalesce(nullif(p->>'as_of', '')::date, current_date);
  v_end timestamptz;
  v_out jsonb;
begin
  if v_business is null then raise exception 'business_id is needed'; end if;
  if v_place is not null and not exists (select 1 from location where id = v_place and business_id = v_business) then
    raise exception 'that place is not part of this business';
  end if;
  v_end := (v_to + 1)::timestamptz;

  with
  places as (select l.id from location l where l.business_id = v_business and l.active and (v_place is null or l.id = v_place)),
  items as (
    select ci.id, ci.name, ci.average_cost, ci.base_price, ci.reorder_quantity, ci.low_stock_threshold, ci.do_not_reorder
      from catalogue_item ci
     where ci.business_id = v_business and ci.active and ci.track_stock and ci.kind = 'product'
  ),
  on_hand as (
    select b.item_id, sum(b.quantity_on_hand) as qty from stock_balance b
     where b.business_id = v_business and b.location_id in (select id from places) group by b.item_id
  ),
  marks as (
    select i.id as item_id,
           case when v_place is null then i.low_stock_threshold
                else coalesce((select pm.low_at from place_low_mark pm where pm.location_id = v_place and pm.item_id = i.id), i.low_stock_threshold) end as low_at
      from items i
  ),
  sold as (
    select l.item_id,
           coalesce(sum(l.quantity) filter (where t.earned_at >= v_end - interval '30 days'), 0) as q30,
           coalesce(sum(l.quantity), 0) as q90
      from transaction_line l join commercial_transaction t on t.id = l.transaction_id
     where t.business_id = v_business and t.earned_at >= v_end - interval '90 days' and t.earned_at < v_end
       and t.status not in ('draft', 'cancelled', 'reversed')
       and (v_place is null or t.location_id = v_place) and l.item_id is not null
     group by l.item_id
  ),
  coming as (
    select sl.item_id, sum(greatest(sl.ordered - sl.received, 0)) as qty
      from stock_order so join stock_order_line sl on sl.document_id = so.document_id
     where so.business_id = v_business and so.status = 'open' and so.location_id in (select id from places)
     group by sl.item_id
  ),
  mv as (
    select m.id, m.item_id, m.occurred_at, m.quantity from stock_movement m
     where m.business_id = v_business and m.location_id in (select id from places)
       and m.occurred_at >= v_end - interval '90 days' and m.occurred_at < v_end
  ),
  bal as (
    select mv.item_id, mv.quantity,
           coalesce(h.qty, 0) - coalesce(sum(mv.quantity) over (partition by mv.item_id order by mv.occurred_at desc, mv.id desc
                                                               rows between unbounded preceding and 1 preceding), 0) as after
      from mv left join on_hand h on h.item_id = mv.item_id
  ),
  outs as (
    select item_id, count(*) filter (where after <= 0 and after - quantity > 0)::int as times_out from bal group by item_id
  ),
  judged as (
    select i.id, i.name, i.do_not_reorder, i.reorder_quantity,
           coalesce(h.qty, 0) as on_hand, coalesce(c.qty, 0) as on_order,
           coalesce(s.q30, 0) as q30, coalesce(s.q90, 0) as q90,
           coalesce(s.q30, 0) / 30.0 as pace,
           mk.low_at,
           case when i.average_cost > 0 then round(i.average_cost, 2) end as cost,
           i.base_price as price,
           coalesce(o.times_out, 0) as times_out
      from items i
      left join on_hand h on h.item_id = i.id
      left join coming c on c.item_id = i.id
      left join sold s on s.item_id = i.id
      left join marks mk on mk.item_id = i.id
      left join outs o on o.item_id = i.id
  ),
  listed as (
    select j.*,
           case when j.pace > 0 then round(greatest(j.on_hand, 0) / j.pace, 1) end as cover,
           case when j.on_hand <= 0 then 'out'
                when j.on_hand / j.pace <= 7 then 'now'
                when j.on_hand / j.pace <= 14 then 'week'
                else 'low' end as action,
           case when j.on_hand + j.on_order >= j.pace * 30 then 0
                else coalesce(j.reorder_quantity, ceil(j.pace * 30 - greatest(j.on_hand, 0) - j.on_order)) end as suggest
      from judged j
     where j.pace > 0
       and (j.on_hand <= 0 or j.on_hand / j.pace <= 14 or (j.low_at is not null and j.on_hand + j.on_order <= j.low_at))
  ),
  usable as (select * from listed where not do_not_reorder)
  select jsonb_build_object(
    'as_of', v_to, 'from', v_to - 89, 'to', v_to, 'location_id', v_place,
    'out_now', (select count(*) from usable where action = 'out')::int,
    'within_7', (select count(*) from usable where action = 'now')::int,
    'within_14', (select count(*) from usable where action = 'week')::int,
    'below_mark', (select count(*) from usable where action = 'low')::int,
    'listed', (select count(*) from usable)::int,
    'held_back', (select count(*) from listed where do_not_reorder)::int,
    'repeat_out', (select count(*) from usable where times_out >= 2)::int,
    'restock_cost', coalesce((select round(sum(suggest * cost), 2) from usable where cost is not null), 0),
    'costed', (select count(*) from usable where cost is not null)::int,
    'selling', (select count(*) from judged where pace > 0)::int,
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
              'item_id', id, 'name', name, 'on_hand', on_hand, 'on_order', on_order, 'sold_30', q30, 'sold_90', q90,
              'pace', round(pace, 2), 'cover', cover, 'suggest', suggest, 'cost', cost, 'price', price,
              'restock_cost', case when cost is not null then round(suggest * cost, 2) end,
              'times_out', times_out, 'action', action, 'do_not_reorder', do_not_reorder)
            order by do_not_reorder, case action when 'out' then 0 when 'now' then 1 when 'week' then 2 else 3 end, cover nulls first, name)
            from (select * from listed order by do_not_reorder, case action when 'out' then 0 when 'now' then 1 when 'week' then 2 else 3 end, cover nulls first, name limit 200) x), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$fn$;

-- 3b. Stock efficiency -----------------------------------------------------------------
--
-- At cost, products with a cost only. Days of stock: on hand divided by the
-- 90-day pace. Sell-through: units sold over units sold plus units on hand.
-- Turns a year: cost of goods sold in 90 days, times 365/90, over stock at cost.
-- Bands: new (added in the last 60 days and not yet selling through, never
-- counted as heavy), not_moving (none sold), heavy (over 180 days), fast
-- (30 days or less), steady (between).

create or replace function stock_efficiency_figures(p jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_place uuid := nullif(p->>'location_id', '')::uuid;
  v_to date := coalesce(nullif(p->>'as_of', '')::date, current_date);
  v_end timestamptz;
  v_out jsonb;
begin
  if v_business is null then raise exception 'business_id is needed'; end if;
  if v_place is not null and not exists (select 1 from location where id = v_place and business_id = v_business) then
    raise exception 'that place is not part of this business';
  end if;
  v_end := (v_to + 1)::timestamptz;

  with
  places as (select l.id from location l where l.business_id = v_business and l.active and (v_place is null or l.id = v_place)),
  items as (
    select ci.id, ci.name, coalesce(nullif(btrim(ci.category), ''), 'No category') as category, ci.average_cost, ci.created_at
      from catalogue_item ci
     where ci.business_id = v_business and ci.active and ci.track_stock and ci.kind = 'product'
  ),
  on_hand as (
    select b.item_id, sum(b.quantity_on_hand) as qty from stock_balance b
     where b.business_id = v_business and b.location_id in (select id from places) group by b.item_id
  ),
  sold as (
    select l.item_id, coalesce(sum(l.quantity), 0) as q90, coalesce(sum(l.line_total), 0) as amount
      from transaction_line l join commercial_transaction t on t.id = l.transaction_id
     where t.business_id = v_business and t.earned_at >= v_end - interval '90 days' and t.earned_at < v_end
       and t.status not in ('draft', 'cancelled', 'reversed')
       and (v_place is null or t.location_id = v_place) and l.item_id is not null
     group by l.item_id
  ),
  judged as (
    select i.id, i.name, i.category, i.created_at >= v_end - interval '60 days' as is_new,
           greatest(coalesce(h.qty, 0), 0) as on_hand,
           coalesce(s.q90, 0) as q90, coalesce(s.amount, 0) as amount,
           i.average_cost > 0 as costed,
           case when i.average_cost > 0 then round(greatest(coalesce(h.qty, 0), 0) * i.average_cost, 2) end as value,
           case when i.average_cost > 0 then round(coalesce(s.q90, 0) * i.average_cost, 2) end as cogs
      from items i left join on_hand h on h.item_id = i.id left join sold s on s.item_id = i.id
     where coalesce(h.qty, 0) > 0 or coalesce(s.q90, 0) > 0
  ),
  banded as (
    select j.*,
           case when j.q90 > 0 then round(j.on_hand / (j.q90 / 90.0), 0) end as days,
           case when j.q90 + j.on_hand > 0 then round(j.q90 / (j.q90 + j.on_hand), 4) end as sell_through,
           case when j.is_new and (j.q90 <= 0 or j.on_hand / (j.q90 / 90.0) > 180) then 'new'
                when j.q90 <= 0 then 'not_moving'
                when j.on_hand / (j.q90 / 90.0) > 180 then 'heavy'
                when j.on_hand / (j.q90 / 90.0) <= 30 then 'fast'
                else 'steady' end as band
      from judged j
  ),
  c as (select * from banded where costed),
  totals as (
    select coalesce(sum(value), 0) as value, coalesce(sum(cogs), 0) as cogs,
           coalesce(sum(value) filter (where band in ('not_moving', 'heavy')), 0) as heavy_value
      from c
  ),
  cats as (
    select category, count(*)::int as products,
           coalesce(round(sum(value), 2), 0) as value, coalesce(round(sum(cogs), 2), 0) as cogs,
           round(sum(amount), 2) as sales
      from c group by category
  )
  select jsonb_build_object(
    'as_of', v_to, 'from', v_to - 89, 'to', v_to, 'location_id', v_place,
    'stock_value', (select round(value, 2) from totals),
    'cogs_90', (select round(cogs, 2) from totals),
    'days_of_stock', (select case when cogs > 0 then round(value / (cogs / 90.0), 0) end from totals),
    'turns_year', (select case when value > 0 then round(cogs * 365 / 90.0 / value, 1) end from totals),
    'sell_through', (select case when sum(q90 + on_hand) > 0 then round(sum(q90) / sum(q90 + on_hand), 4) end from banded),
    'heavy_value', (select round(heavy_value, 2) from totals),
    'heavy_share', (select case when value > 0 then round(heavy_value / value, 4) end from totals),
    'heavy_count', (select count(*) from c where band in ('not_moving', 'heavy'))::int,
    'costed', (select count(*) from c)::int,
    'uncosted', (select count(*) from banded where not costed)::int,
    'categories', coalesce((select jsonb_agg(jsonb_build_object(
        'category', category, 'products', products, 'value', value, 'cogs', cogs, 'sales', sales,
        'days', case when cogs > 0 then round(value / (cogs / 90.0), 0) end,
        'value_share', case when (select value from totals) > 0 then round(value / (select value from totals), 4) end,
        'sales_share', case when (select sum(sales) from cats) > 0 then round(sales / (select sum(sales) from cats), 4) end)
      order by value desc, category) from cats), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'item_id', id, 'name', name, 'category', category, 'on_hand', on_hand, 'value', value, 'sold_90', q90,
        'days', days, 'sell_through', sell_through, 'band', band)
      order by value desc, name) from (select * from c order by value desc, name limit 60) x), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$fn$;

-- 3c. Sales performance ------------------------------------------------------------------
--
-- The 90 days to as_of against the 90 days before. Net is sales less
-- take-backs, as Basic reports count it. Channels carry their own take-backs;
-- categories are line totals before refunds (a refund is not tied to a line).
-- Hours are Accra time.

create or replace function sales_performance_figures(p jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_place uuid := nullif(p->>'location_id', '')::uuid;
  v_to date := coalesce(nullif(p->>'as_of', '')::date, current_date);
  v_from date;
  v_pfrom date;
  v_out jsonb;
begin
  if v_business is null then raise exception 'business_id is needed'; end if;
  if v_place is not null and not exists (select 1 from location where id = v_place and business_id = v_business) then
    raise exception 'that place is not part of this business';
  end if;
  v_from := v_to - 89;
  v_pfrom := v_from - 90;

  with
  earned as (
    select t.id, t.earned_at, t.total, t.channel, (t.earned_at >= v_from::timestamptz) as cur
      from commercial_transaction t
     where t.business_id = v_business
       and t.earned_at >= v_pfrom::timestamptz and t.earned_at < (v_to + 1)::timestamptz
       and t.status not in ('draft', 'cancelled', 'reversed')
       and (v_place is null or t.location_id = v_place)
  ),
  takebacks as (
    select j.occurred_at, j.amount, t.channel, (j.occurred_at >= v_from::timestamptz) as cur
      from commerce_adjustment j join commercial_transaction t on t.id = j.transaction_id
     where j.business_id = v_business
       and j.occurred_at >= v_pfrom::timestamptz and j.occurred_at < (v_to + 1)::timestamptz
       and (v_place is null or t.location_id = v_place)
       and (j.kind in ('refund', 'credit', 'return')
            or (j.kind = 'reversal' and t.earned_at < date_trunc('day', j.occurred_at)))
  ),
  lines as (
    select e.cur, l.quantity, l.line_total, coalesce(nullif(btrim(ci.category), ''), case when l.item_id is null then 'Not linked to a product' else 'No category' end) as category
      from transaction_line l join earned e on e.id = l.transaction_id
      left join catalogue_item ci on ci.id = l.item_id
  ),
  per as (
    select k.cur,
           coalesce((select sum(total) from earned e where e.cur = k.cur), 0) as gross,
           coalesce((select sum(amount) from takebacks b where b.cur = k.cur), 0) as takeback,
           (select count(*) from earned e where e.cur = k.cur)::int as sales,
           coalesce((select sum(quantity) from lines l where l.cur = k.cur), 0) as units
      from (values (true), (false)) k(cur)
  ),
  chans as (
    select ch,
           coalesce((select sum(total) from earned e where e.cur and e.channel = ch), 0)
             - coalesce((select sum(amount) from takebacks b where b.cur and b.channel = ch), 0) as cur_net,
           coalesce((select sum(total) from earned e where not e.cur and e.channel = ch), 0)
             - coalesce((select sum(amount) from takebacks b where not b.cur and b.channel = ch), 0) as prev_net,
           (select count(*) from earned e where e.cur and e.channel = ch)::int as cur_sales
      from (select distinct channel as ch from earned) c
  ),
  days as (select (v_from + g)::date as d from generate_series(0, 89) g),
  per_day as (
    select d.d,
           coalesce((select sum(e.total) from earned e where e.earned_at >= d.d::timestamptz and e.earned_at < (d.d + 1)::timestamptz), 0)
         - coalesce((select sum(b.amount) from takebacks b where b.occurred_at >= d.d::timestamptz and b.occurred_at < (d.d + 1)::timestamptz), 0) as net
      from days d
  ),
  weeks as (
    select (v_from + w * 7)::date as start, least(v_from + w * 7 + 6, v_to)::date as finish from generate_series(0, 12) w
  ),
  hours as (
    select extract(hour from e.earned_at at time zone 'Africa/Accra')::int as h, count(*)::int as n, sum(e.total) as gross
      from earned e where e.cur group by 1
  ),
  cats as (
    select category,
           round(coalesce(sum(line_total) filter (where cur), 0), 2) as cur_amount,
           round(coalesce(sum(line_total) filter (where not cur), 0), 2) as prev_amount
      from lines group by category
  )
  select jsonb_build_object(
    'as_of', v_to, 'from', v_from, 'to', v_to, 'prev_from', v_pfrom, 'prev_to', v_from - 1, 'location_id', v_place,
    'cur', (select jsonb_build_object('gross', round(gross, 2), 'takeback', round(takeback, 2), 'net', round(gross - takeback, 2),
                                      'sales', sales, 'units', round(units, 3),
                                      'average', case when sales > 0 then round((gross - takeback) / sales, 2) end) from per where cur),
    'prev', (select jsonb_build_object('gross', round(gross, 2), 'takeback', round(takeback, 2), 'net', round(gross - takeback, 2),
                                       'sales', sales, 'units', round(units, 3),
                                       'average', case when sales > 0 then round((gross - takeback) / sales, 2) end) from per where not cur),
    'channels', coalesce((select jsonb_agg(jsonb_build_object('channel', ch, 'cur_net', round(cur_net, 2), 'prev_net', round(prev_net, 2), 'cur_sales', cur_sales) order by cur_net desc) from chans), '[]'::jsonb),
    'weeks', coalesce((select jsonb_agg(jsonb_build_object('start', w.start, 'finish', w.finish,
                         'net', round(coalesce((select sum(net) from per_day pd where pd.d between w.start and w.finish), 0), 2)) order by w.start) from weeks w), '[]'::jsonb),
    'weekdays', coalesce((select jsonb_agg(jsonb_build_object('dow', dow, 'average', avg_net) order by dow)
                  from (select extract(isodow from d)::int as dow, round(avg(net), 2) as avg_net from per_day group by 1) x), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('hour', h, 'sales', n, 'gross', round(gross, 2)) order by h) from hours), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'cur', cur_amount, 'prev', prev_amount) order by cur_amount desc, category) from cats), '[]'::jsonb),
    'days_with_sales', (select count(*) from per_day where net <> 0)::int
  ) into v_out;
  return v_out;
end;
$fn$;

-- 3d. Product performance ------------------------------------------------------------------
--
-- Line totals per product in the 90 days to as_of and the 90 before, with
-- ranks. A product that did not sell is told apart: out of stock now, added
-- in the last 90 days, or in stock and not sold (addendum: distinguish no
-- sales from unavailable stock).

create or replace function product_performance_figures(p jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_place uuid := nullif(p->>'location_id', '')::uuid;
  v_to date := coalesce(nullif(p->>'as_of', '')::date, current_date);
  v_from date;
  v_pfrom date;
  v_out jsonb;
begin
  if v_business is null then raise exception 'business_id is needed'; end if;
  if v_place is not null and not exists (select 1 from location where id = v_place and business_id = v_business) then
    raise exception 'that place is not part of this business';
  end if;
  v_from := v_to - 89;
  v_pfrom := v_from - 90;

  with
  places as (select l.id from location l where l.business_id = v_business and l.active and (v_place is null or l.id = v_place)),
  lines as (
    select l.item_id, l.quantity, l.line_total, (t.earned_at >= v_from::timestamptz) as cur
      from transaction_line l join commercial_transaction t on t.id = l.transaction_id
     where t.business_id = v_business
       and t.earned_at >= v_pfrom::timestamptz and t.earned_at < (v_to + 1)::timestamptz
       and t.status not in ('draft', 'cancelled', 'reversed')
       and (v_place is null or t.location_id = v_place) and l.item_id is not null
  ),
  per as (
    select item_id,
           coalesce(sum(quantity) filter (where cur), 0) as cu, coalesce(sum(line_total) filter (where cur), 0) as ca,
           coalesce(sum(quantity) filter (where not cur), 0) as pu, coalesce(sum(line_total) filter (where not cur), 0) as pa
      from lines group by item_id
  ),
  ranked as (
    select per.*, ci.name, ci.kind::text as kind,
           case when ca > 0 then rank() over (order by ca desc) end as rank_now,
           case when pa > 0 then rank() over (order by pa desc) end as rank_before
      from per join catalogue_item ci on ci.id = per.item_id
  ),
  total as (select coalesce(sum(ca), 0) as ca, coalesce(sum(pa), 0) as pa from per),
  cum as (
    select item_id, ca, sum(ca) over (order by ca desc, item_id rows unbounded preceding) as running from per where ca > 0
  ),
  on_hand as (
    select b.item_id, sum(b.quantity_on_hand) as qty from stock_balance b
     where b.business_id = v_business and b.location_id in (select id from places) group by b.item_id
  ),
  unsold as (
    select ci.id, ci.name,
           case when ci.track_stock and coalesce(h.qty, 0) <= 0 then 'out_now'
                when ci.created_at >= v_from::timestamptz then 'new'
                else 'not_sold' end as reason
      from catalogue_item ci left join on_hand h on h.item_id = ci.id
     where ci.business_id = v_business and ci.active
       and not exists (select 1 from per where per.item_id = ci.id and per.cu > 0)
  )
  select jsonb_build_object(
    'as_of', v_to, 'from', v_from, 'to', v_to, 'prev_from', v_pfrom, 'prev_to', v_from - 1, 'location_id', v_place,
    'sold_now', (select count(*) from per where cu > 0)::int,
    'sold_before', (select count(*) from per where pu > 0)::int,
    'total_now', (select round(ca, 2) from total),
    'total_before', (select round(pa, 2) from total),
    'top10_share', (select case when t.ca > 0 then round((select coalesce(sum(ca), 0) from (select ca from per order by ca desc limit 10) x) / t.ca, 4) end from total t),
    'pareto_n', (select count(*) from cum where running - ca < 0.8 * (select ca from total))::int,
    'unsold', jsonb_build_object(
       'not_sold', (select count(*) from unsold where reason = 'not_sold')::int,
       'out_now', (select count(*) from unsold where reason = 'out_now')::int,
       'new', (select count(*) from unsold where reason = 'new')::int),
    'top', coalesce((select jsonb_agg(jsonb_build_object('item_id', item_id, 'name', name, 'units', round(cu, 3), 'amount', round(ca, 2),
               'share', case when (select ca from total) > 0 then round(ca / (select ca from total), 4) end,
               'rank_now', rank_now, 'rank_before', rank_before, 'amount_before', round(pa, 2)) order by ca desc, name)
             from (select * from ranked where ca > 0 order by ca desc, name limit 20) x), '[]'::jsonb),
    'risers', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'amount', round(ca, 2), 'amount_before', round(pa, 2)) order by ca - pa desc)
             from (select * from ranked where ca - pa > 0 and pa > 0 order by ca - pa desc limit 3) x), '[]'::jsonb),
    'fallers', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'amount', round(ca, 2), 'amount_before', round(pa, 2)) order by ca - pa)
             from (select * from ranked where pa - ca > 0 order by ca - pa limit 3) x), '[]'::jsonb),
    'slowest', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'units', round(cu, 3), 'amount', round(ca, 2)) order by ca, name)
             from (select * from ranked where ca > 0 order by ca, name limit 5) x), '[]'::jsonb),
    'unsold_rows', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'reason', reason) order by reason, name)
             from (select * from unsold order by reason, name limit 30) x), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$fn$;

-- 3e. Receivables analysis --------------------------------------------------------------------
--
-- From receivables_aging (0102), as of today: aging bands, overdue
-- concentration, part-paid invoices and who to chase first.

create or replace function receivables_figures(p jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_place uuid := nullif(p->>'location_id', '')::uuid;
  v_to date := coalesce(nullif(p->>'as_of', '')::date, current_date);
  v_out jsonb;
begin
  if v_business is null then raise exception 'business_id is needed'; end if;
  if v_place is not null and not exists (select 1 from location where id = v_place and business_id = v_business) then
    raise exception 'that place is not part of this business';
  end if;

  with
  r as (
    select a.*, coalesce(a.customer_name, 'No customer named') as who
      from receivables_aging(v_business) a where v_place is null or a.location_id = v_place
  ),
  bands as (
    select bucket, count(*)::int as n, round(sum(outstanding), 2) as amount from r group by bucket
  ),
  people as (
    select who, customer_id, count(*)::int as open, round(sum(outstanding), 2) as outstanding,
           round(coalesce(sum(outstanding) filter (where days_overdue > 0), 0), 2) as overdue,
           coalesce(max(days_overdue), 0) as oldest
      from r group by who, customer_id
  )
  select jsonb_build_object(
    'as_of', v_to, 'from', v_to - 89, 'to', v_to, 'location_id', v_place,
    'open', (select count(*) from r)::int,
    'outstanding', coalesce((select round(sum(outstanding), 2) from r), 0),
    'overdue', coalesce((select round(sum(outstanding), 2) from r where days_overdue > 0), 0),
    'overdue_count', (select count(*) from r where days_overdue > 0)::int,
    'overdue_customers', (select count(*) from people where overdue > 0)::int,
    'part_paid', (select count(*) from r where amount_paid > 0.005)::int,
    'no_due_date', (select count(*) from r where due_date is null)::int,
    'top_share', (select case when sum(overdue) > 0 then round(max(overdue) / sum(overdue), 4) end from people),
    'bands', coalesce((select jsonb_agg(jsonb_build_object('bucket', bucket, 'count', n, 'amount', amount)) from bands), '[]'::jsonb),
    'customers', coalesce((select jsonb_agg(jsonb_build_object('name', who, 'open', open, 'outstanding', outstanding, 'overdue', overdue, 'oldest', oldest) order by overdue desc, outstanding desc)
                  from (select * from people order by overdue desc, outstanding desc limit 15) x), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('number', document_number, 'name', who, 'outstanding', round(outstanding, 2),
                    'paid', round(amount_paid, 2), 'due_date', due_date, 'days_overdue', days_overdue,
                    'action', case when days_overdue > 60 then 'call' when days_overdue > 0 then 'remind' when due_date is null then 'set_date' else 'not_due' end)
                  order by coalesce(days_overdue, -1) desc, outstanding desc)
                  from (select * from r order by coalesce(days_overdue, -1) desc, outstanding desc limit 30) x), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$fn$;

-- 3f. Business Decision Review ------------------------------------------------------------------
--
-- By rules, from the reports above and the free expiry list. Each candidate
-- priority carries the money it involves, and the three largest are kept:
--   restock   sales at risk: 14 days at the current pace and selling price,
--             for products out or with 7 days or less (not marked do not reorder)
--   owed      money overdue
--   expiry    stock expiring in 30 days, at cost
--   slow      slow stock value at cost
--   sales     how much less was sold than in the 90 days before, when down 10% or more
-- Expired stock still on sale always comes first.
-- Each area says whether it is included, partly included or left out, and why.

create or replace function decision_review_figures(p jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_place uuid := nullif(p->>'location_id', '')::uuid;
  v_to date := coalesce(nullif(p->>'as_of', '')::date, current_date);
  v_q jsonb;
  v_r jsonb; v_s jsonb; v_sp jsonb; v_o jsonb; v_c jsonb;
  v_cands jsonb := '[]'::jsonb;
  v_risk numeric; v_names text; v_n int;
  v_exp_n int; v_exp_value numeric; v_expired int;
  v_cur numeric; v_prev numeric; v_change numeric;
  v_top jsonb;
  v_cost_pct numeric; v_cust_pct numeric;
  v_out jsonb;
begin
  if v_business is null then raise exception 'business_id is needed'; end if;
  v_q := jsonb_build_object('business_id', v_business, 'location_id', v_place, 'as_of', v_to);
  v_r := restock_figures(v_q);
  v_s := slow_stock_figures(v_q);
  v_sp := sales_performance_figures(v_q);
  v_o := receivables_figures(v_q);
  v_c := report_coverage(v_q);

  -- Restock
  select coalesce(sum((x->>'pace')::numeric * 14 * coalesce((x->>'price')::numeric, 0)), 0), count(*),
         string_agg(x->>'name', ' and ' order by (x->>'cover')::numeric nulls first) filter (where rn <= 2)
    into v_risk, v_n, v_names
    from (select x, row_number() over (order by (x->>'cover')::numeric nulls first) rn
            from jsonb_array_elements(v_r->'rows') x
           where x->>'action' in ('out', 'now') and not (x->>'do_not_reorder')::boolean) y;
  if v_n > 0 then
    v_cands := v_cands || jsonb_build_array(jsonb_build_object(
      'area', 'stock', 'key', 'restock', 'impact', round(v_risk, 2),
      'title', 'Restock ' || v_n || ' fast seller' || case when v_n = 1 then '' else 's' end || ' this week',
      'evidence', v_names || case when v_n > 2 then ' and others' else '' end || ' are out or will run out within 7 days at your current pace.',
      'basis', 'Based on the last 30 days of sales and today''s stock',
      'action', 'Make a stock order', 'href', '/inventory?tab=orders'));
  end if;

  -- Owed
  if coalesce((v_o->>'overdue')::numeric, 0) > 0 then
    v_top := v_o->'customers'->0;
    v_cands := v_cands || jsonb_build_array(jsonb_build_object(
      'area', 'money', 'key', 'owed', 'impact', (v_o->>'overdue')::numeric,
      'title', 'Chase GHS ' || to_char((v_o->>'overdue')::numeric, 'FM999,999,990') || ' overdue from ' || (v_o->>'overdue_customers') || ' customer' || case when (v_o->>'overdue_customers')::int = 1 then '' else 's' end,
      'evidence', (v_top->>'name') || ' owes GHS ' || to_char((v_top->>'overdue')::numeric, 'FM999,999,990') || ', ' || (v_top->>'oldest') || ' days late.',
      'basis', 'Based on ' || (v_o->>'open') || ' open invoice' || case when (v_o->>'open')::int = 1 then '' else 's' end,
      'action', 'See unpaid invoices', 'href', '/documents'));
  end if;

  -- Expiry, free and always first in its own right
  select count(distinct e.item_id) filter (where e.days_left >= 0), coalesce(sum(e.quantity * e.unit_value) filter (where e.days_left >= 0), 0),
         count(distinct e.item_id) filter (where e.days_left < 0)
    into v_exp_n, v_exp_value, v_expired
    from expiry_report(v_business, 30) e
   where e.location_id in (select l.id from location l where l.business_id = v_business and l.active and (v_place is null or l.id = v_place));
  if v_exp_n > 0 or v_expired > 0 then
    v_cands := v_cands || jsonb_build_array(jsonb_build_object(
      'area', 'stock', 'key', 'expiry', 'impact', round(v_exp_value, 2), 'urgent', v_expired > 0,
      'title', case when v_expired > 0 then 'Take ' || v_expired || ' expired product' || case when v_expired = 1 then '' else 's' end || ' off sale'
                    else 'Check ' || v_exp_n || ' product' || case when v_exp_n = 1 then '' else 's' end || ' expiring in 30 days' end,
      'evidence', case when v_expired > 0 then v_expired || ' already expired' || case when v_exp_n > 0 then ', and ' || v_exp_n || ' expire within 30 days.' else '.' end
                       else 'GHS ' || to_char(v_exp_value, 'FM999,999,990') || ' of stock expires within 30 days.' end,
      'basis', 'From the expiry dates you recorded',
      'action', 'See expiry dates', 'href', '/inventory?tab=expiry'));
  end if;

  -- Slow stock
  if coalesce((v_s->>'listed')::int, 0) > 0 and coalesce((v_s->>'tied_up')::numeric, 0) > 0 then
    v_cands := v_cands || jsonb_build_array(jsonb_build_object(
      'area', 'stock', 'key', 'slow', 'impact', (v_s->>'tied_up')::numeric,
      'title', 'Stop reordering ' || (v_s->>'not_sold_60') || ' slow product' || case when (v_s->>'not_sold_60')::int = 1 then '' else 's' end,
      'evidence', 'GHS ' || to_char((v_s->>'tied_up')::numeric, 'FM999,999,990') || ' at cost has not moved in 60 days or more.',
      'basis', 'Value covers ' || (v_c->>'products_with_cost') || ' of ' || (v_c->>'products') || ' products',
      'action', 'See the slow stock report', 'href', '/reports/advanced/slow_stock'));
  end if;

  -- Sales trend
  v_cur := coalesce((v_sp->'cur'->>'net')::numeric, 0);
  v_prev := coalesce((v_sp->'prev'->>'net')::numeric, 0);
  if v_prev > 0 then v_change := round((v_cur - v_prev) / v_prev, 4); end if;
  if v_change is not null and v_change <= -0.10 then
    v_cands := v_cands || jsonb_build_array(jsonb_build_object(
      'area', 'sales', 'key', 'sales', 'impact', round(v_prev - v_cur, 2),
      'title', 'Sales are down ' || round(-v_change * 100) || '% on the 90 days before',
      'evidence', 'GHS ' || to_char(v_cur, 'FM999,999,990') || ' against GHS ' || to_char(v_prev, 'FM999,999,990') || '.',
      'basis', 'Net sales after refunds',
      'action', 'See sales performance', 'href', '/reports/advanced/sales'));
  end if;

  v_cost_pct := case when (v_c->>'products')::int > 0 then round((v_c->>'products_with_cost')::numeric / (v_c->>'products')::numeric, 4) end;
  v_cust_pct := case when (v_c->>'sales')::int > 0 then round((v_c->>'sales_with_customer')::numeric / (v_c->>'sales')::numeric, 4) end;

  v_out := jsonb_build_object(
    'as_of', v_to, 'from', v_to - 89, 'to', v_to, 'location_id', v_place,
    -- Expired goods on sale come first whatever the money; then the money each involves.
    'priorities', coalesce((select jsonb_agg(x order by coalesce((x->>'urgent')::boolean, false) desc, (x->>'impact')::numeric desc) from
                    (select x from jsonb_array_elements(v_cands) x
                      order by coalesce((x->>'urgent')::boolean, false) desc, (x->>'impact')::numeric desc limit 3) y), '[]'::jsonb),
    'considered', jsonb_array_length(v_cands),
    'areas', jsonb_build_object(
      'sales', jsonb_build_object('status', case when (v_c->>'sales')::int > 0 then 'included' else 'left_out' end,
                                  'net', v_cur, 'prev_net', v_prev, 'change', v_change),
      'stock', jsonb_build_object('status', case when (v_c->>'products_tracked')::int > 0 then 'included' else 'left_out' end,
                                  'running_low', (v_r->>'listed')::int, 'slow', (v_s->>'not_sold_60')::int),
      'money', jsonb_build_object('status', 'partly', 'owed', (v_o->>'outstanding')::numeric, 'overdue', (v_o->>'overdue')::numeric,
                                  'cost_coverage', v_cost_pct),
      'customers', jsonb_build_object('status', 'left_out', 'linked', v_cust_pct)
    )
  );
  return v_out;
end;
$fn$;

-- 4. Making a report ---------------------------------------------------------------------
--
-- As in 0170, with the reports, passes and units of R3. A review uses a
-- review unit; every other report a report unit.

create or replace function make_report_run(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_key text := p->>'report_key';
  v_place uuid := nullif(p->>'location_id', '')::uuid;
  v_today date := (now() at time zone 'Africa/Accra')::date;
  v_from date := (now() at time zone 'Africa/Accra')::date - 89;
  v_version int := 1;
  v_passes text[];
  v_unit text := 'report_run';
  v_pass text;
  v_run report_run%rowtype;
  v_id uuid := gen_random_uuid();
  v_used jsonb;
  v_q jsonb;
  v_figures jsonb;
  v_coverage jsonb;
begin
  perform require_permission(v_actor, v_business, array['reports.view']);
  if v_key in ('slow_stock', 'restock', 'tied_up', 'sales', 'products') then
    v_passes := array['reports_sales_stock', 'reports_all'];
  elsif v_key = 'owed' then
    v_passes := array['reports_all'];
  elsif v_key = 'review' then
    v_passes := array['reports_all'];
    v_unit := 'review_run';
  else
    raise exception 'report_not_available: %', coalesce(v_key, '');
  end if;
  if v_place is not null and not exists (select 1 from location where id = v_place and business_id = v_business) then
    raise exception 'that place is not part of this business';
  end if;

  perform pg_advisory_xact_lock(hashtext('report_run:' || v_business::text || ':' || v_key));

  select * into v_run from report_run
   where business_id = v_business and report_key = v_key and version = v_version
     and location_id is not distinct from v_place
     and period_start = v_from and period_end = v_today and made_on = v_today;
  if found then
    return jsonb_build_object('id', v_run.id, 'existing', true, 'paid_by', v_run.paid_by);
  end if;

  select e.product_set_key into v_pass
    from entitlement e
   where e.business_id = v_business and e.product_set_key = any(v_passes)
     and e.status in ('active', 'grace') and e.starts_at <= now()
     and (e.expires_at is null or e.expires_at > now() or (e.grace_until is not null and e.grace_until > now()))
   order by e.expires_at desc nulls first
   limit 1;

  if v_pass is null then
    v_used := use_pack_unit(jsonb_build_object('business_id', v_business, 'capability', v_unit,
                                               'entity_type', 'report_run', 'entity_id', v_id));
    if not coalesce((v_used->>'used')::boolean, false) then
      raise exception 'not_covered';
    end if;
  end if;

  -- If working the figures out fails, the whole transaction goes back,
  -- the unit with it.
  v_q := jsonb_build_object('business_id', v_business, 'location_id', v_place, 'as_of', v_today);
  v_figures := case v_key
    when 'slow_stock' then slow_stock_figures(v_q)
    when 'restock' then restock_figures(v_q)
    when 'tied_up' then stock_efficiency_figures(v_q)
    when 'sales' then sales_performance_figures(v_q)
    when 'products' then product_performance_figures(v_q)
    when 'owed' then receivables_figures(v_q)
    when 'review' then decision_review_figures(v_q)
  end;
  v_coverage := report_coverage(v_q);

  insert into report_run (id, business_id, location_id, report_key, version, period_start, period_end, made_on,
                          figures, coverage, paid_by, pass_key, created_by)
  values (v_id, v_business, v_place, v_key, v_version, v_from, v_today, v_today,
          v_figures, v_coverage, case when v_pass is null then 'unit' else 'pass' end, v_pass, v_actor);

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'report_run.made', 'report_run', v_id,
          jsonb_build_object('report', v_key, 'location_id', v_place, 'from', v_from, 'to', v_today,
                             'paid_by', case when v_pass is null then 'unit' else 'pass' end, 'pass', v_pass));

  return jsonb_build_object('id', v_id, 'existing', false, 'paid_by', case when v_pass is null then 'unit' else 'pass' end);
end;
$fn$;

-- 2 (continued). settle_ascend_order as in 0170, with one change: review_run
-- joins the pack capabilities a capacity entry can create.

create or replace function settle_ascend_order(p_order uuid, p_with text, p_reference text, p_by uuid)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_order ascend_order%rowtype;
  v_entry price_book_entry%rowtype;
  v_result jsonb;
  v_purchase uuid;
  v_balance uuid;
  v_until timestamptz;
  v_delivery text;
  v_cap text;
begin
  select * into v_order from ascend_order where id = p_order for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if v_order.status <> 'waiting' then
    raise exception 'order_not_waiting: %', v_order.status;
  end if;

  if v_order.kind = 'top_up' then
    insert into balance_entry (business_id, kind, amount, currency_code, service_key, source_entity_type, source_entity_id)
    values (v_order.business_id, 'top_up', v_order.amount, v_order.currency_code, 'balance.top_up', 'ascend_order', v_order.id)
    returning id into v_balance;
  else
    select * into v_entry from price_book_entry where id = v_order.price_book_entry_id;
    v_result := record_purchase(jsonb_build_object(
      'business_id', v_order.business_id, 'sku', v_entry.sku,
      'product_set_key', coalesce(v_entry.product_set_key, '')));
    v_purchase := (v_result->>'purchase_id')::uuid;
    update purchase set amount = v_order.amount, description = v_order.description where id = v_purchase;
    if v_entry.product_set_key is not null and v_entry.duration_days is not null then
      select max(e.expires_at) into v_until
        from entitlement e
       where e.business_id = v_order.business_id and e.product_set_key = v_entry.product_set_key
         and e.source in ('purchase', 'sponsorship') and e.purchase_id is distinct from v_purchase
         and e.status in ('active', 'grace') and e.expires_at > now();
      if v_until is not null then
        update entitlement set starts_at = now(), expires_at = v_until + (v_entry.duration_days || ' days')::interval
         where purchase_id = v_purchase;
      end if;
    end if;
    -- K4: a pack of units, ready to use.
    if v_entry.kind = 'capacity' and v_entry.capacity is not null then
      select k into v_cap from jsonb_object_keys(v_entry.capacity) k
       where k in ('smart_setup', 'whatsapp_sends', 'sms_sends', 'report_run', 'review_run') limit 1;
      if v_cap is not null and coalesce((v_entry.capacity->>v_cap)::int, 0) > 0 then
        insert into usage_pack (business_id, capability, units, source, ascend_order_id, name)
        values (v_order.business_id, v_cap, (v_entry.capacity->>v_cap)::int, 'purchase', v_order.id, v_entry.name)
        on conflict do nothing;
      end if;
    end if;
    v_delivery := case coalesce(v_entry.delivery, 'switches_on')
      when 'needs_approval' then 'awaiting_approval'
      when 'prepared' then 'preparing'
      else 'running' end;
  end if;

  update ascend_order
     set status = 'paid', paid_with = p_with, payment_reference = p_reference,
         recorded_by = p_by, recorded_at = now(),
         purchase_id = v_purchase, balance_entry_id = coalesce(v_balance, balance_entry_id),
         delivery_status = v_delivery,
         online_status = case when p_with in ('momo_online', 'card_online') then null else online_status end
   where id = v_order.id;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_order.business_id, p_by, 'ascend_order.paid', 'ascend_order', v_order.id,
          jsonb_build_object('reference', v_order.reference, 'amount', v_order.amount,
                             'paid_with', p_with, 'payment_reference', p_reference, 'recorded_by', p_by,
                             'delivery', v_delivery));

  return jsonb_build_object('order_id', v_order.id, 'reference', v_order.reference,
                            'purchase_id', v_purchase, 'balance_entry_id', v_balance, 'delivery', v_delivery);
end;
$fn$;

revoke all on function restock_figures(jsonb) from public, anon, authenticated;
revoke all on function stock_efficiency_figures(jsonb) from public, anon, authenticated;
revoke all on function sales_performance_figures(jsonb) from public, anon, authenticated;
revoke all on function product_performance_figures(jsonb) from public, anon, authenticated;
revoke all on function receivables_figures(jsonb) from public, anon, authenticated;
revoke all on function decision_review_figures(jsonb) from public, anon, authenticated;
revoke all on function make_report_run(jsonb) from public, anon, authenticated;
revoke all on function settle_ascend_order(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function restock_figures(jsonb) to service_role;
grant execute on function stock_efficiency_figures(jsonb) to service_role;
grant execute on function sales_performance_figures(jsonb) to service_role;
grant execute on function product_performance_figures(jsonb) to service_role;
grant execute on function receivables_figures(jsonb) to service_role;
grant execute on function decision_review_figures(jsonb) to service_role;
grant execute on function make_report_run(jsonb) to service_role;
grant execute on function settle_ascend_order(uuid, text, text, uuid) to service_role;
