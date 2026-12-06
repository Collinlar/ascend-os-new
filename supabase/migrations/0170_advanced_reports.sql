-- ---------------------------------------------------------------------------
-- 0170  Advanced reports, the first one (round 8, R2)
--
-- The Advanced Reporting addendum, section 3 and its gates. Advanced reports
-- answer one business question each, are bought on purpose, and never hide a
-- business's own records: basic reports, raw exports and expiry warnings stay
-- free (0169).
--
-- 1. Three ways to buy, as drawn (Ghana price tests, not approved prices):
--      report_single            GHS 10, one report (a pack of one report unit)
--      reports_sales_stock_30d  GHS 35, Sales & Stock Intelligence, 30 days
--      reports_all_30d          GHS 80, Complete Business Intelligence, 30 days
--    section is null, so none appears in Add to your business; they are sold
--    from Reports. The passes are 'coming' until their reports exist (R3):
--    only one of the five Sales & Stock reports is built here, and nothing is
--    sold that cannot be delivered (addendum gate 18).
-- 2. usage_pack takes a fourth capability, report_run, and
--    settle_ascend_order (0156, copied whole) creates it on payment.
-- 3. report_run: one report made for a business, a place and a period, with
--    its figures and coverage kept, so a report stays readable after a pass
--    ends. The same report, place and period on the same day is reopened,
--    never charged twice (gate 1). A report that fails is never written, and
--    the unit it would have used goes back in the same transaction (gate 2).
-- 4. report_coverage(p): what the records can support, free to see. Unknown
--    is never shown as zero; tills holding unsent sales are named (gate 4).
-- 5. slow_stock_figures(p): Slow and non-moving stock, read only. A product
--    that ran out is "was out of stock, not slow"; a product with batches
--    expiring or expired is "check expiry dates first", never suggested for
--    sale (gate 12); a product added in the last 60 days is too new to judge.
-- 6. make_report_run(p): checks the pass or uses a unit, works the figures
--    out and keeps them.
-- 7. catalogue_item.do_not_reorder and set_do_not_reorder(p): the free action
--    from the report. reorder_suggestions (0135, copied whole) leaves those
--    products out. Nothing else changes: they can still be sold and restocked
--    by hand.
--
-- Tables and columns read (checked against 0001 to 0169):
--   price_book_entry (0065, 0149, 0154), product_set, capability,
--   product_set_capability (0005, 0158), usage_pack, usage_entry (0156),
--   entitlement (0005), commercial_transaction (earned_at 0116),
--   transaction_line, catalogue_item (average_cost, created_at, kind,
--   track_stock), stock_balance, stock_movement (signed quantity, 0002),
--   location, device_registration (pending_transaction_count, label),
--   expiry_report(uuid, int) (0137), receivables_aging(uuid) (0102),
--   require_permission (0081), use_pack_unit (0156), audit_log.
-- ---------------------------------------------------------------------------

-- 1. The three ways to buy ---------------------------------------------------

insert into product_set (key, name, description) values
  ('reports_sales_stock', 'Sales & Stock Intelligence', 'The five Sales & Stock reports, refreshed any time for 30 days.'),
  ('reports_all', 'Complete Business Intelligence', 'Every released advanced report for 30 days.')
on conflict (key) do update set name = excluded.name, description = excluded.description;

insert into capability (key, name, owning_domain, class, description) values
  ('intelligence.reports_sales_stock', 'Sales & Stock reports', 'intelligence', 'optional', 'Advanced stock and sales reports, any time for 30 days'),
  ('intelligence.reports_all', 'All advanced reports', 'intelligence', 'optional', 'Every released advanced report, any time for 30 days')
on conflict (key) do update set name = excluded.name, owning_domain = excluded.owning_domain,
  class = excluded.class, description = excluded.description;

insert into product_set_capability (product_set_key, capability_key, embedded) values
  ('reports_sales_stock', 'intelligence.reports_sales_stock', false),
  ('reports_all', 'intelligence.reports_all', false),
  ('reports_all', 'intelligence.reports_sales_stock', false)
