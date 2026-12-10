-- ---------------------------------------------------------------------------
-- 0188  Change orders: adding to a paid package
-- (Package Builder, docs/planning/2026-12-package-builder/BUILD_ORDER.md, item 1)
--
-- After paying, the first thing a business asks is "can you add X". Until
-- now that was a separate quote with no link to the package. Now:
--
-- 1. write_change_quote (platform admin): a quote that adds parts to a paid
--    package. Parts are what Ascend sells today (passes, packs) or work with
--    a list price, checked as a package's parts are (package_components,
--    0186). The price can come down from the list by no more than the
--    package's own discount allows (its floor over its list), never above
--    the list. A pass that waits for go-live can only be added while the
--    owner has not yet accepted the setup: it then starts with the rest.
-- 2. Paying it (settle_ascend_order, unchanged) provisions its lines once,
--    as 0186 does, and records each line against the package it changes
--    (package_line.package_order_id), so My Package shows one package.
-- 3. Work in a change: while the package's setup is not accepted, it is
--    accepted with it (the owner's acceptance is still the only go-live);
--    after that, Ascend marks the change delivered on Offers and delivery,
--    and its waiting parts start then.
-- 4. A change quote is shown and paid on My Package. It is not tied to the
--    setup request, so the request's own quote stays the one it shows.
--
-- package_components gains a third argument (a change may hold a go-live
-- pass without work of its own); 0186's two-argument calls keep working.
--
-- Tables and functions read (checked against 0001 to 0187): ascend_quote,
-- ascend_order (status, quote_id, purchase_id, delivery_status,
-- delivered_at, refunded_at, business_id, reference, description),
-- package_version, package_template, package_line, setup_request
-- (delivered_at), price_book_entry, business (country_code),
-- risk_admin_check (0111), ascend_quote_reference (0154), audit_log.
-- ---------------------------------------------------------------------------

alter table ascend_quote add column if not exists change_of_order_id uuid references ascend_order(id);
create index if not exists ascend_quote_change_of on ascend_quote (change_of_order_id) where change_of_order_id is not null;

alter table package_line add column if not exists package_order_id uuid references ascend_order(id);
update package_line set package_order_id = order_id where package_order_id is null;
create index if not exists package_line_package_order on package_line (package_order_id);

-- 1. Parts, with the go-live rule optional -------------------------------------

drop function if exists package_components(jsonb, text);
create or replace function package_components(p_components jsonb, p_country text, p_go_live_alone boolean default false)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_out jsonb := '[]'::jsonb;
  v_c jsonb;
  v_kind text;
  v_entry price_book_entry%rowtype;
  v_qty int;
  v_label text;
  v_detail text;
  v_starts text;
  v_list numeric;
  v_cap text;
  v_units int;
  v_sets text[] := '{}';
  v_go_live boolean := false;
  v_work boolean := false;
begin
  if jsonb_typeof(p_components) is distinct from 'array' or jsonb_array_length(p_components) not between 1 and 12 then
    raise exception 'package_needs_parts';
  end if;
  for v_c in select * from jsonb_array_elements(p_components) loop
    v_kind := v_c->>'kind';
    v_detail := nullif(btrim(coalesce(v_c->>'detail', '')), '');
    if char_length(coalesce(v_detail, '')) > 120 then
      raise exception 'package_part_invalid';
    end if;
    if v_kind in ('pass', 'pack') then
      select * into v_entry from price_book_entry
       where country_code = p_country and sku = v_c->>'sku' and active and offer_mode = 'buy';
      if not found then
        raise exception 'package_part_not_on_sale: %', coalesce(v_c->>'sku', '');
      end if;
      v_label := coalesce(nullif(btrim(coalesce(v_c->>'label', '')), ''), v_entry.name);
      if char_length(v_label) not between 2 and 80 then
        raise exception 'package_part_invalid';
      end if;
      if v_kind = 'pass' then
        if v_entry.kind <> 'duration_pass' or v_entry.product_set_key is null or v_entry.duration_days is null then
          raise exception 'package_part_not_a_pass: %', v_entry.sku;
        end if;
        if v_entry.product_set_key = any (v_sets) then
          raise exception 'package_part_twice: %', v_entry.sku;
        end if;
        v_sets := v_sets || v_entry.product_set_key;
        v_starts := coalesce(nullif(v_c->>'starts', ''), 'payment');
        if v_starts not in ('payment', 'go_live') then
          raise exception 'package_part_invalid';
        end if;
        v_go_live := v_go_live or v_starts = 'go_live';
        v_out := v_out || jsonb_build_array(jsonb_build_object(
          'kind', 'pass', 'sku', v_entry.sku, 'quantity', 1, 'label', v_label, 'detail', v_detail,
          'starts', v_starts, 'product_set_key', v_entry.product_set_key, 'duration_days', v_entry.duration_days,
          'capacity', v_entry.capacity, 'list_amount', v_entry.amount));
      else
        v_qty := coalesce(nullif(v_c->>'quantity', '')::int, 1);
        if v_qty not between 1 and 20 then
          raise exception 'package_part_invalid';
        end if;
        v_cap := null;
        if v_entry.capacity is not null and jsonb_typeof(v_entry.capacity) = 'object' then
          select k into v_cap from jsonb_object_keys(v_entry.capacity) k
           where k in ('smart_setup', 'whatsapp_sends', 'sms_sends', 'report_run', 'review_run', 'bulk_setup', 'win_back_sends') limit 1;
        end if;
        v_units := coalesce((v_entry.capacity->>v_cap)::int, 0);
        if v_cap is null or v_units <= 0 or v_entry.kind <> 'capacity' then
          raise exception 'package_part_not_a_pack: %', v_entry.sku;
        end if;
        v_out := v_out || jsonb_build_array(jsonb_build_object(
          'kind', 'pack', 'sku', v_entry.sku, 'quantity', v_qty, 'label', v_label, 'detail', v_detail,
          'starts', 'payment', 'capability', v_cap, 'units', v_units * v_qty, 'duration_days', v_entry.duration_days,
          'list_amount', v_entry.amount * v_qty));
      end if;
    elsif v_kind = 'work' then
      v_label := btrim(coalesce(v_c->>'label', ''));
      -- 'amount' when drafted, 'list_amount' when a saved version is checked again.
      v_list := round(coalesce(nullif(v_c->>'amount', '')::numeric, nullif(v_c->>'list_amount', '')::numeric, -1), 2);
      if char_length(v_label) not between 2 and 80 or v_list < 0 or v_list > 100000 then
        raise exception 'package_part_invalid';
      end if;
      v_work := true;
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'kind', 'work', 'quantity', 1, 'label', v_label, 'detail', v_detail, 'list_amount', v_list));
    else
      raise exception 'package_part_invalid';
    end if;
  end loop;
  if v_go_live and not v_work and not p_go_live_alone then
    -- A pass that waits for go-live needs work whose acceptance is the go-live.
    raise exception 'package_go_live_needs_work';
  end if;
  return v_out;
