-- ---------------------------------------------------------------------------
-- 0196  A sales role, a discount limit, and approval requests
-- (Package Builder, docs/planning/2026-12-package-builder/BUILD_ORDER.md, item 9)
--
-- 1. platform_admin.role takes 'sales' (PB1): someone who builds and sends
--    packages but does not approve. A sales person may draft a package
--    version, quote an approved version to a business, and prepare a claim
--    link for a business not on Ascend yet. Approving and retiring versions,
--    additions to paid packages, refunds, costs, sponsors and everything
--    else stay with admins (risk_admin_check, unchanged).
-- 2. package_policy keeps one number Collins sets: how far below the list
--    price a quote may go before another person must approve it
--    (approval_above_pct, a percentage of the list price of the parts kept).
--    It starts empty, which means no quote needs approval; the floor price
--    still holds for everyone, as before.
-- 3. package_discount_gate, inside write_package_quote: a quote deeper than
--    the limit is refused with package_needs_approval, so it never reaches
--    the owner, unless it carries an approval. The one exception is an admin
--    while there is no other admin (ANALYSIS point 1): it goes through and is
--    logged (package.discount_one_admin) for later review. A sales person's
--    claim link deeper than the limit is refused (package_needs_approval_prospect);
--    an admin's goes through and is logged (package.discount_by_admin).
--    The claim (0194) and a sponsor's package (0195) were priced when the
--    link or contract was made, so they carry an approval of their own.
-- 4. package_approval_request: ask_package_approval checks the quote exactly
--    as it would be written (a dry run that writes nothing), and keeps it
--    with the asker's reason; one waiting per business. An admin who did not
--    ask decides (decide_package_approval): approved, the quote is written
--    as the asker wrote it and reaches the owner; declined, with words the
--    asker reads. The asker or an admin can withdraw a waiting request.
--    Every step is in audit_log.
--
-- Checked against 0001 to 0195: platform_admin (role check from 0047, one
-- live row per person), risk_admin_check (0111), write_package_quote and
-- save_package_version (0186), write_package_quote_at (0193),
-- create_package_prospect and claim_package_prospect (0194),
-- allocate_sponsored_package (0195), audit_log (business_id nullable,
-- actor_person_id).
-- ---------------------------------------------------------------------------

alter table platform_admin drop constraint if exists platform_admin_role_check;
alter table platform_admin add constraint platform_admin_role_check check (role in ('moderator', 'admin', 'sales'));

create or replace function package_seller_check(p_person uuid)
returns void language plpgsql stable security definer
set search_path = public, pg_temp
as $fn$
begin
  if p_person is null or not exists (select 1 from platform_admin
                                      where person_id = p_person and role in ('admin', 'sales') and revoked_at is null) then
    raise exception 'admin_only: only a BVM platform admin or sales person can build and quote packages';
  end if;
end
$fn$;

create table if not exists package_policy (
  id boolean primary key default true check (id),
  approval_above_pct numeric(5,2) check (approval_above_pct is null or approval_above_pct between 0 and 100),
  updated_by uuid references person(id),
  updated_at timestamptz not null default now()
);
insert into package_policy (id) values (true) on conflict do nothing;
alter table package_policy enable row level security;
revoke all on package_policy from public, anon, authenticated;