on conflict (product_set_key, capability_key) do update set embedded = excluded.embedded;

insert into price_book_entry (country_code, sku, name, kind, amount, currency_code, duration_days, capacity,
                              section, blurb, offer_mode, product_set_key, sort, active,
                              terms, free_alternative, free_alternative_href, delivery)
values
  ('GH', 'report_single', 'One advanced report', 'capacity', 10, 'GHS', null, '{"report_run": 1}',
   null, 'One report, for one place and the last 90 days', 'buy', null, 90, true,
   array['Reports you get stay readable after the pass ends.',
         'If a report fails or we got something wrong, it is fixed at no charge.',
         'Your records, basic reports and raw exports stay free.'],
   'Keep using basic reports', '/reports', 'switches_on'),
  ('GH', 'reports_sales_stock_30d', 'Sales & Stock Intelligence, 30 days', 'duration_pass', 35, 'GHS', 30, null,
   null, 'All 5 reports, refresh any time for 30 days', 'coming', 'reports_sales_stock', 91, true,
   array['Reports you get stay readable after the pass ends.',
         'If a report fails or we got something wrong, it is fixed at no charge.',
         'Your records, basic reports and raw exports stay free.',
         'Nothing renews by itself.'],
   'Keep using basic reports', '/reports', 'switches_on'),
  ('GH', 'reports_all_30d', 'Complete Business Intelligence, 30 days', 'duration_pass', 80, 'GHS', 30, null,
   null, 'Every released report for 30 days', 'coming', 'reports_all', 92, true,
   array['Reports you get stay readable after the pass ends.',
         'If a report fails or we got something wrong, it is fixed at no charge.',
         'Your records, basic reports and raw exports stay free.',
         'Nothing renews by itself.'],
   'Keep using basic reports', '/reports', 'switches_on')
on conflict (country_code, sku) do update
  set name = excluded.name, kind = excluded.kind, amount = excluded.amount, duration_days = excluded.duration_days,
      capacity = excluded.capacity, section = excluded.section, blurb = excluded.blurb,
      offer_mode = excluded.offer_mode, product_set_key = excluded.product_set_key, sort = excluded.sort,
      active = excluded.active, terms = excluded.terms, free_alternative = excluded.free_alternative,
      free_alternative_href = excluded.free_alternative_href, delivery = excluded.delivery;

-- 2. A report unit is a pack capability -------------------------------------

alter table usage_pack drop constraint if exists usage_pack_capability_check;
alter table usage_pack add constraint usage_pack_capability_check
  check (capability in ('smart_setup', 'whatsapp_sends', 'sms_sends', 'report_run'));

-- 3. Reports made -------------------------------------------------------------

create table if not exists report_run (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  location_id uuid references location(id),
  report_key text not null check (report_key ~ '^[a-z_]{2,40}$'),
  version int not null default 1,
  period_start date not null,
  period_end date not null,
  made_on date not null,
  figures jsonb not null,
  coverage jsonb not null default '{}'::jsonb,
  paid_by text not null check (paid_by in ('unit', 'pass')),
  pass_key text references product_set(key),
  created_by uuid references business_membership(id),
  created_at timestamptz not null default now(),
  check (period_end >= period_start)
);
create unique index if not exists report_run_one_a_day
  on report_run (business_id, report_key, coalesce(location_id, '00000000-0000-0000-0000-000000000000'::uuid),
                 period_start, period_end, version, made_on);
create index if not exists report_run_business on report_run (business_id, created_at desc);
alter table report_run enable row level security;

-- 7 (column first, the functions below read it). -----------------------------

alter table catalogue_item add column if not exists do_not_reorder boolean not null default false;

-- 4. What the records can support ---------------------------------------------

