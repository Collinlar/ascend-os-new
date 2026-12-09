-- ---------------------------------------------------------------------------
-- 0186  Business solutions, Phase 1: a package quote that switches on what it
-- says (Package Builder, docs/planning/2026-12-package-builder/ANALYSIS.md,
-- section 7; Business Solutions PRD v1.0, Package Builder specification v1.0)
--
-- Until now a hand-written setup quote (0159) could promise "setup and 12
-- months of reports", but paying it switched on only the setup work: the
-- rest needed a grant by hand. Now:
--
-- 1. package_template and package_version: a recipe Ascend approves once.
--    Each version lists its parts: a pass (a price book duration pass that
--    is on sale, starting at payment or when the setup is accepted), a pack
--    (units from a price book pack on sale, at payment), or work Ascend
--    does (setup, training) with its list price. Only parts on sale can be
--    used (BS-05). The list price is the sum of the parts; the floor is set
--    by Ascend. An approved version never changes (PB-01): edits make a new
--    draft. While there is one platform admin, they approve their own
--    drafts; once there are two, the person who drafted cannot approve
--    (maker-checker, decision D-F).
-- 2. write_package_quote (platform admin): a quote for one business from an
--    approved version. A pass the business already holds for the whole term
--    is left out by itself; Ascend can leave out other parts. The floor
--    shrinks in proportion to what is left out, the price can never be
--    below it or above the list (no invented saving), and it is shared
--    across the lines in proportion to their list prices, so each line
--    carries its own amount. Every line is frozen on the quote: what it
--    switches on, how much, for how long, when it starts (BS-06). A package
--    with work, or with a pass that starts at go-live, must answer a setup
--    request, so the owner's acceptance (0161) is the go-live.
-- 3. Paying (settle_ascend_order, unchanged) records one purchase; a trigger
--    on the order then provisions each line once, keyed by (order, line):
--    packs and payment-start passes switch on at once, go-live passes wait,
--    work is listed to do. A pass the business already holds is extended
--    from its end, as settle does for a single pass. Retries and a second
--    webhook do nothing twice (PB-08).
-- 4. Go-live: when the order is marked delivered (accept_setup, 0161) every
--    waiting pass starts, once (PB-15, IM-27), and the work is done. Ascend
--    cannot mark a package with a setup request delivered on its own: only
--    the owner's acceptance does (IM 11). A pass still waiting at its latest
--    start (the version's start_within_days after payment, 60 by default)
--    starts then, so a stalled setup never holds the term forever
--    (start_due_package_lines, run by the relay).
-- 5. A refund (record_ascend_refund, 0167) cancels passes still waiting;
--    what already switched on stays on, as for any refund today.
-- 6. The managed_package price book entry ('ask', managed only, so it is
--    never sold by self-service) carries every package quote. The two old
--    bundles (bundle_grow_12m, bundle_run_12m) are retired: paying either
--    would have switched nothing on.
--
-- Not in this phase: place scope, change orders, line refunds, prospects,
-- sponsored allocations, Control Center screens (Phase 2), My Package
-- (Phase 3).
--
-- Tables and functions read (checked against 0001 to 0185 and live on
-- 9 December 2026): ascend_quote (business_id, reference, price_book_entry_id,
-- sku, description, lines, amount, currency_code, duration_days, terms,
-- free_alternative, free_alternative_href, delivery, held_until, status,
-- created_by, offer_rule_id, scope, setup_request_id, quoted_by),
-- ascend_order (status, quote_id, purchase_id, delivery_status, delivered_at,
-- refunded_at), entitlement, usage_pack, price_book_entry (presentation_family,
-- visibility_mode), setup_request (status, delivered_at, handled_by,
-- handled_at, asked_again_at), platform_admin, person, business,
-- risk_admin_check (0111), ascend_quote_reference (0154), audit_log.
-- ---------------------------------------------------------------------------

-- 1. Templates and versions ---------------------------------------------------

create table if not exists package_template (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{2,40}$'),
  name text not null check (char_length(name) between 3 and 60),
  description text check (description is null or char_length(description) <= 200),
  created_by uuid references person(id),
  created_at timestamptz not null default now()
);

create table if not exists package_version (
  id uuid primary key default gen_random_uuid(),
  template_key text not null references package_template(key),
  version int not null check (version > 0),
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  country_code text not null default 'GH',
  currency_code text not null default 'GHS',
  components jsonb not null check (jsonb_typeof(components) = 'array'),
  list_amount numeric(14,2) not null check (list_amount > 0),
  floor_amount numeric(14,2) not null check (floor_amount > 0),
  start_within_days int not null default 60 check (start_within_days between 7 and 180),
  terms text[] not null default '{}',
  drafted_by uuid references person(id),
  created_at timestamptz not null default now(),
  approved_by uuid references person(id),
  approved_at timestamptz,
  retired_at timestamptz,
  unique (template_key, version),
  check (floor_amount <= list_amount)
);
create unique index if not exists package_version_one_approved on package_version (template_key) where status = 'approved';

-- An approved version is a promise: it never changes, and only retires.
create or replace function package_version_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'package_version_locked';
    end if;
    return old;
  end if;
  if old.status <> 'draft' then
    if new.components is distinct from old.components or new.list_amount <> old.list_amount
       or new.floor_amount <> old.floor_amount or new.terms is distinct from old.terms
       or new.start_within_days <> old.start_within_days or new.template_key <> old.template_key
       or new.version <> old.version or new.country_code <> old.country_code or new.currency_code <> old.currency_code then
      raise exception 'package_version_locked';
    end if;
    if not (new.status = old.status or (old.status = 'approved' and new.status = 'retired')) then
      raise exception 'package_version_locked';
    end if;
  end if;
  return new;
end;
$fn$;

drop trigger if exists package_version_guard on package_version;
create trigger package_version_guard
  before update or delete on package_version
  for each row execute function package_version_guard();

-- The parts of a version, checked against the price book and given their
-- list prices. Raises on anything that cannot be sold.
create or replace function package_components(p_components jsonb, p_country text)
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
  if v_go_live and not v_work then
    -- A pass that waits for go-live needs work whose acceptance is the go-live.
    raise exception 'package_go_live_needs_work';
  end if;
  return v_out;
end;
$fn$;

-- Draft a version, or change a draft.
create or replace function save_package_version(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_key text := btrim(coalesce(p->>'template_key', ''));
  v_name text := nullif(btrim(coalesce(p->>'name', '')), '');
  v_description text := nullif(btrim(coalesce(p->>'description', '')), '');
  v_country text := coalesce(nullif(p->>'country_code', ''), 'GH');
  v_parts jsonb;
  v_list numeric;
  v_floor numeric := round(coalesce(nullif(p->>'floor_amount', '')::numeric, 0), 2);
  v_days int := coalesce(nullif(p->>'start_within_days', '')::int, 60);
  v_terms text[];
  v_version package_version%rowtype;
begin
  perform risk_admin_check(v_admin);
  if not exists (select 1 from package_template where key = v_key) then
    if v_name is null then
      raise exception 'package_needs_name';
    end if;
    insert into package_template (key, name, description, created_by) values (v_key, v_name, v_description, v_admin);
  elsif v_name is not null then
    update package_template set name = v_name, description = coalesce(v_description, description) where key = v_key;
  end if;

  v_parts := package_components(p->'components', v_country);
  select sum((x->>'list_amount')::numeric) into v_list from jsonb_array_elements(v_parts) x;
  if coalesce(v_list, 0) <= 0 then
    raise exception 'package_list_zero';
  end if;
  if v_floor <= 0 or v_floor > v_list then
    raise exception 'package_floor_invalid';
  end if;
  select coalesce(array_agg(btrim(x)) filter (where btrim(x) <> ''), '{}') into v_terms
    from jsonb_array_elements_text(coalesce(p->'terms', '[]'::jsonb)) x;
  if cardinality(v_terms) > 6 or exists (select 1 from unnest(v_terms) s where char_length(s) > 160) then
    raise exception 'package_terms_invalid';
  end if;

  if nullif(p->>'version_id', '') is not null then
    select * into v_version from package_version where id = (p->>'version_id')::uuid and template_key = v_key for update;
    if not found then
      raise exception 'package_version_not_found';
    end if;
    if v_version.status <> 'draft' then
      raise exception 'package_version_locked';
    end if;
    update package_version
       set components = v_parts, list_amount = v_list, floor_amount = v_floor, start_within_days = v_days,
           terms = v_terms, drafted_by = v_admin
     where id = v_version.id
    returning * into v_version;
  else
    insert into package_version (template_key, version, country_code, currency_code, components, list_amount,
                                 floor_amount, start_within_days, terms, drafted_by)
    values (v_key, coalesce((select max(version) from package_version where template_key = v_key), 0) + 1,
            v_country, 'GHS', v_parts, v_list, v_floor, v_days, v_terms, v_admin)
    returning * into v_version;
  end if;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (null, v_admin, 'package_version.saved', 'package_version', v_version.id,
          jsonb_build_object('template', v_key, 'version', v_version.version, 'list', v_list, 'floor', v_floor));
  return to_jsonb(v_version);
end;
$fn$;

-- Approve a draft: its parts are checked again, the approved version before
-- it retires. With a second admin, nobody approves their own draft.
create or replace function approve_package_version(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_version package_version%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_version from package_version where id = (p->>'version_id')::uuid for update;
  if not found then
    raise exception 'package_version_not_found';
  end if;
  if v_version.status <> 'draft' then
    raise exception 'package_version_locked';
  end if;
  if v_version.drafted_by = v_admin
     and (select count(*) from platform_admin where role = 'admin' and revoked_at is null) > 1 then
    raise exception 'needs_second_admin';
  end if;
  perform package_components(v_version.components, v_version.country_code);

  update package_version set status = 'retired', retired_at = now()
   where template_key = v_version.template_key and status = 'approved';
  update package_version set status = 'approved', approved_by = v_admin, approved_at = now()
   where id = v_version.id
  returning * into v_version;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (null, v_admin, 'package_version.approved', 'package_version', v_version.id,
          jsonb_build_object('template', v_version.template_key, 'version', v_version.version,
                             'drafted_by', v_version.drafted_by));
  return to_jsonb(v_version);
end;
$fn$;

-- Stop quoting a version. What was sold on it is not touched.
create or replace function retire_package_version(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_version package_version%rowtype;
begin
  perform risk_admin_check(v_admin);
  update package_version set status = 'retired', retired_at = now()
   where id = (p->>'version_id')::uuid and status = 'approved'
  returning * into v_version;
  if not found then
    raise exception 'package_version_not_approved';
  end if;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (null, v_admin, 'package_version.retired', 'package_version', v_version.id,
          jsonb_build_object('template', v_version.template_key, 'version', v_version.version));
  return to_jsonb(v_version);
end;
$fn$;

-- 2. The price book entry every package quote is written against -------------

insert into price_book_entry (country_code, sku, name, kind, amount, currency_code, duration_days, capacity,
                              section, blurb, offer_mode, product_set_key, sort, active, terms,
                              free_alternative, free_alternative_href, delivery, presentation_family, visibility_mode)
values ('GH', 'managed_package', 'Business solution', 'one_time', 0, 'GHS', null, null,
        'bundle', 'A solution Ascend prepares for your business', 'ask', null, 90, true,
        array['Ascend writes the parts and the price for your business before you pay.',
              'Your records stay yours when any part ends. Selling and your records stay free.'],
        null, null, 'prepared', 'managed', 'managed_only')
on conflict (country_code, sku) do update
   set name = excluded.name, kind = excluded.kind, section = excluded.section, blurb = excluded.blurb,
       offer_mode = excluded.offer_mode, active = true, terms = excluded.terms, delivery = excluded.delivery,
       presentation_family = excluded.presentation_family, visibility_mode = excluded.visibility_mode;

-- The two bundles from 0149 never said what they switch on.
update price_book_entry set active = false
 where country_code = 'GH' and sku in ('bundle_grow_12m', 'bundle_run_12m') and active;

alter table ascend_quote add column if not exists package_version_id uuid references package_version(id);

-- 3. What each paid line switched on ------------------------------------------

create table if not exists package_line (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references ascend_order(id),
  quote_id uuid not null references ascend_quote(id),
  business_id uuid not null references business(id),
  package_version_id uuid not null references package_version(id),
  line_no int not null check (line_no > 0),
  kind text not null check (kind in ('pass', 'pack', 'work')),
  label text not null,
  sku text,
  product_set_key text,
  capability text,
  units int,
  duration_days int,
  capacity jsonb,
  starts text check (starts is null or starts in ('payment', 'go_live')),
  amount numeric(14,2) not null check (amount >= 0),
  status text not null check (status in ('waiting', 'active', 'to_do', 'done', 'cancelled')),
  start_by timestamptz,
  started_at timestamptz,
  start_reason text check (start_reason is null or start_reason in ('payment', 'go_live', 'latest_start')),
  entitlement_id uuid references entitlement(id),
  usage_pack_id uuid references usage_pack(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, line_no)
);
create index if not exists package_line_waiting on package_line (start_by) where status = 'waiting';
create index if not exists package_line_business on package_line (business_id);

-- 4. Writing a package quote --------------------------------------------------

create or replace function write_package_quote(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_business uuid := (p->>'business_id')::uuid;
  v_country text;
  v_version package_version%rowtype;
  v_template package_template%rowtype;
  v_entry price_book_entry%rowtype;
  v_req setup_request%rowtype;
  v_has_req boolean := false;
  v_leave int[];
  v_c jsonb;
  v_pos int;
  v_until timestamptz;
  v_kept jsonb := '[]'::jsonb;
  v_left jsonb := '[]'::jsonb;
  v_covered jsonb := '[]'::jsonb;
  v_included_list numeric := 0;
  v_floor numeric;
  v_amount numeric;
  v_lines jsonb := '[]'::jsonb;
  v_share numeric;
  v_given numeric := 0;
  v_big int := 0;
  v_big_list numeric := -1;
  v_i int := 0;
  v_prepared boolean := false;
  v_len text;
  v_detail text;
  v_estimate text := nullif(btrim(coalesce(p->>'estimate', '')), '');
  v_title text := nullif(btrim(coalesce(p->>'title', '')), '');
  v_days int := coalesce(nullif(p->>'held_days', '')::int, 7);
  v_included text[];
  v_excluded text[];
  v_provides text[];
  v_terms text[];
  v_quote ascend_quote%rowtype;
begin
  perform risk_admin_check(v_admin);
  select country_code into v_country from business where id = v_business;
  if not found then
    raise exception 'business_not_found';
  end if;
  select * into v_version from package_version where id = (p->>'version_id')::uuid;
  if not found or v_version.status <> 'approved' then
    raise exception 'package_not_approved';
  end if;
  if v_version.country_code <> v_country then
    raise exception 'package_other_country';
  end if;
  select * into v_template from package_template where key = v_version.template_key;
  select * into v_entry from price_book_entry where country_code = v_country and sku = 'managed_package' and active;
  if not found then
    raise exception 'not_in_the_price_book: managed_package';
  end if;
  if v_days not between 1 and 14 or char_length(coalesce(v_title, '')) > 80
     or char_length(coalesce(v_estimate, '')) > 120 then
    raise exception 'quote_scope_invalid';
  end if;

  if nullif(p->>'setup_request_id', '') is not null then
    select * into v_req from setup_request
     where id = (p->>'setup_request_id')::uuid and business_id = v_business for update;
    if not found then
      raise exception 'request_not_found';
    end if;
    if v_req.status not in ('new', 'quoted') then
      raise exception 'request_not_open: %', v_req.status;
    end if;
    v_has_req := true;
  end if;

  select coalesce(array_agg(x::int), '{}') into v_leave from jsonb_array_elements_text(coalesce(p->'leave_out', '[]'::jsonb)) x;

  -- Which parts go on the quote. A pass the business holds for the whole
  -- term is left out by itself (PB 8, first case).
  for v_c, v_pos in select e, o::int from jsonb_array_elements(v_version.components) with ordinality as t(e, o) loop
    if v_c->>'kind' = 'pass' then
      select max(coalesce(e.expires_at, 'infinity'::timestamptz)) into v_until
        from entitlement e
       where e.business_id = v_business and e.product_set_key = v_c->>'product_set_key'
         and e.status in ('active', 'grace') and coalesce(e.expires_at, 'infinity'::timestamptz) > now();
      if v_until is not null and v_until >= now() + ((v_c->>'duration_days') || ' days')::interval then
        v_covered := v_covered || jsonb_build_array(jsonb_build_object(
          'label', v_c->>'label', 'until', case when v_until = 'infinity'::timestamptz then null else v_until end));
        continue;
      end if;
    end if;
    if v_pos = any (v_leave) then
      v_left := v_left || jsonb_build_array(v_c->>'label');
      continue;
    end if;
    v_kept := v_kept || jsonb_build_array(v_c || jsonb_build_object('position', v_pos));
    v_included_list := v_included_list + (v_c->>'list_amount')::numeric;
    if v_c->>'kind' = 'work' or v_c->>'starts' = 'go_live' then
      v_prepared := true;
    end if;
  end loop;

  if jsonb_array_length(v_kept) = 0 or v_included_list <= 0 then
    raise exception 'package_nothing_left';
  end if;
  if v_prepared and not v_has_req then
    -- Work is accepted by the owner on their setup request (0161).
    raise exception 'package_needs_setup_request';
  end if;
  if v_prepared and v_estimate is null then
    raise exception 'quote_scope_invalid';
  end if;

  v_floor := round(v_version.floor_amount * v_included_list / v_version.list_amount, 2);
  v_amount := round(coalesce(nullif(p->>'amount', '')::numeric, v_included_list), 2);
  if v_amount <= 0 or v_amount < v_floor then
    raise exception 'package_below_floor: %', v_floor;
  end if;
  if v_amount > v_included_list then
    raise exception 'package_above_list: %', v_included_list;
  end if;

  -- Share the price across the lines by list price; the rounding goes to
  -- the largest line.
  for v_c in select * from jsonb_array_elements(v_kept) loop
    v_i := v_i + 1;
    v_share := round(v_amount * (v_c->>'list_amount')::numeric / v_included_list, 2);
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

  select coalesce(array_agg(btrim(x)) filter (where btrim(x) <> ''), '{}') into v_included from jsonb_array_elements_text(coalesce(p->'included', '[]'::jsonb)) x;
  select coalesce(array_agg(btrim(x)) filter (where btrim(x) <> ''), '{}') into v_excluded from jsonb_array_elements_text(coalesce(p->'excluded', '[]'::jsonb)) x;
  select coalesce(array_agg(btrim(x)) filter (where btrim(x) <> ''), '{}') into v_provides from jsonb_array_elements_text(coalesce(p->'owner_provides', '[]'::jsonb)) x;
  if cardinality(v_included) = 0 then
    select array_agg(x->>'label') into v_included from jsonb_array_elements(v_lines) x;
  end if;
  if cardinality(v_included) > 12 or cardinality(v_excluded) > 12 or cardinality(v_provides) > 8
     or exists (select 1 from unnest(v_included || v_excluded || v_provides) s where char_length(s) > 160) then
    raise exception 'quote_scope_invalid';
  end if;

  v_terms := v_version.terms || v_entry.terms;
  if v_prepared and exists (select 1 from jsonb_array_elements(v_lines) x where x->>'starts' = 'go_live') then
    v_terms := v_terms || ('Parts that start with your setup begin the day you accept it, or '
                           || v_version.start_within_days || ' days after payment if that comes first.');
  end if;
  v_terms := v_terms || 'Does not renew.'::text;

  if v_has_req then
    update ascend_quote set status = 'cancelled' where setup_request_id = v_req.id and status = 'open';
  end if;

  insert into ascend_quote (business_id, reference, price_book_entry_id, sku, description, lines, amount, currency_code,
                            duration_days, terms, free_alternative, free_alternative_href, delivery, held_until,
                            created_by, offer_rule_id, scope, setup_request_id, quoted_by, package_version_id)
  values (v_business, ascend_quote_reference(), v_entry.id, v_entry.sku, coalesce(v_title, v_template.name),
          v_lines, v_amount, v_version.currency_code, null, v_terms, null, null,
          case when v_prepared then 'prepared' else 'switches_on' end,
          now() + (v_days || ' days')::interval, null, null,
          jsonb_build_object('included', to_jsonb(v_included), 'excluded', to_jsonb(v_excluded),
                             'owner_provides', to_jsonb(v_provides), 'estimate', v_estimate,
                             'already_yours', v_covered, 'left_out', v_left),
          case when v_has_req then v_req.id end, v_admin, v_version.id)
  returning * into v_quote;

  if v_has_req then
    update setup_request
       set status = 'quoted', handled_by = v_admin, handled_at = now(), asked_again_at = null, updated_at = now()
     where id = v_req.id;
  end if;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_business, v_admin, 'package.quoted', 'ascend_quote', v_quote.id,
          jsonb_build_object('quote', v_quote.reference, 'template', v_version.template_key,
                             'version', v_version.version, 'amount', v_amount, 'list', v_included_list,
                             'floor', v_floor, 'already_yours', v_covered, 'left_out', v_left,
                             'request', case when v_has_req then v_req.reference end));
  return to_jsonb(v_quote);
end;
$fn$;

-- 5. Switching parts on -------------------------------------------------------

-- Start one waiting pass, once. A pass of the same kind the business already
-- bought is extended from its end, as settle does for a single pass.
create or replace function package_start_line(p_line uuid, p_reason text, p_purchase uuid default null)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_line package_line%rowtype;
  v_purchase uuid := p_purchase;
  v_until timestamptz;
  v_ent uuid;
begin
  select * into v_line from package_line where id = p_line for update;
  if not found or v_line.kind <> 'pass' or v_line.status <> 'waiting' then
    return null;
  end if;
  if v_purchase is null then
    select purchase_id into v_purchase from ascend_order where id = v_line.order_id;
  end if;
  select max(e.expires_at) into v_until
    from entitlement e
   where e.business_id = v_line.business_id and e.product_set_key = v_line.product_set_key
     and e.source in ('purchase', 'sponsorship') and e.status in ('active', 'grace') and e.expires_at > now();
  insert into entitlement (business_id, product_set_key, source, purchase_id, status, capacity, grant_reason,
                           starts_at, expires_at)
  values (v_line.business_id, v_line.product_set_key, 'purchase', v_purchase, 'active', v_line.capacity,
          'package: ' || v_line.label, now(),
          coalesce(v_until, now()) + (v_line.duration_days || ' days')::interval)
  returning id into v_ent;
  update package_line
     set status = 'active', started_at = now(), start_reason = p_reason, entitlement_id = v_ent, updated_at = now()
   where id = v_line.id;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_line.business_id, null, 'package.part_started', 'package_line', v_line.id,
          jsonb_build_object('label', v_line.label, 'sku', v_line.sku, 'reason', p_reason, 'entitlement', v_ent));
  return v_ent;
end;
$fn$;

-- Paid: each line of a package quote, once.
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
begin
  if not (old.status = 'waiting' and new.status = 'paid' and new.quote_id is not null) then
    return new;
  end if;
  select * into v_quote from ascend_quote where id = new.quote_id;
  if not found or v_quote.package_version_id is null then
    return new;
  end if;
  select * into v_version from package_version where id = v_quote.package_version_id;

  for v_l, v_no in select e, o::int from jsonb_array_elements(v_quote.lines) with ordinality as t(e, o) loop
    v_kind := v_l->>'kind';
    if v_kind is null then
      continue;
    end if;
    v_line := null;
    insert into package_line (order_id, quote_id, business_id, package_version_id, line_no, kind, label, sku,
                              product_set_key, capability, units, duration_days, capacity, starts, amount,
                              status, start_by)
    values (new.id, v_quote.id, new.business_id, v_version.id, v_no, v_kind, v_l->>'label', v_l->>'sku',
            v_l->>'product_set_key', v_l->>'capability', nullif(v_l->>'units', '')::int,
            nullif(v_l->>'duration_days', '')::int,
            case when jsonb_typeof(v_l->'capacity') = 'object' then v_l->'capacity' end,
            v_l->>'starts', coalesce(nullif(v_l->>'amount', '')::numeric, 0),
            case v_kind when 'pass' then 'waiting' when 'pack' then 'active' else 'to_do' end,
            case when v_kind = 'pass' and v_l->>'starts' = 'go_live'
                 then now() + (v_version.start_within_days || ' days')::interval end)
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

drop trigger if exists package_on_order_paid on ascend_order;
create trigger package_on_order_paid
  before update of status on ascend_order
  for each row execute function package_on_order_paid();

-- Only the owner's acceptance is the go-live of a package with a setup
-- request: Ascend cannot mark it delivered on its own (IM 11).
create or replace function package_delivery_guard()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
begin
  if old.delivered_at is null and new.delivered_at is not null and new.quote_id is not null
     and exists (select 1 from ascend_quote q join setup_request r on r.id = q.setup_request_id
                  where q.id = new.quote_id and q.package_version_id is not null and r.delivered_at is null) then
    raise exception 'package_needs_owner_acceptance';
  end if;
  return new;
end;
$fn$;

drop trigger if exists package_delivery_guard on ascend_order;
create trigger package_delivery_guard
  before update of delivered_at on ascend_order
  for each row execute function package_delivery_guard();

-- Go-live: every waiting pass starts, once, and the work is done.
create or replace function package_on_order_delivered()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  r record;
begin
  if old.delivered_at is null and new.delivered_at is not null then
    for r in select id from package_line where order_id = new.id and status = 'waiting' order by line_no loop
      perform package_start_line(r.id, 'go_live', new.purchase_id);
    end loop;
    update package_line set status = 'done', updated_at = now() where order_id = new.id and status = 'to_do';
  end if;
  return new;
end;
$fn$;

drop trigger if exists package_on_order_delivered on ascend_order;
create trigger package_on_order_delivered
  after update of delivered_at on ascend_order
  for each row execute function package_on_order_delivered();

-- A refund cancels what has not started; what is on stays on (0167).
create or replace function package_on_order_refunded()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
begin
  if old.refunded_at is null and new.refunded_at is not null then
    update package_line set status = 'cancelled', updated_at = now()
     where order_id = new.id and status = 'waiting';
  end if;
  return new;
end;
$fn$;

drop trigger if exists package_on_order_refunded on ascend_order;
create trigger package_on_order_refunded
  after update of refunded_at on ascend_order
  for each row execute function package_on_order_refunded();

-- Passes still waiting at their latest start begin then. Run by the relay.
create or replace function start_due_package_lines(p_limit int default 50)
returns int
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  r record;
  v_n int := 0;
begin
  for r in select l.id from package_line l join ascend_order o on o.id = l.order_id
            where l.status = 'waiting' and l.start_by <= now() and o.refunded_at is null
            order by l.start_by limit greatest(1, least(p_limit, 500)) loop
    if package_start_line(r.id, 'latest_start') is not null then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$fn$;

-- 6. Access -------------------------------------------------------------------

alter table package_template enable row level security;
alter table package_version enable row level security;
alter table package_line enable row level security;
revoke all on package_template, package_version, package_line from anon, authenticated;

revoke all on function package_version_guard() from public, anon, authenticated;
revoke all on function package_components(jsonb, text) from public, anon, authenticated;
revoke all on function save_package_version(jsonb) from public, anon, authenticated;
revoke all on function approve_package_version(jsonb) from public, anon, authenticated;
revoke all on function retire_package_version(jsonb) from public, anon, authenticated;
revoke all on function write_package_quote(jsonb) from public, anon, authenticated;
revoke all on function package_start_line(uuid, text, uuid) from public, anon, authenticated;
revoke all on function package_on_order_paid() from public, anon, authenticated;
revoke all on function package_delivery_guard() from public, anon, authenticated;
revoke all on function package_on_order_delivered() from public, anon, authenticated;
revoke all on function package_on_order_refunded() from public, anon, authenticated;
revoke all on function start_due_package_lines(int) from public, anon, authenticated;
