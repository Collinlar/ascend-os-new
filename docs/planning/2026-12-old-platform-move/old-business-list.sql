-- Run in the OLD AscendSME project's SQL Editor. It only reads.
-- Lists each business in use, with counts, and the status words the import
-- must translate. It shows business names, but no phones, emails or people.
with activity as (
  select business_id, created_at from public.invoices
  union all select business_id, created_at from public.receipts
  union all select business_id, created_at from public.bookings
  union all select business_id, created_at from public.shop_orders
  union all select business_id, created_at from public.user_products
), used as (
  select business_id, max(created_at)::date as last_activity from activity group by 1
), phones as (
  select id, right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9) as p from public.users
), paid as (
  select business_id, count(*) as n, sum(amount_ghs) as ghs
  from public.payment_transactions
  where lower(status) in ('success', 'successful', 'completed', 'paid') group by 1
)
select jsonb_pretty(jsonb_build_object(
  'in_use', (select jsonb_agg(jsonb_build_object(
      'business', b.business_name,
      'last_activity', u.last_activity,
      'products', (select count(*) from public.user_products x where x.business_id = b.id),
      'services', (select count(*) from public.booking_services x where x.business_id = b.id),
      'customers', (select count(*) from public.customers x where x.business_id = b.id),
      'crm_profiles', (select count(*) from public.crm_profiles x where x.business_id = b.id),
      'invoices', (select count(*) from public.invoices x where x.business_id = b.id),
      'receipts', (select count(*) from public.receipts x where x.business_id = b.id),
      'orders', (select count(*) from public.shop_orders x where x.business_id = b.id),
      'bookings', (select count(*) from public.bookings x where x.business_id = b.id),
      'staff', (select count(*) from public.staff_members x where x.business_id = b.id),
      'shop_link', (select max(s.slug) from public.shops s where s.business_id = b.id and s.is_published),
      'phone_shared_with_another_user', length(ph.p) = 9 and exists (
          select 1 from phones o where o.p = ph.p and o.id <> ph.id)
    ) order by u.last_activity desc)
    from used u join public.businesses b on b.id = u.business_id left join phones ph on ph.id = b.user_id),
  'plans_not_yet_ended', (select jsonb_agg(jsonb_build_object(
      'business', b.business_name, 'plan', t.tier_code, 'ends', s.current_period_end::date,
      'in_use', exists (select 1 from used u where u.business_id = b.id),
      'payments_that_went_through', coalesce(p.n, 0), 'total_paid_ghs', coalesce(p.ghs, 0),
      'linked_to_a_paystack_subscription', s.paystack_subscription_code is not null))
    from public.subscriptions s join public.subscription_tiers t on t.id = s.tier_id
    join public.businesses b on b.id = s.business_id left join paid p on p.business_id = b.id
    where s.status = 'active' and s.current_period_end > now()),
  'escrow', (select jsonb_agg(jsonb_build_object('status', status, 'ghs', amount_ghs,
      'funded', funded_at is not null, 'released', released_at is not null, 'refunded', refunded_at is not null))
    from public.service_escrow),
  'words_to_translate', (select jsonb_object_agg(k, v) from (
      select k, jsonb_object_agg(w, n) as v from (
        select 'product type' as k, coalesce(type, 'none') as w, count(*) as n from public.user_products group by 2
        union all select 'invoice status', coalesce(status, 'none'), count(*) from public.invoices group by 2
        union all select 'proforma status', coalesce(status, 'none'), count(*) from public.proforma_invoices group by 2
        union all select 'receipt method', coalesce(payment_method, 'none'), count(*) from public.receipts group by 2
        union all select 'order status', coalesce(status, 'none'), count(*) from public.shop_orders group by 2
        union all select 'order payment', coalesce(payment_status, 'none'), count(*) from public.shop_orders group by 2
        union all select 'booking status', coalesce(status, 'none'), count(*) from public.bookings group by 2
        union all select 'staff role', coalesce(role, 'none'), count(*) from public.staff_members group by 2
        union all select 'plan payment status', coalesce(status, 'none'), count(*) from public.payment_transactions group by 2
      ) a group by k) c)
)) as old_businesses;
