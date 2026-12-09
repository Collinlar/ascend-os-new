-- ---------------------------------------------------------------------------
-- 0177  Home and Sales figures for one place
--
-- The place chosen at the top of the app only changed labels: Home's money
-- figures and Sales' "Today" and "Last 7 days" added up every place. These
-- are the same two readers, each with a place, as Reports has had since
-- 0169. The business-wide readers (0117 commerce_dashboard_figures(uuid,
-- date) and 0136 commerce_home_figures(uuid, date, int)) are untouched and
-- still answer "All places" and a business with one place.
--
-- With a place:
--   sales, refunds, returns, credits and reversals: the sale's place
--     (commercial_transaction.location_id), as 0169 does;
--   money received and refunded: the payment's place (payment.location_id),
--     as 0169 does; cash handed back on a reversed till sale: the sale's place
--     (sale.location_id);
--   owed: the sale's place;
--   stock: low and out at that place only (place mark else product mark,
--     as 0136);
--   customers: the whole business (a customer belongs to no one place).
-- Invoices carry no place, so they count only under every place.
--
-- Tables and columns read, all already read by 0117, 0136 or 0169:
--   commercial_transaction (id, business_id, location_id, earned_at, status,
--     total, channel, customer_id, origin_type, product_status)
--   commerce_adjustment (business_id, transaction_id, kind, amount,
--     occurred_at, source_type, source_id)
--   payment (id, business_id, location_id, method, amount, status,
--     verification, reversal_of, occurred_at, source_entity_type,
--     source_entity_id)
--   payment_allocation (business_id, payment_id, obligation_id, amount)
--   payment_obligation (id, transaction_id, due_date)
--   obligation_balance (business_id, obligation_id, transaction_id, status,
--     outstanding)
--   sale (id, location_id, reversal_of)
--   transaction_line, catalogue_item, stock_balance, place_low_mark,
--   location, customer
-- ---------------------------------------------------------------------------

create or replace function commerce_dashboard_figures(p_business uuid, p_day date, p_location uuid)
returns table (
  sales_today numeric,
  sale_count int,
  received_today numeric,
  verified_received numeric,
  owed numeric,
  owed_customers int,
  overdue_count int,
  overdue_amount numeric,
  oldest_owed_days int
)
language sql stable security definer
set search_path = public, pg_temp
as $fn$
  with earned as (
    select t.id, t.total
      from commercial_transaction t
     where t.business_id = p_business
       and t.location_id = p_location
       and t.earned_at >= p_day::timestamptz and t.earned_at < (p_day + 1)::timestamptz
       and t.status not in ('draft', 'cancelled', 'reversed')
  ),
  given_back as (
    select coalesce(sum(j.amount), 0) as amount
      from commerce_adjustment j
      join commercial_transaction t on t.id = j.transaction_id
     where j.business_id = p_business
       and t.location_id = p_location
       and j.kind in ('refund', 'credit', 'return')
       and j.occurred_at >= p_day::timestamptz and j.occurred_at < (p_day + 1)::timestamptz
  ),
  reversed_today as (
    select coalesce(sum(j.amount), 0) as amount
      from commerce_adjustment j
      join commercial_transaction t on t.id = j.transaction_id
     where j.business_id = p_business
       and t.location_id = p_location
       and j.kind = 'reversal'
       and j.occurred_at >= p_day::timestamptz and j.occurred_at < (p_day + 1)::timestamptz
       and t.earned_at < p_day::timestamptz
  ),
  received as (
    select coalesce(sum(a.amount), 0) as amount,
           coalesce(sum(a.amount) filter (where p.verification = 'provider_confirmed'), 0) as verified
      from payment_allocation a
      join payment p on p.id = a.payment_id
     where a.business_id = p_business
       and p.location_id = p_location
       and p.status = 'confirmed'
       and p.occurred_at >= p_day::timestamptz and p.occurred_at < (p_day + 1)::timestamptz
  ),
  refunded_today as (
    select coalesce(sum(j.amount), 0) as amount
      from commerce_adjustment j
      join commercial_transaction t on t.id = j.transaction_id
     where j.business_id = p_business
       and t.location_id = p_location
       and j.kind in ('refund', 'overpayment_refund')
       and j.occurred_at >= p_day::timestamptz and j.occurred_at < (p_day + 1)::timestamptz
  ),
  handed_back_today as (
    select coalesce(sum(least(j.amount, paid.amount)), 0) as amount
      from commerce_adjustment j
      join sale s on s.id = j.source_id
      cross join lateral (
        select coalesce(sum(p.amount), 0) as amount
          from payment p
         where p.source_entity_type = 'sale' and p.source_entity_id = s.reversal_of
           and p.status = 'confirmed' and p.reversal_of is null
           and p.method not in ('credit', 'balance')
      ) paid
     where j.business_id = p_business
       and s.location_id = p_location
       and j.kind = 'reversal' and j.source_type = 'sale'
       and j.occurred_at >= p_day::timestamptz and j.occurred_at < (p_day + 1)::timestamptz
  ),
  open_owed as (
    select t.customer_id, b.outstanding, o.due_date
      from obligation_balance b
      join payment_obligation o on o.id = b.obligation_id
      join commercial_transaction t on t.id = b.transaction_id
     where b.business_id = p_business
       and t.location_id = p_location
       and b.status not in ('cancelled', 'written_off')
       and b.outstanding > 0
       and commerce_is_committed(t.origin_type, t.product_status, t.status)
  )
  select
    round((select coalesce(sum(total), 0) from earned)
          - (select amount from given_back)
          - (select amount from reversed_today), 2),
    (select count(*)::int from earned),
    round((select amount from received) - (select amount from refunded_today)
          - (select amount from handed_back_today), 2),
    round((select verified from received), 2),
    round((select coalesce(sum(outstanding), 0) from open_owed), 2),
    (select count(distinct customer_id)::int from open_owed where customer_id is not null),
    (select count(*)::int from open_owed where due_date < p_day),
    round((select coalesce(sum(outstanding), 0) from open_owed where due_date < p_day), 2),
    (select max(p_day - due_date)::int from open_owed where due_date < p_day)
