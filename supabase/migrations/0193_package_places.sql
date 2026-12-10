-- ---------------------------------------------------------------------------
-- 0193  A package for some of a business's places
-- (Package Builder, docs/planning/2026-12-package-builder/BUILD_ORDER.md, item 6)
--
-- CLASmart has two places and may want a package for one. Until now every
-- pass covered the whole business.
--
-- What can be limited to places: passes that give reports
-- (intelligence.reports_sales_stock, reports_all, decision_review), because
-- reports are already made one place at a time and make_report_run is told
-- the place. Everything else in a package (Automation, Documents Plus,
-- WhatsApp messages, team passes, the weekly Stock Watch and Business Pulse
-- summaries, which are built for the whole business) stays whole-business,
-- and the quote says so.
--
-- 1. entitlement.location_ids: null is the whole business (every pass until
--    now); otherwise the places it covers.
-- 2. ascend_quote.location_ids: the places a package is for. Set by
--    write_package_quote_at(p), which checks the places (active, of this
--    business, the business has two or more) and runs write_package_quote
--    with them; choosing every place is the whole business. An addition to
--    a package (0188) is for the package's places.
-- 3. The package_quote_at_places trigger (before insert, ahead of 0189's
--    credits) stamps the places on each report pass line, says "For Osu
--    only" on it and adds a term. A package with no report pass cannot be
--    limited to places (package_places_nothing).
-- 4. package_start_line copies the places onto the pass, and stacks it only
--    after a pass that covers those places; the 0189 credit counts days held
--    only from such a pass. A pass for Accra does not delay or discount one
--    for Osu.
-- 5. make_report_run uses a pass only where it covers the report's place (a
--    business with one place reports for it).
--
-- Not changed: capability_source and business_capabilities stay business-
-- wide, so a business with Intelligence at one place is treated as holding
-- it when offers are chosen. Selling it again for another place is done
-- with a package for that place.
--
-- Checked against 0001 to 0192: location (business_id, name, active,
-- created_at), entitlement, ascend_quote (lines, terms, change_of_order_id,
-- order_id, package_version_id, created_at), product_set_capability,
-- write_package_quote (0186), package_start_line and package_quote_credits
-- (0189), make_report_run (0179).
-- ---------------------------------------------------------------------------

alter table entitlement add column if not exists location_ids uuid[];
alter table entitlement drop constraint if exists entitlement_location_ids_check;
alter table entitlement add constraint entitlement_location_ids_check
  check (location_ids is null or cardinality(location_ids) > 0);
alter table ascend_quote add column if not exists location_ids uuid[];

-- Whether a product set gives reports, so a pass of it can cover some places only.
create or replace function package_place_scoped(p_set text)
returns boolean
language sql stable
set search_path = public, pg_temp
as $fn$
  select exists (select 1 from product_set_capability psc
                  where psc.product_set_key = p_set
                    and psc.capability_key in ('intelligence.reports_sales_stock', 'intelligence.reports_all',
                                               'intelligence.decision_review'))
$fn$;

create or replace function package_quote_at_places()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_places uuid[];
  v_names text;
  v_lines jsonb := '[]'::jsonb;
  v_l jsonb;
  v_n int := 0;
