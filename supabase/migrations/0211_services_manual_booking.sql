-- ---------------------------------------------------------------------------
-- 0211  A booking the business enters itself
--
-- Services spec v1.0, 6.2. Until now a booking could only start on the
-- public booking page, so a customer who asked on WhatsApp, rang, walked in
-- or was sent by a friend had no way into the diary. This adds the one door
-- the spec asks for, using the same booking core, the same customer record
-- and the same rule about which times are free.
--
-- THE CHANGE
--   service_booking.source   Where the booking came from: booking_page,
--                            whatsapp, phone, walk_in, referral, merchant or
--                            other. Null on bookings made before 0211; the
--                            app does not guess for them.
--   record_manual_booking    One booking entered by a member of the team.
--                            With a time: confirmed, only if that time is one
--                            available_slots offers the provider (0073), so a
--                            manual booking cannot clash with another or land
--                            in closed or blocked time. Without a time: a
--                            request, with no provider, no slot and no fake
--                            obligation (spec 6.2, SX-018).
--
-- What it never does
--   * Hold a slot that releases itself. A merchant-entered booking carries
--     no hold_expires_at, so release_expired_holds (0020) never cancels it
--     for an unpaid deposit.
--   * Show a quotation service as GHS 0. A quote-first service with no
--     agreed price keeps price_quoted null and is entered as a request.
--   * Book a class. Seats in a class go through book_class_seats (0152).
--
-- Who may: bookings.manage, or bookings.manage_assigned for a booking given
-- to themselves. Checked here with require_permission (0081), as well as in
-- the app.
--
-- Tables and columns touched (checked against the migrations):
--   service_booking: business_id, location_id, customer_id, item_id, model,
--     status, scheduled_start, scheduled_end, assigned_membership_id,
--     service_address, deposit_required, price_quoted, currency_code,
--     hold_expires_at, staff_notes, completion_detail, source (new)
--   catalogue_item: id, business_id, kind, active, base_price, currency_code,
--     service_attributes
--   customer: id, business_id
--   business_membership: id, business_id, status
--   event_outbox: as book_service writes it (0073)
-- Safe to run twice.
-- ---------------------------------------------------------------------------

alter table service_booking add column if not exists source text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'service_booking_source_known'
  ) then
    alter table service_booking
      add constraint service_booking_source_known
      check (source is null or source in ('booking_page', 'whatsapp', 'phone', 'walk_in', 'referral', 'merchant', 'other'));
  end if;
end $$;