create or replace function set_package_policy(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_pct numeric := round(nullif(p->>'approval_above_pct', '')::numeric, 2);
  v_row package_policy%rowtype;
begin
  perform risk_admin_check(v_admin);
  if v_pct is not null and (v_pct < 0 or v_pct > 100) then
    raise exception 'policy_pct_out_of_range';
  end if;
  update package_policy set approval_above_pct = v_pct, updated_by = v_admin, updated_at = now() where id
  returning * into v_row;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (null, v_admin, 'package.policy_set', 'package_policy', null, jsonb_build_object('approval_above_pct', v_pct));
  return to_jsonb(v_row);
end;
$fn$;

-- Whether a price this far below the list may go to the owner as it is.
create or replace function package_discount_gate(p_person uuid, p_business uuid, p_list numeric, p_amount numeric, p_where text)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_limit numeric := (select approval_above_pct from package_policy where id);
  v_pct numeric;
  v_admin boolean;
begin
  if v_limit is null or p_list is null or p_list <= 0 then
    return;
  end if;
  v_pct := round((p_list - p_amount) * 100 / p_list, 2);
  if v_pct <= v_limit or coalesce(current_setting('ascend.package_approved', true), '') <> '' then
    return;
  end if;
  v_admin := exists (select 1 from platform_admin where person_id = p_person and role = 'admin' and revoked_at is null);
  if p_where = 'prospect' then
    if not v_admin then
      raise exception 'package_needs_approval_prospect: %', v_limit;
    end if;
    insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
    values (p_business, p_person, 'package.discount_by_admin', 'package_prospect', null,
            jsonb_build_object('discount_pct', v_pct, 'limit_pct', v_limit, 'list', p_list, 'amount', p_amount));
    return;
  end if;
  if v_admin and not exists (select 1 from platform_admin where role = 'admin' and revoked_at is null and person_id <> p_person) then
    insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
    values (p_business, p_person, 'package.discount_one_admin', 'ascend_quote', null,
            jsonb_build_object('discount_pct', v_pct, 'limit_pct', v_limit, 'list', p_list, 'amount', p_amount));
    return;
  end if;
  raise exception 'package_needs_approval: %|%', v_pct, v_limit;
end;
$fn$;

create table if not exists package_approval_request (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  business_id uuid not null references business(id) on delete cascade,
  setup_request_id uuid references setup_request(id) on delete cascade,
  version_id uuid not null references package_version(id),
  fn text not null check (fn in ('quote', 'quote_at')),
  params jsonb not null,
  amount numeric(14,2) not null,
  list_amount numeric(14,2) not null,
  discount_pct numeric(5,2) not null,
  limit_pct numeric(5,2) not null,
  reason text not null check (char_length(reason) between 8 and 300),
  requested_by uuid not null references person(id),
  requested_at timestamptz not null default now(),
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'declined', 'withdrawn')),
  decided_by uuid references person(id),
  decided_at timestamptz,
  answer text check (answer is null or char_length(answer) between 8 and 300),
  quote_id uuid references ascend_quote(id) on delete set null,
  check ((status = 'waiting') = (decided_at is null)),
  check (status <> 'declined' or answer is not null)
);
create unique index if not exists package_approval_one_waiting on package_approval_request (business_id) where status = 'waiting';
create index if not exists package_approval_status on package_approval_request (status, requested_at desc);
alter table package_approval_request enable row level security;
revoke all on package_approval_request from public, anon, authenticated;

create or replace function ask_package_approval(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_asker uuid := (p->>'admin_person_id')::uuid;
  v_fn text := case when jsonb_typeof(p->'places') = 'array' and jsonb_array_length(p->'places') > 0 then 'quote_at' else 'quote' end;
  v_params jsonb := p - 'admin_person_id' - 'reason';
  v_reason text := btrim(coalesce(p->>'reason', ''));
  v_limit numeric := (select approval_above_pct from package_policy where id);
  v_q jsonb;
  v_list numeric;
  v_amount numeric;
  v_pct numeric;
  v_r package_approval_request%rowtype;
begin
  perform package_seller_check(v_asker);
  if char_length(v_reason) not between 8 and 300 then
    raise exception 'say_why';
  end if;
  if exists (select 1 from package_approval_request where business_id = (p->>'business_id')::uuid and status = 'waiting') then
    raise exception 'approval_already_waiting';
  end if;
  -- The quote as it would be written, every rule checked; nothing is kept.
  begin
    perform set_config('ascend.package_approved', 'dry run', true);
    v_q := case v_fn when 'quote_at' then write_package_quote_at(v_params || jsonb_build_object('admin_person_id', v_asker))
                     else write_package_quote(v_params || jsonb_build_object('admin_person_id', v_asker)) end;
    raise exception 'package_dry_run';
  exception when raise_exception then
    if sqlerrm <> 'package_dry_run' then
      raise;
    end if;
  end;
  select coalesce(sum((l->>'list_amount')::numeric), 0) into v_list from jsonb_array_elements(v_q->'lines') l;
  v_amount := round(coalesce(nullif(p->>'amount', '')::numeric, v_list), 2);
  v_pct := case when v_list > 0 then round((v_list - v_amount) * 100 / v_list, 2) else 0 end;
  if v_limit is null or v_pct <= v_limit then
    raise exception 'package_no_approval_needed';
  end if;
  insert into package_approval_request (reference, business_id, setup_request_id, version_id, fn, params, amount, list_amount,
                                        discount_pct, limit_pct, reason, requested_by)
  values ('AR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), (p->>'business_id')::uuid,
          nullif(p->>'setup_request_id', '')::uuid, (p->>'version_id')::uuid, v_fn, v_params, v_amount, v_list,
          v_pct, v_limit, v_reason, v_asker)
  returning * into v_r;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_r.business_id, v_asker, 'package.approval_asked', 'package_approval_request', v_r.id,
          jsonb_build_object('reference', v_r.reference, 'amount', v_amount, 'list', v_list, 'discount_pct', v_pct,
                             'limit_pct', v_limit, 'reason', v_reason));
  return to_jsonb(v_r);
