-- ---------------------------------------------------------------------------
-- 0225  Ascend assigns a package to businesses, without waiting to be asked
-- (Collins, 20 December 2026)
--
-- Until now a package quote answered a business's own setup request: a
-- package with work could not be quoted without one (package_needs_setup_
-- request, 0186). But a business often wants the capabilities and does not
-- know how to ask; Ascend meets them, agrees a setup, reports and training,
-- and should be able to put it in place.
--
-- assign_package(p): one approved package version, to 1 to 50 businesses,
-- with a reason. Per assignment the admin chooses (Collins: admin chooses):
--
--   quote        each business gets the package quote, held 14 days, and it
--                switches on when they pay, exactly as today. A sales person
--                may do this.
--   switch_on    on at once, platform admins only, either
--     paid_outside   paid to Ascend outside the app (MoMo, bank transfer,
--                    cash, card) with the payment's reference; the order is
--                    settled with that method and the package's price, so
--                    revenue and partner commission are as for any payment
--     complimentary  Ascend gives it: the order is GHS 0 and paid_with
--                    'ascend_gift', so it adds nothing to revenue
--                    (purchase.amount 0), earns no commission (commission_
--                    qualify skips a base of 0, 0189), and cannot be
--                    refunded. The quote still shows what it is worth.
--
-- A package with work (setup, training) or a pass that starts at go-live
-- still runs through a setup request, so the owner accepts the work as
-- today (0161): the business's open package request is used, or one is
-- made, marked as arranged by Ascend. Parts the business already holds for
-- the whole term are left out by write_package_quote, as today.
--
-- Every business's result is kept: package_assignment (who, when, which
-- version, how, why) and package_assignment_business (quoted, switched on,
-- or refused with the reason, and the quote and order). One business
-- refused does not stop the others. Each business's audit has
-- package.assigned, which its owner sees in Activity history.
--
-- Checked against 0001 to 0224: ascend_order (amount check 0149, paid_with
-- check last set by 0203, quote_id), ascend_quote (funding check 0195,
-- status, accepted_at, accepted_by, order_id, setup_request_id),
-- setup_request and setup_request_one_open (0159), setup_request_reference,
-- ascend_order_reference, write_package_quote and package_seller_check
-- (0196), settle_ascend_order (0223), package_version (status, components,
-- template_key), package_template (name), package_line_refund (0189),
-- risk_admin_check (0111), audit_log, package_components (0191, carried
-- over with the pack kinds from pack_capabilities()). Safe to run twice.
-- ---------------------------------------------------------------------------

