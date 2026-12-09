-- ---------------------------------------------------------------------------
-- 0187  Replacing an accepted quote that has not been paid
--
-- Once an owner accepts a setup quote (0159), the request is 'accepted' and
-- its order waits for the money, and until now nothing could replace that
-- quote: write_setup_quote and write_package_quote (0186) only answer a
-- request that is 'new' or 'quoted'. The first package pilot needs exactly
-- this: a hand-written quote accepted, not yet paid, to be replaced by a
-- package quote that switches its parts on when paid.
--
-- reopen_setup_quote (platform admin): for an accepted request whose order
-- is still waiting, cancels that order and its quote with a reason the
-- owner reads, and puts the request back to 'quoted' so Ascend writes the
-- new quote on it. It refuses when the order is paid or cancelled, and
-- while a payment in the app started in the last 30 minutes (the owner may
-- be paying right now). Money that still arrives for the cancelled order
-- never switches anything on: confirm_ascend_online_payment (0153) marks it
-- for a person to settle, as for any cancelled order.
--
-- Tables and functions read (checked against 0001 to 0186): setup_request
-- (status, updated_at), ascend_quote (setup_request_id, status, order_id,
-- created_at), ascend_order (status, cancelled_at, cancel_reason,
-- online_status, online_started_at, reference), risk_admin_check (0111),
-- audit_log.
-- ---------------------------------------------------------------------------

create or replace function reopen_setup_quote(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_reason text := btrim(coalesce(p->>'reason', ''));
  v_req setup_request%rowtype;
  v_quote ascend_quote%rowtype;
  v_order ascend_order%rowtype;
begin
  perform risk_admin_check(v_admin);
  if char_length(v_reason) not between 10 and 300 then
    raise exception 'say_why';
  end if;
  select * into v_req from setup_request where id = (p->>'request_id')::uuid for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  if v_req.status <> 'accepted' then
    raise exception 'request_not_accepted: %', v_req.status;
  end if;
  select * into v_quote from ascend_quote
   where setup_request_id = v_req.id and status = 'accepted'
   order by created_at desc limit 1
   for update;
  if not found or v_quote.order_id is null then
    raise exception 'quote_not_found';
  end if;
  select * into v_order from ascend_order where id = v_quote.order_id for update;
  if not found or v_order.status <> 'waiting' then
    raise exception 'order_not_waiting: %', coalesce(v_order.status, 'missing');
  end if;
  if v_order.online_status = 'started' and v_order.online_started_at > now() - interval '30 minutes' then
    raise exception 'payment_in_progress';
  end if;

  update ascend_order
     set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Replaced by a new quote from Ascend: ' || v_reason
   where id = v_order.id;
  update ascend_quote set status = 'cancelled' where id = v_quote.id;
  update setup_request set status = 'quoted', updated_at = now() where id = v_req.id;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_req.business_id, v_admin, 'setup_request.reopened', 'setup_request', v_req.id,
          jsonb_build_object('request', v_req.reference, 'quote', v_quote.reference, 'order', v_order.reference,
                             'amount', v_order.amount, 'reason', v_reason));
  return jsonb_build_object('request_id', v_req.id, 'cancelled_order', v_order.reference, 'cancelled_quote', v_quote.reference);
end;
$fn$;

revoke all on function reopen_setup_quote(jsonb) from public, anon, authenticated;
