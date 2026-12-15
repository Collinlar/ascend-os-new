-- ---------------------------------------------------------------------------
-- 0213  Booking terms, money on cancellation, moving a booking, payment
--       plans, who does which service, and leave that is only asked for
--
-- Services spec v1.0, wave 2 (sections 8.3, 8.4, 10.1, 10.2, 7.4).
--
-- 1. TERMS THE CUSTOMER BOOKED UNDER (10.2, SX-040)
--    booking_settings gains what happens to money paid when a customer
--    cancels late or does not come (return, keep, or decide each time; the
--    default is decide, so no business is assumed to keep or refund), a
--    short terms note shown to customers, and a version that goes up on
--    every change. service_booking.policy_snapshot copies the terms in force
--    when the booking is made. A later edit changes future bookings only.
--    Bookings made before 0213 keep a null snapshot: we do not invent the
--    terms a customer accepted. customer_change_booking now reads the
--    window from the snapshot when there is one.
--
-- 2. CANCELLING WITH THE MONEY DECIDED (10.2, SX-038)
--    cancel_booking: the business cancels, saying why and who asked. Money
--    already paid is returned, kept (only when the customer cancelled, never
--    when the business did), or left to decide later. Returning sets
--    deposit_to_return, and the money leaves through return_booking_deposit
--    (0151), which records a refund against each payment. A cancellation is
--    never a refund by itself.
--    decide_booking_money: the same decision later, for a cancelled booking
--    or a no-show with money paid and nothing decided.
--
-- 3. MOVING A BOOKING (8.3, SX-029)
--    reschedule_booking: the business moves a booking, or gives a request a
--    time, optionally to another person. The new time must be one
--    available_slots offers; if it is not, nothing changes. Payments stay on
--    the booking, so nobody pays twice. An expected updated_at refuses a
--    change made on a stale screen.
--
-- 4. PAYMENT PLANS (7.4, 10.1)
--    set_booking_payment_plan: for agreed work, up to six parts with due
--    dates, written as 'instalment' obligations on the booking's commercial
--    transaction. Payments fill the deposit first, then the parts in the
--    order they were made (0083), which is due-date order. Parts already
--    paid are kept; unpaid ones are replaced. Deposit plus parts may not
--    exceed the agreed price; what is left is the balance at completion.
--
-- 5. WHO DOES WHICH SERVICE, AND LEAVE (8.2, 8.4, SX-027)
--    available_slots now:
--      * offers nothing for a person not on the service's provider list
--        (service_attributes.provider_ids; empty or absent means everyone),
--      * keeps the clean-up gap inside the working window, so a 60 minute
--        service with 15 minutes after it does not start at 15:00 when the
--        day ends at 16:00 (spec 8.2 worked example),
--      * is blocked by approved time off and by time a person blocked
--        themselves (requested with no approval behind it, as Availability
--        stores it), but not by leave that is only asked for through Office
--        (requested with an approval_id). A declined or cancelled request
--        never removes time. Pending leave is shown to the business instead.
--    book_service and record_manual_booking check times through
--    available_slots, so both follow these rules too.
--
-- 6. MONEY RECORDED BY HAND REACHES THE BOOKING (found while testing)
--    service_booking.deposit_paid is what the money core reconciles a
--    booking against (0092, paid_differs) and what release_expired_holds
--    (0020) reads. Payments through Paystack move it (confirm_payment_intent,
--    complete_refund), but money recorded by hand (record_order_payment,
--    0141) and a deposit given back (return_booking_deposit, 0151) did not.
--    So a deposit recorded by hand left "Deposit not in" on screen, could let
--    an unpaid hold cancel a booking that was paid, and showed as a
--    reconciliation difference. A trigger now moves deposit_paid for those
--    two hand-recorded kinds of row only (merchant_declared), and a one-time
--    correction sets every booking's deposit_paid to what its payments say.
--
-- Who may: bookings.manage; bookings.manage_assigned for a booking given to
-- themselves (cancel, move within themselves). Plans and money decisions:
-- bookings.manage.
--
-- Tables and columns read or written (checked against the migrations):
--   booking_settings (0151): business_id, change_window_hours, updated_by,
--     updated_at; new late_cancel_deposit, no_show_deposit, terms_note,
--     policy_version
--   service_booking (0003, 0018, 0151, 0152, 0211): id, business_id,
--     location_id, item_id, status, scheduled_start, scheduled_end,
--     scheduled_range, assigned_membership_id, price_quoted, deposit_required,
--     currency_code, hold_expires_at, cancellation_reason, cancelled_by,
--     rescheduled_at, reschedule_count, deposit_to_return,
--     deposit_returned_at, updated_at; new policy_snapshot, money_decision,
--     money_decision_note, money_decided_by, money_decided_at
--   staff_time_off (0021, 0061): membership_id, starts_at, ends_at, status,
--     approval_id
--   staff_availability (0003): membership_id, day_of_week, start_time,
--     end_time, effective_from, effective_to
--   catalogue_item: id, kind, service_attributes
--   business_membership: id, business_id, status
--   commercial_transaction (0082): id, origin_type, origin_id
--   payment_obligation (0082): transaction_id, kind, amount_due, due_date,
--     status, status_reason, currency_code
--   payment_allocation, payment (0004, 0082)
--   event_outbox: as 0151 writes it
-- Safe to run twice.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 1. Terms
-- ---------------------------------------------------------------------------
alter table booking_settings
  add column if not exists late_cancel_deposit text not null default 'decide',
  add column if not exists no_show_deposit text not null default 'decide',
  add column if not exists terms_note text,
  add column if not exists policy_version int not null default 1;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'booking_settings_money_rules') then
    alter table booking_settings add constraint booking_settings_money_rules
      check (late_cancel_deposit in ('return', 'keep', 'decide') and no_show_deposit in ('return', 'keep', 'decide'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'booking_settings_terms_note_short') then
    alter table booking_settings add constraint booking_settings_terms_note_short
      check (terms_note is null or char_length(terms_note) <= 600);
  end if;
end $$;

alter table service_booking
  add column if not exists policy_snapshot jsonb,
  add column if not exists money_decision text,
  add column if not exists money_decision_note text,
  add column if not exists money_decided_by uuid references business_membership(id),
  add column if not exists money_decided_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'service_booking_money_decision_known') then
    alter table service_booking add constraint service_booking_money_decision_known
      check (money_decision is null or money_decision in ('return', 'keep'));
  end if;