create or replace function report_coverage(p jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_place uuid := nullif(p->>'location_id', '')::uuid;
  v_to date := coalesce(nullif(p->>'as_of', '')::date, current_date);
  v_from date;
  v_start timestamptz;
  v_end timestamptz;
  v_out jsonb;
begin
  if v_business is null then
    raise exception 'business_id is needed';
  end if;
  if v_place is not null and not exists (select 1 from location where id = v_place and business_id = v_business) then
    raise exception 'that place is not part of this business';
  end if;
  v_from := v_to - 89;
  v_start := v_from::timestamptz;
  v_end := (v_to + 1)::timestamptz;

  with
  sales as (
    select t.id, t.customer_id, t.earned_at
      from commercial_transaction t
     where t.business_id = v_business
       and t.earned_at >= v_start and t.earned_at < v_end
       and t.status not in ('draft', 'cancelled', 'reversed')
       and (v_place is null or t.location_id = v_place)
  ),
  lines as (
    select l.item_id from transaction_line l join sales s on s.id = l.transaction_id
  ),
  places as (
    select l.id from location l where l.business_id = v_business and l.active and (v_place is null or l.id = v_place)
  ),
  products as (
    select ci.id, ci.track_stock, ci.average_cost
      from catalogue_item ci
     where ci.business_id = v_business and ci.active and ci.kind = 'product'
  ),
  on_hand as (
    select b.item_id, sum(b.quantity_on_hand) as qty
      from stock_balance b
     where b.business_id = v_business and b.location_id in (select id from places)
     group by b.item_id
  ),
  unsent as (
    select coalesce(d.label, 'A till') as label, d.pending_transaction_count as n
      from device_registration d
     where d.business_id = v_business and d.status = 'active' and d.pending_transaction_count > 0
       and (v_place is null or d.location_id = v_place)
  )
  select jsonb_build_object(
    'from', v_from, 'to', v_to,
    'sales', (select count(*) from sales)::int,
    'sales_with_customer', (select count(*) from sales where customer_id is not null)::int,
    'lines', (select count(*) from lines)::int,
    'lines_with_product', (select count(*) from lines where item_id is not null)::int,
    'first_sale_at', (select min(t.earned_at) from commercial_transaction t
                       where t.business_id = v_business and t.earned_at is not null
                         and t.status not in ('draft', 'cancelled', 'reversed')
                         and (v_place is null or t.location_id = v_place)),
    'products', (select count(*) from products)::int,
    'products_tracked', (select count(*) from products where track_stock)::int,
    'products_in_stock', (select count(*) from products pr join on_hand h on h.item_id = pr.id where pr.track_stock and h.qty > 0)::int,
    'products_with_cost', (select count(*) from products where average_cost > 0)::int,
    'tracked_with_cost', (select count(*) from products where track_stock and average_cost > 0)::int,
    'movements', (select count(*) from stock_movement m
                   where m.business_id = v_business and m.location_id in (select id from places)
                     and m.occurred_at >= v_start and m.occurred_at < v_end)::int,
    'open_invoices', (select count(*) from receivables_aging(v_business) r where v_place is null or r.location_id = v_place)::int,
    'unsent', coalesce((select jsonb_agg(jsonb_build_object('label', label, 'count', n) order by label) from unsent), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$fn$;

-- 5. Slow and non-moving stock -------------------------------------------------
--
-- Over the 90 days to as_of, for one place or every place together:
--   on hand now (stock_balance), last sold (within the last year), units sold
--   in 90 and 60 days, and money tied up at average cost.
--   Listed: in stock now, older than 60 days, and either not sold in 60 days
--   or holding more than 180 days of stock at the 90-day pace.
--   "Was out of stock": the running balance, worked back from now through
--   the movements, reached zero in the last 60 days.
--   What to check, first match wins:
--     check_expiry  a batch here expires within 30 days or has expired
--     was_out       not sold in 60 days, but it ran out in that time
--     stop          not sold in 90 days
--     price         sold 61 to 90 days ago, not since
--     front         still selling, but far slower than the stock held

create or replace function slow_stock_figures(p jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_place uuid := nullif(p->>'location_id', '')::uuid;
  v_to date := coalesce(nullif(p->>'as_of', '')::date, current_date);
  v_from date;
  v_start timestamptz;
  v_end timestamptz;
  v_60 timestamptz;
  v_out jsonb;
begin
  if v_business is null then
    raise exception 'business_id is needed';
  end if;
  if v_place is not null and not exists (select 1 from location where id = v_place and business_id = v_business) then
    raise exception 'that place is not part of this business';
  end if;
  v_from := v_to - 89;
  v_start := v_from::timestamptz;
  v_end := (v_to + 1)::timestamptz;
  v_60 := v_end - interval '60 days';

  with
  places as (
    select l.id from location l where l.business_id = v_business and l.active and (v_place is null or l.id = v_place)
  ),
  items as (
    select ci.id, ci.name, ci.average_cost, ci.created_at, ci.do_not_reorder
      from catalogue_item ci
     where ci.business_id = v_business and ci.active and ci.track_stock and ci.kind = 'product'
  ),
  on_hand as (
    select b.item_id, sum(b.quantity_on_hand) as qty
      from stock_balance b
     where b.business_id = v_business and b.location_id in (select id from places)
     group by b.item_id
  ),
  sold as (
    select l.item_id,
           max(t.earned_at) as last_sold,
           coalesce(sum(l.quantity) filter (where t.earned_at >= v_start), 0) as q90,
           coalesce(sum(l.quantity) filter (where t.earned_at >= v_60), 0) as q60
      from transaction_line l
      join commercial_transaction t on t.id = l.transaction_id
     where t.business_id = v_business
       and t.earned_at >= v_end - interval '365 days' and t.earned_at < v_end
       and t.status not in ('draft', 'cancelled', 'reversed')
       and (v_place is null or t.location_id = v_place)
       and l.item_id is not null
     group by l.item_id
  ),
  mv as (
    select m.id, m.item_id, m.occurred_at, m.quantity
      from stock_movement m
     where m.business_id = v_business and m.location_id in (select id from places)
       and m.occurred_at >= v_60 and m.occurred_at < v_end
  ),
  -- The balance just after each movement: now, less every later movement.
  after_each as (
    select mv.item_id,
           coalesce(h.qty, 0) - coalesce(sum(mv.quantity) over (partition by mv.item_id order by mv.occurred_at desc, mv.id desc
                                                               rows between unbounded preceding and 1 preceding), 0) as bal
      from mv left join on_hand h on h.item_id = mv.item_id
  ),
  -- And the balance 60 days ago: now, less every movement since.
  before_all as (
    select mv.item_id, coalesce(max(h.qty), 0) - sum(mv.quantity) as bal
      from mv left join on_hand h on h.item_id = mv.item_id
     group by mv.item_id
  ),
  ran_out as (
    select item_id from after_each where bal <= 0
    union
    select item_id from before_all where bal <= 0
  ),
  expiring as (
    select distinct e.item_id from expiry_report(v_business, 30) e
     where e.quantity > 0 and e.location_id in (select id from places)
  ),
  judged as (
    select i.id, i.name, i.do_not_reorder,
           coalesce(h.qty, 0) as on_hand,
           s.last_sold,
           coalesce(s.q90, 0) as q90,
           coalesce(s.q60, 0) as q60,
           case when i.average_cost > 0 then round(i.average_cost, 2) end as cost,
           case when i.average_cost > 0 then round(coalesce(h.qty, 0) * i.average_cost, 2) end as value,
           i.created_at >= v_60 as is_new,
           i.id in (select item_id from ran_out) as was_out,
           i.id in (select item_id from expiring) as expiring
      from items i
      left join on_hand h on h.item_id = i.id
      left join sold s on s.item_id = i.id
  ),
  listed as (
    select j.*,
           case
             when j.expiring then 'check_expiry'
             when j.q60 <= 0 and j.was_out then 'was_out'
             when j.q90 <= 0 then 'stop'
             when j.q60 <= 0 then 'price'
             else 'front'
           end as action
      from judged j
     where j.on_hand > 0 and not j.is_new
       and (j.q60 <= 0 or (j.q90 > 0 and j.on_hand / (j.q90 / 90.0) > 180))
  ),
  slow as (
    select * from listed where action <> 'was_out'
  ),
  ranked as (
    select value, row_number() over (order by value desc nulls last) as rn from slow where value is not null
  )
  select jsonb_build_object(
    'as_of', v_to, 'from', v_from, 'to', v_to, 'location_id', v_place,
    'not_sold_60', (select count(*) from judged where on_hand > 0 and not is_new and q60 <= 0 and not was_out)::int,
    'was_out', (select count(*) from listed where action = 'was_out')::int,
    'new_items', (select count(*) from judged where on_hand > 0 and is_new)::int,
    'in_stock', (select count(*) from judged where on_hand > 0)::int,
    'listed', (select count(*) from slow)::int,
    'tied_up', coalesce((select round(sum(value), 2) from slow), 0),
    'costed', (select count(*) from slow where value is not null)::int,
    'top_n', least(9, (select count(*) from ranked))::int,
    'top_share', case when coalesce((select sum(value) from ranked), 0) > 0
                      then round((select sum(value) from ranked where rn <= 9) / (select sum(value) from ranked), 4) end,
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
               'item_id', id, 'name', name, 'on_hand', on_hand, 'last_sold', last_sold,
               'sold_90', q90, 'cost', cost, 'value', value, 'action', action,
               'do_not_reorder', do_not_reorder)
             order by value desc nulls last, on_hand desc, name)
             from (select * from listed order by value desc nulls last, on_hand desc, name limit 200) x), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$fn$;

-- 6. Making a report -------------------------------------------------------------
--
-- p: { business_id, actor_membership_id, report_key, location_id (optional) }
-- Covered by a pass in force, else one report unit is used. Returns the run,
-- with existing: true when today's same report is reopened.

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
  v_version int;
  v_passes text[];
  v_pass text;
  v_run report_run%rowtype;
  v_id uuid := gen_random_uuid();
  v_used jsonb;
  v_figures jsonb;
  v_coverage jsonb;
begin
  perform require_permission(v_actor, v_business, array['reports.view']);
  -- The reports that exist, their version, and the passes that cover each.
  if v_key = 'slow_stock' then
    v_version := 1;
    v_passes := array['reports_sales_stock', 'reports_all'];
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
    v_used := use_pack_unit(jsonb_build_object('business_id', v_business, 'capability', 'report_run',
                                               'entity_type', 'report_run', 'entity_id', v_id));
    if not coalesce((v_used->>'used')::boolean, false) then
      raise exception 'not_covered';
    end if;
  end if;

  -- If working the figures out fails, the whole transaction goes back,
  -- the unit with it.
  v_figures := slow_stock_figures(jsonb_build_object('business_id', v_business, 'location_id', v_place, 'as_of', v_today));
  v_coverage := report_coverage(jsonb_build_object('business_id', v_business, 'location_id', v_place, 'as_of', v_today));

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

-- 7. Do not reorder ------------------------------------------------------------------
--
-- p: { business_id, actor_membership_id, item_ids: [uuid], value: boolean,
--      report_run_id (optional, recorded in the audit row) }

create or replace function set_do_not_reorder(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_value boolean := coalesce((p->>'value')::boolean, true);
  v_ids uuid[];
  v_changed int;
begin
  perform require_permission(v_actor, v_business, array['inventory.manage']);
  select coalesce(array_agg(distinct x::uuid), '{}') into v_ids
    from jsonb_array_elements_text(coalesce(p->'item_ids', '[]'::jsonb)) x;
  if cardinality(v_ids) = 0 then
    raise exception 'choose at least one product';
  end if;
  if cardinality(v_ids) > 500 then
    raise exception 'at most 500 products at a time';
  end if;
  if exists (select 1 from unnest(v_ids) i where not exists (select 1 from catalogue_item ci where ci.id = i and ci.business_id = v_business)) then
    raise exception 'a product is not part of this business';
  end if;

  update catalogue_item set do_not_reorder = v_value, updated_at = now()
   where business_id = v_business and id = any(v_ids) and do_not_reorder is distinct from v_value;
  get diagnostics v_changed = row_count;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, case when v_value then 'catalogue_item.do_not_reorder' else 'catalogue_item.reorder_again' end,
          'business', v_business,
          jsonb_build_object('item_ids', to_jsonb(v_ids), 'changed', v_changed,
                             'report_run_id', nullif(p->>'report_run_id', '')));

  return jsonb_build_object('changed', v_changed, 'asked', cardinality(v_ids));
end;
$fn$;

-- 2 (continued). settle_ascend_order as in 0156, with one change: report_run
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
       where k in ('smart_setup', 'whatsapp_sends', 'sms_sends', 'report_run') limit 1;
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

-- 7 (continued). reorder_suggestions as in 0135, with one change: a product
-- marked do not reorder is never suggested.

create or replace function reorder_suggestions(p_business uuid)
returns table (
  location_id uuid,
  item_id uuid,
  available numeric,
  low_at numeric,
  on_order numeric,
  reorder_quantity numeric,
  supplier_id uuid,
  unit_cost numeric
)
language sql stable security definer
set search_path = public, pg_temp
as $fn$
  with items as (
    select ci.id, ci.low_stock_threshold, ci.reorder_quantity, ci.preferred_supplier_id, ci.average_cost
      from catalogue_item ci
     where ci.business_id = p_business and ci.active and ci.track_stock and not ci.do_not_reorder
  ),
  places as (
    select l.id from location l where l.business_id = p_business and l.active
  ),
  marks as (
    select pm.location_id, pm.item_id, pm.low_at from place_low_mark pm where pm.business_id = p_business
  ),
  stock as (
    select m.location_id, m.item_id, sum(m.quantity) as available
      from stock_movement m
     where m.business_id = p_business
     group by m.location_id, m.item_id
  ),
  coming as (
    select o.location_id, l.item_id, sum(greatest(l.ordered - l.received, 0)) as qty
      from stock_order o join stock_order_line l on l.document_id = o.document_id
     where o.business_id = p_business and o.status = 'open'
     group by o.location_id, l.item_id
  ),
  due as (
    select pl.id as location_id, i.id as item_id, coalesce(s.available, 0) as available,
           coalesce(mk.low_at, i.low_stock_threshold) as low_at, coalesce(c.qty, 0) as on_order,
           i.reorder_quantity, i.preferred_supplier_id, i.average_cost,
           s.item_id is not null as held_here, mk.item_id is not null as own_mark
      from items i
      cross join places pl
      left join marks mk on mk.location_id = pl.id and mk.item_id = i.id
      left join stock s on s.location_id = pl.id and s.item_id = i.id
      left join coming c on c.location_id = pl.id and c.item_id = i.id
  )
  select d.location_id, d.item_id, d.available, d.low_at, d.on_order, d.reorder_quantity, d.preferred_supplier_id,
         coalesce(
           (select rl.unit_cost from stock_receipt r join stock_receipt_line rl on rl.receipt_id = r.id
             where r.business_id = p_business and r.supplier_id = d.preferred_supplier_id
               and rl.item_id = d.item_id and rl.unit_cost is not null
             order by r.received_at desc limit 1),
           round(d.average_cost, 2))
    from due d
   where d.low_at is not null
     and d.available + d.on_order <= d.low_at
     -- A place that never held the product is not asked to restock it,
     -- unless it has its own mark or the business has only the one place.
     and (d.held_here or d.own_mark or (select count(*) from places) = 1)
$fn$;

revoke all on function report_coverage(jsonb) from public, anon, authenticated;
revoke all on function slow_stock_figures(jsonb) from public, anon, authenticated;
revoke all on function make_report_run(jsonb) from public, anon, authenticated;
revoke all on function set_do_not_reorder(jsonb) from public, anon, authenticated;
revoke all on function settle_ascend_order(uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function reorder_suggestions(uuid) from public, anon, authenticated;
grant execute on function report_coverage(jsonb) to service_role;
grant execute on function slow_stock_figures(jsonb) to service_role;
grant execute on function make_report_run(jsonb) to service_role;
grant execute on function set_do_not_reorder(jsonb) to service_role;
grant execute on function settle_ascend_order(uuid, text, text, uuid) to service_role;
grant execute on function reorder_suggestions(uuid) to service_role;
