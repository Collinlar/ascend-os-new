-- 0172: Bulk Setup part one (round 8, R4), from the December design
-- (Ascend Products and Setup, screens 21 and 22).
--
-- 1. The four Bulk Setup packs in the price book as drawn (250 for GHS 25,
--    1,000 for GHS 75, 2,500 for GHS 150, 5,000 for GHS 250), price tests,
--    kept out of Add to your business. They buy processing capacity, not a
--    product limit, and it lasts 90 days.
-- 2. usage_pack takes bulk_setup; settle_ascend_order (copied whole from
--    0171) gives a Bulk Setup pack its 90 days.
-- 3. setup_job: a file brought in for Bulk Setup, its free analysis, its
--    column mapping and its rows, waiting for review (R5 imports it).
--    mapping_profile: a business's saved column mapping, found again by
--    the file's headers.
-- 4. save_setup_job(p), cancel_setup_job(p).
-- 5. decision_review_figures (copied whole from 0171) with two wording
--    fixes for a count of one: "is out" and "1 expires".
--
-- Nothing here uses capacity: duplicates, skipped and failed rows never
-- will, and accepted products only use it when R5 imports them.
--
-- Tables and functions read (checked against 0001 to 0171):
--   price_book_entry (country_code, sku, name, kind, amount, currency_code,
--   duration_days, capacity, section, blurb, offer_mode, product_set_key,
--   sort, active, terms, free_alternative, free_alternative_href, delivery),
--   usage_pack (expires_at), location, business_membership, audit_log,
--   require_permission, and everything decision_review_figures read in 0171.
-- ---------------------------------------------------------------------------

-- 1. Prices ---------------------------------------------------------------------

insert into price_book_entry (country_code, sku, name, kind, amount, currency_code, duration_days, capacity,
                              section, blurb, offer_mode, product_set_key, sort, active,
                              terms, free_alternative, free_alternative_href, delivery)
select 'GH', v.sku, v.name, 'capacity', v.amount, 'GHS', 90, jsonb_build_object('bulk_setup', v.units),
       null, 'Processing capacity for Bulk Setup', 'buy', null, v.sort, true,
       array['You buy processing capacity, not a product limit. Imported products stay forever.',
             'Duplicates, skipped and failed rows never use capacity.',
             'Capacity lasts 90 days from payment. Adding products by hand stays free.'],
       'Use the free import instead', '/products/import', 'switches_on'
  from (values ('bulk_setup_250',  'Bulk Setup, 250 products',   25,  250,  95),
               ('bulk_setup_1000', 'Bulk Setup, 1,000 products', 75,  1000, 96),
               ('bulk_setup_2500', 'Bulk Setup, 2,500 products', 150, 2500, 97),
               ('bulk_setup_5000', 'Bulk Setup, 5,000 products', 250, 5000, 98)) as v(sku, name, amount, units, sort)
on conflict (country_code, sku) do update
  set name = excluded.name, kind = excluded.kind, amount = excluded.amount, duration_days = excluded.duration_days,
      capacity = excluded.capacity, section = excluded.section, blurb = excluded.blurb,
      offer_mode = excluded.offer_mode, product_set_key = excluded.product_set_key, sort = excluded.sort,
      active = excluded.active, terms = excluded.terms, free_alternative = excluded.free_alternative,
      free_alternative_href = excluded.free_alternative_href, delivery = excluded.delivery;

-- 2. Bulk Setup capacity -------------------------------------------------------------

alter table usage_pack drop constraint if exists usage_pack_capability_check;
alter table usage_pack add constraint usage_pack_capability_check
  check (capability in ('smart_setup', 'whatsapp_sends', 'sms_sends', 'report_run', 'review_run', 'bulk_setup'));

-- 3. Setup jobs and saved mappings ------------------------------------------------------

