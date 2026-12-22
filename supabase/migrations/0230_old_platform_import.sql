-- 0230: moving a business over from the older AscendSME platform (round 1).
--
-- The plan is docs/planning/2026-12-old-platform-move/MAPPING.md. The script
-- scripts/move-old-platform.mjs reads the old project, shows a dry run, and
-- calls import_old_business once per approved business. One call is one
-- transaction: a business arrives whole or not at all (SHOP-MIG-008).
--
--   1. old_platform_import: one row per business moved, kept after an undo.
--      old_platform_map: which old record became which new one (SHOP-MIG-005).
--   2. import_old_business(p): owner, business, place, products, services,
--      opening stock, customers, Shop, document details and plan access.
--      Always makes a new business. It never writes to one already here.
--   3. undo_old_business_import(p): takes it all out again, only while
--      nobody has used it. Anything added since makes it refuse.
--
-- Nothing here is score evidence: business.created and opening stock carry
-- no evidence rule, and no sale, order or payment is made (SHOP-MIG-013).
-- Nobody is marked as agreeing to marketing. Somebody who said no stays no.
--
-- Tables touched (checked against 0001 to 0229): person, business, location,
--   catalogue_item, channel_listing, customer, shop_settings,
--   shop_slug_history, document_branding, entitlement, audit_log. Through
--   existing functions: create_business (0010), enable_product_set (0077),
--   record_stock_movement (0070), find_or_create_customer (0064).
-- Safe to run twice.

create table if not exists old_platform_import (
  id uuid primary key default gen_random_uuid(),
  old_business_id uuid not null,
  -- No foreign keys: this row outlives an undo, which deletes both.
  business_id uuid not null,
  person_id uuid not null,
  created_person boolean not null,
  status text not null default 'saved' check (status in ('saved', 'undone')),
  plan_code text not null,
  counts jsonb not null default '{}'::jsonb,
  requested_by text not null,
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  undone_by text,
  undo_reason text
);
create unique index if not exists old_platform_import_once
  on old_platform_import (old_business_id) where status = 'saved';
alter table old_platform_import enable row level security;
revoke all on old_platform_import from public, anon, authenticated;
grant select on old_platform_import to service_role;

create table if not exists old_platform_map (
  import_id uuid not null references old_platform_import(id),
  old_table text not null,
  old_id uuid not null,
  new_table text not null,
  new_id uuid not null,
  primary key (import_id, old_table, old_id)
);
create index if not exists old_platform_map_new on old_platform_map (new_id);
alter table old_platform_map enable row level security;
revoke all on old_platform_map from public, anon, authenticated;
grant select on old_platform_map to service_role;

