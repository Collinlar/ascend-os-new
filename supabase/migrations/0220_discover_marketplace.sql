-- Preserve existing Shop participation. Services require an explicit decision.
create table discover_preferences (
  business_id uuid primary key references business(id) on delete cascade,
  products boolean not null default true,
  services boolean not null default false,
  changed_by uuid not null,
  changed_at timestamptz not null default now()
);
alter table discover_preferences enable row level security;

create table discover_search_event (
  id uuid primary key,
  occurred_at timestamptz not null default now(),
  intent text not null,
  has_query boolean not null,
  has_area boolean not null,
  results integer not null
);
alter table discover_search_event enable row level security;

-- Shared candidate set for refresh and live serving. Never infer a service
-- from a product channel row, or publish an archived offering.
create function discover_candidates(p_business uuid)
returns table(item_id uuid, category text)
language sql stable set search_path = public, pg_temp as $$
  with caps as materialized (select capability_key from business_capabilities(p_business))
  select i.id, canonical_category(i.category)
  from catalogue_item i
  left join discover_preferences p on p.business_id=i.business_id
  left join channel_listing cl on cl.item_id=i.id and cl.channel='shop'
  where i.business_id=p_business and i.active and nullif(trim(i.name),'') is not null
    and case when i.kind='service' then
      p.services and exists(select from caps where capability_key='services.bookings')
      and coalesce(i.service_attributes->>'archived','false')='false'
      and (i.base_price >= 0 or i.service_attributes->>'booking_model'='quote_first')
    else coalesce(p.products,true) and cl.visible and coalesce(cl.price_override,i.base_price)>=0
      and exists(select from caps where capability_key='shop.storefront') end
$$;