create table if not exists mapping_profile (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  -- The file's headers, trimmed, lower case, in order, hashed.
  signature text not null,
  name text not null,
  headers jsonb not null,
  mapping jsonb not null,
  uses int not null default 1,
  last_used_at timestamptz not null default now(),
  created_by uuid references business_membership(id),
  created_at timestamptz not null default now(),
  constraint mapping_profile_signature_check check (signature ~ '^[0-9a-f]{64}$'),
  constraint mapping_profile_name_check check (char_length(name) between 1 and 120)
);
create unique index if not exists mapping_profile_once on mapping_profile (business_id, signature);
alter table mapping_profile enable row level security;

create table if not exists setup_job (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  reference text not null unique,
  kind text not null default 'bulk',
  status text not null default 'analysed',
  file_name text,
  file_hash text not null,
  file_bytes int not null default 0,
  location_id uuid references location(id),
  headers jsonb not null default '[]',
  mapping jsonb not null default '{}',
  profile_id uuid references mapping_profile(id),
  rows jsonb not null default '[]',
  rows_found int not null default 0,
  analysis jsonb not null default '{}',
  capacity_needed int not null default 0,
  created_by uuid references business_membership(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint setup_job_kind_check check (kind in ('bulk')),
  constraint setup_job_status_check check (status in ('analysed', 'reviewing', 'importing', 'done', 'cancelled')),
  constraint setup_job_hash_check check (file_hash ~ '^[0-9a-f]{64}$'),
  constraint setup_job_name_check check (file_name is null or char_length(file_name) <= 120),
  constraint setup_job_rows_check check (rows_found between 0 and 10000 and capacity_needed >= 0)
);
create index if not exists setup_job_business on setup_job (business_id, created_at desc);
-- The same file brought in again reopens its open job.
create unique index if not exists setup_job_open_once
  on setup_job (business_id, file_hash) where status in ('analysed', 'reviewing', 'importing');
alter table setup_job enable row level security;

-- 4. Saving and cancelling a job -----------------------------------------------------------

create or replace function save_setup_job(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_hash text := p->>'file_hash';
  v_place uuid := nullif(p->>'location_id', '')::uuid;
  v_rows jsonb := coalesce(p->'rows', '[]'::jsonb);
  v_sig text := nullif(p->>'signature', '');
  v_profile uuid;
  v_job setup_job%rowtype;
  v_id uuid;
  v_ref text;
begin
  perform require_permission(v_actor, v_business, array['catalogue.manage']);
  if v_hash is null or v_hash !~ '^[0-9a-f]{64}$' then raise exception 'file_hash_invalid'; end if;
  if jsonb_typeof(v_rows) <> 'array' or jsonb_array_length(v_rows) = 0 then raise exception 'no_rows'; end if;
  if jsonb_array_length(v_rows) > 10000 then raise exception 'too_many_rows'; end if;
  if v_place is not null and not exists (select 1 from location where id = v_place and business_id = v_business) then
    raise exception 'that place is not part of this business';
  end if;

  perform pg_advisory_xact_lock(hashtext('setup_job:' || v_business::text || ':' || v_hash));

  if v_sig is not null then
    insert into mapping_profile (business_id, signature, name, headers, mapping, created_by)
    values (v_business, v_sig, left(coalesce(nullif(p->>'profile_name', ''), 'Saved mapping'), 120),
            coalesce(p->'headers', '[]'::jsonb), coalesce(p->'mapping', '{}'::jsonb), v_actor)
    on conflict (business_id, signature) do update
      set mapping = excluded.mapping, headers = excluded.headers, uses = mapping_profile.uses + 1, last_used_at = now()
    returning id into v_profile;
  end if;

  select * into v_job from setup_job
   where business_id = v_business and file_hash = v_hash and status in ('analysed', 'reviewing', 'importing');
  if found then
    if v_job.status = 'analysed' then
      update setup_job
         set mapping = coalesce(p->'mapping', mapping), headers = coalesce(p->'headers', headers),
             rows = v_rows, rows_found = jsonb_array_length(v_rows), analysis = coalesce(p->'analysis', '{}'::jsonb),
             capacity_needed = greatest(0, coalesce((p->>'capacity_needed')::int, 0)),
             location_id = v_place, profile_id = coalesce(v_profile, profile_id), updated_at = now()
       where id = v_job.id;
    end if;
    return jsonb_build_object('id', v_job.id, 'reference', v_job.reference, 'existing', true, 'status', v_job.status);
  end if;

  v_id := gen_random_uuid();
  v_ref := 'SJ-' || upper(substr(replace(v_id::text, '-', ''), 1, 8));
  insert into setup_job (id, business_id, reference, kind, status, file_name, file_hash, file_bytes, location_id,
                         headers, mapping, profile_id, rows, rows_found, analysis, capacity_needed, created_by)
  values (v_id, v_business, v_ref, 'bulk', 'analysed', left(nullif(p->>'file_name', ''), 120), v_hash,
          greatest(0, coalesce((p->>'file_bytes')::int, 0)), v_place,
          coalesce(p->'headers', '[]'::jsonb), coalesce(p->'mapping', '{}'::jsonb), v_profile, v_rows,
          jsonb_array_length(v_rows), coalesce(p->'analysis', '{}'::jsonb),
          greatest(0, coalesce((p->>'capacity_needed')::int, 0)), v_actor);

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'setup_job.analysed', 'setup_job', v_id,
          jsonb_build_object('reference', v_ref, 'rows', jsonb_array_length(v_rows),
                             'capacity_needed', greatest(0, coalesce((p->>'capacity_needed')::int, 0))));
  return jsonb_build_object('id', v_id, 'reference', v_ref, 'existing', false, 'status', 'analysed');
end;
$fn$;

create or replace function cancel_setup_job(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_job setup_job%rowtype;
begin
  perform require_permission(v_actor, v_business, array['catalogue.manage']);
  select * into v_job from setup_job where id = (p->>'job_id')::uuid and business_id = v_business for update;
  if not found then raise exception 'job_not_found'; end if;
  if v_job.status <> 'analysed' then raise exception 'job_not_open: %', v_job.status; end if;
  -- The rows go; the counts stay so the list still reads true.
  update setup_job set status = 'cancelled', rows = '[]'::jsonb, updated_at = now() where id = v_job.id;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'setup_job.cancelled', 'setup_job', v_job.id, jsonb_build_object('reference', v_job.reference));
  return jsonb_build_object('id', v_job.id, 'status', 'cancelled');
end;
$fn$;

-- 5. Business Decision Review, worded for a count of one ------------------------------

create or replace function decision_review_figures(p jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_place uuid := nullif(p->>'location_id', '')::uuid;
  v_to date := coalesce(nullif(p->>'as_of', '')::date, current_date);
  v_q jsonb;
  v_r jsonb; v_s jsonb; v_sp jsonb; v_o jsonb; v_c jsonb;
  v_cands jsonb := '[]'::jsonb;
  v_risk numeric; v_names text; v_n int;
  v_exp_n int; v_exp_value numeric; v_expired int;
  v_cur numeric; v_prev numeric; v_change numeric;
  v_top jsonb;
  v_cost_pct numeric; v_cust_pct numeric;
  v_out jsonb;
begin
  if v_business is null then raise exception 'business_id is needed'; end if;
  v_q := jsonb_build_object('business_id', v_business, 'location_id', v_place, 'as_of', v_to);
  v_r := restock_figures(v_q);
  v_s := slow_stock_figures(v_q);
  v_sp := sales_performance_figures(v_q);
  v_o := receivables_figures(v_q);
  v_c := report_coverage(v_q);

  -- Restock
  select coalesce(sum((x->>'pace')::numeric * 14 * coalesce((x->>'price')::numeric, 0)), 0), count(*),
         string_agg(x->>'name', ' and ' order by (x->>'cover')::numeric nulls first) filter (where rn <= 2)
    into v_risk, v_n, v_names
    from (select x, row_number() over (order by (x->>'cover')::numeric nulls first) rn
            from jsonb_array_elements(v_r->'rows') x
           where x->>'action' in ('out', 'now') and not (x->>'do_not_reorder')::boolean) y;
  if v_n > 0 then
    v_cands := v_cands || jsonb_build_array(jsonb_build_object(
      'area', 'stock', 'key', 'restock', 'impact', round(v_risk, 2),
      'title', 'Restock ' || v_n || ' fast seller' || case when v_n = 1 then '' else 's' end || ' this week',
      'evidence', v_names || case when v_n > 2 then ' and others are' when v_n = 2 then ' are' else ' is' end || ' out or will run out within 7 days at your current pace.',
      'basis', 'Based on the last 30 days of sales and today''s stock',
      'action', 'Make a stock order', 'href', '/inventory?tab=orders'));
  end if;

  -- Owed
  if coalesce((v_o->>'overdue')::numeric, 0) > 0 then
    v_top := v_o->'customers'->0;
    v_cands := v_cands || jsonb_build_array(jsonb_build_object(
      'area', 'money', 'key', 'owed', 'impact', (v_o->>'overdue')::numeric,
      'title', 'Chase GHS ' || to_char((v_o->>'overdue')::numeric, 'FM999,999,990') || ' overdue from ' || (v_o->>'overdue_customers') || ' customer' || case when (v_o->>'overdue_customers')::int = 1 then '' else 's' end,
      'evidence', (v_top->>'name') || ' owes GHS ' || to_char((v_top->>'overdue')::numeric, 'FM999,999,990') || ', ' || (v_top->>'oldest') || ' days late.',
      'basis', 'Based on ' || (v_o->>'open') || ' open invoice' || case when (v_o->>'open')::int = 1 then '' else 's' end,
      'action', 'See unpaid invoices', 'href', '/documents'));
  end if;

  -- Expiry, free and always first in its own right
  select count(distinct e.item_id) filter (where e.days_left >= 0), coalesce(sum(e.quantity * e.unit_value) filter (where e.days_left >= 0), 0),
         count(distinct e.item_id) filter (where e.days_left < 0)
    into v_exp_n, v_exp_value, v_expired
    from expiry_report(v_business, 30) e
   where e.location_id in (select l.id from location l where l.business_id = v_business and l.active and (v_place is null or l.id = v_place));
  if v_exp_n > 0 or v_expired > 0 then
    v_cands := v_cands || jsonb_build_array(jsonb_build_object(
      'area', 'stock', 'key', 'expiry', 'impact', round(v_exp_value, 2), 'urgent', v_expired > 0,
      'title', case when v_expired > 0 then 'Take ' || v_expired || ' expired product' || case when v_expired = 1 then '' else 's' end || ' off sale'
                    else 'Check ' || v_exp_n || ' product' || case when v_exp_n = 1 then '' else 's' end || ' expiring in 30 days' end,
      'evidence', case when v_expired > 0 then v_expired || ' already expired' || case when v_exp_n > 0 then ', and ' || v_exp_n || case when v_exp_n = 1 then ' expires' else ' expire' end || ' within 30 days.' else '.' end
                       else 'GHS ' || to_char(v_exp_value, 'FM999,999,990') || ' of stock expires within 30 days.' end,
      'basis', 'From the expiry dates you recorded',
      'action', 'See expiry dates', 'href', '/inventory?tab=expiry'));
  end if;

  -- Slow stock
  if coalesce((v_s->>'listed')::int, 0) > 0 and coalesce((v_s->>'tied_up')::numeric, 0) > 0 then
    v_cands := v_cands || jsonb_build_array(jsonb_build_object(
      'area', 'stock', 'key', 'slow', 'impact', (v_s->>'tied_up')::numeric,
      'title', 'Stop reordering ' || (v_s->>'not_sold_60') || ' slow product' || case when (v_s->>'not_sold_60')::int = 1 then '' else 's' end,
      'evidence', 'GHS ' || to_char((v_s->>'tied_up')::numeric, 'FM999,999,990') || ' at cost has not moved in 60 days or more.',
      'basis', 'Value covers ' || (v_c->>'products_with_cost') || ' of ' || (v_c->>'products') || ' products',
      'action', 'See the slow stock report', 'href', '/reports/advanced/slow_stock'));
  end if;

  -- Sales trend
  v_cur := coalesce((v_sp->'cur'->>'net')::numeric, 0);
  v_prev := coalesce((v_sp->'prev'->>'net')::numeric, 0);
  if v_prev > 0 then v_change := round((v_cur - v_prev) / v_prev, 4); end if;
  if v_change is not null and v_change <= -0.10 then
    v_cands := v_cands || jsonb_build_array(jsonb_build_object(
      'area', 'sales', 'key', 'sales', 'impact', round(v_prev - v_cur, 2),
      'title', 'Sales are down ' || round(-v_change * 100) || '% on the 90 days before',
      'evidence', 'GHS ' || to_char(v_cur, 'FM999,999,990') || ' against GHS ' || to_char(v_prev, 'FM999,999,990') || '.',
      'basis', 'Net sales after refunds',
      'action', 'See sales performance', 'href', '/reports/advanced/sales'));
  end if;

  v_cost_pct := case when (v_c->>'products')::int > 0 then round((v_c->>'products_with_cost')::numeric / (v_c->>'products')::numeric, 4) end;
  v_cust_pct := case when (v_c->>'sales')::int > 0 then round((v_c->>'sales_with_customer')::numeric / (v_c->>'sales')::numeric, 4) end;

  v_out := jsonb_build_object(
    'as_of', v_to, 'from', v_to - 89, 'to', v_to, 'location_id', v_place,
    -- Expired goods on sale come first whatever the money; then the money each involves.
    'priorities', coalesce((select jsonb_agg(x order by coalesce((x->>'urgent')::boolean, false) desc, (x->>'impact')::numeric desc) from
                    (select x from jsonb_array_elements(v_cands) x
                      order by coalesce((x->>'urgent')::boolean, false) desc, (x->>'impact')::numeric desc limit 3) y), '[]'::jsonb),
    'considered', jsonb_array_length(v_cands),
    'areas', jsonb_build_object(
      'sales', jsonb_build_object('status', case when (v_c->>'sales')::int > 0 then 'included' else 'left_out' end,
                                  'net', v_cur, 'prev_net', v_prev, 'change', v_change),
      'stock', jsonb_build_object('status', case when (v_c->>'products_tracked')::int > 0 then 'included' else 'left_out' end,
                                  'running_low', (v_r->>'listed')::int, 'slow', (v_s->>'not_sold_60')::int),
      'money', jsonb_build_object('status', 'partly', 'owed', (v_o->>'outstanding')::numeric, 'overdue', (v_o->>'overdue')::numeric,
                                  'cost_coverage', v_cost_pct),
      'customers', jsonb_build_object('status', 'left_out', 'linked', v_cust_pct)
    )
  );
  return v_out;
end;
$fn$;

-- 6. Paying gives a Bulk Setup pack its 90 days (copied whole from 0171) ----------------

create or replace function settle_ascend_order(p_order uuid, p_with text, p_reference text, p_by uuid)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_order ascend_order%rowtype;
  v_entry price_book_entry%rowtype;
  v_result jsonb;
  v_purchase uuid;
  v_balance uuid;
  v_until timestamptz;
  v_delivery text;
  v_cap text;
begin
  select * into v_order from ascend_order where id = p_order for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if v_order.status <> 'waiting' then
    raise exception 'order_not_waiting: %', v_order.status;
  end if;

  if v_order.kind = 'top_up' then
    insert into balance_entry (business_id, kind, amount, currency_code, service_key, source_entity_type, source_entity_id)
    values (v_order.business_id, 'top_up', v_order.amount, v_order.currency_code, 'balance.top_up', 'ascend_order', v_order.id)
    returning id into v_balance;
  else
    select * into v_entry from price_book_entry where id = v_order.price_book_entry_id;
    v_result := record_purchase(jsonb_build_object(
      'business_id', v_order.business_id, 'sku', v_entry.sku,
      'product_set_key', coalesce(v_entry.product_set_key, '')));
    v_purchase := (v_result->>'purchase_id')::uuid;
    update purchase set amount = v_order.amount, description = v_order.description where id = v_purchase;
    if v_entry.product_set_key is not null and v_entry.duration_days is not null then
      select max(e.expires_at) into v_until
        from entitlement e
       where e.business_id = v_order.business_id and e.product_set_key = v_entry.product_set_key
         and e.source in ('purchase', 'sponsorship') and e.purchase_id is distinct from v_purchase
         and e.status in ('active', 'grace') and e.expires_at > now();
      if v_until is not null then
        update entitlement set starts_at = now(), expires_at = v_until + (v_entry.duration_days || ' days')::interval
         where purchase_id = v_purchase;
      end if;
    end if;
    -- K4: a pack of units, ready to use.
    if v_entry.kind = 'capacity' and v_entry.capacity is not null then
      select k into v_cap from jsonb_object_keys(v_entry.capacity) k
       where k in ('smart_setup', 'whatsapp_sends', 'sms_sends', 'report_run', 'review_run', 'bulk_setup') limit 1;
      if v_cap is not null and coalesce((v_entry.capacity->>v_cap)::int, 0) > 0 then
        -- R4: Bulk Setup capacity lasts its days (90) from payment.
        insert into usage_pack (business_id, capability, units, source, ascend_order_id, name, expires_at)
        values (v_order.business_id, v_cap, (v_entry.capacity->>v_cap)::int, 'purchase', v_order.id, v_entry.name,
                case when v_cap = 'bulk_setup' and v_entry.duration_days is not null
                     then now() + (v_entry.duration_days || ' days')::interval end)
        on conflict do nothing;
      end if;
    end if;
    v_delivery := case coalesce(v_entry.delivery, 'switches_on')
      when 'needs_approval' then 'awaiting_approval'
      when 'prepared' then 'preparing'
      else 'running' end;
  end if;

  update ascend_order
     set status = 'paid', paid_with = p_with, payment_reference = p_reference,
         recorded_by = p_by, recorded_at = now(),
         purchase_id = v_purchase, balance_entry_id = coalesce(v_balance, balance_entry_id),
         delivery_status = v_delivery,
         online_status = case when p_with in ('momo_online', 'card_online') then null else online_status end
   where id = v_order.id;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_order.business_id, p_by, 'ascend_order.paid', 'ascend_order', v_order.id,
          jsonb_build_object('reference', v_order.reference, 'amount', v_order.amount,
                             'paid_with', p_with, 'payment_reference', p_reference, 'recorded_by', p_by,
                             'delivery', v_delivery));

  return jsonb_build_object('order_id', v_order.id, 'reference', v_order.reference,
                            'purchase_id', v_purchase, 'balance_entry_id', v_balance, 'delivery', v_delivery);
end;
$fn$;

revoke all on function save_setup_job(jsonb) from public, anon, authenticated;
revoke all on function cancel_setup_job(jsonb) from public, anon, authenticated;
revoke all on function decision_review_figures(jsonb) from public, anon, authenticated;
revoke all on function settle_ascend_order(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function save_setup_job(jsonb) to service_role;
grant execute on function cancel_setup_job(jsonb) to service_role;
grant execute on function decision_review_figures(jsonb) to service_role;
grant execute on function settle_ascend_order(uuid, text, text, uuid) to service_role;