end;
$fn$;

-- 2. Writing a change ---------------------------------------------------------

create or replace function write_change_quote(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_order ascend_order%rowtype;
  v_pkg_quote ascend_quote%rowtype;
  v_version package_version%rowtype;
  v_entry price_book_entry%rowtype;
  v_country text;
  v_accepted boolean;
  v_parts jsonb;
  v_list numeric;
  v_floor numeric;
  v_amount numeric;
  v_lines jsonb := '[]'::jsonb;
  v_c jsonb;
  v_share numeric;
  v_given numeric := 0;
  v_big int := 0;
  v_big_list numeric := -1;
  v_i int := 0;
  v_len text;
  v_detail text;
  v_prepared boolean := false;
  v_go_live boolean := false;
  v_title text := nullif(btrim(coalesce(p->>'title', '')), '');
  v_estimate text := nullif(btrim(coalesce(p->>'estimate', '')), '');
  v_note text := nullif(btrim(coalesce(p->>'note', '')), '');
  v_days int := coalesce(nullif(p->>'held_days', '')::int, 7);
  v_terms text[];
  v_quote ascend_quote%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_order from ascend_order where id = (p->>'order_id')::uuid;
  if not found or v_order.status <> 'paid' then
    raise exception 'package_not_paid';
  end if;
  if v_order.refunded_at is not null then
    raise exception 'package_refunded';
  end if;
  select * into v_pkg_quote from ascend_quote where id = v_order.quote_id;
  if not found or v_pkg_quote.package_version_id is null then
    raise exception 'not_a_package';
  end if;
  if v_pkg_quote.change_of_order_id is not null then
    -- Changes are added to the package itself, never to another change.
    raise exception 'change_of_a_change';
  end if;
  select * into v_version from package_version where id = v_pkg_quote.package_version_id;
  select country_code into v_country from business where id = v_order.business_id;
  select * into v_entry from price_book_entry where country_code = v_country and sku = 'managed_package' and active;
  if not found then
    raise exception 'not_in_the_price_book: managed_package';
  end if;
  if v_days not between 1 and 14 or char_length(coalesce(v_title, '')) > 80
     or char_length(coalesce(v_estimate, '')) > 120 or char_length(coalesce(v_note, '')) > 300 then
    raise exception 'quote_scope_invalid';
  end if;

  -- Accepted already: the package's setup is done, or it never had one.
  v_accepted := v_order.delivered_at is not null
    or v_pkg_quote.setup_request_id is null
    or exists (select 1 from setup_request r where r.id = v_pkg_quote.setup_request_id and r.delivered_at is not null);

  v_parts := package_components(p->'components', v_country, true);
  select sum((x->>'list_amount')::numeric) into v_list from jsonb_array_elements(v_parts) x;
  if coalesce(v_list, 0) <= 0 then
    raise exception 'package_list_zero';
  end if;
  for v_c in select * from jsonb_array_elements(v_parts) loop
    if v_c->>'kind' = 'work' then
      v_prepared := true;
    end if;
    if v_c->>'starts' = 'go_live' then
      v_go_live := true;
    end if;
  end loop;
  if v_go_live and v_accepted then
    raise exception 'change_go_live_after_setup';
  end if;
  if (v_prepared or v_go_live) and v_estimate is null then
    raise exception 'quote_scope_invalid';
  end if;

  -- The same discount the package allows, never more.
  v_floor := round(v_list * v_version.floor_amount / v_version.list_amount, 2);
  v_amount := round(coalesce(nullif(p->>'amount', '')::numeric, v_list), 2);
  if v_amount <= 0 or v_amount < v_floor then
    raise exception 'package_below_floor: %', v_floor;
  end if;
  if v_amount > v_list then
    raise exception 'package_above_list: %', v_list;
  end if;

  for v_c in select * from jsonb_array_elements(v_parts) loop
    v_i := v_i + 1;
    v_share := round(v_amount * (v_c->>'list_amount')::numeric / v_list, 2);
    v_given := v_given + v_share;
    if (v_c->>'list_amount')::numeric > v_big_list then
      v_big := v_i;
      v_big_list := (v_c->>'list_amount')::numeric;
    end if;
    v_len := case
      when (v_c->>'duration_days')::int = 365 then '12 months'
      when (v_c->>'duration_days')::int = 30 then '30 days'
      when v_c->>'duration_days' is not null then (v_c->>'duration_days') || ' days'
      else null end;
    v_detail := coalesce(v_c->>'detail', case
      when v_c->>'kind' = 'pass' and v_c->>'starts' = 'go_live' then v_len || ' from the day you accept the setup'
      when v_c->>'kind' = 'pass' then v_len || ' from payment'
      when v_c->>'kind' = 'pack' and v_len is not null then 'Use within ' || v_len
      else null end);
    v_lines := v_lines || jsonb_build_array((v_c - 'list_amount') || jsonb_build_object(
      'amount', v_share, 'list_amount', (v_c->>'list_amount')::numeric, 'detail', v_detail));
  end loop;
  v_lines := jsonb_set(v_lines, array[(v_big - 1)::text, 'amount'],
                       to_jsonb(((v_lines->(v_big - 1))->>'amount')::numeric + (v_amount - v_given)));

  v_terms := array['Added to your package ' || v_pkg_quote.description || ', bought with ' || v_order.reference || '.'];
  if v_prepared and not v_accepted then
    v_terms := v_terms || 'The work is accepted together with your setup.'::text;
  end if;
  v_terms := v_terms || 'Does not renew.'::text;

  update ascend_quote set status = 'cancelled' where change_of_order_id = v_order.id and status = 'open';

  insert into ascend_quote (business_id, reference, price_book_entry_id, sku, description, lines, amount, currency_code,
                            duration_days, terms, free_alternative, free_alternative_href, delivery, held_until,
                            created_by, offer_rule_id, scope, setup_request_id, quoted_by, package_version_id,
                            change_of_order_id)
  values (v_order.business_id, ascend_quote_reference(), v_entry.id, v_entry.sku,
          coalesce(v_title, 'Added to ' || v_pkg_quote.description), v_lines, v_amount, v_version.currency_code,
          null, v_terms, null, null, case when v_prepared or v_go_live then 'prepared' else 'switches_on' end,
          now() + (v_days || ' days')::interval, null, null,
          jsonb_build_object('included', (select coalesce(jsonb_agg(x->>'label'), '[]'::jsonb) from jsonb_array_elements(v_lines) x),
                             'excluded', '[]'::jsonb, 'owner_provides', '[]'::jsonb,
                             'estimate', coalesce(v_estimate, ''), 'note', v_note),
          null, v_admin, v_version.id, v_order.id)
  returning * into v_quote;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_order.business_id, v_admin, 'package.change_quoted', 'ascend_quote', v_quote.id,
          jsonb_build_object('quote', v_quote.reference, 'package_order', v_order.reference, 'amount', v_amount,
                             'list', v_list, 'floor', v_floor));
  return to_jsonb(v_quote);