begin
  if new.package_version_id is null or jsonb_typeof(new.lines) is distinct from 'array' then
    return new;
  end if;
  if new.change_of_order_id is not null then
    select q.location_ids into v_places
      from ascend_quote q
     where q.order_id = new.change_of_order_id and q.change_of_order_id is null and q.package_version_id is not null
     order by q.created_at desc limit 1;
  else
    v_places := nullif(current_setting('ascend.package_places', true), '')::uuid[];
  end if;
  if v_places is null then
    return new;
  end if;
  if exists (select 1 from unnest(v_places) x
              where not exists (select 1 from location l where l.id = x and l.business_id = new.business_id)) then
    raise exception 'package_places_invalid';
  end if;
  select string_agg(l.name, ' and ' order by l.created_at) into v_names from location l where l.id = any(v_places);
  for v_l in select * from jsonb_array_elements(new.lines) loop
    if v_l->>'kind' = 'pass' and package_place_scoped(v_l->>'product_set_key') then
      v_n := v_n + 1;
      v_l := v_l || jsonb_build_object(
        'places', to_jsonb(v_places),
        'detail', coalesce(nullif(v_l->>'detail', '') || '. ', '') || 'For ' || v_names || ' only');
    end if;
    v_lines := v_lines || jsonb_build_array(v_l);
  end loop;
  if v_n = 0 then
    if new.change_of_order_id is null then
      raise exception 'package_places_nothing';
    end if;
    new.location_ids := v_places;
    return new;
  end if;
  new.lines := v_lines;
  new.location_ids := v_places;
  new.terms := coalesce(new.terms, '{}'::text[])
    || ('Reports in this package cover ' || v_names || ' only. Everything else in it, including the weekly Stock Watch and Business Pulse, covers your whole business.')::text;
  return new;
end;
$fn$;
drop trigger if exists package_quote_at_places on ascend_quote;
create trigger package_quote_at_places before insert on ascend_quote
  for each row execute function package_quote_at_places();

-- write_package_quote (0186) for some of the business's places.
create or replace function write_package_quote_at(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_places uuid[];
  v_active int;
  v_out jsonb;
begin
  if jsonb_typeof(p->'places') = 'array' and jsonb_array_length(p->'places') > 0 then
    v_places := array(select distinct x::uuid from jsonb_array_elements_text(p->'places') x);
    select count(*) into v_active from location where business_id = v_business and active;
    if v_active < 2 then
      raise exception 'package_places_one_place';
    end if;
    if exists (select 1 from unnest(v_places) x
                where not exists (select 1 from location l where l.id = x and l.business_id = v_business and l.active)) then
      raise exception 'package_places_invalid';
    end if;
    -- Every place is the whole business, including places added later.
    if cardinality(v_places) >= v_active then
      v_places := null;
    end if;
  end if;
  perform set_config('ascend.package_places', coalesce(v_places::text, ''), true);
  v_out := write_package_quote(p - 'places');
  perform set_config('ascend.package_places', '', true);
  return v_out;
end;
$fn$;

create or replace function package_start_line(p_line uuid, p_reason text, p_purchase uuid default null)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_line package_line%rowtype;
  v_purchase uuid := p_purchase;
  v_until timestamptz;
  v_credited boolean := false;
  v_ent uuid;
  v_places uuid[];
begin
  select * into v_line from package_line where id = p_line for update;
  if not found or v_line.kind <> 'pass' or v_line.status <> 'waiting' then
    return null;
  end if;
  if v_purchase is null then
    select purchase_id into v_purchase from ascend_order where id = v_line.order_id;
  end if;
  select (q.lines -> (v_line.line_no - 1)) ? 'credited_until',
         case when jsonb_typeof((q.lines -> (v_line.line_no - 1)) -> 'places') = 'array'
              then array(select jsonb_array_elements_text((q.lines -> (v_line.line_no - 1)) -> 'places')::uuid) end
    into v_credited, v_places
    from ascend_quote q where q.id = v_line.quote_id;
  select max(e.expires_at) into v_until
    from entitlement e
   where e.business_id = v_line.business_id and e.product_set_key = v_line.product_set_key
     and e.source in ('purchase', 'sponsorship') and e.status in ('active', 'grace') and e.expires_at > now()
     and (e.location_ids is null or (v_places is not null and v_places <@ e.location_ids));
  insert into entitlement (business_id, product_set_key, source, purchase_id, status, capacity, grant_reason,
                           starts_at, expires_at, location_ids)
  values (v_line.business_id, v_line.product_set_key, 'purchase', v_purchase, 'active', v_line.capacity,
          'package: ' || v_line.label, now(),
          case when coalesce(v_credited, false)
               then greatest(now() + (v_line.duration_days || ' days')::interval, coalesce(v_until, now()))
               else coalesce(v_until, now()) + (v_line.duration_days || ' days')::interval end,
          v_places)
  returning id into v_ent;
  update package_line
     set status = 'active', started_at = now(), start_reason = p_reason, entitlement_id = v_ent, updated_at = now()
   where id = v_line.id;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_line.business_id, null, 'package.part_started', 'package_line', v_line.id,
          jsonb_build_object('label', v_line.label, 'sku', v_line.sku, 'reason', p_reason, 'entitlement', v_ent,
                             'credited', coalesce(v_credited, false), 'places', v_places));
  return v_ent;