-- ---------------------------------------------------------------------------
-- 2. Move one business
--
-- p: old_business_id, plan_code, requested_by, use_existing_person (default
--    false), owner {old_id, name, phone, email}, business {name, archetype},
--    place {address, city, region}, sets [product set keys], slug,
--    other_slugs [], items [{old_ids: [{table, id}], kind, name, description,
--    category, sku, price, cost, stock, track_stock, low_stock, photo,
--    attributes, active, shop: {visible, price, media}}],
--    customers [{old_ids, name, phone, email, note, said_no}],
--    shop {logo_url, cover_url, summary, delivery_note}, branding {...},
--    access [{key, until, reason}]
-- ---------------------------------------------------------------------------
create or replace function import_old_business(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_old uuid := (p->>'old_business_id')::uuid;
  v_by text := nullif(btrim(coalesce(p->>'requested_by', '')), '');
  v_code text := nullif(btrim(coalesce(p->>'plan_code', '')), '');
  v_phone text := btrim(coalesce(p#>>'{owner,phone}', ''));
  v_name text := btrim(coalesce(p#>>'{business,name}', ''));
  v_slug text := nullif(btrim(coalesce(p->>'slug', '')), '');
  v_import old_platform_import%rowtype;
  v_import_id uuid := gen_random_uuid();
  v_person uuid;
  v_new_person boolean := false;
  v_made jsonb;
  v_business uuid;
  v_location uuid;
  v_actor uuid;
  v_row jsonb;
  v_ref jsonb;
  v_key text;
  v_id uuid;
  v_n int := 0;
  v_items int := 0;
  v_stocked int := 0;
  v_customers int := 0;
  v_joined int := 0;
  v_found jsonb;
begin
  if v_old is null or v_by is null or v_code is null then
    raise exception 'old_business_id, plan_code and requested_by are required';
  end if;
  if length(v_name) < 2 then raise exception 'business_name_required'; end if;
  if v_phone !~ '^\+[0-9]{10,15}$' then raise exception 'owner_phone_invalid'; end if;

  -- Two runs at once wait for each other; the second finds the first.
  perform pg_advisory_xact_lock(hashtext('old_platform:' || v_old::text));
  select * into v_import from old_platform_import where old_business_id = v_old and status = 'saved';
  if found then
    return to_jsonb(v_import) || jsonb_build_object('existing', true);
  end if;

  -- One number is one person. A number already here is somebody we know, and
  -- giving them this business is a decision, never a guess.
  select id into v_person from person where phone_e164 = v_phone;
  if v_person is not null and not coalesce((p->>'use_existing_person')::boolean, false) then
    raise exception 'owner_phone_already_here';
  end if;
  if v_person is null then
    -- Not marked verified: the code they sign in with proves the number.
    insert into person (full_name, phone_e164, email)
    values (coalesce(nullif(btrim(p#>>'{owner,name}'), ''), v_name), v_phone, nullif(btrim(p#>>'{owner,email}'), ''))
    returning id into v_person;
    v_new_person := true;
  end if;

  v_made := create_business(jsonb_build_object(
    'person_id', v_person, 'name', v_name, 'archetype', p#>>'{business,archetype}',
    'entry_product_set', 'documents', 'city', nullif(btrim(p#>>'{place,city}'), ''),
    'onboarding_source', jsonb_build_object('source', 'old_platform', 'old_business_id', v_old, 'import_id', v_import_id)));
  v_business := (v_made->>'business_id')::uuid;
  v_location := (v_made->>'location_id')::uuid;
  v_actor := (v_made->>'membership_id')::uuid;

  insert into old_platform_import (id, old_business_id, business_id, person_id, created_person, plan_code, requested_by)
  values (v_import_id, v_old, v_business, v_person, v_new_person, v_code, v_by);
  insert into old_platform_map values
    (v_import_id, 'businesses', v_old, 'business', v_business),
    (v_import_id, 'users', (p#>>'{owner,old_id}')::uuid, 'person', v_person);

  update location
     set address = nullif(btrim(p#>>'{place,address}'), ''), region = nullif(btrim(p#>>'{place,region}'), '')
   where id = v_location;

  -- Links customers already have (SHOP-MIG-002).
  if v_slug is not null then
    if v_slug !~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$' then raise exception 'shop_link_invalid: %', v_slug; end if;
    if exists (select 1 from business where shop_slug = v_slug and id <> v_business)
       or exists (select 1 from shop_slug_history where old_slug = v_slug) then
      raise exception 'shop_link_taken: %', v_slug;
    end if;
    update business set shop_slug = v_slug where id = v_business;
  end if;
  for v_key in select jsonb_array_elements_text(coalesce(p->'other_slugs', '[]'::jsonb)) loop
    if exists (select 1 from business where shop_slug = v_key)
       or exists (select 1 from shop_slug_history where old_slug = v_key) then
      raise exception 'shop_link_taken: %', v_key;
    end if;
    insert into shop_slug_history (old_slug, business_id, actor_membership_id) values (v_key, v_business, v_actor);
  end loop;

  for v_key in select jsonb_array_elements_text(coalesce(p->'sets', '[]'::jsonb)) loop
    -- Only what any business may switch on for free. Paid access is below.
    if v_key not in ('pos', 'shop', 'services', 'documents', 'office') then
      raise exception 'not_a_free_set: %', v_key;
    end if;
    perform enable_product_set(jsonb_build_object('business_id', v_business, 'product_set_key', v_key,
      'actor_membership_id', v_actor, 'reason', 'moved from the older platform'));
  end loop;

  if p ? 'shop' then
    insert into shop_settings (business_id, logo_url, cover_url, public_summary, delivery_note, published_at)
    values (v_business, nullif(p#>>'{shop,logo_url}', ''), nullif(p#>>'{shop,cover_url}', ''),
            left(nullif(btrim(p#>>'{shop,summary}'), ''), 200), left(nullif(btrim(p#>>'{shop,delivery_note}'), ''), 160), now());
  end if;

  if p ? 'branding' then
    insert into document_branding (business_id, trading_name, address_line, phone, email, website, footer_note, tin, logo_url)
    values (v_business, v_name, nullif(p#>>'{branding,address}', ''), nullif(p#>>'{branding,phone}', ''),
            nullif(p#>>'{branding,email}', ''), nullif(p#>>'{branding,website}', ''), nullif(p#>>'{branding,footer}', ''),
            nullif(p#>>'{branding,tin}', ''), nullif(p#>>'{branding,logo_url}', ''));
  end if;

  for v_row in select * from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) loop
    v_n := v_n + 1;
    if length(btrim(coalesce(v_row->>'name', ''))) < 1 or (v_row->>'kind') not in ('product', 'service')
       or coalesce((v_row->>'price')::numeric, 0) < 0 or coalesce((v_row->>'stock')::numeric, 0) < 0 then
      raise exception 'item_invalid: %', v_n;
    end if;
    insert into catalogue_item (business_id, kind, name, description, category, sku, base_price, currency_code,
                                average_cost, track_stock, low_stock_threshold, service_attributes, active, photo_url)
    values (v_business, (v_row->>'kind')::item_kind, btrim(v_row->>'name'), nullif(btrim(v_row->>'description'), ''),
            nullif(btrim(v_row->>'category'), ''), nullif(btrim(v_row->>'sku'), ''), (v_row->>'price')::numeric, 'GHS',
            (v_row->>'cost')::numeric, coalesce((v_row->>'track_stock')::boolean, false), (v_row->>'low_stock')::numeric,
            coalesce(v_row->'attributes', '{}'::jsonb), coalesce((v_row->>'active')::boolean, true), nullif(v_row->>'photo', ''))
    returning id into v_id;
    v_items := v_items + 1;
    for v_ref in select * from jsonb_array_elements(v_row->'old_ids') loop
      insert into old_platform_map values (v_import_id, v_ref->>'table', (v_ref->>'id')::uuid, 'catalogue_item', v_id);
    end loop;
    if jsonb_typeof(v_row->'shop') = 'object' then
      insert into channel_listing (item_id, channel, visible, price_override, media)
      values (v_id, 'shop', coalesce((v_row#>>'{shop,visible}')::boolean, false), (v_row#>>'{shop,price}')::numeric,
              coalesce(v_row#>'{shop,media}', '[]'::jsonb));
    end if;
    if (v_row->>'stock')::numeric > 0 then
      perform record_stock_movement(jsonb_build_object(
        'business_id', v_business, 'location_id', v_location, 'item_id', v_id, 'kind', 'opening_balance',
        'quantity', v_row->>'stock', 'unit_cost', coalesce(v_row->>'cost', ''),
        'reason', 'Opening stock from the older platform', 'actor_membership_id', v_actor,
        'client_ref', 'oldplatform:' || v_import_id || ':' || v_n));
      v_stocked := v_stocked + 1;
    end if;
  end loop;

  for v_row in select * from jsonb_array_elements(coalesce(p->'customers', '[]'::jsonb)) loop
    v_found := find_or_create_customer(jsonb_build_object('business_id', v_business, 'name', v_row->>'name',
      'phone', v_row->>'phone', 'email', v_row->>'email', 'created_via', 'import'));
    v_id := nullif(v_found->>'customer_id', '')::uuid;
    if v_id is null then raise exception 'customer_invalid'; end if;
    if (v_found->>'created')::boolean then v_customers := v_customers + 1; else v_joined := v_joined + 1; end if;
    if nullif(btrim(v_row->>'note'), '') is not null then
      update customer set notes = concat_ws(E'\n', notes, btrim(v_row->>'note')) where id = v_id;
    end if;
    if coalesce((v_row->>'said_no')::boolean, false) then
      update customer set marketing_opt_out_at = now() where id = v_id and marketing_opt_out_at is null;
    end if;
    for v_ref in select * from jsonb_array_elements(v_row->'old_ids') loop
      insert into old_platform_map values (v_import_id, v_ref->>'table', (v_ref->>'id')::uuid, 'customer', v_id);
    end loop;
  end loop;

  -- Paid time left on the old plan. Always with an end date.
  for v_row in select * from jsonb_array_elements(coalesce(p->'access', '[]'::jsonb)) loop
    if (v_row->>'until')::timestamptz is null or (v_row->>'until')::timestamptz <= now() then
      raise exception 'access_needs_a_future_end: %', v_row->>'key';
    end if;
    insert into entitlement (business_id, product_set_key, source, status, expires_at, granted_by, grant_reason)
    values (v_business, v_row->>'key', 'support_grant', 'active', (v_row->>'until')::timestamptz, v_by,
            coalesce(nullif(v_row->>'reason', ''), 'Kept from your plan on the older Ascend'));
  end loop;

  update old_platform_import
     set counts = jsonb_build_object('items', v_items, 'stocked', v_stocked, 'customers', v_customers,
                                     'customers_joined', v_joined, 'access', jsonb_array_length(coalesce(p->'access', '[]'::jsonb)))
   where id = v_import_id returning * into v_import;
  insert into audit_log (business_id, action, entity_type, entity_id, detail)
  values (v_business, 'business.moved_from_old_platform', 'business', v_business,
          jsonb_build_object('import_id', v_import_id, 'old_business_id', v_old, 'plan_code', v_code,
                             'requested_by', v_by, 'counts', v_import.counts));
  return to_jsonb(v_import) || jsonb_build_object('existing', false,
    'shop_slug', (select shop_slug from business where id = v_business));
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 3. Take one business out again, while nobody has used it.
--
-- p: old_business_id, reason (10 characters or more), requested_by.
-- Every row made by the import shares its transaction time, so anything
-- later was done by somebody. The deletes name only the tables the import
-- fills: a row anywhere else still pointing here fails a foreign key, and
-- the whole undo is refused.
-- ---------------------------------------------------------------------------
create or replace function undo_old_business_import(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_old uuid := (p->>'old_business_id')::uuid;
  v_by text := nullif(btrim(coalesce(p->>'requested_by', '')), '');
  v_why text := btrim(coalesce(p->>'reason', ''));
  v_import old_platform_import%rowtype;
  b uuid;
  v_at timestamptz;
begin
  if v_by is null then raise exception 'requested_by is required'; end if;
  if length(v_why) < 10 then raise exception 'say why, in at least 10 characters'; end if;
  perform pg_advisory_xact_lock(hashtext('old_platform:' || v_old::text));
  select * into v_import from old_platform_import where old_business_id = v_old and status = 'saved' for update;
  if not found then raise exception 'import_not_found'; end if;
  b := v_import.business_id;
  v_at := v_import.created_at;

  if exists (select 1 from event_outbox where business_id = b and occurred_at > v_at)
     or exists (select 1 from audit_log where business_id = b and created_at > v_at)
     or exists (select 1 from stock_movement where business_id = b and synced_at > v_at)
     or exists (select 1 from catalogue_item where business_id = b and (created_at > v_at or updated_at > v_at))
     or exists (select 1 from customer where business_id = b and (created_at > v_at or updated_at > v_at))
     or exists (select 1 from business where id = b and updated_at > v_at)
     or exists (select 1 from shop_settings where business_id = b and updated_at > v_at)
     or exists (select 1 from document_branding where business_id = b and updated_at > v_at)
     or exists (select 1 from entitlement where business_id = b and created_at > v_at)
     or exists (select 1 from location where business_id = b and created_at > v_at)
     or exists (select 1 from business_membership where business_id = b and created_at > v_at)
     or exists (select 1 from auth_session where person_id = v_import.person_id and created_at > v_at) then
    raise exception 'used_since_the_move';
  end if;

  -- The history tables only allow a delete through this setting (0072). It
  -- lasts for this transaction and is switched off again below.
  perform set_config('ascend.history_erasure', 'undo_old_business_import', true);
  begin
    delete from discover_listing where business_id = b;
    delete from channel_listing cl using catalogue_item ci where ci.id = cl.item_id and ci.business_id = b;
    delete from stock_movement where business_id = b;
    delete from catalogue_item where business_id = b;
    delete from customer where business_id = b;
    delete from entitlement where business_id = b;
    delete from event_outbox where business_id = b;
    delete from audit_log where business_id = b;
    delete from document_branding where business_id = b;
    delete from shop_settings where business_id = b;
    delete from shop_slug_history where business_id = b;
    delete from business_membership where business_id = b;
    delete from role where business_id = b;
    delete from location where business_id = b;
    delete from business where id = b;
    if v_import.created_person then
      delete from person where id = v_import.person_id;
    end if;
  exception when foreign_key_violation then
    raise exception 'used_since_the_move: %', sqlerrm;
  end;
  perform set_config('ascend.history_erasure', '', true);

  update old_platform_import
     set status = 'undone', undone_at = now(), undone_by = v_by, undo_reason = v_why
   where id = v_import.id;
  insert into audit_log (action, entity_type, entity_id, detail)
  values ('business.old_platform_move_undone', 'business', b,
          jsonb_build_object('import_id', v_import.id, 'old_business_id', v_old, 'requested_by', v_by,
                             'reason', v_why, 'counts', v_import.counts));
  return jsonb_build_object('import_id', v_import.id, 'status', 'undone', 'business_id', b);
end;
$fn$;

revoke all on function import_old_business(jsonb) from public, anon, authenticated;
revoke all on function undo_old_business_import(jsonb) from public, anon, authenticated;
grant execute on function import_old_business(jsonb) to service_role;
grant execute on function undo_old_business_import(jsonb) to service_role;
