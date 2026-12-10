-- ---------------------------------------------------------------------------
-- 0194  Selling a package to a business that is not on Ascend yet
-- (Package Builder, docs/planning/2026-12-package-builder/BUILD_ORDER.md, item 7)
--
-- Ascend's team meets an owner, agrees a package, and wants the quote
-- waiting for them the moment they sign up. A quote needs a business, and
-- the business does not exist yet, so the agreement is kept as a prospect
-- until the owner claims it.
--
-- 1. package_prospect: the business's name and city, the owner's name and
--    WhatsApp number, how they start (till, Shop, bookings or documents),
--    what they want ready (as a setup request asks), and the package as it
--    will be quoted: version, price, parts left out, scope, estimate, days
--    held. Ascend only: no owner or anonymous access.
-- 2. create_package_prospect (platform admin) checks it the way the quote
--    will be checked (an approved version, price between the floor and the
--    list price for the parts kept, an estimate when there is work), makes a
--    claim link token, keeps only its SHA-256, and returns the token once.
--    One open prospect per number.
-- 3. prospect_by_token reads what the claim page shows: no number in full,
--    only its last two digits.
-- 4. claim_package_prospect, for the person who just proved the number with
--    a WhatsApp code: the number must be the prospect's. In one
--    transaction it creates the business (create_business, onboarding
--    source 'ascend_prospect'), its setup request (request_setup, as the
--    new owner) and the package quote (write_package_quote, as the admin
--    who made the prospect), held from the claim. If any part fails,
--    nothing is created and the prospect stays open.
-- 5. withdraw_package_prospect (platform admin), with a reason. A prospect
--    is open for 1 to 60 days (30 unless said).
--
-- Checked against 0001 to 0193: person (phone_e164), create_business
-- (0010: person_id, name, city, country_code, archetype, entry_product_set,
-- onboarding_source; returns business_id, membership_id), request_setup and
-- setup_request's checks (0159), write_package_quote (0186),
-- package_version (status, country_code, components, list_amount,
-- floor_amount), price_book_entry (offer_mode, section), risk_admin_check
-- (0111), audit_log (business_id may be null).
-- ---------------------------------------------------------------------------

create table if not exists package_prospect (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  token_hash text not null unique,
  business_name text not null check (char_length(business_name) between 2 and 80),
  city text check (city is null or char_length(city) between 2 and 60),
  owner_name text not null check (char_length(owner_name) between 2 and 80),
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  entry_product_set text not null check (entry_product_set in ('pos', 'shop', 'services', 'documents')),
  setup_sku text not null,
  wants text[] not null check (cardinality(wants) > 0 and wants <@ array['sell_in_person', 'shop', 'services', 'documents',
                                 'another_place', 'move_records', 'printing', 'device', 'bundle']::text[]),
  product_count text check (product_count is null or product_count in ('under_50', '50_to_200', '200_to_1000', 'over_1000', 'not_sure')),
  records_now text check (records_now is null or records_now in ('nowhere', 'paper', 'phone_photos', 'excel', 'another_system')),
  version_id uuid not null references package_version(id),
  amount numeric(14,2) not null check (amount > 0),
  leave_out int[] not null default '{}',
  title text check (title is null or char_length(title) <= 80),
  included text[] not null default '{}',
  excluded text[] not null default '{}',
  owner_provides text[] not null default '{}',
  estimate text check (estimate is null or char_length(estimate) <= 120),
  held_days int not null default 7 check (held_days between 1 and 14),
  note text check (note is null or char_length(note) <= 300),
  created_by uuid not null references person(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'open' check (status in ('open', 'claimed', 'withdrawn')),
  claimed_at timestamptz,
  claimed_by uuid references person(id),
  business_id uuid references business(id) on delete cascade,
  quote_id uuid references ascend_quote(id) on delete cascade,
  withdrawn_at timestamptz,
  withdrawn_by uuid references person(id),
  withdraw_reason text check (withdraw_reason is null or char_length(withdraw_reason) between 8 and 300),
  check ((status = 'claimed') = (claimed_at is not null and business_id is not null and quote_id is not null)),
  check ((status = 'withdrawn') = (withdrawn_at is not null and withdraw_reason is not null))
);
create unique index if not exists package_prospect_one_open on package_prospect (phone_e164) where status = 'open';
create index if not exists package_prospect_business on package_prospect (business_id);
alter table package_prospect enable row level security;
revoke all on package_prospect from public, anon, authenticated;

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
  perform risk_admin_check(v_admin);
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

-- What the claim page shows. Never the full number.
create or replace function prospect_by_token(p_token text)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $fn$
  select jsonb_build_object(
           'id', pp.id, 'reference', pp.reference, 'status', pp.status,
           'open', pp.status = 'open' and pp.expires_at > now(),
           'expires_at', pp.expires_at, 'business_name', pp.business_name, 'city', pp.city,
           'owner_name', pp.owner_name, 'phone_ends', right(pp.phone_e164, 2), 'entry_product_set', pp.entry_product_set,
           'setup_sku', pp.setup_sku, 'business_id', pp.business_id,
           'package', coalesce(nullif(pp.title, ''), t.name), 'amount', pp.amount, 'estimate', pp.estimate,
           'parts', (select coalesce(jsonb_agg(e->>'label' order by o), '[]'::jsonb)
                       from jsonb_array_elements(v.components) with ordinality as x(e, o)
                      where not (o::int = any (pp.leave_out))))
    from package_prospect pp
    join package_version v on v.id = pp.version_id
    join package_template t on t.key = v.template_key
   where pp.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
$fn$;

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

create or replace function withdraw_package_prospect(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_reason text := btrim(coalesce(p->>'reason', ''));
  v_pp package_prospect%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_pp from package_prospect where id = (p->>'prospect_id')::uuid for update;
  if not found then
    raise exception 'prospect_not_found';
  end if;
  if v_pp.status <> 'open' then
    raise exception 'prospect_not_open';
  end if;
  if char_length(v_reason) not between 8 and 300 then
    raise exception 'say_why';
  end if;
  update package_prospect set status = 'withdrawn', withdrawn_at = now(), withdrawn_by = v_admin, withdraw_reason = v_reason
   where id = v_pp.id returning * into v_pp;
  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (null, v_admin, 'package.prospect_withdrawn', 'package_prospect', v_pp.id,
          jsonb_build_object('reference', v_pp.reference, 'reason', v_reason));
  return to_jsonb(v_pp) - 'token_hash';
end;
$fn$;

revoke all on function create_package_prospect(jsonb) from public, anon, authenticated;
revoke all on function prospect_by_token(text) from public, anon, authenticated;
revoke all on function claim_package_prospect(jsonb) from public, anon, authenticated;
revoke all on function withdraw_package_prospect(jsonb) from public, anon, authenticated;
grant execute on function create_package_prospect(jsonb) to service_role;
grant execute on function prospect_by_token(text) to service_role;
grant execute on function claim_package_prospect(jsonb) to service_role;
grant execute on function withdraw_package_prospect(jsonb) to service_role;