end;
$fn$;

create or replace function package_quote_credits()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_lines jsonb := '[]'::jsonb;
  v_l jsonb;
  v_until timestamptz;
  v_days int;
  v_term int;
  v_credit numeric;
  v_total numeric := 0;
  v_places uuid[];
begin
  if new.package_version_id is null or jsonb_typeof(new.lines) is distinct from 'array' then
    return new;
  end if;
  for v_l in select * from jsonb_array_elements(new.lines) loop
    if v_l->>'kind' = 'pass' and v_l->>'starts' = 'payment' and v_l->>'product_set_key' is not null
       and nullif(v_l->>'duration_days', '') is not null then
      v_term := (v_l->>'duration_days')::int;
      v_places := case when jsonb_typeof(v_l->'places') = 'array'
                       then array(select jsonb_array_elements_text(v_l->'places')::uuid) end;
      select max(e.expires_at) into v_until
        from entitlement e
       where e.business_id = new.business_id and e.product_set_key = v_l->>'product_set_key'
         and e.source in ('purchase', 'sponsorship') and e.status in ('active', 'grace')
         and e.expires_at > now()
         and (e.location_ids is null or (v_places is not null and v_places <@ e.location_ids));
      if v_until is not null then
        v_days := ceil(extract(epoch from (v_until - now())) / 86400)::int;
        if v_days >= v_term then
          if new.change_of_order_id is not null then
            raise exception 'change_part_already_held: %', v_l->>'label';
          end if;
        else
          v_credit := round((v_l->>'amount')::numeric * v_days / v_term, 2);
          if v_credit > 0 then
            v_total := v_total + v_credit;
            v_l := v_l || jsonb_build_object(
              'amount', (v_l->>'amount')::numeric - v_credit,
              'credit', v_credit,
              'credited_until', v_until,
              'detail', coalesce(nullif(v_l->>'detail', '') || '. ', '')
                        || 'Already yours until ' || to_char(v_until at time zone 'Africa/Accra', 'FMDD Mon YYYY')
                        || ', GHS ' || trim(to_char(v_credit, case when v_credit = trunc(v_credit) then 'FM999G999G990' else 'FM999G999G990D00' end)) || ' taken off');
          end if;
        end if;
      end if;
    end if;
    v_lines := v_lines || jsonb_build_array(v_l);
  end loop;
  if v_total > 0 then
    new.lines := v_lines;
    new.amount := new.amount - v_total;
    new.terms := coalesce(new.terms, '{}'::text[])
      || ('Days you already have are taken off the price: GHS ' || trim(to_char(v_total, case when v_total = trunc(v_total) then 'FM999G999G990' else 'FM999G999G990D00' end)) || '.')::text;
  end if;
  return new;
end;
$fn$;