end;
$fn$;

create or replace function decide_package_approval(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_yes boolean := coalesce((p->>'approve')::boolean, false);
  v_answer text := nullif(btrim(coalesce(p->>'answer', '')), '');
  v_r package_approval_request%rowtype;
  v_q jsonb;
begin
  perform risk_admin_check(v_admin);
  select * into v_r from package_approval_request where id = (p->>'request_id')::uuid for update;
  if not found then
    raise exception 'approval_not_found';
  end if;
  if v_r.status <> 'waiting' then
    raise exception 'approval_not_waiting: %', v_r.status;
  end if;
  if v_r.requested_by = v_admin then
    raise exception 'approval_own_request';
  end if;
  if v_answer is not null and char_length(v_answer) not between 8 and 300 then
    raise exception 'say_why';
  end if;
  if not v_yes then
    if v_answer is null then
      raise exception 'say_why';
    end if;
    update package_approval_request set status = 'declined', decided_by = v_admin, decided_at = now(), answer = v_answer
     where id = v_r.id returning * into v_r;
    insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
    values (v_r.business_id, v_admin, 'package.approval_declined', 'package_approval_request', v_r.id,
            jsonb_build_object('reference', v_r.reference, 'answer', v_answer));
    return to_jsonb(v_r);
  end if;
  perform set_config('ascend.package_approved', v_r.reference, true);
  v_q := case v_r.fn when 'quote_at' then write_package_quote_at(v_r.params || jsonb_build_object('admin_person_id', v_r.requested_by))
                     else write_package_quote(v_r.params || jsonb_build_object('admin_person_id', v_r.requested_by)) end;
  perform set_config('ascend.package_approved', '', true);
  update package_approval_request
     set status = 'approved', decided_by = v_admin, decided_at = now(), answer = v_answer, quote_id = (v_q->>'id')::uuid
   where id = v_r.id returning * into v_r;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_r.business_id, v_admin, 'package.approval_given', 'package_approval_request', v_r.id,
          jsonb_build_object('reference', v_r.reference, 'quote', v_q->>'reference', 'amount', v_r.amount,
                             'discount_pct', v_r.discount_pct, 'asked_by', v_r.requested_by));
  return to_jsonb(v_r);
end;
$fn$;

create or replace function withdraw_package_approval(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_person uuid := (p->>'admin_person_id')::uuid;
  v_r package_approval_request%rowtype;
begin
  perform package_seller_check(v_person);
  select * into v_r from package_approval_request where id = (p->>'request_id')::uuid for update;
  if not found then
    raise exception 'approval_not_found';
  end if;
  if v_r.status <> 'waiting' then
    raise exception 'approval_not_waiting: %', v_r.status;
  end if;
  if v_r.requested_by <> v_person
     and not exists (select 1 from platform_admin where person_id = v_person and role = 'admin' and revoked_at is null) then
    raise exception 'admin_only';
  end if;
  update package_approval_request set status = 'withdrawn', decided_by = v_person, decided_at = now()
   where id = v_r.id returning * into v_r;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_r.business_id, v_person, 'package.approval_withdrawn', 'package_approval_request', v_r.id,
          jsonb_build_object('reference', v_r.reference));
  return to_jsonb(v_r);
end;
$fn$;

-- save_package_version (0186): a sales person may draft. Unchanged otherwise.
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
  perform package_seller_check(v_admin);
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

-- write_package_quote (0186): a sales person may quote; a price deeper than the limit needs an approval. Unchanged otherwise.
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
  perform package_seller_check(v_admin);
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
  -- 0196: deeper than the limit Collins set needs an approval.
  perform package_discount_gate(v_admin, v_business, v_included_list, v_amount, 'quote');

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

