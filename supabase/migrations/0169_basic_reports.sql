-- Basic reports, free for good (round 8, R1; Advanced Reporting addendum
-- section 2, "Operational: Free").
--
-- One read-only function for the Reports page's Basic tab: net sales after
-- refunds, completed sales, sales by day, the top products, how customers
-- paid, money owed, stock and its movements, and shift summaries, for a
-- period and optionally one place. Worked out the same way Home works out
-- its sales (0116/0136): a sale counts when it is earned and not draft,
-- cancelled or reversed; refunds, credits and returns come off on the day
-- they happen; a reversal comes off only when the sale it reverses was
-- earned before that day. Payments are never counted as sales.
--
-- Nothing is written. No new tables.
--
-- Tables and columns read (checked against 0001 to 0168):
--   commercial_transaction (id, business_id, location_id, earned_at, status, total)
--   commerce_adjustment (business_id, transaction_id, kind, amount, occurred_at)
--   transaction_line (transaction_id, item_id, description, quantity, line_total)
--   catalogue_item (id, business_id, name, active, track_stock, kind, low_stock_threshold)
--   payment (business_id, location_id, method, amount, status, reversal_of, occurred_at)
--   stock_balance (business_id, location_id, item_id, quantity_on_hand)
--   place_low_mark (location_id, item_id, low_at)
--   stock_movement (business_id, location_id, occurred_at, reversal_of)
--   pos_shift (business_id, location_id, cashier_membership_id, status, closed_at, cash_difference)
--   business_membership (id, person_id), person (id, full_name)
--   receivables_aging(uuid) (0102), location (id, business_id, active)
--
-- p: { business_id, from (date, inclusive), to (date, inclusive),
--      location_id (optional) }

create or replace function basic_report_figures(p jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p ->> 'business_id')::uuid;
  v_from date := (p ->> 'from')::date;
  v_to date := (p ->> 'to')::date;
  v_place uuid := nullif(p ->> 'location_id', '')::uuid;
  v_start timestamptz;
  v_end timestamptz;
  v_out jsonb;