$fn$;

revoke all on function commerce_dashboard_figures(uuid, date, uuid) from public, anon, authenticated;
grant execute on function commerce_dashboard_figures(uuid, date, uuid) to service_role;


create or replace function commerce_home_figures(p_business uuid, p_day date, p_days int, p_location uuid)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $fn$
  with
  window_days as (
    select (p_day - g)::date as d
      from generate_series(0, greatest(least(p_days, 90), 1) - 1) g
  ),
  per_day as (
    select w.d,
           round(
             coalesce((select sum(t.total) from commercial_transaction t
                        where t.business_id = p_business
                          and t.location_id = p_location
                          and t.earned_at >= w.d::timestamptz and t.earned_at < (w.d + 1)::timestamptz
                          and t.status not in ('draft', 'cancelled', 'reversed')), 0)
           - coalesce((select sum(j.amount) from commerce_adjustment j
                        join commercial_transaction t on t.id = j.transaction_id
                        where j.business_id = p_business
                          and t.location_id = p_location
                          and j.kind in ('refund', 'credit', 'return')
                          and j.occurred_at >= w.d::timestamptz and j.occurred_at < (w.d + 1)::timestamptz), 0)
           - coalesce((select sum(j.amount) from commerce_adjustment j
                        join commercial_transaction t on t.id = j.transaction_id
                        where j.business_id = p_business
                          and t.location_id = p_location
                          and j.kind = 'reversal'
                          and j.occurred_at >= w.d::timestamptz and j.occurred_at < (w.d + 1)::timestamptz
                          and t.earned_at < w.d::timestamptz), 0), 2) as sales,
           (select count(*) from commercial_transaction t
             where t.business_id = p_business
               and t.location_id = p_location
               and t.earned_at >= w.d::timestamptz and t.earned_at < (w.d + 1)::timestamptz
               and t.status not in ('draft', 'cancelled', 'reversed'))::int as n
      from window_days w
  ),
  earned_window as (
    select t.id, t.earned_at, t.channel, t.total, t.status
      from commercial_transaction t
     where t.business_id = p_business
       and t.location_id = p_location
       and t.earned_at >= (p_day - (greatest(least(p_days, 90), 1) - 1))::timestamptz
       and t.earned_at < (p_day + 1)::timestamptz
       and t.status not in ('draft', 'cancelled', 'reversed')
  ),
  top as (
    select coalesce(ci.name, nullif(btrim(l.description), ''), 'Item') as name,
           round(sum(l.line_total), 2) as amount,
           round(sum(l.quantity), 3) as quantity
      from transaction_line l
      join earned_window e on e.id = l.transaction_id
      left join catalogue_item ci on ci.id = l.item_id
     group by 1
     order by 2 desc, 1
     limit 3
  ),
  mix as (
    select p.method::text as method, round(sum(p.amount), 2) as amount
      from payment p
     where p.business_id = p_business
       and p.location_id = p_location
       and p.status = 'confirmed'
       and p.reversal_of is null
       and p.occurred_at >= (p_day - (greatest(least(p_days, 90), 1) - 1))::timestamptz
       and p.occurred_at < (p_day + 1)::timestamptz
     group by 1
     order by 2 desc
  ),
  latest as (
    select t.id, t.earned_at, t.channel, t.total, t.status
      from commercial_transaction t
     where t.business_id = p_business
       and t.location_id = p_location
       and t.earned_at is not null
       and t.status not in ('draft', 'cancelled')
     order by t.earned_at desc
     limit 5
  ),
  recent as (
    select r.earned_at, r.channel, r.total, r.status::text as status,
           (select string_agg(
                     case when l.quantity = 1 then coalesce(ci.name, l.description)
                          else coalesce(ci.name, l.description) || ' x ' || trim(to_char(l.quantity, 'FM999990.###')) end,
                     ', ' order by l.line_number)
              from transaction_line l
              left join catalogue_item ci on ci.id = l.item_id
             where l.transaction_id = r.id) as items,
           (select p.method::text from payment_allocation a
              join payment_obligation o on o.id = a.obligation_id
              join payment p on p.id = a.payment_id
             where o.transaction_id = r.id and p.status = 'confirmed'
             order by p.amount desc limit 1) as method,
           (select bool_or(p.verification::text = 'provider_confirmed') from payment_allocation a
              join payment_obligation o on o.id = a.obligation_id
              join payment p on p.id = a.payment_id
             where o.transaction_id = r.id and p.status = 'confirmed') as verified
      from latest r
  ),
  -- Stock at this place only: on hand here, against this place's mark else
  -- the product's (0135, 0136).
  here as (
    select ci.id,
           coalesce(pb.on_hand, 0) as on_hand,
           coalesce(pm.low_at, ci.low_stock_threshold) as mark
      from catalogue_item ci
      left join place_low_mark pm on pm.location_id = p_location and pm.item_id = ci.id
      left join (select item_id, sum(quantity_on_hand) as on_hand
                   from stock_balance where business_id = p_business and location_id = p_location
                  group by item_id) pb
        on pb.item_id = ci.id
     where ci.business_id = p_business and ci.active and ci.track_stock and ci.kind = 'product'
  ),
  stock as (
    select count(*)::int as tracked,
           count(*) filter (where mark is not null and on_hand <= mark)::int as low,
           count(*) filter (where on_hand <= 0)::int as out
      from here
  )
  select jsonb_build_object(
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'sales', sales, 'count', n) order by d) from per_day), '[]'::jsonb),
    'top_products', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'amount', amount, 'quantity', quantity) order by amount desc, name) from top), '[]'::jsonb),
    'payment_mix', coalesce((select jsonb_agg(jsonb_build_object('method', method, 'amount', amount) order by amount desc) from mix), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('at', earned_at, 'channel', channel, 'items', items, 'total', total,
                                                             'status', status, 'method', method, 'verified', coalesce(verified, false))
                                          order by earned_at desc) from recent), '[]'::jsonb),
    'stock', (select jsonb_build_object('tracked', tracked, 'low', low, 'out', out) from stock),
    'customers', jsonb_build_object(
      'total', (select count(*) from customer c where c.business_id = p_business),
      'new_7d', (select count(*) from customer c where c.business_id = p_business
                   and c.created_at >= (p_day - 6)::timestamptz and c.created_at < (p_day + 1)::timestamptz))
  )
$fn$;

revoke all on function commerce_home_figures(uuid, date, int, uuid) from public, anon, authenticated;
grant execute on function commerce_home_figures(uuid, date, int, uuid) to service_role;