create or replace function record_manual_booking(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_member uuid := nullif(p->>'membership_id', '')::uuid;
  v_start timestamptz := nullif(p->>'scheduled_start', '')::timestamptz;
  v_source text := coalesce(nullif(p->>'source', ''), 'merchant');
  v_client_ref text := nullif(p->>'client_ref', '');
  v_item catalogue_item%rowtype;
  v_model booking_model;
  v_status booking_status;
  v_duration int;
  v_end timestamptz;
  v_price numeric(14,2);
  v_deposit numeric(14,2);
  v_customer uuid := nullif(p->>'customer_id', '')::uuid;
  v_booking uuid;
  v_existing service_booking%rowtype;
begin
  if v_business is null then
    raise exception 'business_required';
  end if;

  -- Whoever enters it must be allowed to: anyone who handles every booking,
  -- or someone booking work for themselves.
  if v_member is not null and v_member = v_actor then
    perform require_permission(v_actor, v_business, array['bookings.manage', 'bookings.manage_assigned']);
  else
    perform require_permission(v_actor, v_business, array['bookings.manage']);
  end if;

  -- A retry of the same entry returns the booking it already made.
  if v_client_ref is not null then
    select * into v_existing from service_booking
    where business_id = v_business
      and completion_detail->>'client_ref' = v_client_ref;
    if found then
      return jsonb_build_object(
        'booking_id', v_existing.id,
        'status', v_existing.status,
        'scheduled_start', v_existing.scheduled_start,
        'duplicate', true
      );
    end if;
  end if;

  if v_source not in ('whatsapp', 'phone', 'walk_in', 'referral', 'merchant', 'other') then
    raise exception 'source_unknown';
  end if;

  select * into v_item
  from catalogue_item
  where id = nullif(p->>'item_id', '')::uuid
    and business_id = v_business
    and kind = 'service';
  if not found then
    raise exception 'service_unavailable';
  end if;
  -- A paused service takes no new bookings from customers. The business can
  -- still enter one itself for a service it has paused, but not for one it
  -- has archived.
  if coalesce((v_item.service_attributes->>'archived')::boolean, false) then
    raise exception 'service_unavailable';
  end if;

  v_model := coalesce((v_item.service_attributes->>'booking_model')::booking_model, 'fixed_slot');
  if v_model = 'class_session' then
    raise exception 'class_use_seats';
  end if;

  -- The customer: one already on record for this business, or found or
  -- added by phone and name through the one customer lookup (0064).
  if v_customer is not null then
    perform 1 from customer where id = v_customer and business_id = v_business;
    if not found then
      raise exception 'customer_not_found';
    end if;
  else
    if nullif(btrim(coalesce(p->>'customer_name', '')), '') is null
       and nullif(btrim(coalesce(p->>'customer_phone', '')), '') is null then
      raise exception 'customer_required';
    end if;
    v_customer := nullif(find_or_create_customer(jsonb_build_object(
      'business_id', v_business,
      'name', p->>'customer_name',
      'phone', nullif(p->>'customer_phone', ''),
      'created_via', 'services'
    ))->>'customer_id', '')::uuid;
  end if;

  -- The agreed price: what the business typed, else the service's own.
  -- Null stays null: a quotation service has no price until one is agreed.
  v_price := coalesce(nullif(p->>'price', '')::numeric, v_item.base_price);
  if v_price is not null and v_price < 0 then
    raise exception 'price_out_of_range';
  end if;
  v_deposit := coalesce(nullif(p->>'deposit', '')::numeric, 0);
  if v_deposit < 0 or (v_deposit > 0 and (v_price is null or v_deposit > v_price)) then
    raise exception 'deposit_out_of_range';
  end if;

  -- A provider, if named, must be on this team.
  if v_member is not null then
    perform 1 from business_membership
    where id = v_member and business_id = v_business and status = 'active';
    if not found then
      raise exception 'provider_not_on_team';
    end if;
  end if;

  if v_start is null then
    -- A request: someone wants this done, no time is promised yet.
    v_status := 'requested'::booking_status;
    v_end := null;
  else
    if v_model = 'quote_first' and v_price is null then
      raise exception 'price_needed';
    end if;
    if v_member is null then
      raise exception 'provider_required';
    end if;
    if v_start <= now() then
      raise exception 'slot_in_past';
    end if;
    v_duration := coalesce((v_item.service_attributes->>'duration_minutes')::int, 60);
    v_end := v_start + make_interval(mins => v_duration);
    -- The same test the booking page and book_service use (0073): inside
    -- working hours, clear of blocked time and of other bookings with
    -- their buffers.
    if not exists (
      select 1
      from available_slots(v_item.id, v_member, (v_start at time zone 'UTC')::date) s
      where s.slot_start = v_start
    ) then
      raise exception 'slot_unavailable';
    end if;
    v_status := 'confirmed'::booking_status;
  end if;

  begin
    insert into service_booking (
      business_id, location_id, customer_id, item_id, model, status,
      scheduled_start, scheduled_end, assigned_membership_id,
      service_address, deposit_required, price_quoted, currency_code,
      hold_expires_at, staff_notes, source, completion_detail
    ) values (
      v_business,
      nullif(p->>'location_id', '')::uuid,
      v_customer,
      v_item.id,
      v_model,
      v_status,
      v_start,
      v_end,
      v_member,
      nullif(btrim(coalesce(p->>'service_address', '')), ''),
      nullif(v_deposit, 0),
      v_price,
      coalesce(v_item.currency_code, 'GHS'),
      null,
      nullif(btrim(coalesce(p->>'note', '')), ''),
      v_source,
      jsonb_strip_nulls(jsonb_build_object('client_ref', v_client_ref, 'entered_by', v_actor))
    )
    returning id into v_booking;
  exception
    when exclusion_violation then
      raise exception 'slot_taken';
  end;

  insert into event_outbox (
    event_type, business_id, location_id, channel, product_set,
    entity_type, entity_id, amount, currency_code, verification,
    payload, business_date, occurred_at
  ) values (
    'services.booking.requested', v_business,
    nullif(p->>'location_id', '')::uuid,
    'business_web', 'services',
    'service_booking', v_booking, v_price,
    coalesce(v_item.currency_code, 'GHS'), 'merchant_declared',
    jsonb_build_object('model', v_model, 'status', v_status, 'source', v_source,
                       'deposit_required', v_deposit, 'actor_membership_id', v_actor),
    current_date, now()
  );

  return jsonb_build_object(
    'booking_id', v_booking,
    'status', v_status,
    'scheduled_start', v_start,
    'duplicate', false
  );
end;
$$;

revoke all on function record_manual_booking(jsonb) from public, anon, authenticated;
grant execute on function record_manual_booking(jsonb) to service_role;