end;
$fn$;

-- 3. Paying: lines belong to the package they change -----------------------------

create or replace function package_on_order_paid()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_quote ascend_quote%rowtype;
  v_version package_version%rowtype;
  v_l jsonb;
  v_no int;
  v_kind text;
  v_line uuid;
  v_pack uuid;
  v_prepared boolean := false;
  v_package uuid;
begin
  if not (old.status = 'waiting' and new.status = 'paid' and new.quote_id is not null) then
    return new;
  end if;
  select * into v_quote from ascend_quote where id = new.quote_id;
  if not found or v_quote.package_version_id is null then
    return new;
  end if;
  select * into v_version from package_version where id = v_quote.package_version_id;
  v_package := coalesce(v_quote.change_of_order_id, new.id);

  for v_l, v_no in select e, o::int from jsonb_array_elements(v_quote.lines) with ordinality as t(e, o) loop
    v_kind := v_l->>'kind';
    if v_kind is null then
      continue;
    end if;
    v_line := null;
    insert into package_line (order_id, quote_id, business_id, package_version_id, line_no, kind, label, sku,
                              product_set_key, capability, units, duration_days, capacity, starts, amount,
                              status, start_by, package_order_id)
    values (new.id, v_quote.id, new.business_id, v_version.id, v_no, v_kind, v_l->>'label', v_l->>'sku',
            v_l->>'product_set_key', v_l->>'capability', nullif(v_l->>'units', '')::int,
            nullif(v_l->>'duration_days', '')::int,
            case when jsonb_typeof(v_l->'capacity') = 'object' then v_l->'capacity' end,
            v_l->>'starts', coalesce(nullif(v_l->>'amount', '')::numeric, 0),
            case v_kind when 'pass' then 'waiting' when 'pack' then 'active' else 'to_do' end,
            case when v_kind = 'pass' and v_l->>'starts' = 'go_live'
                 then now() + (v_version.start_within_days || ' days')::interval end,
            v_package)
    on conflict (order_id, line_no) do nothing
    returning id into v_line;

    if v_kind = 'work' or (v_kind = 'pass' and v_l->>'starts' = 'go_live') then
      v_prepared := true;
    end if;
    if v_line is null then
      continue;
    end if;

    if v_kind = 'pack' then
      -- Not tied to the order: usage_pack keeps one pack per ordinary order.
      insert into usage_pack (business_id, capability, units, source, ascend_order_id, name, expires_at)
      values (new.business_id, v_l->>'capability', (v_l->>'units')::int, 'purchase', null, v_l->>'label',
              case when v_l->>'duration_days' is not null
                   then now() + ((v_l->>'duration_days') || ' days')::interval end)
      returning id into v_pack;
      update package_line set usage_pack_id = v_pack, started_at = now(), start_reason = 'payment' where id = v_line;
    elsif v_kind = 'pass' and v_l->>'starts' = 'payment' then
      perform package_start_line(v_line, 'payment', new.purchase_id);
    end if;
  end loop;

  new.delivery_status := case when v_prepared then 'preparing' else 'running' end;
  return new;