-- Every method there is (0203's list), and Ascend's gift.
alter table ascend_order drop constraint if exists ascend_order_paid_with_check;
alter table ascend_order add constraint ascend_order_paid_with_check
  check (paid_with is null or paid_with in ('bank_transfer', 'momo', 'cash', 'card', 'momo_online', 'card_online',
                                            'balance', 'sponsor', 'ascend_gift'));
-- Only a gift is GHS 0.
alter table ascend_order drop constraint if exists ascend_order_amount_check;
alter table ascend_order add constraint ascend_order_amount_check
  check (amount > 0 or (amount = 0 and paid_with = 'ascend_gift'));
alter table ascend_quote drop constraint if exists ascend_quote_funding_check;
alter table ascend_quote add constraint ascend_quote_funding_check
  check (funding is null or funding in ('balance', 'direct', 'sponsor', 'ascend'));

-- A gift is never refunded: nothing was paid.
create or replace function gift_no_refund()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if tg_table_name = 'package_line_refund' then
    if exists (select 1 from package_line l join ascend_order o on o.id = l.order_id
                where l.id = new.line_id and o.paid_with = 'ascend_gift') then
      raise exception 'gift_no_refund';
    end if;
  elsif old.refunded_at is null and new.refunded_at is not null and old.paid_with = 'ascend_gift' then
    raise exception 'gift_no_refund';
  end if;
  return new;
end;
$fn$;
drop trigger if exists gift_no_refund on package_line_refund;
create trigger gift_no_refund before insert on package_line_refund
  for each row execute function gift_no_refund();
drop trigger if exists gift_no_refund on ascend_order;
create trigger gift_no_refund before update of refunded_at on ascend_order
  for each row execute function gift_no_refund();

create table if not exists package_assignment (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  version_id uuid not null references package_version(id),
  mode text not null check (mode in ('quote', 'switch_on')),
  how text check (how is null or how in ('paid_outside', 'complimentary')),
  paid_with text check (paid_with is null or paid_with in ('bank_transfer', 'momo', 'cash', 'card')),
  payment_reference text check (payment_reference is null or char_length(payment_reference) between 3 and 80),
  amount numeric(14,2) check (amount is null or amount > 0),
  reason text not null check (char_length(reason) between 8 and 300),
  estimate text check (estimate is null or char_length(estimate) <= 120),
  created_by uuid not null references person(id),
  created_at timestamptz not null default now(),
  constraint package_assignment_how check ((mode = 'quote' and how is null) or (mode = 'switch_on' and how is not null)),
  constraint package_assignment_paid check (how is distinct from 'paid_outside' or (paid_with is not null and payment_reference is not null))
);
alter table package_assignment enable row level security;
revoke all on package_assignment from anon, authenticated;

create table if not exists package_assignment_business (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references package_assignment(id),
  business_id uuid not null references business(id),
  status text not null check (status in ('quoted', 'switched_on', 'refused')),
  quote_id uuid references ascend_quote(id),
  order_id uuid references ascend_order(id),
  refusal text,
  created_at timestamptz not null default now(),
  unique (assignment_id, business_id)
);
create index if not exists package_assignment_business_business on package_assignment_business (business_id, created_at desc);
alter table package_assignment_business enable row level security;
revoke all on package_assignment_business from anon, authenticated;

create or replace function assign_package(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := nullif(p->>'admin_person_id', '')::uuid;
  v_mode text := p->>'mode';
  v_how text := nullif(p->>'how', '');
  v_paid_with text := nullif(p->>'paid_with', '');
  v_ref text := nullif(btrim(coalesce(p->>'payment_reference', '')), '');
  v_reason text := btrim(coalesce(p->>'reason', ''));
  v_estimate text := nullif(btrim(coalesce(p->>'estimate', '')), '');
  v_amount numeric := nullif(p->>'amount', '')::numeric;
  v_version package_version%rowtype;
  v_template package_template%rowtype;
  v_entry price_book_entry%rowtype;
  v_ids uuid[];
  v_business uuid;
  v_prepared boolean;
  v_assignment package_assignment%rowtype;
  v_req uuid;
  v_quote jsonb;
  v_q ascend_quote%rowtype;
  v_order ascend_order%rowtype;
  v_results jsonb := '[]'::jsonb;
  v_err text;
begin
  if v_mode = 'switch_on' then
    perform risk_admin_check(v_admin);
  elsif v_mode = 'quote' then
    perform package_seller_check(v_admin);
  else
    raise exception 'mode_unknown';
  end if;
  if char_length(v_reason) not between 8 and 300 then raise exception 'reason_needed'; end if;
  if v_mode = 'switch_on' and v_how not in ('paid_outside', 'complimentary') then raise exception 'how_unknown'; end if;
  if v_mode = 'quote' then v_how := null; v_paid_with := null; v_ref := null; end if;
  if v_how = 'paid_outside' and (v_paid_with not in ('bank_transfer', 'momo', 'cash', 'card') or char_length(coalesce(v_ref, '')) < 3) then
    raise exception 'payment_needed';
  end if;
  if v_how is distinct from 'paid_outside' then v_paid_with := null; v_ref := null; end if;

  select * into v_version from package_version where id = nullif(p->>'version_id', '')::uuid;
  if not found or v_version.status <> 'approved' then raise exception 'package_not_approved'; end if;
  select * into v_template from package_template where key = v_version.template_key;
  v_prepared := exists (select 1 from jsonb_array_elements(v_version.components) c
                         where c->>'kind' = 'work' or c->>'starts' = 'go_live');
  if v_prepared and v_estimate is null then raise exception 'estimate_needed'; end if;

  begin
    select array_agg(distinct x::uuid) into v_ids from jsonb_array_elements_text(p->'business_ids') x;
  exception when others then
    raise exception 'bad_request';
  end;
  if v_ids is null or cardinality(v_ids) not between 1 and 50 then raise exception 'businesses_1_to_50'; end if;
  if exists (select 1 from unnest(v_ids) i where not exists (select 1 from business b where b.id = i)) then
    raise exception 'business_not_found';
  end if;
  select * into v_entry from price_book_entry where sku = 'managed_package' and country_code = 'GH' and active;
  if not found then raise exception 'not_in_the_price_book: managed_package'; end if;

  insert into package_assignment (reference, version_id, mode, how, paid_with, payment_reference, amount, reason, estimate, created_by)
  values ('PA-' || to_char(now() at time zone 'Africa/Accra', 'YYMMDD') || '-' || upper(substr(md5(gen_random_uuid()::text), 1, 5)),
          v_version.id, v_mode, v_how, v_paid_with, v_ref, v_amount, v_reason, v_estimate, v_admin)
  returning * into v_assignment;

  foreach v_business in array v_ids loop
    begin
      v_req := null;
      if v_prepared then
        select id into v_req from setup_request
         where business_id = v_business and price_book_entry_id = v_entry.id and status in ('new', 'quoted')
         order by created_at desc limit 1;
        if v_req is null then
          insert into setup_request (business_id, reference, price_book_entry_id, sku, wants, note)
          values (v_business, setup_request_reference(), v_entry.id, v_entry.sku, array['bundle'],
                  left('Arranged by Ascend (' || v_assignment.reference || '): ' || v_reason, 600))
          returning id into v_req;
        end if;
      end if;

      v_quote := write_package_quote(jsonb_build_object(
        'admin_person_id', v_admin, 'business_id', v_business, 'version_id', v_version.id,
        'setup_request_id', v_req, 'amount', v_amount, 'estimate', v_estimate, 'held_days', 14, 'title', null));
      select * into v_q from ascend_quote where id = (v_quote->>'id')::uuid;

      if v_mode = 'switch_on' then
        insert into ascend_order (business_id, reference, kind, price_book_entry_id, description, amount, currency_code,
                                  requested_by, quote_id, paid_with)
        values (v_business, ascend_order_reference(), 'purchase', v_q.price_book_entry_id, v_q.description,
                case when v_how = 'complimentary' then 0 else v_q.amount end, v_q.currency_code, null, v_q.id,
                case when v_how = 'complimentary' then 'ascend_gift' end)
        returning * into v_order;
        update ascend_quote
           set status = 'accepted', accepted_at = now(), accepted_by = null, order_id = v_order.id,
               funding = case when v_how = 'complimentary' then 'ascend' else 'direct' end,
               terms = coalesce(terms, '{}'::text[])
                       || (case when v_how = 'complimentary' then 'Given by Ascend. There is nothing for you to pay.'
                                else 'Paid to Ascend outside the app, reference ' || v_ref || '.' end)::text
         where id = v_q.id;
        perform settle_ascend_order(v_order.id, coalesce(v_paid_with, 'ascend_gift'),
                                    coalesce(v_ref, v_assignment.reference), v_admin);
        insert into package_assignment_business (assignment_id, business_id, status, quote_id, order_id)
        values (v_assignment.id, v_business, 'switched_on', v_q.id, v_order.id);
      else
        insert into package_assignment_business (assignment_id, business_id, status, quote_id)
        values (v_assignment.id, v_business, 'quoted', v_q.id);
      end if;

      insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
      values (v_business, v_admin, 'package.assigned', 'package_assignment', v_assignment.id,
              jsonb_build_object('assignment', v_assignment.reference, 'package', v_template.name, 'mode', v_mode,
                                 'how', v_how, 'quote', v_q.reference, 'amount', v_q.amount,
                                 'order', case when v_mode = 'switch_on' then v_order.reference end, 'reason', v_reason));
      v_results := v_results || jsonb_build_array(jsonb_build_object('business_id', v_business,
                     'status', case when v_mode = 'switch_on' then 'switched_on' else 'quoted' end,
                     'quote', v_q.reference, 'amount', v_q.amount));
    exception when others then
      get stacked diagnostics v_err = message_text;
      insert into package_assignment_business (assignment_id, business_id, status, refusal)
      values (v_assignment.id, v_business, 'refused', left(v_err, 300))
      on conflict (assignment_id, business_id) do nothing;
      v_results := v_results || jsonb_build_array(jsonb_build_object('business_id', v_business, 'status', 'refused', 'refusal', left(v_err, 300)));
    end;
  end loop;

  return jsonb_build_object('assignment_id', v_assignment.id, 'reference', v_assignment.reference, 'results', v_results);
end;
$fn$;

revoke all on function gift_no_refund() from public, anon, authenticated;
revoke all on function assign_package(jsonb) from public, anon, authenticated;
grant execute on function assign_package(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- package_components (0191), with the kinds of pack from pack_capabilities()
-- (0223), so a barcode pack can be part of a package. Unchanged otherwise.
-- ---------------------------------------------------------------------------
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
  v_steps jsonb;
  v_step text;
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
           where k = any (pack_capabilities()) limit 1;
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
      -- Named steps Ascend ticks as the work goes (0191): up to 8, each 2 to 60 characters.
      v_steps := '[]'::jsonb;
      if v_c ? 'milestones' then
        if jsonb_typeof(v_c->'milestones') <> 'array' or jsonb_array_length(v_c->'milestones') > 8 then
          raise exception 'package_part_invalid';
        end if;
        for v_step in select btrim(x) from jsonb_array_elements_text(v_c->'milestones') x loop
          if v_step = '' then
            continue;
          end if;
          if char_length(v_step) not between 2 and 60 or v_steps ? v_step then
            raise exception 'package_step_invalid';
          end if;
          v_steps := v_steps || to_jsonb(v_step);
        end loop;
      end if;
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'kind', 'work', 'quantity', 1, 'label', v_label, 'detail', v_detail, 'list_amount', v_list)
        || case when jsonb_array_length(v_steps) > 0 then jsonb_build_object('milestones', v_steps) else '{}'::jsonb end);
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

revoke all on function package_components(jsonb, text, boolean) from public, anon, authenticated;
