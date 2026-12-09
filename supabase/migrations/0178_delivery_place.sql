-- ---------------------------------------------------------------------------
-- 0178  Choose which shop sends deliveries
--
-- A delivery always went out from the business's first place (0144), so a
-- second shop could never send one: a Kumasi customer's delivery was taken
-- from Osu's stock and sat on Osu's figures. Now:
--
-- 1. shop_settings.delivery_location_id: the place deliveries go out from
--    when nothing more specific is set. Null means the first place, as
--    before, so nothing changes until the owner picks one.
-- 2. Each delivery area may name the place it is served from, as
--    "place_id" inside the area in shop_settings.delivery_areas (jsonb, so
--    no column change): [{ "name": "Asokwa", "fee": 25, "place_id": "..." }].
--    The settings route checks it is one of the business's open places.
-- 3. place_shop_order: a delivery's place is its area's place, else the
--    delivery place, else the first place, each only if it is an open place
--    of this business. Stock is then checked and held there, and the order,
--    its sale and its money belong to that place, as for a pickup.
--    Generated from 0144 (its latest definition) with one counted
--    substitution: the "else first place" branch. Its grants are kept.
--
-- Tables and columns read, beyond 0144: location (id, business_id, active,
-- created_at), shop_settings (delivery_areas, and the new
-- delivery_location_id).
-- ---------------------------------------------------------------------------

alter table shop_settings
  add column if not exists delivery_location_id uuid references location(id);

-- place_shop_order as in 0144, with one counted substitution.
create or replace function place_shop_order(p jsonb)
returns jsonb
language plpgsql security definer
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_client_ref text := p->>'client_ref';
  v_existing shop_order%rowtype;
  v_settings shop_settings%rowtype;
  v_fulfilment fulfilment_method := coalesce((p->>'fulfilment')::fulfilment_method, 'pickup');
  v_detail jsonb := coalesce(p->'delivery_detail', '{}'::jsonb);
  v_fee numeric(14,2) := 0;
  v_customer uuid;
  v_location uuid;
  v_order uuid;
  v_line jsonb;
  v_item record;
  v_variant item_variant%rowtype;
  v_variant_id uuid;
  v_description text;
  v_unit numeric(14,2);
  v_qty numeric(14,3);
  v_subtotal numeric(14,2) := 0;
  v_line_count int := 0;
  v_available numeric(14,3);
