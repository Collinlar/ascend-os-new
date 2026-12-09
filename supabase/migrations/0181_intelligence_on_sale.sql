-- ---------------------------------------------------------------------------
-- 0181 Ascend Intelligence goes on sale; Reports gets a Customers reader
-- (Commercial Simplification, Reports & Intelligence amendment; Phase 4).
--
-- 1. intelligence_30d (seeded 'coming' by 0179, GHS 60 for 30 days) is put
--    on sale, in the 'grow' section beside Stock Watch and Business Pulse.
--    Only a row still 'coming' (or with no section) changes, so a price,
--    mode or section set by hand since 0179 is kept.
-- 2. Sales & Stock Intelligence and Complete Business Intelligence stop
--    selling (decision D2): offer_mode 'coming' means no quote can be opened
--    for them (create_ascend_quote refuses anything but 'buy'), and
--    visibility_mode 'legacy_owned_only' marks them as kept only for the
--    businesses that hold them. Passes already bought run to their end date
--    and keep covering their reports (capability_source, 0179).
-- 3. customer_report_figures: the free Customers tab. For a period and a
--    place: customers who bought, how many were new (their first recorded
--    sale is in the period), how many came back, how many have not bought in
--    90 days, the top five by money spent, and how many sales had a customer
--    attached at all, so a till that rarely records customers says so.
--    Sales are worked out as basic_report_figures (0169) works them out.
--
-- Safe to run twice. The app works before this runs: Intelligence shows as
-- not on sale yet and the Customers tab says its figures are on the way.
--
-- Reads: price_book_entry (0149, 0179), commercial_transaction (0082),
-- customer (0002), location (0001).
-- ---------------------------------------------------------------------------

update price_book_entry
   set offer_mode = 'buy'
 where country_code = 'GH' and sku = 'intelligence_30d' and offer_mode = 'coming';

-- Its quote page and Find a service list only entries with a section; it
-- sits with Stock Watch and Business Pulse.
update price_book_entry
   set section = 'grow'
 where country_code = 'GH' and sku = 'intelligence_30d' and section is null;

update price_book_entry
   set offer_mode = 'coming', visibility_mode = 'legacy_owned_only'
 where country_code = 'GH' and sku in ('reports_sales_stock_30d', 'reports_all_30d');

create or replace function customer_report_figures(p jsonb)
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
  v_quiet timestamptz;
  v_out jsonb;
begin
  if v_business is null or v_from is null or v_to is null then
    raise exception 'business_id, from and to are needed';
  end if;
  if v_to < v_from then
    raise exception 'the period ends before it starts';
  end if;
  if v_to - v_from > 366 then
    raise exception 'a period can be at most a year';
  end if;
  if v_place is not null and not exists (select 1 from location where id = v_place and business_id = v_business) then
    raise exception 'that place is not part of this business';
  end if;
  v_start := v_from::timestamptz;
  v_end := (v_to + 1)::timestamptz;
  -- Inactive means no sale in the 90 days up to the end of the period.
  v_quiet := v_end - interval '90 days';

  with
  sales as (
    select t.id, t.customer_id, t.earned_at, t.total
      from commercial_transaction t
     where t.business_id = v_business
       and t.earned_at < v_end
       and t.status not in ('draft', 'cancelled', 'reversed')
       and (v_place is null or t.location_id = v_place)
  ),
  in_period as (
    select * from sales where earned_at >= v_start
  ),
  per_customer as (
    select s.customer_id,
           min(s.earned_at) as first_at,
           max(s.earned_at) as last_at
      from sales s
     where s.customer_id is not null
     group by s.customer_id
  ),
  buying as (
    select distinct customer_id from in_period where customer_id is not null
  ),
  top as (
    select c.display_name as name, round(sum(s.total), 2) as amount, count(*)::int as n
      from in_period s
      join customer c on c.id = s.customer_id and c.business_id = v_business
     group by c.id, c.display_name
     order by 2 desc, 3 desc, 1
     limit 5
  )
  select jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'sales', (select count(*) from in_period)::int,
    'sales_with_customer', (select count(*) from in_period where customer_id is not null)::int,
    'buying', (select count(*) from buying)::int,
    'new', (select count(*) from per_customer pc join buying b on b.customer_id = pc.customer_id where pc.first_at >= v_start)::int,
    'returning', (select count(*) from per_customer pc join buying b on b.customer_id = pc.customer_id where pc.first_at < v_start)::int,
    'inactive_90', (select count(*) from per_customer pc where pc.last_at < v_quiet)::int,
    'on_record', (select count(*) from customer c where c.business_id = v_business)::int,
    'top', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'amount', amount, 'count', n)) from top), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$fn$;

revoke all on function customer_report_figures(jsonb) from public, anon, authenticated;
grant execute on function customer_report_figures(jsonb) to service_role;
