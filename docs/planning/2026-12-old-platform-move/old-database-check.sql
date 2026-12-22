-- Run in the OLD AscendSME project's SQL Editor. It only reads.
-- It returns table names, columns and counts. No names, phones or emails.
with digits as (
  select u.id, u.user_type,
         right(regexp_replace(coalesce(to_jsonb(u)->>'phone', ''), '\D', '', 'g'), 9) as own
  from public.users u
), biz as (
  select b.id, b.user_id,
         right(regexp_replace(coalesce(to_jsonb(b)->>'business_phone', ''), '\D', '', 'g'), 9) as biz_phone,
         (select max(right(regexp_replace(coalesce(to_jsonb(s)->>'whatsapp_number', ''), '\D', '', 'g'), 9))
            from public.shops s where s.business_id = b.id) as shop_phone,
         (exists (select 1 from public.invoices x where x.business_id = b.id)
          or exists (select 1 from public.receipts x where x.business_id = b.id)
          or exists (select 1 from public.bookings x where x.business_id = b.id)
          or exists (select 1 from public.shop_orders x where x.business_id = b.id)
          or exists (select 1 from public.user_products x where x.business_id = b.id)) as used
  from public.businesses b
), owners as (
  select d.id, d.own, bool_or(b.used) as used,
         bool_or(length(b.biz_phone) = 9 or length(b.shop_phone) = 9) as other_phone
  from digits d join biz b on b.user_id = d.id
  group by d.id, d.own
)
select jsonb_pretty(jsonb_build_object(
  'owners', (select jsonb_build_object(
      'all', count(*),
      'with_own_phone', count(*) filter (where length(own) = 9),
      'only_a_business_or_shop_phone', count(*) filter (where length(own) < 9 and other_phone),
      'no_phone_anywhere', count(*) filter (where length(own) < 9 and not coalesce(other_phone, false)),
      'no_phone_anywhere_but_business_in_use', count(*) filter (where length(own) < 9 and not coalesce(other_phone, false) and used)
    ) from owners),
  'phones_shared_by_several_users', (select count(*) from (
      select own from digits where length(own) = 9 group by own having count(*) > 1) x),
  'user_types', (select jsonb_object_agg(t, n) from (
      select coalesce(user_type, 'none') t, count(*) n from digits group by 1) x),
  'businesses', (select jsonb_build_object('all', count(*), 'in_use', count(*) filter (where used)) from biz),
  'owners_with_several_businesses', (select count(*) from (
      select user_id from biz group by user_id having count(*) > 1) x),
  'plans', (select jsonb_agg(jsonb_build_object('plan', tier_code, 'status', status, 'not_yet_ended', running, 'businesses', n)) from (
      select t.tier_code, s.status, s.current_period_end > now() as running, count(distinct s.business_id) n
      from public.subscriptions s join public.subscription_tiers t on t.id = s.tier_id group by 1, 2, 3) x),
  'tables', (select jsonb_object_agg(c.relname, jsonb_build_object(
      'rows', (xpath('/row/n/text()', query_to_xml(
        format('select count(*) as n from public.%I', c.relname), false, true, '')))[1]::text::bigint,
      'columns', (select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ', ' order by a.attnum)
                  from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped)))
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')),
  'files', (select jsonb_object_agg(bucket_id, n) from (
      select bucket_id, count(*) n from storage.objects group by bucket_id) x)
)) as old_database;
