-- 0228: Control Center counts a sale wherever it happened (Collins, 21 Dec).
--
-- 0124 judged a business only by till sales, so a business selling through
-- its Shop, taking bookings or issuing invoices showed as "never sold". A
-- sale now is any of:
--   till       a completed till sale (a refund's own row is not a sale)
--   shop       a Shop order the business accepted (not pending, cancelled
--              or refunded)
--   services   a booking confirmed, in progress or done
--   documents  an invoice or receipt issued (not a draft, cancelled or
--              replaced), and not the receipt of a till sale, Shop order
--              or booking, which is that sale's paper
--
-- control_center_sale_events() is that list, for the server only (it is not
-- a view, so it is never readable through the public API). The two 0124
-- functions keep their names and use it; control_center_businesses also
-- says which ways each business sells (channels), so its return type
-- changes and it is dropped and made again.
--
-- Reads: sale (0007), shop_order (0029), service_booking, document,
-- catalogue_item, entitlement, business.

create or replace function control_center_sale_events()
returns table (business_id uuid, at timestamptz, channel text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.business_id, s.occurred_at, 'till'
  from sale s
  where s.status in ('completed', 'reversed') and s.reversal_of is null
  union all
  select o.business_id, o.placed_at, 'shop'
  from shop_order o
  where o.status in ('confirmed', 'preparing', 'ready', 'out_for_delivery', 'fulfilled')
  union all
  select b.business_id, b.created_at, 'services'
  from service_booking b
  where b.status in ('confirmed', 'in_progress', 'completed')
  union all
  select d.business_id, d.issued_at, 'documents'
  from document d
  where d.type in ('invoice', 'receipt')
    and d.issued_at is not null
    and d.status not in ('draft', 'cancelled', 'superseded')
    -- A receipt the till, the Shop or a booking made is that sale's paper,
    -- already counted above.
    and (d.source_entity_type is null or d.source_entity_type not in ('sale', 'shop_order', 'service_booking'));
$$;

create or replace function control_center_figures()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with ev as (select * from control_center_sale_events())
  select jsonb_build_object(
    'businesses', (select count(*) from business),
    'new_7d', (select count(*) from business where created_at >= now() - interval '7 days'),
    'with_products', (select count(distinct business_id) from catalogue_item where active),
    'first_sale', (select count(distinct business_id) from ev),
    'sold_7d', (select count(distinct business_id) from ev where at >= now() - interval '7 days'),
    'sold_7d_by_channel', coalesce((
      select jsonb_object_agg(channel, n)
      from (
        select channel, count(distinct business_id) as n
        from ev
        where at >= now() - interval '7 days'
        group by channel
      ) c
    ), '{}'::jsonb),
    'by_product', coalesce((
      select jsonb_object_agg(product_set_key, n)
      from (
        select product_set_key, count(distinct business_id) as n
        from entitlement
        where status in ('active', 'grace') and product_set_key is not null
        group by product_set_key
      ) x
    ), '{}'::jsonb)
  );
$$;

drop function if exists control_center_businesses(text, text, int);

create function control_center_businesses(
  p_stage text default null,
  p_search text default null,
  p_limit int default 100
)
returns table (
  business_id uuid,
  name text,
  created_at timestamptz,
  status text,
  products int,
  last_sale_at timestamptz,
  sales_7d int,
  product_sets text[],
  stage text,
  channels text[]
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with ev as (select * from control_center_sale_events()),
  per as (
    select
      ev.business_id,
      max(ev.at) as last_sale_at,
      count(*) filter (where ev.at >= now() - interval '7 days')::int as sales_7d,
      array_agg(distinct ev.channel order by ev.channel) as channels
    from ev
    group by ev.business_id
  ),
  b as (
    select
      bz.id,
      bz.name,
      bz.created_at,
      bz.status::text as status,
      (select count(*)::int from catalogue_item ci where ci.business_id = bz.id and ci.active) as products,
      per.last_sale_at,
      coalesce(per.sales_7d, 0) as sales_7d,
      coalesce((
        select array_agg(distinct e.product_set_key::text order by e.product_set_key::text)
        from entitlement e
        where e.business_id = bz.id and e.status in ('active', 'grace') and e.product_set_key is not null
      ), '{}'::text[]) as product_sets,
      coalesce(per.channels, '{}'::text[]) as channels
    from business bz
    left join per on per.business_id = bz.id
    where p_search is null or bz.name ilike '%' || p_search || '%'
  ),
  staged as (
    select b.*,
      case
        when b.sales_7d > 0 then 'active'
        when b.last_sale_at is not null then 'first_sale'
        when b.products > 0 then 'added_products'
        else 'signed_up'
      end as stage
    from b
  )
  select id, name, created_at, status, products, last_sale_at, sales_7d, product_sets, stage, channels
  from staged
  where p_stage is null or staged.stage = p_stage
  order by created_at desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
$$;

revoke all on function control_center_sale_events() from public, anon, authenticated;
revoke all on function control_center_figures() from public, anon, authenticated;
revoke all on function control_center_businesses(text, text, int) from public, anon, authenticated;
grant execute on function control_center_sale_events() to service_role;
grant execute on function control_center_figures() to service_role;
grant execute on function control_center_businesses(text, text, int) to service_role;
