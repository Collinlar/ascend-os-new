-- An undated project brief can start a quotation. It reserves no slot.
-- Retain 0152's event requests, private photo validation and booking outbox.
create or replace function request_quote_booking(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_item catalogue_item%rowtype;
  v_detail jsonb := coalesce(p->'detail', '{}'::jsonb);
  v_date date := nullif(v_detail->>'date', '')::date;
  v_photos jsonb := coalesce(v_detail->'photos', '[]'::jsonb);
  v_customer uuid;
  v_booking uuid;
  v_ref text := nullif(p->>'client_ref', '');
  v_existing service_booking%rowtype;
  ph jsonb;
begin
  if v_ref is not null then
    select * into v_existing from service_booking
     where business_id = v_business and completion_detail->>'client_ref' = v_ref limit 1;
    if found then
      return jsonb_build_object('booking_id', v_existing.id, 'status', v_existing.status, 'duplicate', true);
    end if;
  end if;
  select * into v_item from catalogue_item where id = (p->>'item_id')::uuid and business_id = v_business and kind = 'service' and active;
  if not found then
    raise exception 'service_unavailable';
  end if;
  if coalesce(v_item.service_attributes->>'booking_model', 'fixed_slot') <> 'quote_first' then
    raise exception 'not_quote_first';
  end if;
  if v_date is null and nullif(btrim(v_detail->>'note'), '') is null then
    raise exception 'brief_needed';
  end if;
  if v_date < current_date then
    raise exception 'date_needed';
  end if;
  if jsonb_typeof(v_photos) <> 'array' or jsonb_array_length(v_photos) > 3 then
    raise exception 'too_many_photos';
  end if;
  for ph in select * from jsonb_array_elements(v_photos) loop
    if (ph->>'path') !~ ('^' || v_business::text || '/request-[0-9a-f-]{36}\.jpg$') then
      raise exception 'photo_not_ours';
    end if;
  end loop;
  v_customer := nullif(find_or_create_customer(jsonb_build_object(
    'business_id', v_business, 'name', p->>'customer_name', 'phone', p->>'customer_phone', 'created_via', 'services'
  ))->>'customer_id', '')::uuid;
  insert into service_booking (business_id, customer_id, item_id, model, status, request_detail, currency_code, completion_detail)
  values (v_business, v_customer, v_item.id, 'quote_first', 'requested',
          jsonb_build_object(
            'occasion', left(coalesce(v_detail->>'occasion', ''), 60),
            'date', v_date,
            'people', left(coalesce(v_detail->>'people', ''), 60),
            'where', left(coalesce(v_detail->>'where', ''), 160),
            'needs', coalesce(v_detail->'needs', '[]'::jsonb),
            'note', left(coalesce(v_detail->>'note', ''), 500),
            'photos', v_photos),
          coalesce(v_item.currency_code, 'GHS'),
          case when v_ref is null then '{}'::jsonb else jsonb_build_object('client_ref', v_ref) end)
  returning id into v_booking;
  insert into event_outbox (event_type, business_id, channel, product_set, entity_type, entity_id, currency_code, verification, payload, business_date)
  values ('services.booking.requested', v_business, 'customer_web', 'services', 'service_booking', v_booking,
          coalesce(v_item.currency_code, 'GHS'), 'customer_confirmed', jsonb_build_object('model', 'quote_first', 'status', 'requested'), current_date);
  return jsonb_build_object('booking_id', v_booking, 'status', 'requested');
end;
$fn$;

revoke all on function request_quote_booking(jsonb) from public, anon, authenticated;
grant execute on function request_quote_booking(jsonb) to service_role;
