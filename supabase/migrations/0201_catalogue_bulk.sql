-- 0201: bulk changes to the catalogue in one call (Products, Catalogue &
-- Setup spec v1.0, section 5.1).
--
-- The Products list can change the category, the Shop visibility or the
-- archived state of up to 5,000 products at once. Until now each product
-- was a separate call to update_catalogue_item or set_channel_listing, and
-- each one fired the Discover triggers (0046), which rebuild the listings
-- of the whole business. 300 products meant 300 full rebuilds: about ten
-- products a second, eight minutes for 5,000.
--
-- bulk_update_catalogue_items changes them in one statement, checks the
-- actor's permission once, and rebuilds Discover once at the end. The two
-- trigger functions are unchanged from 0046 except for one early return:
-- they stand aside while the setting ascend.discover_deferred is 'on',
-- which only this function sets, and only for its own transaction
-- (set_config(..., true)), so every other write still refreshes Discover
-- as before.
--
-- Same rules as editing one product:
--   category  nullif(trim(...), '') as update_catalogue_item does;
--   active    archive or bring back;
--   shop      as set_channel_listing does with only 'visible' sent: a new
--             listing takes the product's photo as its media, an existing
--             one keeps its price, description and media.
-- Prices are not changed here. Only products of the business are touched,
-- whatever ids are sent. Safe to run twice.

-- ---------------------------------------------------------------------------
-- The Discover triggers, able to stand aside for one bulk change.
-- (Latest definitions: 0046_discover_eligibility.sql.)
-- ---------------------------------------------------------------------------
create or replace function discover_refresh_from_item()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid;
begin
  -- 0201: a bulk change refreshes Discover once when it is done.
  if current_setting('ascend.discover_deferred', true) = 'on' then
    return null;
  end if;

  -- NEW does not exist on a delete and OLD does not exist on an insert.
  -- Reading the wrong one raises rather than returning null, so which row
  -- to read is decided by the operation and never by coalesce.
  if tg_op = 'DELETE' then
    v_business := old.business_id;
  else
    v_business := new.business_id;
  end if;

  perform refresh_discover_listings(v_business);
  return null;
end;
$$;

create or replace function discover_refresh_from_listing()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_item uuid;
  v_business uuid;
begin
  -- 0201: a bulk change refreshes Discover once when it is done.
  if current_setting('ascend.discover_deferred', true) = 'on' then
    return null;
  end if;

  if tg_op = 'DELETE' then
    v_item := old.item_id;
  else
    v_item := new.item_id;
  end if;

  select business_id into v_business from catalogue_item where id = v_item;
  if v_business is not null then
    perform refresh_discover_listings(v_business);
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- bulk_update_catalogue_items(p)
--   p.business_id          the business
--   p.actor_membership_id  who is changing them (needs catalogue.manage)
--   p.item_ids             up to 5,000 product ids
--   p.change               one of {"category": "Drinks" | ""},
--                          {"active": true | false}, {"shop_visible": true | false}
-- Returns {"changed": n}: how many of the business's products it reached.
-- ---------------------------------------------------------------------------
create or replace function bulk_update_catalogue_items(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_change jsonb := coalesce(p->'change', '{}'::jsonb);
  v_ids uuid[];
  v_count integer := 0;
begin
  if v_business is null then
    raise exception 'business_required';
  end if;
  if jsonb_typeof(p->'item_ids') is distinct from 'array' then
    raise exception 'item_ids_required';
  end if;
  select coalesce(array_agg(distinct x::uuid), '{}') into v_ids
  from jsonb_array_elements_text(p->'item_ids') as x;
  if cardinality(v_ids) = 0 then
    return jsonb_build_object('changed', 0);
  end if;
  if cardinality(v_ids) > 5000 then
    raise exception 'too_many_items';
  end if;
  if (select count(*) from jsonb_object_keys(v_change)) <> 1
     or not (v_change ? 'category' or v_change ? 'active' or v_change ? 'shop_visible') then
    raise exception 'one_change_required';
  end if;
  if v_change ? 'category' and length(trim(coalesce(v_change->>'category', ''))) > 60 then
    raise exception 'category_too_long';
  end if;
  if (v_change ? 'active' and jsonb_typeof(v_change->'active') <> 'boolean')
     or (v_change ? 'shop_visible' and jsonb_typeof(v_change->'shop_visible') <> 'boolean') then
    raise exception 'one_change_required';
  end if;

  -- Once for the whole change, as update_catalogue_item checks it for one.
  perform require_permission(nullif(p->>'actor_membership_id', '')::uuid, v_business, array['catalogue.manage']);

  perform set_config('ascend.discover_deferred', 'on', true);

  if v_change ? 'category' then
    update catalogue_item
    set category = nullif(trim(coalesce(v_change->>'category', '')), ''),
        updated_at = now()
    where business_id = v_business
      and id = any(v_ids);
    get diagnostics v_count = row_count;
  elsif v_change ? 'active' then
    update catalogue_item
    set active = (v_change->>'active')::boolean,
        updated_at = now()
    where business_id = v_business
      and id = any(v_ids);
    get diagnostics v_count = row_count;
  else
    insert into channel_listing (item_id, channel, visible, media)
    select ci.id,
           'shop',
           (v_change->>'shop_visible')::boolean,
           case when ci.photo_url is null then '[]'::jsonb
                else jsonb_build_array(ci.photo_url) end
    from catalogue_item ci
    where ci.business_id = v_business
      and ci.id = any(v_ids)
    on conflict (item_id, channel) do update
    set visible = excluded.visible;
    get diagnostics v_count = row_count;
  end if;

  perform set_config('ascend.discover_deferred', 'off', true);
  perform refresh_discover_listings(v_business);

  return jsonb_build_object('changed', v_count);
end;
$$;

revoke all on function bulk_update_catalogue_items(jsonb) from public, anon, authenticated;
grant execute on function bulk_update_catalogue_items(jsonb) to service_role;