create or replace function make_report_run(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_key text := p->>'report_key';
  v_place uuid := nullif(p->>'location_id', '')::uuid;
  v_today date := (now() at time zone 'Africa/Accra')::date;
  v_from date := (now() at time zone 'Africa/Accra')::date - 89;
  v_version int := 1;
  v_passes text[];
  v_unit text := 'report_run';
  v_pass text;
  v_run report_run%rowtype;
  v_id uuid := gen_random_uuid();
  v_used jsonb;
  v_q jsonb;
  v_figures jsonb;
  v_coverage jsonb;
  v_at uuid;
begin
  perform require_permission(v_actor, v_business, array['reports.view']);
  if v_key in ('slow_stock', 'restock', 'tied_up', 'sales', 'products') then
    v_passes := array['intelligence.reports_sales_stock'];
  elsif v_key = 'owed' then
    v_passes := array['intelligence.reports_all'];
  elsif v_key = 'review' then
    v_passes := array['intelligence.decision_review'];
    v_unit := 'review_run';
  else
    raise exception 'report_not_available: %', coalesce(v_key, '');
  end if;
  if v_place is not null and not exists (select 1 from location where id = v_place and business_id = v_business) then
    raise exception 'that place is not part of this business';
  end if;

  perform pg_advisory_xact_lock(hashtext('report_run:' || v_business::text || ':' || v_key));

  select * into v_run from report_run
   where business_id = v_business and report_key = v_key and version = v_version
     and location_id is not distinct from v_place
     and period_start = v_from and period_end = v_today and made_on = v_today;
  if found then
    return jsonb_build_object('id', v_run.id, 'existing', true, 'paid_by', v_run.paid_by);
  end if;

  -- 0193: the place the report is for; a business with one place reports for it.
  v_at := coalesce(v_place, (select min(l.id::text)::uuid from location l where l.business_id = v_business and l.active
                              having count(*) = 1));
  select e.product_set_key into v_pass
    from entitlement e
   where e.business_id = v_business
     and (e.location_ids is null or v_at = any(e.location_ids))
     and e.product_set_key in (select psc.product_set_key from product_set_capability psc
                                where psc.capability_key = any(v_passes))
     and e.status in ('active', 'grace') and e.starts_at <= now()
     and (e.expires_at is null or e.expires_at > now() or (e.grace_until is not null and e.grace_until > now()))
   order by e.expires_at desc nulls first
   limit 1;

  if v_pass is null then
    v_used := use_pack_unit(jsonb_build_object('business_id', v_business, 'capability', v_unit,
                                               'entity_type', 'report_run', 'entity_id', v_id));
    if not coalesce((v_used->>'used')::boolean, false) then
      raise exception 'not_covered';
    end if;
  end if;

  -- If working the figures out fails, the whole transaction goes back,
  -- the unit with it.
  v_q := jsonb_build_object('business_id', v_business, 'location_id', v_place, 'as_of', v_today);
  v_figures := case v_key
    when 'slow_stock' then slow_stock_figures(v_q)
    when 'restock' then restock_figures(v_q)
    when 'tied_up' then stock_efficiency_figures(v_q)
    when 'sales' then sales_performance_figures(v_q)
    when 'products' then product_performance_figures(v_q)
    when 'owed' then receivables_figures(v_q)
    when 'review' then decision_review_figures(v_q)
  end;
  v_coverage := report_coverage(v_q);

  insert into report_run (id, business_id, location_id, report_key, version, period_start, period_end, made_on,
                          figures, coverage, paid_by, pass_key, created_by)
  values (v_id, v_business, v_place, v_key, v_version, v_from, v_today, v_today,
          v_figures, v_coverage, case when v_pass is null then 'unit' else 'pass' end, v_pass, v_actor);

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'report_run.made', 'report_run', v_id,
          jsonb_build_object('report', v_key, 'location_id', v_place, 'from', v_from, 'to', v_today,
                             'paid_by', case when v_pass is null then 'unit' else 'pass' end, 'pass', v_pass));

  return jsonb_build_object('id', v_id, 'existing', false, 'paid_by', case when v_pass is null then 'unit' else 'pass' end);
end;
$fn$;

revoke all on function package_place_scoped(text) from public, anon, authenticated;
revoke all on function package_quote_at_places() from public, anon, authenticated;
revoke all on function write_package_quote_at(jsonb) from public, anon, authenticated;
revoke all on function package_start_line(uuid, text, uuid) from public, anon, authenticated;
revoke all on function package_quote_credits() from public, anon, authenticated;
revoke all on function make_report_run(jsonb) from public, anon, authenticated;
grant execute on function write_package_quote_at(jsonb) to service_role;
grant execute on function make_report_run(jsonb) to service_role;