create or replace function refresh_discover_listings(p_business uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_city text;
  ids uuid[];
begin
  select city into v_city from location where business_id=p_business and active order by created_at limit 1;
  select array_agg(item_id) into ids from discover_candidates(p_business);
  update discover_listing set status='withdrawn'
    where business_id=p_business and status='eligible'
      and (ids is null or (item_id is not null and not (item_id=any(ids))));
  if ids is null then return; end if;

  insert into discover_listing(business_id,item_id,status,city)
    values(p_business,null,'eligible',v_city)
    on conflict (business_id) where item_id is null do update set status='eligible',city=excluded.city
      where discover_listing.status='withdrawn' or discover_listing.status='eligible';
  insert into discover_listing(business_id,item_id,status,city,category)
    select p_business,c.item_id,'eligible',v_city,c.category from discover_candidates(p_business) c
    on conflict (business_id,item_id) do update set status='eligible',city=excluded.city,category=excluded.category
      where discover_listing.status in ('eligible','withdrawn');
  insert into entitlement(business_id,product_set_key,source,status,grant_reason)
    select p_business,'discover','free_start','active','eligible public offerings'
    where not exists(select from entitlement where business_id=p_business and product_set_key='discover');
end $$;

create or replace function discover_refresh_from_entitlement()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.product_set_key in ('shop','services') then perform refresh_discover_listings(new.business_id); end if;
  return null;
end $$;

create function discover_preferences_changed() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  perform refresh_discover_listings(new.business_id);
  return new;
end $$;
create trigger discover_preference_update after insert or update on discover_preferences
  for each row execute function discover_preferences_changed();

-- A service-role-only view. Public responses are further narrowed by search.
create view discover_supply with (security_invoker=true) as
select l.id listing_id, root.id business_listing, b.id business_id, b.name business_name, b.shop_slug,
  s.logo_url, s.public_summary, i.id item_id, i.name item_name,
  case when i.kind='service' then 'services' else 'products' end kind,
  coalesce(dc.label,nullif(trim(i.category),'')) category_label,
  coalesce(dc.slug,nullif(trim(i.category),'')) category,
  case when i.kind='service' then i.photo_url else coalesce(cl.media->>0,i.photo_url) end photo_url,
  case when i.kind='service' then i.base_price else coalesce(cl.price_override,i.base_price) end price,
  i.kind='service' and coalesce(i.service_attributes->>'booking_model'='quote_first',false) quote,
  i.kind='service' and coalesce(i.service_attributes->>'price_mode'='from',false) starting,
  loc.city, loc.pickup, loc.delivery, loc.areas,
  ad.id campaign_id
from business b
join discover_listing root on root.business_id=b.id and root.item_id is null and root.status='eligible'
cross join lateral discover_candidates(b.id) c
join discover_listing l on l.business_id=b.id and l.item_id=c.item_id and l.status='eligible'
join catalogue_item i on i.id=c.item_id
left join channel_listing cl on cl.item_id=i.id and cl.channel='shop'
left join discover_category dc on dc.slug=c.category
left join shop_settings s on s.business_id=b.id
cross join lateral (
  with places as materialized (
    select id, city from location where business_id=b.id and active order by created_at limit 10
  ), stocked as (
    select * from places p where i.kind='service' or not i.track_stock or
      coalesce((select sum(quantity_on_hand) from stock_balance where location_id=p.id and item_id=i.id and variant_id is null),0)
      + coalesce((select sum(quantity_reserved) from stock_reserved where location_id=p.id and item_id=i.id and variant_id is null),0)>=1
  ), zones as (
    select a->>'name' area from jsonb_array_elements(case when jsonb_array_length(coalesce(s.delivery_areas,'[]'))=0 then '[{}]'::jsonb else s.delivery_areas end) a
    where coalesce((select id from places where id::text=a->>'place_id'),
      (select id from places where id=s.delivery_location_id),(select id from places limit 1)) in (select id from stocked)
  )
  select (select city from stocked limit 1) city,
    i.kind<>'service' and coalesce(s.pickup_enabled,true) and exists(select from stocked) pickup,
    i.kind<>'service' and coalesce(s.delivery_enabled,true) and exists(select from zones) delivery,
    case when i.kind<>'service' and coalesce(s.delivery_enabled,true)
      then array(select area from zones where nullif(trim(area),'') is not null) else '{}'::text[] end areas
  where exists(select from stocked)
) loc
left join lateral (
  select a.id from discover_campaign a
  where a.listing_id=l.id and a.business_id=b.id and a.status='running' and a.review_status='approved'
    and current_date between a.starts_at and coalesce(a.ends_at,current_date)
    and a.spent<a.budget and (a.daily_budget is null or campaign_spent_today(a.id)<a.daily_budget)
    and a.place_ids is null and a.radius_km is null and coalesce(cardinality(a.interests),0)=0
    and available_balance(b.id,'discover.click')>=a.cost_per_click
  order by a.starts_at,a.id limit 1
) ad on true
where b.status='active' and nullif(trim(b.name),'') is not null and nullif(trim(b.shop_slug),'') is not null
  and not has_restriction(b.id,'discover_listing')
  and case when i.kind='service' then
    case i.service_attributes->>'booking_model'
      when 'quote_first' then true
      when 'class_session' then exists(select from class_sessions(b.id,i.id) where seats_left>0 and starts_at>now())
      else exists(select from staff_availability av join business_membership m on m.id=av.membership_id
        where av.business_id=b.id and m.business_id=b.id and m.status='active'
        and (coalesce(i.service_attributes->'provider_ids','[]')='[]' or (i.service_attributes->'provider_ids') ? m.id::text)) end
    else not coalesce(s.paused,false) and (loc.pickup or loc.delivery) end;

revoke all on discover_supply,discover_preferences,discover_search_event from public,anon,authenticated;
grant select on discover_supply to service_role;
grant select,insert,update on discover_preferences to service_role;
grant select,insert on discover_search_event to service_role;
revoke all on function discover_candidates(uuid),discover_preferences_changed(),discover_search(text,text,text,integer),record_discover_click(jsonb) from public,anon,authenticated;
grant execute on function discover_candidates(uuid),record_discover_click(jsonb) to service_role;

-- A signed card can produce a single impression and a single click.
create table discover_receipt (
  card uuid not null,
  action text not null,
  created_at timestamptz not null default now(),
  primary key(card,action)
);
alter table discover_receipt enable row level security;
create function discover_interact(p_card uuid,p_listing uuid,p_campaign uuid,p_action text,p_ref text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_action not in ('impression','click') then return false; end if;
  insert into discover_receipt(card,action) values(p_card,p_action) on conflict do nothing;
  if not found then return false; end if;
  if p_campaign is not null then
    perform 1 from discover_campaign where id=p_campaign and listing_id=p_listing for update;
    if not found then return false; end if;
  end if;
  if not exists(select from discover_supply d where
    (d.listing_id=p_listing or (p_campaign is null and d.business_listing=p_listing))
    and (p_campaign is null or d.campaign_id=p_campaign)) then return false; end if;
  if p_action='click' then
    perform record_discover_click(jsonb_build_object('listing_id',p_listing,'campaign_id',p_campaign,'session_ref',p_ref));
  else
    insert into discover_event(listing_id,campaign_id,interaction,was_promoted)
      values(p_listing,p_campaign,'impression',p_campaign is not null);
  end if;
  return true;
end $$;
revoke all on function discover_interact(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function discover_interact(uuid,uuid,uuid,text,text) to service_role;