end;
$fn$;

-- 4. Go-live and delivery ----------------------------------------------------

-- The owner's acceptance is the go-live of a package with a setup request,
-- and of every change made to it before then (IM 11).
create or replace function package_delivery_guard()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_quote ascend_quote%rowtype;
begin
  if old.delivered_at is null and new.delivered_at is not null and new.quote_id is not null then
    select * into v_quote from ascend_quote where id = new.quote_id;
    if v_quote.change_of_order_id is not null then
      select q.* into v_quote from ascend_order o join ascend_quote q on q.id = o.quote_id where o.id = v_quote.change_of_order_id;
    end if;
    if v_quote.package_version_id is not null
       and exists (select 1 from setup_request r where r.id = v_quote.setup_request_id and r.delivered_at is null) then
      raise exception 'package_needs_owner_acceptance';
    end if;
  end if;
  return new;
end;
$fn$;

-- Delivered: waiting parts start, once, and the work is done; for a package,
-- that includes its changes, which are delivered with it.
create or replace function package_on_order_delivered()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  r record;
begin
  if old.delivered_at is null and new.delivered_at is not null then
    for r in select id from package_line
              where (order_id = new.id or package_order_id = new.id) and status = 'waiting'
              order by created_at, line_no loop
      perform package_start_line(r.id, 'go_live', null);
    end loop;
    update package_line set status = 'done', updated_at = now()
     where (order_id = new.id or package_order_id = new.id) and status = 'to_do';
    update ascend_order o set delivery_status = 'delivered', delivered_at = now()
      from ascend_quote q
     where q.id = o.quote_id and q.change_of_order_id = new.id
       and o.status = 'paid' and o.delivery_status = 'preparing' and o.delivered_at is null;
  end if;
  return new;