-- create_package_prospect (0194): a sales person may prepare a link, within the limit. Unchanged otherwise.
create or replace function create_package_prospect(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_version package_version%rowtype;
  v_entry price_book_entry%rowtype;
  v_leave int[];
  v_c jsonb;
  v_pos int;
  v_list numeric := 0;
  v_kept int := 0;
  v_prepared boolean := false;
  v_floor numeric;
  v_amount numeric;
  v_days int := coalesce(nullif(p->>'open_days', '')::int, 30);
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_wants text[];
  v_row package_prospect%rowtype;
begin
  perform package_seller_check(v_admin);
  if v_days not between 1 and 60 then
    raise exception 'prospect_days_out_of_range';
  end if;
  select * into v_version from package_version where id = (p->>'version_id')::uuid;
  if not found or v_version.status <> 'approved' then
    raise exception 'package_not_approved';
  end if;
  if v_version.country_code <> 'GH' then
    raise exception 'package_other_country';
  end if;
  select * into v_entry from price_book_entry
   where sku = nullif(p->>'setup_sku', '') and country_code = 'GH' and active and offer_mode = 'ask';
  if not found then
    raise exception 'not_in_the_price_book: %', coalesce(p->>'setup_sku', '');
  end if;
  if exists (select 1 from package_prospect where phone_e164 = p->>'phone_e164' and status = 'open') then
    raise exception 'prospect_open_for_number';
  end if;

  -- The checks write_package_quote makes, for a business that holds nothing yet.
  select coalesce(array_agg(x::int), '{}') into v_leave from jsonb_array_elements_text(coalesce(p->'leave_out', '[]'::jsonb)) x;
  for v_c, v_pos in select e, o::int from jsonb_array_elements(v_version.components) with ordinality as t(e, o) loop
    continue when v_pos = any (v_leave);
    v_kept := v_kept + 1;
    v_list := v_list + (v_c->>'list_amount')::numeric;
    if v_c->>'kind' = 'work' or v_c->>'starts' = 'go_live' then
      v_prepared := true;
    end if;
  end loop;
  if v_kept = 0 or v_list <= 0 then
    raise exception 'package_nothing_left';
  end if;
  if v_prepared and nullif(btrim(coalesce(p->>'estimate', '')), '') is null then
    raise exception 'quote_scope_invalid';
  end if;
  v_floor := round(v_version.floor_amount * v_list / v_version.list_amount, 2);
  v_amount := round(coalesce(nullif(p->>'amount', '')::numeric, v_list), 2);
  if v_amount <= 0 or v_amount < v_floor then
    raise exception 'package_below_floor: %', v_floor;
  end if;
  if v_amount > v_list then
    raise exception 'package_above_list: %', v_list;
  end if;
  -- 0196: within the limit, or prepared by an admin (logged).
  perform package_discount_gate(v_admin, null, v_list, v_amount, 'prospect');

  select coalesce(array_agg(distinct w), '{}') into v_wants from jsonb_array_elements_text(coalesce(p->'wants', '[]'::jsonb)) w;
  insert into package_prospect (reference, token_hash, business_name, city, owner_name, phone_e164, entry_product_set,
                                setup_sku, wants, product_count, records_now, version_id, amount, leave_out, title,
                                included, excluded, owner_provides, estimate, held_days, note, created_by, expires_at)
  values ('PP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
          encode(sha256(convert_to(v_token, 'UTF8')), 'hex'),
          btrim(coalesce(p->>'business_name', '')), nullif(btrim(coalesce(p->>'city', '')), ''),
          btrim(coalesce(p->>'owner_name', '')), p->>'phone_e164', coalesce(p->>'entry_product_set', 'pos'),
          v_entry.sku, v_wants, nullif(p->>'product_count', ''), nullif(p->>'records_now', ''),
          v_version.id, v_amount, v_leave, nullif(btrim(coalesce(p->>'title', '')), ''),
          coalesce((select array_agg(btrim(x)) filter (where btrim(x) <> '') from jsonb_array_elements_text(coalesce(p->'included', '[]'::jsonb)) x), '{}'),
          coalesce((select array_agg(btrim(x)) filter (where btrim(x) <> '') from jsonb_array_elements_text(coalesce(p->'excluded', '[]'::jsonb)) x), '{}'),
          coalesce((select array_agg(btrim(x)) filter (where btrim(x) <> '') from jsonb_array_elements_text(coalesce(p->'owner_provides', '[]'::jsonb)) x), '{}'),
          nullif(btrim(coalesce(p->>'estimate', '')), ''), coalesce(nullif(p->>'held_days', '')::int, 7),
          nullif(btrim(coalesce(p->>'note', '')), ''), v_admin, now() + (v_days || ' days')::interval)
  returning * into v_row;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (null, v_admin, 'package.prospect_created', 'package_prospect', v_row.id,
          jsonb_build_object('reference', v_row.reference, 'business_name', v_row.business_name, 'version', v_version.id,
                             'amount', v_amount));
  return jsonb_build_object('id', v_row.id, 'reference', v_row.reference, 'token', v_token, 'expires_at', v_row.expires_at,
                            'has_account', exists (select 1 from person where phone_e164 = v_row.phone_e164));
end;
$fn$;

-- claim_package_prospect (0194): the price was checked when the link was made. Unchanged otherwise.
create or replace function claim_package_prospect(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_person uuid := (p->>'person_id')::uuid;
  v_phone text;
  v_pp package_prospect%rowtype;
  v_biz jsonb;
  v_req jsonb;
  v_quote jsonb;
begin
  select * into v_pp from package_prospect
   where token_hash = encode(sha256(convert_to(coalesce(p->>'token', ''), 'UTF8')), 'hex')
   for update;
  if not found then
    raise exception 'prospect_not_found';
  end if;
  if v_pp.status = 'claimed' then
    raise exception 'prospect_claimed';
  end if;
  if v_pp.status = 'withdrawn' then
    raise exception 'prospect_withdrawn';
  end if;
  if v_pp.expires_at <= now() then
    raise exception 'prospect_expired';
  end if;
  select phone_e164 into v_phone from person where id = v_person;
  if v_phone is null or v_phone <> v_pp.phone_e164 then
    raise exception 'prospect_other_number: %', right(v_pp.phone_e164, 2);
  end if;

  v_biz := create_business(jsonb_build_object(
    'person_id', v_person, 'name', v_pp.business_name, 'city', v_pp.city, 'country_code', 'GH',
    'archetype', case v_pp.entry_product_set when 'shop' then 'online_seller' when 'services' then 'appointment_service'
                                             when 'documents' then 'professional_firm' else 'walk_in_retail' end,
    'entry_product_set', v_pp.entry_product_set,
    'onboarding_source', jsonb_build_object('channel', 'ascend_prospect', 'prospect', v_pp.reference)));
  v_req := request_setup(jsonb_build_object(
    'business_id', v_biz->>'business_id', 'actor_membership_id', v_biz->>'membership_id', 'sku', v_pp.setup_sku,
    'wants', to_jsonb(v_pp.wants), 'product_count', v_pp.product_count, 'records_now', v_pp.records_now,
    'city', v_pp.city));
  perform set_config('ascend.package_approved', 'claim ' || v_pp.reference, true);
  v_quote := write_package_quote(jsonb_build_object(
    'admin_person_id', v_pp.created_by, 'business_id', v_biz->>'business_id', 'version_id', v_pp.version_id,
    'setup_request_id', v_req->>'id', 'amount', v_pp.amount, 'leave_out', to_jsonb(v_pp.leave_out),
    'title', v_pp.title, 'included', to_jsonb(v_pp.included), 'excluded', to_jsonb(v_pp.excluded),
    'owner_provides', to_jsonb(v_pp.owner_provides), 'estimate', v_pp.estimate, 'held_days', v_pp.held_days));

  update package_prospect
     set status = 'claimed', claimed_at = now(), claimed_by = v_person,
         business_id = (v_biz->>'business_id')::uuid, quote_id = (v_quote->>'id')::uuid
   where id = v_pp.id;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values ((v_biz->>'business_id')::uuid, v_person, 'package.prospect_claimed', 'package_prospect', v_pp.id,
          jsonb_build_object('reference', v_pp.reference, 'quote', v_quote->>'id'));
  return jsonb_build_object('business_id', v_biz->>'business_id', 'membership_id', v_biz->>'membership_id',
                            'quote_id', v_quote->>'id', 'setup_sku', v_pp.setup_sku);
end;
$fn$;

-- allocate_sponsored_package (0195): the contract's price was set by an admin. Unchanged otherwise.
create or replace function allocate_sponsored_package(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_business uuid := (p->>'business_id')::uuid;
  v_c sponsor_contract%rowtype;
  v_inst institution%rowtype;
  v_f jsonb;
  v_req uuid;
  v_entry price_book_entry%rowtype;
  v_quote jsonb;
  v_q ascend_quote%rowtype;
  v_a sponsor_allocation%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_c from sponsor_contract where id = (p->>'contract_id')::uuid for update;
  if not found then
    raise exception 'sponsor_contract_not_found';
  end if;
  if v_c.allocate_until < (now() at time zone 'Africa/Accra')::date then
    raise exception 'sponsor_contract_closed';
  end if;
  if not exists (select 1 from business where id = v_business and country_code = 'GH') then
    raise exception 'business_not_found';
  end if;
  if exists (select 1 from sponsor_allocation a join ascend_quote q on q.id = a.quote_id
              where a.contract_id = v_c.id and a.business_id = v_business
                and (a.status = 'accepted' or (a.status = 'offered' and q.status = 'open' and q.held_until > now()))) then
    raise exception 'sponsor_already_given';
  end if;
  v_f := sponsor_contract_figures(v_c.id);
  if (v_f->>'accepted')::int + (v_f->>'open')::int >= v_c.packages then
    raise exception 'sponsor_contract_full';
  end if;
  if (v_f->>'spent')::numeric + (v_f->>'held')::numeric + v_c.price_each > (v_f->>'received')::numeric then
    raise exception 'sponsor_funds_short: %', (v_f->>'received')::numeric - (v_f->>'spent')::numeric - (v_f->>'held')::numeric;
  end if;
  select * into v_inst from institution where id = v_c.institution_id;

  -- The work is accepted on a setup request (0161): the business's open one, or a new one.
  select id into v_req from setup_request where business_id = v_business and status in ('new', 'quoted')
   order by created_at desc limit 1;
  if v_req is null then
    select * into v_entry from price_book_entry where sku = v_c.setup_sku and country_code = 'GH' and active;
    insert into setup_request (business_id, reference, price_book_entry_id, sku, wants)
    values (v_business, setup_request_reference(), v_entry.id, v_entry.sku, array['bundle'])
    returning id into v_req;
  end if;

  perform set_config('ascend.package_approved', 'sponsor ' || v_c.reference, true);
  v_quote := write_package_quote(jsonb_build_object(
    'admin_person_id', v_admin, 'business_id', v_business, 'version_id', v_c.version_id, 'setup_request_id', v_req,
    'amount', v_c.price_each, 'estimate', nullif(btrim(coalesce(p->>'estimate', '')), ''), 'held_days', 14,
    'title', null));
  update ascend_quote
     set sponsor_contract_id = v_c.id,
         terms = coalesce(terms, '{}'::text[])
                 || ('Paid for by ' || v_inst.name || ' (' || v_c.programme || '). There is nothing for you to pay.')::text
                 || ('When it ends: ' || v_c.transition)::text
   where id = (v_quote->>'id')::uuid
  returning * into v_q;
  insert into sponsor_allocation (contract_id, business_id, quote_id, allocated_by)
  values (v_c.id, v_business, v_q.id, v_admin)
  returning * into v_a;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_business, v_admin, 'sponsor.package_given', 'sponsor_allocation', v_a.id,
          jsonb_build_object('contract', v_c.reference, 'quote', v_q.reference, 'amount', v_q.amount));
  return jsonb_build_object('allocation_id', v_a.id, 'quote_id', v_q.id, 'reference', v_q.reference, 'amount', v_q.amount);
end;
$fn$;

revoke all on function package_seller_check(uuid) from public, anon, authenticated;
revoke all on function package_discount_gate(uuid, uuid, numeric, numeric, text) from public, anon, authenticated;
revoke all on function set_package_policy(jsonb) from public, anon, authenticated;
revoke all on function ask_package_approval(jsonb) from public, anon, authenticated;
revoke all on function decide_package_approval(jsonb) from public, anon, authenticated;
revoke all on function withdraw_package_approval(jsonb) from public, anon, authenticated;
revoke all on function save_package_version(jsonb) from public, anon, authenticated;
revoke all on function write_package_quote(jsonb) from public, anon, authenticated;
revoke all on function create_package_prospect(jsonb) from public, anon, authenticated;
revoke all on function claim_package_prospect(jsonb) from public, anon, authenticated;
revoke all on function allocate_sponsored_package(jsonb) from public, anon, authenticated;
grant execute on function set_package_policy(jsonb) to service_role;
grant execute on function ask_package_approval(jsonb) to service_role;
grant execute on function decide_package_approval(jsonb) to service_role;
grant execute on function withdraw_package_approval(jsonb) to service_role;
grant execute on function save_package_version(jsonb) to service_role;
grant execute on function write_package_quote(jsonb) to service_role;
grant execute on function create_package_prospect(jsonb) to service_role;
grant execute on function claim_package_prospect(jsonb) to service_role;
grant execute on function allocate_sponsored_package(jsonb) to service_role;
