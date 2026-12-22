-- 0231: a campaign past its last day stops holding the business's money
-- (Collins, 22 Dec 2026).
--
-- balance_pots (0154) counts as reserved whatever a running or submitted
-- campaign may still spend. Nothing ever moved a running campaign to ended
-- after its last day, so a finished campaign held its unspent budget for
-- ever: CLASmart's coconut oil campaign ended 13 Dec with GHS 70 unspent and
-- the Balance still showed it reserved. Clicks were already refused after
-- the last day (0220), so nothing was charged wrongly; the money was only
-- locked.
--
--   1. balance_pots: a campaign past its last day (Accra date) holds nothing,
--      from midnight, whatever its status says. Otherwise unchanged from 0154.
--   2. end_finished_campaigns(limit): running or paused campaigns past their
--      last day become ended, each with an audit row saying what was spent
--      and what went back to the Balance. Run by the relay.
--
-- No money moves: a campaign never takes money in advance, it only reserves.
-- Safe to run twice.

create or replace function balance_pots(p_business uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_today date := (now() at time zone 'Africa/Accra')::date;
  v_total numeric := 0;
  v_credit_in numeric := 0;
  v_live_in numeric := 0;
  v_spend numeric := 0;
  v_expired_in numeric;
  v_spon numeric;
  v_expired_left numeric;
  v_own numeric;
  v_reserved numeric := 0;
  v_res_spon numeric;
  v_res_own numeric;
begin
  select coalesce(sum(amount), 0) into v_total from balance_entry where business_id = p_business;

  select coalesce(sum(e.amount), 0),
         coalesce(sum(e.amount) filter (where s.id is null or s.ends_at is null or s.ends_at >= v_today), 0)
    into v_credit_in, v_live_in
    from balance_entry e
    left join sponsorship s on s.id = e.sponsorship_id
   where e.business_id = p_business
     and e.kind in ('sponsor_credit', 'promo_credit')
     and (e.restricted_to is null
          or exists (select 1 from unnest(e.restricted_to) r where 'discover.click' like r || '%' or r like 'discover%'));

  select coalesce(-sum(amount), 0) into v_spend
    from balance_entry
   where business_id = p_business and kind = 'deduction' and service_key like 'discover%';

  -- Promotion spends the oldest credit first: ended credit was spent
  -- before the credit still running.
  v_expired_in := v_credit_in - v_live_in;
  v_spon := greatest(0, v_live_in - greatest(0, v_spend - v_expired_in));
  v_expired_left := greatest(0, v_expired_in - v_spend);
  v_spon := least(v_spon, greatest(0, v_total));
  v_own := greatest(0, v_total - v_spon - v_expired_left);

  -- What live and submitted campaigns may still spend. A campaign past its
  -- last day can spend nothing more (0231).
  select coalesce(sum(greatest(0, budget - spent)), 0) into v_reserved
    from discover_campaign
   where business_id = p_business
     and (status = 'running' or (review_status = 'pending' and status <> 'ended'))
     and (ends_at is null or ends_at >= v_today);
  v_reserved := least(v_reserved, v_spon + v_own);
  v_res_spon := least(v_reserved, v_spon);
  v_res_own := v_reserved - v_res_spon;

  return jsonb_build_object(
    'total', round(v_total, 2),
    'own', round(v_own, 2),
    'sponsored', round(v_spon, 2),
    'sponsored_ended', round(v_expired_left, 2),
    'reserved', round(v_reserved, 2),
    'own_available', round(greatest(0, v_own - v_res_own), 2),
    'sponsored_available', round(greatest(0, v_spon - v_res_spon), 2),
    'available', round(greatest(0, v_own - v_res_own) + greatest(0, v_spon - v_res_spon), 2)
  );
end;
$fn$;

create or replace function end_finished_campaigns(p_limit int default 100)
returns int
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_today date := (now() at time zone 'Africa/Accra')::date;
  v_c record;
  v_n int := 0;
begin
  for v_c in
    select id, business_id, status, budget, spent, ends_at
      from discover_campaign
     where status in ('running', 'paused')
       and ends_at is not null and ends_at < v_today
     order by ends_at
     limit greatest(1, least(coalesce(p_limit, 100), 500))
       for update skip locked
  loop
    update discover_campaign set status = 'ended' where id = v_c.id;
    insert into audit_log (business_id, action, entity_type, entity_id, detail)
    values (v_c.business_id, 'discover_campaign.ended', 'discover_campaign', v_c.id,
            jsonb_build_object('was', v_c.status, 'last_day', v_c.ends_at, 'budget', v_c.budget,
                               'spent', v_c.spent, 'released', greatest(0, v_c.budget - v_c.spent),
                               'why', 'past its last day'));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$fn$;

revoke all on function balance_pots(uuid) from public, anon, authenticated;
grant execute on function balance_pots(uuid) to service_role;
revoke all on function end_finished_campaigns(int) from public, anon, authenticated;
grant execute on function end_finished_campaigns(int) to service_role;