end $$;

-- The terms in force now, as a customer would book under them.
create or replace function booking_terms(p_business uuid)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'version', coalesce(s.policy_version, 0),
    'change_window_hours', coalesce(s.change_window_hours, 24),
    'late_cancel_deposit', coalesce(s.late_cancel_deposit, 'decide'),
    'no_show_deposit', coalesce(s.no_show_deposit, 'decide'),
    'terms_note', s.terms_note
  )
  from (select 1) one
  left join booking_settings s on s.business_id = p_business;
$$;

create or replace function booking_policy_snapshot()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.policy_snapshot is null then
    new.policy_snapshot := booking_terms(new.business_id)
      || jsonb_build_object('taken_at', now(), 'deposit_required', new.deposit_required, 'price', new.price_quoted);
  end if;
  return new;
end;
$$;

drop trigger if exists booking_policy_snapshot on service_booking;
create trigger booking_policy_snapshot before insert on service_booking
  for each row execute function booking_policy_snapshot();

-- set_booking_settings (0151), now with the money rules and the terms note.
-- Keys not given are left as they are. Any change raises the version.
create or replace function set_booking_settings(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_cur booking_settings%rowtype;
  v_hours int;
  v_late text;
  v_noshow text;
  v_note text;
begin
  perform require_permission(v_actor, v_business, array['bookings.manage', 'business.settings']);
  select * into v_cur from booking_settings where business_id = v_business for update;

  v_hours := coalesce((p->>'change_window_hours')::int, v_cur.change_window_hours, 24);
  v_late := coalesce(nullif(p->>'late_cancel_deposit', ''), v_cur.late_cancel_deposit, 'decide');
  v_noshow := coalesce(nullif(p->>'no_show_deposit', ''), v_cur.no_show_deposit, 'decide');
  v_note := case when p ? 'terms_note' then nullif(btrim(coalesce(p->>'terms_note', '')), '') else v_cur.terms_note end;

  if v_hours < 0 or v_hours > 168 then
    raise exception 'window_out_of_range';
  end if;
  if v_late not in ('return', 'keep', 'decide') or v_noshow not in ('return', 'keep', 'decide') then
    raise exception 'money_rule_unknown';
  end if;
  if v_note is not null and char_length(v_note) > 600 then
    raise exception 'terms_too_long';
  end if;

  if v_cur.business_id is null then
    insert into booking_settings (business_id, change_window_hours, late_cancel_deposit, no_show_deposit, terms_note,
                                  policy_version, updated_by, updated_at)
    values (v_business, v_hours, v_late, v_noshow, v_note, 1, v_actor, now());
  elsif (v_cur.change_window_hours, v_cur.late_cancel_deposit, v_cur.no_show_deposit, coalesce(v_cur.terms_note, ''))
        is distinct from (v_hours, v_late, v_noshow, coalesce(v_note, '')) then
    update booking_settings
       set change_window_hours = v_hours, late_cancel_deposit = v_late, no_show_deposit = v_noshow,
           terms_note = v_note, policy_version = policy_version + 1, updated_by = v_actor, updated_at = now()
     where business_id = v_business;
  end if;

  return booking_terms(v_business);
end;
$fn$;

-- customer_change_booking (0151), unchanged except that the window is the
-- one the customer booked under, when the booking recorded it.
create or replace function customer_change_booking(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_b service_booking%rowtype;
  v_action text := p->>'action';
  v_window int;
  v_new timestamptz := nullif(p->>'new_start', '')::timestamptz;
  v_length interval;
  v_paid numeric;
  v_reason text := nullif(btrim(coalesce(p->>'reason', '')), '');
begin
  select * into v_b from service_booking where id = (p->>'booking_id')::uuid for update;
  if not found then
    raise exception 'booking_not_found';
  end if;
  if v_b.status not in ('requested', 'confirmed') then
    raise exception 'booking_not_changeable: %', v_b.status;
  end if;
  v_window := coalesce((v_b.policy_snapshot->>'change_window_hours')::int, booking_change_window(v_b.business_id));
  if v_b.scheduled_start is not null and v_b.scheduled_start - make_interval(hours => v_window) <= now() then
    raise exception 'outside_window: %', v_window;
  end if;

  if v_action = 'reschedule' then
    if v_new is null or v_b.scheduled_start is null or v_b.scheduled_end is null then
      raise exception 'new_time_needed';
    end if;
    if v_new = v_b.scheduled_start then
      return jsonb_build_object('booking_id', v_b.id, 'scheduled_start', v_new, 'unchanged', true);
    end if;
    if v_new - make_interval(hours => v_window) <= now() then
      raise exception 'new_time_too_soon: %', v_window;
    end if;
    v_length := v_b.scheduled_end - v_b.scheduled_start;
    update service_booking set scheduled_start = null, scheduled_end = null where id = v_b.id;
    if v_b.assigned_membership_id is not null and not exists (
      select 1 from available_slots(v_b.item_id, v_b.assigned_membership_id, (v_new at time zone 'UTC')::date) s
       where s.slot_start = v_new
    ) then
      raise exception 'slot_unavailable';
    end if;
    begin
      update service_booking
         set scheduled_start = v_new,
             scheduled_end = v_new + v_length,
             rescheduled_at = now(),
             reschedule_count = reschedule_count + 1,
             updated_at = now()
       where id = v_b.id;
    exception
      when exclusion_violation then
        raise exception 'slot_taken';
    end;
    insert into event_outbox (event_type, business_id, location_id, channel, product_set, entity_type, entity_id,
                              amount, currency_code, verification, payload, business_date)
    values ('services.booking.rescheduled', v_b.business_id, v_b.location_id, 'customer_web', 'services',
            'service_booking', v_b.id, v_b.price_quoted, v_b.currency_code, 'customer_confirmed',
            jsonb_build_object('from', v_b.scheduled_start, 'to_start', v_new, 'by', 'customer'), current_date);
    return jsonb_build_object('booking_id', v_b.id, 'scheduled_start', v_new, 'scheduled_end', v_new + v_length);
  end if;

  if v_action = 'cancel' then
    v_paid := booking_paid(v_b.id);
    update service_booking
       set status = 'cancelled',
           cancelled_by = 'customer',
           cancellation_reason = coalesce(v_reason, 'Cancelled by the customer'),
           deposit_to_return = case when v_paid > 0 then v_paid else null end,
           hold_expires_at = null,
           updated_at = now()
     where id = v_b.id;
    insert into event_outbox (event_type, business_id, location_id, channel, product_set, entity_type, entity_id,
                              amount, currency_code, verification, payload, business_date)
    values ('services.booking.progressed', v_b.business_id, v_b.location_id, 'customer_web', 'services',
            'service_booking', v_b.id, v_b.price_quoted, v_b.currency_code, 'customer_confirmed',
            jsonb_build_object('from', v_b.status, 'to', 'cancelled', 'by', 'customer', 'deposit_to_return', v_paid), current_date);
    return jsonb_build_object('booking_id', v_b.id, 'status', 'cancelled', 'deposit_to_return', v_paid);
  end if;

  raise exception 'action_unknown';
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 5. available_slots (0073), with the provider list, the clean-up gap inside
--    the day, and leave that is only asked for left open.
-- ---------------------------------------------------------------------------
create or replace function available_slots(
  p_item_id uuid,
  p_membership_id uuid,
  p_date date
)
returns table (slot_start timestamptz, slot_end timestamptz)
language plpgsql stable
as $$
declare
  v_item catalogue_item%rowtype;
  v_duration int;
  v_buffer int;
  v_step int;
  v_providers jsonb;
begin
  select * into v_item from catalogue_item where id = p_item_id and kind = 'service';
  if not found then
    return;
  end if;

  v_providers := v_item.service_attributes->'provider_ids';
  if jsonb_typeof(v_providers) = 'array' and jsonb_array_length(v_providers) > 0
     and not (v_providers ? p_membership_id::text) then
    return;
  end if;

  v_duration := coalesce((v_item.service_attributes->>'duration_minutes')::int, 60);
  v_buffer := coalesce((v_item.service_attributes->>'buffer_minutes')::int, 0);
  v_step := greatest(coalesce((v_item.service_attributes->>'slot_step_minutes')::int, 30), 5);

  return query
  with windows as (
    select
      (p_date + a.start_time) at time zone 'UTC' as win_start,
      (p_date + a.end_time) at time zone 'UTC' as win_end
    from staff_availability a
    where a.membership_id = p_membership_id
      and a.day_of_week = extract(dow from p_date)::int
      and (a.effective_from is null or a.effective_from <= p_date)
      and (a.effective_to is null or a.effective_to >= p_date)
  ),
  candidates as (
    select
      gs as slot_start,
      gs + make_interval(mins => v_duration) as slot_end
    from windows w,
      generate_series(
        w.win_start,
        w.win_end - make_interval(mins => v_duration + v_buffer),
        make_interval(mins => v_step)
      ) as gs
  )
  select c.slot_start, c.slot_end
  from candidates c
  where c.slot_start > now()
    and not exists (
      select 1 from service_booking b
      where b.assigned_membership_id = p_membership_id
        and b.status in ('confirmed', 'in_progress')
        and b.scheduled_range &&
            tstzrange(
              c.slot_start - make_interval(mins => v_buffer),
              c.slot_end + make_interval(mins => v_buffer),
              '[)'
            )
    )
    and not exists (
      select 1 from staff_time_off t
      where t.membership_id = p_membership_id
        and (t.status = 'approved' or (t.status = 'requested' and t.approval_id is null))
        and tstzrange(t.starts_at, t.ends_at, '[)') && tstzrange(c.slot_start, c.slot_end, '[)')
    )
  order by c.slot_start;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Cancelling, with the money decided
-- ---------------------------------------------------------------------------
create or replace function cancel_booking(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_by text := coalesce(nullif(p->>'initiated_by', ''), 'business');
  v_money text := nullif(p->>'money', '');
  v_reason text := nullif(btrim(coalesce(p->>'reason', '')), '');
  v_note text := nullif(btrim(coalesce(p->>'note', '')), '');
  v_b service_booking%rowtype;
  v_paid numeric;
begin
  select * into v_b from service_booking where id = (p->>'booking_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'booking_not_found';
  end if;
  if v_b.assigned_membership_id is not null and v_b.assigned_membership_id = v_actor then
    perform require_permission(v_actor, v_business, array['bookings.manage', 'bookings.manage_assigned']);
  else
    perform require_permission(v_actor, v_business, array['bookings.manage']);
  end if;

  if v_b.status = 'cancelled' then
    return jsonb_build_object('booking_id', v_b.id, 'status', 'cancelled', 'unchanged', true);
  end if;
  if v_b.status not in ('requested', 'quoted', 'confirmed', 'in_progress') then
    raise exception 'booking_not_cancellable: %', v_b.status;
  end if;
  if v_reason is null or char_length(v_reason) < 3 then
    raise exception 'reason_needed';
  end if;
  if v_by not in ('business', 'customer') then
    raise exception 'initiator_unknown';
  end if;

  v_paid := booking_paid(v_b.id);
  if v_paid > 0 then
    if v_money is null then
      raise exception 'money_decision_needed: %', v_paid;
    end if;
    if v_money not in ('return', 'keep', 'later') then
      raise exception 'money_decision_unknown';
    end if;
    -- A business that calls off a booking does not keep the customer's money.
    if v_money = 'keep' and v_by = 'business' then
      raise exception 'keep_not_allowed_business_cancelled';
    end if;
  else
    v_money := null;
  end if;

  update service_booking
     set status = 'cancelled',
         cancelled_by = v_by,
         cancellation_reason = v_reason,
         hold_expires_at = null,
         deposit_to_return = case when v_money = 'return' then v_paid else deposit_to_return end,
         money_decision = case when v_money in ('return', 'keep') then v_money else money_decision end,
         money_decision_note = case when v_money in ('return', 'keep') then v_note else money_decision_note end,
         money_decided_by = case when v_money in ('return', 'keep') then v_actor else money_decided_by end,
         money_decided_at = case when v_money in ('return', 'keep') then now() else money_decided_at end,
         updated_at = now()
   where id = v_b.id;

  insert into event_outbox (event_type, business_id, location_id, actor_membership_id, channel, product_set,
                            entity_type, entity_id, amount, currency_code, verification, payload, business_date)
  values ('services.booking.progressed', v_b.business_id, v_b.location_id, v_actor, 'business_web', 'services',
          'service_booking', v_b.id, v_b.price_quoted, v_b.currency_code, 'merchant_declared',
          jsonb_build_object('from', v_b.status, 'to', 'cancelled', 'by', v_by, 'reason', v_reason,
                             'paid', v_paid, 'money', v_money), current_date);

  return jsonb_build_object('booking_id', v_b.id, 'status', 'cancelled', 'paid', v_paid, 'money', v_money);
end;
$fn$;

create or replace function decide_booking_money(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_money text := nullif(p->>'money', '');
  v_note text := nullif(btrim(coalesce(p->>'note', '')), '');
  v_b service_booking%rowtype;
  v_paid numeric;
begin
  perform require_permission(v_actor, v_business, array['bookings.manage']);
  select * into v_b from service_booking where id = (p->>'booking_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'booking_not_found';
  end if;
  if v_b.status not in ('cancelled', 'no_show') then
    raise exception 'booking_still_open';
  end if;
  if v_b.money_decision is not null or v_b.deposit_to_return is not null then
    raise exception 'already_decided';
  end if;
  if v_money not in ('return', 'keep') then
    raise exception 'money_decision_unknown';
  end if;
  if v_money = 'keep' and v_b.status = 'cancelled' and v_b.cancelled_by = 'business' then
    raise exception 'keep_not_allowed_business_cancelled';
  end if;
  v_paid := booking_paid(v_b.id);
  if v_paid <= 0 then
    raise exception 'nothing_paid';
  end if;

  update service_booking
     set money_decision = v_money,
         money_decision_note = v_note,
         money_decided_by = v_actor,
         money_decided_at = now(),
         deposit_to_return = case when v_money = 'return' then v_paid else deposit_to_return end,
         updated_at = now()
   where id = v_b.id;

  insert into event_outbox (event_type, business_id, location_id, actor_membership_id, channel, product_set,
                            entity_type, entity_id, amount, currency_code, verification, payload, business_date)
  values ('services.booking.money_decided', v_b.business_id, v_b.location_id, v_actor, 'business_web', 'services',
          'service_booking', v_b.id, v_paid, v_b.currency_code, 'merchant_declared',
          jsonb_build_object('money', v_money, 'paid', v_paid), current_date);

  return jsonb_build_object('booking_id', v_b.id, 'money', v_money, 'paid', v_paid);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 3. Moving a booking
-- ---------------------------------------------------------------------------
create or replace function reschedule_booking(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_new timestamptz := nullif(p->>'new_start', '')::timestamptz;
  v_to_member uuid := nullif(p->>'membership_id', '')::uuid;
  v_expected timestamptz := nullif(p->>'expected_updated_at', '')::timestamptz;
  v_b service_booking%rowtype;
  v_item catalogue_item%rowtype;
  v_member uuid;
  v_length interval;
begin
  select * into v_b from service_booking where id = (p->>'booking_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'booking_not_found';
  end if;
  v_member := coalesce(v_to_member, v_b.assigned_membership_id);

  -- Moving your own booking within your own diary needs only your own
  -- bookings; anything else needs the whole diary.
  if v_b.assigned_membership_id = v_actor and v_member = v_actor then
    perform require_permission(v_actor, v_business, array['bookings.manage', 'bookings.manage_assigned']);
  else
    perform require_permission(v_actor, v_business, array['bookings.manage']);
  end if;

  if v_expected is not null and date_trunc('milliseconds', v_b.updated_at) <> date_trunc('milliseconds', v_expected) then
    raise exception 'changed_meanwhile';
  end if;
  if v_b.status not in ('requested', 'quoted', 'confirmed') then
    raise exception 'booking_not_movable: %', v_b.status;
  end if;
  if v_new is null then
    raise exception 'new_time_needed';
  end if;
  if v_new <= now() then
    raise exception 'slot_in_past';
  end if;
  if v_member is null then
    raise exception 'provider_required';
  end if;
  perform 1 from business_membership where id = v_member and business_id = v_business and status = 'active';
  if not found then
    raise exception 'provider_not_found';
  end if;
  if v_new = v_b.scheduled_start and v_member is not distinct from v_b.assigned_membership_id then
    return jsonb_build_object('booking_id', v_b.id, 'scheduled_start', v_new, 'unchanged', true);
  end if;

  select * into v_item from catalogue_item where id = v_b.item_id;
  v_length := coalesce(v_b.scheduled_end - v_b.scheduled_start,
                       make_interval(mins => coalesce((v_item.service_attributes->>'duration_minutes')::int, 60)));

  -- Free the booking's own time first so an overlapping move is judged
  -- fairly; if the new time is not free, the whole change is undone.
  update service_booking set scheduled_start = null, scheduled_end = null where id = v_b.id;
  if not exists (
    select 1 from available_slots(v_b.item_id, v_member, (v_new at time zone 'UTC')::date) s
     where s.slot_start = v_new
  ) then
    raise exception 'slot_unavailable';
  end if;
  begin
    update service_booking
       set scheduled_start = v_new,
           scheduled_end = v_new + v_length,
           assigned_membership_id = v_member,
           rescheduled_at = case when v_b.scheduled_start is not null then now() else rescheduled_at end,
           reschedule_count = reschedule_count + case when v_b.scheduled_start is not null then 1 else 0 end,
           updated_at = now()
     where id = v_b.id;
  exception
    when exclusion_violation then
      raise exception 'slot_taken';
  end;

  insert into event_outbox (event_type, business_id, location_id, actor_membership_id, channel, product_set,
                            entity_type, entity_id, amount, currency_code, verification, payload, business_date)
  values ('services.booking.rescheduled', v_b.business_id, v_b.location_id, v_actor, 'business_web', 'services',
          'service_booking', v_b.id, v_b.price_quoted, v_b.currency_code, 'merchant_declared',
          jsonb_build_object('from', v_b.scheduled_start, 'to_start', v_new, 'by', 'business',
                             'from_member', v_b.assigned_membership_id, 'to_member', v_member), current_date);

  return jsonb_build_object('booking_id', v_b.id, 'scheduled_start', v_new, 'scheduled_end', v_new + v_length,
                            'membership_id', v_member);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 4. Payment plans
-- ---------------------------------------------------------------------------
create or replace function set_booking_payment_plan(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_parts jsonb := coalesce(p->'parts', '[]'::jsonb);
  v_b service_booking%rowtype;
  v_tx uuid;
  v_kept numeric := 0;
  v_new numeric := 0;
  v_part jsonb;
  v_amount numeric;
  v_due date;
  v_count int := 0;
begin
  perform require_permission(v_actor, v_business, array['bookings.manage']);
  select * into v_b from service_booking where id = (p->>'booking_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'booking_not_found';
  end if;
  if v_b.status not in ('quoted', 'confirmed', 'in_progress') then
    raise exception 'booking_not_planable: %', v_b.status;
  end if;
  if coalesce(v_b.price_quoted, 0) <= 0 then
    raise exception 'price_needed';
  end if;
  if jsonb_typeof(v_parts) <> 'array' or jsonb_array_length(v_parts) > 6 then
    raise exception 'parts_invalid';
  end if;

  select id into v_tx from commercial_transaction where origin_type = 'service_booking' and origin_id = v_b.id;
  if v_tx is null then
    raise exception 'transaction_missing';
  end if;

  -- Parts with money on them stay; the rest are replaced.
  select coalesce(sum(o.amount_due), 0) into v_kept
    from payment_obligation o
   where o.transaction_id = v_tx and o.kind = 'instalment' and o.status not in ('cancelled', 'written_off')
     and exists (select 1 from payment_allocation a join payment pm on pm.id = a.payment_id
                  where a.obligation_id = o.id and pm.status in ('confirmed', 'pending', 'initiated'));

  for v_part in select * from jsonb_array_elements(v_parts) loop
    v_amount := round((v_part->>'amount')::numeric, 2);
    v_due := nullif(v_part->>'due_date', '')::date;
    if v_amount is null or v_amount <= 0 then
      raise exception 'part_amount_invalid';
    end if;
    if v_due is null then
      raise exception 'part_date_needed';
    end if;
    v_new := v_new + v_amount;
  end loop;

  if coalesce(v_b.deposit_required, 0) + v_kept + v_new > v_b.price_quoted then
    raise exception 'plan_exceeds_price: %', v_b.price_quoted - coalesce(v_b.deposit_required, 0) - v_kept;
  end if;

  update payment_obligation o
     set status = 'cancelled', status_reason = 'replaced by a new payment plan', updated_at = now()
   where o.transaction_id = v_tx and o.kind = 'instalment' and o.status = 'open'
     and not exists (select 1 from payment_allocation a join payment pm on pm.id = a.payment_id
                      where a.obligation_id = o.id and pm.status in ('confirmed', 'pending', 'initiated'));

  -- Written in due-date order, so payments fill them in that order (0083).
  for v_part in
    select value from jsonb_array_elements(v_parts) order by (value->>'due_date')::date
  loop
    insert into payment_obligation (business_id, transaction_id, kind, amount_due, currency_code, due_date)
    values (v_b.business_id, v_tx, 'instalment', round((v_part->>'amount')::numeric, 2), v_b.currency_code,
            (v_part->>'due_date')::date);
    v_count := v_count + 1;
  end loop;
  perform commerce_refresh_obligations(v_tx);

  insert into event_outbox (event_type, business_id, location_id, actor_membership_id, channel, product_set,
                            entity_type, entity_id, amount, currency_code, verification, payload, business_date)
  values ('services.booking.payment_plan_set', v_b.business_id, v_b.location_id, v_actor, 'business_web', 'services',
          'service_booking', v_b.id, v_new, v_b.currency_code, 'merchant_declared',
          jsonb_build_object('parts', v_count, 'planned', v_new, 'kept', v_kept), current_date);

  return jsonb_build_object('booking_id', v_b.id, 'parts', v_count, 'planned', v_new, 'kept', v_kept,
                            'balance_at_completion', v_b.price_quoted - coalesce(v_b.deposit_required, 0) - v_kept - v_new);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 6. Money recorded by hand reaches the booking
-- ---------------------------------------------------------------------------
create or replace function booking_deposit_follows_hand_payments()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.source_entity_type = 'service_booking' and new.verification = 'merchant_declared' then
    if new.status = 'confirmed' and new.reversal_of is null then
      update service_booking set deposit_paid = coalesce(deposit_paid, 0) + new.amount
       where id = new.source_entity_id;
    elsif new.status = 'refunded' and new.reversal_of is not null then
      update service_booking set deposit_paid = greatest(coalesce(deposit_paid, 0) - new.amount, 0)
       where id = new.source_entity_id;
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists booking_deposit_follows_hand_payments on payment;
create trigger booking_deposit_follows_hand_payments after insert on payment
  for each row execute function booking_deposit_follows_hand_payments();

-- One-time correction: what the payments say, for bookings that differ.
update service_booking b
   set deposit_paid = booking_paid(b.id)
 where coalesce(b.deposit_paid, 0) <> booking_paid(b.id);

revoke all on function booking_terms(uuid) from public, anon, authenticated;
revoke all on function cancel_booking(jsonb) from public, anon, authenticated;
revoke all on function decide_booking_money(jsonb) from public, anon, authenticated;
revoke all on function reschedule_booking(jsonb) from public, anon, authenticated;
revoke all on function set_booking_payment_plan(jsonb) from public, anon, authenticated;
grant execute on function booking_terms(uuid) to service_role;
grant execute on function cancel_booking(jsonb) to service_role;
grant execute on function decide_booking_money(jsonb) to service_role;
grant execute on function reschedule_booking(jsonb) to service_role;
grant execute on function set_booking_payment_plan(jsonb) to service_role;