begin
  if v_business is null or v_from is null or v_to is null then
    raise exception 'business_id, from and to are needed';
  end if;
  if v_to < v_from then
    raise exception 'the period ends before it starts';
  end if;
  -- A year at most, so one request stays bounded.
  if v_to - v_from > 366 then
    raise exception 'a period can be at most a year';
  end if;
  if v_place is not null and not exists (select 1 from location where id = v_place and business_id = v_business) then
    raise exception 'that place is not part of this business';
  end if;
  v_start := v_from::timestamptz;
  v_end := (v_to + 1)::timestamptz;

  with
  earned as (
    select t.id, t.earned_at, t.total
      from commercial_transaction t
     where t.business_id = v_business
       and t.earned_at >= v_start and t.earned_at < v_end
       and t.status not in ('draft', 'cancelled', 'reversed')
       and (v_place is null or t.location_id = v_place)
  ),
  takebacks as (
    -- Refunds, credits and returns on the day they happen; a reversal only
    -- when its sale was earned before that day (otherwise the sale is not
    -- in "earned" at all, so taking it off again would count it twice).
    select j.occurred_at, j.amount, j.kind
      from commerce_adjustment j
      join commercial_transaction t on t.id = j.transaction_id
     where j.business_id = v_business
       and j.occurred_at >= v_start and j.occurred_at < v_end
       and (v_place is null or t.location_id = v_place)
       and (j.kind in ('refund', 'credit', 'return')
            or (j.kind = 'reversal' and t.earned_at < date_trunc('day', j.occurred_at)))
  ),
  days as (
    select (v_from + g)::date as d from generate_series(0, v_to - v_from) g
  ),
  per_day as (
    select d.d,
           round(coalesce((select sum(e.total) from earned e where e.earned_at >= d.d::timestamptz and e.earned_at < (d.d + 1)::timestamptz), 0)
               - coalesce((select sum(k.amount) from takebacks k where k.occurred_at >= d.d::timestamptz and k.occurred_at < (d.d + 1)::timestamptz), 0), 2) as sales,
           (select count(*) from earned e where e.earned_at >= d.d::timestamptz and e.earned_at < (d.d + 1)::timestamptz)::int as n
      from days d
  ),
  top as (
    select coalesce(ci.name, nullif(btrim(l.description), ''), 'Item') as name,
           round(sum(l.quantity), 3) as quantity,
           round(sum(l.line_total), 2) as amount
      from transaction_line l
      join earned e on e.id = l.transaction_id
      left join catalogue_item ci on ci.id = l.item_id
     group by 1
     order by 2 desc, 3 desc, 1
     limit 5
  ),
  mix as (
    select pm.method::text as method, round(sum(pm.amount), 2) as amount, count(*)::int as n
      from payment pm
     where pm.business_id = v_business
       and pm.status = 'confirmed'
       and pm.reversal_of is null
       and pm.occurred_at >= v_start and pm.occurred_at < v_end
       and (v_place is null or pm.location_id = v_place)
     group by 1
  ),
  owed as (
    select count(*)::int as n, coalesce(round(sum(r.outstanding), 2), 0) as amount,
           count(*) filter (where r.days_overdue > 0)::int as overdue_n,
           coalesce(round(sum(r.outstanding) filter (where r.days_overdue > 0), 2), 0) as overdue_amount
      from receivables_aging(v_business) r
     where v_place is null or r.location_id = v_place
  ),
  places as (
    select l.id from location l
     where l.business_id = v_business and l.active and (v_place is null or l.id = v_place)
  ),
  on_hand as (
    select b.item_id, sum(b.quantity_on_hand) as qty
      from stock_balance b
     where b.business_id = v_business and b.location_id in (select id from places)
     group by b.item_id
  ),
  -- Low is judged place by place, as Home judges it (0136).
  low_items as (
    select distinct ci.id
      from catalogue_item ci
      cross join places pl
      left join place_low_mark pm on pm.location_id = pl.id and pm.item_id = ci.id
      left join (select location_id, item_id, sum(quantity_on_hand) as qty
                   from stock_balance where business_id = v_business group by location_id, item_id) pb
        on pb.location_id = pl.id and pb.item_id = ci.id
     where ci.business_id = v_business and ci.active and ci.track_stock and ci.kind = 'product'
       and coalesce(pm.low_at, ci.low_stock_threshold) is not null
       and coalesce(pb.qty, 0) > 0
       and coalesce(pb.qty, 0) <= coalesce(pm.low_at, ci.low_stock_threshold)
  ),
  stock as (
    select count(*) filter (where coalesce(h.qty, 0) > 0)::int as in_stock,
           count(*) filter (where ci.id in (select id from low_items))::int as low,
           count(*) filter (where coalesce(h.qty, 0) <= 0)::int as out,
           count(*)::int as tracked
      from catalogue_item ci
      left join on_hand h on h.item_id = ci.id
     where ci.business_id = v_business and ci.active and ci.track_stock and ci.kind = 'product'
  ),
  moves as (
    select count(*)::int as n
      from stock_movement m
     where m.business_id = v_business
       and m.occurred_at >= v_start and m.occurred_at < v_end
       and m.reversal_of is null
       and (v_place is null or m.location_id = v_place)
  ),
  shifts as (
    select s.closed_at, s.cash_difference, s.cashier_membership_id
      from pos_shift s
     where s.business_id = v_business
       and s.status in ('closed', 'adjusted')
       and s.closed_at >= v_start and s.closed_at < v_end
       and (v_place is null or s.location_id = v_place)
  ),
  last_shift as (
    select s.closed_at, s.cash_difference, pe.full_name
      from shifts s
      left join business_membership bm on bm.id = s.cashier_membership_id
      left join person pe on pe.id = bm.person_id
     order by s.closed_at desc
     limit 1
  )
  select jsonb_build_object(
    'gross', coalesce((select round(sum(total), 2) from earned), 0),
    'takeback', coalesce((select round(sum(amount), 2) from takebacks), 0),
    'refund_count', (select count(*) from takebacks where kind in ('refund', 'return', 'credit'))::int,
    'sale_count', (select count(*) from earned)::int,
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'sales', sales, 'count', n) order by d) from per_day), '[]'::jsonb),
    'top_products', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'quantity', quantity, 'amount', amount) order by quantity desc, amount desc, name) from top), '[]'::jsonb),
    'payment_mix', coalesce((select jsonb_agg(jsonb_build_object('method', method, 'amount', amount, 'count', n) order by amount desc) from mix), '[]'::jsonb),
    'owed', (select jsonb_build_object('count', n, 'amount', amount, 'overdue_count', overdue_n, 'overdue_amount', overdue_amount) from owed),
    'stock', (select jsonb_build_object('tracked', tracked, 'in_stock', in_stock, 'low', low, 'out', out) from stock),
    'movements', (select n from moves),
    'shifts', jsonb_build_object(
      'count', (select count(*) from shifts)::int,
      'with_difference', (select count(*) from shifts where abs(coalesce(cash_difference, 0)) >= 0.005)::int,
      'last', (select jsonb_build_object('closed_at', closed_at, 'cashier', full_name, 'difference', cash_difference) from last_shift)
    )
  ) into v_out;
  return v_out;
end;
$fn$;

revoke all on function basic_report_figures(jsonb) from public, anon, authenticated;
grant execute on function basic_report_figures(jsonb) to service_role;