begin
  if v_client_ref is null then
    raise exception 'client_ref is required';
  end if;

  select * into v_existing from shop_order where client_ref = v_client_ref and business_id = v_business;
  if found then
    return jsonb_build_object('order_id', v_existing.id, 'duplicate', true);
  end if;

  -- How it reaches the customer, by the shop's own settings (0143).
  select * into v_settings from shop_settings where business_id = v_business;
  if found then
    if v_fulfilment = 'pickup' and not v_settings.pickup_enabled then
      raise exception 'pickup_unavailable';
    end if;
    if v_fulfilment <> 'pickup' then
      if not v_settings.delivery_enabled then
        raise exception 'delivery_unavailable';
      end if;
      if jsonb_array_length(v_settings.delivery_areas) > 0 then
        v_fee := shop_delivery_fee(v_business, v_detail->>'area');
        if v_fee is null then
          raise exception 'delivery_area_unknown';
        end if;
        v_detail := v_detail || jsonb_build_object('area',
          (select a->>'name' from jsonb_array_elements(v_settings.delivery_areas) a
            where lower(btrim(a->>'name')) = lower(btrim(v_detail->>'area')) limit 1),
          'fee', v_fee);
      end if;
    end if;
  end if;

  -- The place it is collected from, when the customer picked one; it must
  -- be one of this business's open places. Otherwise the first place.
  if v_fulfilment = 'pickup' and nullif(p->>'location_id', '') is not null then
    select id into v_location from location
     where id = (p->>'location_id')::uuid and business_id = v_business and active;
    if v_location is null then
      raise exception 'pickup_place_unknown';
    end if;
  else
    -- A delivery goes out from the place its area names (0178), else the
    -- shop's delivery place, else the first place. Only an open place of
    -- this business counts; a closed one falls through to the next.
    if v_fulfilment <> 'pickup' then
      select l.id into v_location
        from jsonb_array_elements(coalesce(v_settings.delivery_areas, '[]'::jsonb)) a
        join location l on l.id::text = a->>'place_id'
       where lower(btrim(a->>'name')) = lower(btrim(coalesce(v_detail->>'area', '')))
         and l.business_id = v_business and l.active
       limit 1;
      if v_location is null and v_settings.delivery_location_id is not null then
        select id into v_location from location
         where id = v_settings.delivery_location_id and business_id = v_business and active;
      end if;
    end if;
    if v_location is null then
      select id into v_location
        from location where business_id = v_business and active order by created_at limit 1;
    end if;
  end if;

  v_customer := nullif(find_or_create_customer(jsonb_build_object(
    'business_id', v_business,
    'name', p->>'customer_name',
    'phone', p->>'customer_phone',
    'email', p->>'customer_email',
    'created_via', 'shop'
  ))->>'customer_id', '')::uuid;

  insert into shop_order (
    client_ref, business_id, location_id, customer_id, status,
    fulfilment, delivery_detail, subtotal, delivery_fee, total,
    currency_code, source
  ) values (
    v_client_ref, v_business, v_location, v_customer, 'pending',
    v_fulfilment, v_detail,
    0, 0, 0, 'GHS',
    coalesce(p->>'source', 'shop_link')
  )
  returning id into v_order;

  for v_line in select * from jsonb_array_elements(p->'lines')
  loop
    v_qty := (v_line->>'quantity')::numeric;
    if v_qty <= 0 then
      raise exception 'invalid quantity';
    end if;

    select ci.id, ci.name, ci.base_price, ci.track_stock, cl.price_override
    into v_item
    from catalogue_item ci
    join channel_listing cl on cl.item_id = ci.id and cl.channel = 'shop' and cl.visible
    where ci.id = (v_line->>'item_id')::uuid
      and ci.business_id = v_business
      and ci.active;

    if not found then
      raise exception 'item unavailable: %', v_line->>'item_id';
    end if;

    v_unit := coalesce(v_item.price_override, v_item.base_price);
    if v_unit is null then
      raise exception 'item has no price: %', v_item.id;
    end if;

    -- The size: one of this item's own, switched on. A product with sizes
    -- needs one named (decision 6).
    v_variant_id := nullif(v_line->>'variant_id', '')::uuid;
    v_description := v_item.name;
    if v_variant_id is not null then
      select * into v_variant from item_variant where id = v_variant_id and item_id = v_item.id and active;
      if not found then
        raise exception 'size_unavailable|%', v_item.name;
      end if;
      v_unit := v_unit + v_variant.price_delta;
      v_description := v_item.name || ', ' || v_variant.name;
    elsif exists (select 1 from item_variant where item_id = v_item.id and active) then
      raise exception 'size_required|%', v_item.name;
    end if;

    -- Never sell what is not there (Inventory Core decision 4). Sizes share
    -- the item's stock, so every line of the item in this order counts.
    if v_item.track_stock and v_location is not null then
      perform 1 from catalogue_item where id = v_item.id for update;
      select coalesce(sum(quantity), 0) into v_available
        from stock_movement
       where business_id = v_business and location_id = v_location and item_id = v_item.id;
      if v_available < v_qty then
        raise exception 'not_enough_stock|%|%', trim_scale(greatest(v_available, 0)), v_item.name;
      end if;
    end if;

    insert into shop_order_line (order_id, item_id, variant_id, description, quantity, unit_price, line_total)
    values (v_order, v_item.id, v_variant_id, v_description, v_qty, v_unit, round(v_unit * v_qty, 2));

    v_subtotal := v_subtotal + round(v_unit * v_qty, 2);
    v_line_count := v_line_count + 1;

    if v_item.track_stock and v_location is not null then
      insert into stock_movement (
        client_ref, business_id, location_id, item_id, kind, quantity,
        source_entity_type, source_entity_id, occurred_at
      ) values (
        v_client_ref || ':rsv:' || v_item.id || coalesce(':' || v_variant_id::text, ''),
        v_business, v_location, v_item.id, 'reservation', -1 * v_qty,
        'shop_order', v_order, now()
      ) on conflict (business_id, client_ref) do nothing;
    end if;
  end loop;

  if v_line_count = 0 then
    raise exception 'order has no lines';
  end if;

  update shop_order
     set subtotal = v_subtotal, delivery_fee = v_fee, total = v_subtotal + v_fee
   where id = v_order;

  -- Offers on WhatsApp, only when the customer ticked it at checkout.
  if coalesce((p->>'marketing_opt_in')::boolean, false) and v_customer is not null then
    perform record_consent(jsonb_build_object(
      'customer_id', v_customer,
      'business_id', v_business,
      'purpose', 'marketing',
      'granted', true,
      'channel', 'whatsapp',
      'source', 'shop_checkout',
      'evidence', jsonb_build_object('shop_order_id', v_order, 'asked', 'Send me offers on WhatsApp. You can stop anytime.')
    ));
  end if;

  insert into event_outbox (
    event_type, business_id, location_id, channel, product_set,
    entity_type, entity_id, amount, currency_code, verification,
    payload, business_date
  ) values (
    'shop.order.placed', v_business, v_location, 'customer_web', 'shop',
    'shop_order', v_order, v_subtotal + v_fee, 'GHS', 'customer_confirmed',
    jsonb_build_object('line_count', v_line_count, 'source', coalesce(p->>'source', 'shop_link'),
                       'delivery_fee', v_fee),
    current_date
  );

  return jsonb_build_object('order_id', v_order, 'total', v_subtotal + v_fee,
                            'delivery_fee', v_fee, 'duplicate', false);
end;
$$;

