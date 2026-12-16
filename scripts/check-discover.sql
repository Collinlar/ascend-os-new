-- Run only against a local migrated test database. No fixtures persist.
begin;
do $$
declare
  biz uuid := gen_random_uuid();
  product uuid := gen_random_uuid();
  service uuid := gen_random_uuid();
  card uuid := gen_random_uuid();
  listing uuid;
begin
  insert into business(id,name,shop_slug) values(biz,'Discovery fixture','fixture-'||left(biz::text,8));
  insert into location(business_id,name,city) values(biz,'Main','Accra');
  insert into entitlement(business_id,product_set_key,source,status,grant_reason)
    values(biz,'shop','free_start','active','test'),(biz,'services','free_start','active','test');
  insert into catalogue_item(id,business_id,kind,name,base_price,category,service_attributes)
    values(product,biz,'product','Test rice',40,'Rice',null),
          (service,biz,'service','Wedding photos',null,'Photography','{"booking_model":"quote_first"}');
  insert into channel_listing(item_id,channel,visible,price_override) values(product,'shop',true,35);
  assert (select count(*)=1 and min(price)=35 from discover_supply where business_id=biz),'product only';
  insert into discover_preferences(business_id,changed_by,services) values(biz,gen_random_uuid(),true);
  assert (select count(*)=2 from discover_supply where business_id=biz),'service opted in';
  select listing_id into listing from discover_supply where item_id=service;
  assert discover_interact(card,listing,null,'click',replace(card::text,'-',''));
  assert not discover_interact(card,listing,null,'click',replace(card::text,'-',''));
  update catalogue_item set track_stock=true where id=product;
  assert not exists(select from discover_supply where item_id=product),'sold out';
  update discover_listing set status='pending_review' where id=listing;
  update catalogue_item set name='Edited' where id=service;
  assert not exists(select from discover_supply where business_id=biz),'appeal holds';
  update discover_listing set status='eligible' where id=listing;
  update discover_listing set status='suspended' where business_id=biz and item_id is null;
  assert not exists(select from discover_supply where business_id=biz),'business suspended';
  update discover_listing set status='eligible' where business_id=biz and item_id is null;
  update discover_preferences set services=false where business_id=biz;
  assert not exists(select from discover_supply where business_id=biz),'withdrawn';
end $$;
rollback;
