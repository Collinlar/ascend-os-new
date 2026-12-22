-- 0230: the till's sale type is kept with the sale, and Ascend's team can
-- sign a person out everywhere (Collins, 22 Dec 2026).
--
-- 1. Sale type. Since 7ed8239 the till's charge screen asks how a sale was
--    served (In shop, Delivery, Phone or WhatsApp order) and prints it, but
--    the sale row had nowhere to keep it, so Reports could not say how much
--    went out by delivery. sale.sale_type keeps it. The till sends it with
--    the sale; complete_pos_sale_typed passes it to the one insert inside
--    complete_pos_sale_safe through a setting local to the transaction, and
--    a trigger writes it onto the row. complete_pos_sale and its safe wrapper
--    are not changed. Null means the till did not say (every sale before this
--    update, refund rows, and a till still on the old version).
--
-- 2. sale_type_figures: till sales in a period by sale type, for Reports.
--
-- 3. sign_out_everywhere: ends every open session of one person (a lost or
--    stolen phone, a person who left). Their paired tills keep working: a
--    till signs in with its own device token, not a person's session.
--
-- Reads: sale (0001, sale_status completed|held|cancelled|reversed,
-- reversal_of, location_id, occurred_at, total), complete_pos_sale_safe
-- (0120), auth_session (0001: person_id, expires_at, revoked_at),
-- platform_admin (role, revoked_at), audit_log (0001).

alter table sale add column if not exists sale_type text;
do $do$
begin
  if not exists (select 1 from pg_constraint where conname = 'sale_type_known') then
    alter table sale add constraint sale_type_known
      check (sale_type is null or sale_type in ('in_shop', 'delivery', 'phone_order'));
  end if;
end
$do$;

create or replace function sale_type_from_till()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v text := nullif(current_setting('ascend.sale_type', true), '');
begin
  if new.sale_type is null and new.reversal_of is null and v in ('in_shop', 'delivery', 'phone_order') then
    new.sale_type := v;
  end if;
  return new;
end;
$fn$;

drop trigger if exists sale_type_from_till_trg on sale;
create trigger sale_type_from_till_trg before insert on sale
  for each row execute function sale_type_from_till();

create or replace function complete_pos_sale_typed(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_type text := nullif(p->>'sale_type', '');
  v_out jsonb;
begin
  if v_type is not null and v_type not in ('in_shop', 'delivery', 'phone_order') then
    v_type := null;
  end if;
  perform set_config('ascend.sale_type', coalesce(v_type, ''), true);
  v_out := complete_pos_sale_safe(p);
  perform set_config('ascend.sale_type', '', true);
  return v_out;
end;
$fn$;

create or replace function sale_type_figures(p jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_start timestamptz := (p->>'from')::date::timestamptz;
  v_end timestamptz := ((p->>'to')::date + 1)::timestamptz;
  v_place uuid := nullif(p->>'location_id', '')::uuid;
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('sale_type', coalesce(t, 'not_recorded'), 'sales', n, 'amount', amt) order by amt desc)
    from (
      select s.sale_type t, count(*)::int n, round(sum(s.total), 2) amt
        from sale s
       where s.business_id = v_business
         and s.status = 'completed'
         and s.reversal_of is null
         and s.occurred_at >= v_start and s.occurred_at < v_end
         and (v_place is null or s.location_id = v_place)
       group by s.sale_type
    ) x
  ), '[]'::jsonb);
end;
$fn$;

create or replace function sign_out_everywhere(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := nullif(p->>'admin_person_id', '')::uuid;
  v_person uuid := nullif(p->>'person_id', '')::uuid;
  v_business uuid := nullif(p->>'business_id', '')::uuid;
  v_reason text := nullif(btrim(coalesce(p->>'reason', '')), '');
  v_count int;
begin
  -- Support work: admins and moderators (sales people do not).
  if v_admin is null or not exists (select 1 from platform_admin
                                     where person_id = v_admin and role in ('admin', 'moderator') and revoked_at is null) then
    raise exception 'admin_only';
  end if;
  if v_person is null or not exists (select 1 from person where id = v_person) then
    raise exception 'person_not_found';
  end if;
  if v_reason is null or length(v_reason) < 8 then
    raise exception 'reason_needed';
  end if;
  -- Someone on Ascend's own team is signed out where admins are managed,
  -- not from a business page.
  if exists (select 1 from platform_admin where person_id = v_person and revoked_at is null) then
    raise exception 'is_platform_admin';
  end if;

  update auth_session
     set revoked_at = now()
   where person_id = v_person and revoked_at is null and expires_at > now();
  get diagnostics v_count = row_count;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_business, v_admin, 'sessions.signed_out_everywhere', 'person', v_person,
          jsonb_build_object('sessions', v_count, 'reason', v_reason));

  return jsonb_build_object('sessions', v_count);
end;
$fn$;

revoke all on function complete_pos_sale_typed(jsonb) from public, anon, authenticated;
revoke all on function sale_type_figures(jsonb) from public, anon, authenticated;
revoke all on function sign_out_everywhere(jsonb) from public, anon, authenticated;
grant execute on function complete_pos_sale_typed(jsonb) to service_role;
grant execute on function sale_type_figures(jsonb) to service_role;
grant execute on function sign_out_everywhere(jsonb) to service_role;