end;
$fn$;

-- 5. Paying a quote never touches another package's order -----------------------
--
-- pay_ascend_quote (0154) reuses, or when paying from the Balance cancels,
-- a waiting order for the same price book entry. Every package and change
-- is written against managed_package, so paying a change could take over or
-- cancel the package's own unpaid order. Unchanged from 0154 except that,
-- for a package or change quote, only an order for that same quote counts.

create or replace function pay_ascend_quote(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_funding text := coalesce(nullif(p->>'funding', ''), 'direct');
  v_quote ascend_quote%rowtype;
  v_waiting ascend_order%rowtype;
  v_order ascend_order%rowtype;
  v_pots jsonb;
  v_entry uuid;
  v_settled jsonb;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  if v_funding not in ('balance', 'direct') then
    raise exception 'funding_unknown';
  end if;

  select * into v_quote from ascend_quote
   where id = (p->>'quote_id')::uuid and business_id = v_business for update;
  if not found then
    raise exception 'quote_not_found';
  end if;
  if v_quote.status <> 'open' then
    raise exception 'quote_not_open: %', v_quote.status;
  end if;
  if v_quote.held_until <= now() then
    raise exception 'quote_expired';
  end if;

  select * into v_waiting from ascend_order
   where business_id = v_business and price_book_entry_id = v_quote.price_book_entry_id and status = 'waiting'
     -- Every package and change shares one price book entry (0186, 0188):
     -- only an order for this very quote is reused, never another package's.
     and (v_quote.package_version_id is null or quote_id = v_quote.id)
   for update;

  if v_funding = 'direct' then
    if found then
      -- A payment already under way keeps its order and its amount.
      if v_waiting.online_status in ('started', 'needs_a_person') then
        raise exception 'order_waiting: %', v_waiting.reference;
      end if;
      update ascend_order
         set amount = v_quote.amount, description = v_quote.description, quote_id = v_quote.id, requested_at = now()
       where id = v_waiting.id
      returning * into v_order;
    else
      insert into ascend_order (business_id, reference, kind, price_book_entry_id, description, amount, currency_code,
                                requested_by, quote_id)
      values (v_business, ascend_order_reference(), 'purchase', v_quote.price_book_entry_id, v_quote.description,
              v_quote.amount, v_quote.currency_code, v_actor, v_quote.id)
      returning * into v_order;
    end if;
    update ascend_quote set status = 'accepted', accepted_at = now(), accepted_by = v_actor, funding = 'direct', order_id = v_order.id
     where id = v_quote.id;
    insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
    values (v_business, v_actor, 'ascend_quote.accepted', 'ascend_quote', v_quote.id,
            jsonb_build_object('reference', v_quote.reference, 'order', v_order.reference, 'funding', 'direct', 'amount', v_order.amount));
    return jsonb_build_object('order_id', v_order.id, 'reference', v_order.reference, 'amount', v_order.amount,
                              'funding', 'direct', 'paid', false);
  end if;

  -- From the Balance. One spend at a time per business, so two taps or two
  -- devices cannot spend the same money twice.
  perform pg_advisory_xact_lock(hashtext('balance:' || v_business::text));

  if found then
    if v_waiting.online_status in ('started', 'needs_a_person') then
      raise exception 'order_waiting: %', v_waiting.reference;
    end if;
    update ascend_order set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Paid from the Balance instead'
     where id = v_waiting.id;
  end if;

  v_pots := balance_pots(v_business);
  if (v_pots->>'own_available')::numeric < v_quote.amount then
    raise exception 'balance_short: %', v_pots->>'own_available';
  end if;

  insert into ascend_order (business_id, reference, kind, price_book_entry_id, description, amount, currency_code,
                            requested_by, quote_id)
  values (v_business, ascend_order_reference(), 'purchase', v_quote.price_book_entry_id, v_quote.description,
          v_quote.amount, v_quote.currency_code, v_actor, v_quote.id)
  returning * into v_order;

  insert into balance_entry (business_id, kind, amount, currency_code, service_key, source_entity_type, source_entity_id)
  values (v_business, 'deduction', -v_quote.amount, v_quote.currency_code, 'billing.' || v_quote.sku, 'ascend_order', v_order.id)
  returning id into v_entry;
  update ascend_order set balance_entry_id = v_entry where id = v_order.id;

  v_settled := settle_ascend_order(v_order.id, 'balance', v_order.reference, null);

  update ascend_quote set status = 'accepted', accepted_at = now(), accepted_by = v_actor, funding = 'balance', order_id = v_order.id
   where id = v_quote.id;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'ascend_quote.paid_from_balance', 'ascend_quote', v_quote.id,
          jsonb_build_object('reference', v_quote.reference, 'order', v_order.reference, 'amount', v_quote.amount,
                             'balance_entry', v_entry));

  return jsonb_build_object('order_id', v_order.id, 'reference', v_order.reference, 'amount', v_order.amount,
                            'funding', 'balance', 'paid', true, 'delivery', v_settled->>'delivery');
end;
$fn$;

revoke all on function package_components(jsonb, text, boolean) from public, anon, authenticated;
revoke all on function write_change_quote(jsonb) from public, anon, authenticated;
revoke all on function package_on_order_paid() from public, anon, authenticated;
revoke all on function package_delivery_guard() from public, anon, authenticated;
revoke all on function package_on_order_delivered() from public, anon, authenticated;
revoke all on function pay_ascend_quote(jsonb) from public, anon, authenticated;
grant execute on function pay_ascend_quote(jsonb) to service_role;
