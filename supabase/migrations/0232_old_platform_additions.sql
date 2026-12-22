-- 0232: adding to a business that is already trading here (CLAS mart).
--
-- 0230 moves a business that is not here yet. CLAS mart is, with real sales,
-- so this only ever adds: new products, new customers, an old Shop link and
-- paid access. It never changes a row that was already there. Anything that
-- would touch one (a product or customer already here) stops the whole call.
--
--   1. old_platform_addition: one row per business added to, holding the id
--      of everything it made. Kept apart from old_platform_import on purpose:
--      undo_old_business_import deletes a whole business, and must never be
--      able to find this one.
--   2. add_from_old_platform(p): one call, one transaction.
--   3. undo_old_platform_addition(p): takes out only what it made, and
--      refuses once any of it has been used or changed.
--
-- New products arrive off the Shop, with stock counted and none in hand, so
-- nothing can be ordered online until somebody counts it and switches it on.
-- Nobody is marked as agreeing to marketing. Nothing here is score evidence.
--
-- Tables touched (checked against 0001 to 0231): catalogue_item,
--   channel_listing, customer, shop_slug_history, entitlement, audit_log.
--   Through an existing function: find_or_create_customer (0064).
-- Safe to run twice.

create table if not exists old_platform_addition (
  id uuid primary key default gen_random_uuid(),
  old_business_id uuid not null,
  business_id uuid not null references business(id),
  status text not null default 'saved' check (status in ('saved', 'undone')),
  plan_code text not null,
  -- {items: [{id, old_ids}], customers: [{id, old_ids}], access: [ids], link}
  made jsonb not null,
  requested_by text not null,
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  undone_by text,
  undo_reason text
);
create unique index if not exists old_platform_addition_once
  on old_platform_addition (old_business_id) where status = 'saved';
alter table old_platform_addition enable row level security;
revoke all on old_platform_addition from public, anon, authenticated;
grant select on old_platform_addition to service_role;

-- ---------------------------------------------------------------------------
-- p: old_business_id, business_id, business_name (as it is here), plan_code,
--    requested_by, old_link, items [{old_ids, name, description, category,
--    sku, price, cost, low_stock, photo, media, shop_price}],
--    customers [{old_ids, name, phone, email, note, said_no}],
--    access [{key, until, reason}]
-- ---------------------------------------------------------------------------
create or replace function add_from_old_platform(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_old uuid := (p->>'old_business_id')::uuid;
  b uuid := (p->>'business_id')::uuid;
  v_by text := nullif(btrim(coalesce(p->>'requested_by', '')), '');
  v_code text := nullif(btrim(coalesce(p->>'plan_code', '')), '');
  v_link text := nullif(btrim(coalesce(p->>'old_link', '')), '');
  v_done old_platform_addition%rowtype;
  v_actor uuid;
  v_row jsonb;
  v_found jsonb;
  v_id uuid;
  v_items jsonb := '[]'::jsonb;
  v_customers jsonb := '[]'::jsonb;
  v_access jsonb := '[]'::jsonb;
begin
  if v_old is null or b is null or v_by is null or v_code is null then
    raise exception 'old_business_id, business_id, plan_code and requested_by are required';
  end if;
  perform pg_advisory_xact_lock(hashtext('old_platform:' || v_old::text));
  select * into v_done from old_platform_addition where old_business_id = v_old and status = 'saved';
  if found then return to_jsonb(v_done) || jsonb_build_object('existing', true); end if;

  -- The right business, by id and by the name the dry run showed.
  if not exists (select 1 from business where id = b and name = p->>'business_name') then
    raise exception 'business_not_as_expected';
  end if;
  if exists (select 1 from old_platform_import where old_business_id = v_old and status = 'saved') then
    raise exception 'already_moved_as_its_own_business';
  end if;
  select m.id into v_actor from business_membership m join role r on r.id = m.role_id
   where m.business_id = b and m.status = 'active' and r.key = 'owner' order by m.created_at limit 1;

  for v_row in select * from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) loop
    if length(btrim(coalesce(v_row->>'name', ''))) < 1 or not coalesce((v_row->>'price')::numeric > 0, false) then
      raise exception 'item_invalid: %', v_row->>'name';
    end if;
    -- Also catches the same product twice in one call.
    if exists (select 1 from catalogue_item where business_id = b
                and regexp_replace(lower(name), '[^a-z0-9]', '', 'g') = regexp_replace(lower(v_row->>'name'), '[^a-z0-9]', '', 'g')) then
      raise exception 'item_already_here: %', v_row->>'name';
    end if;
    insert into catalogue_item (business_id, kind, name, description, category, sku, base_price, currency_code,
                                average_cost, track_stock, low_stock_threshold, active, photo_url)
    values (b, 'product', btrim(v_row->>'name'), nullif(btrim(v_row->>'description'), ''), nullif(btrim(v_row->>'category'), ''),
            nullif(btrim(v_row->>'sku'), ''), (v_row->>'price')::numeric, 'GHS', (v_row->>'cost')::numeric, true,
            (v_row->>'low_stock')::numeric, true, nullif(v_row->>'photo', ''))
    returning id into v_id;
    insert into channel_listing (item_id, channel, visible, price_override, media)
    values (v_id, 'shop', false, (v_row->>'shop_price')::numeric, coalesce(v_row->'media', '[]'::jsonb));
    v_items := v_items || jsonb_build_object('id', v_id, 'old_ids', v_row->'old_ids');
  end loop;

  for v_row in select * from jsonb_array_elements(coalesce(p->'customers', '[]'::jsonb)) loop
    if coalesce(v_row->>'phone', '') !~ '^\+[0-9]{10,15}$' then raise exception 'customer_needs_a_phone'; end if;
    v_found := find_or_create_customer(jsonb_build_object('business_id', b, 'name', v_row->>'name',
      'phone', v_row->>'phone', 'email', v_row->>'email', 'created_via', 'import'));
    -- Joining would fill gaps on a record already here. Raising undoes that.
    if not coalesce((v_found->>'created')::boolean, false) then raise exception 'customer_already_here'; end if;
    v_id := (v_found->>'customer_id')::uuid;
    if nullif(btrim(v_row->>'note'), '') is not null then
      update customer set notes = btrim(v_row->>'note') where id = v_id;
    end if;
    if coalesce((v_row->>'said_no')::boolean, false) then
      update customer set marketing_opt_out_at = now() where id = v_id;
    end if;
    v_customers := v_customers || jsonb_build_object('id', v_id, 'old_ids', v_row->'old_ids');
  end loop;

  -- Beside any access already held, never in place of it: the app reads the
  -- latest end date, and the grants already here run out on their own.
  for v_row in select * from jsonb_array_elements(coalesce(p->'access', '[]'::jsonb)) loop
    if not coalesce((v_row->>'until')::timestamptz > now(), false) then
      raise exception 'access_needs_a_future_end: %', v_row->>'key';
    end if;
    insert into entitlement (business_id, product_set_key, source, status, expires_at, granted_by, grant_reason)
    values (b, v_row->>'key', 'support_grant', 'active', (v_row->>'until')::timestamptz, v_by,
            coalesce(nullif(v_row->>'reason', ''), 'Kept from your plan on the older Ascend'))
    returning id into v_id;
    v_access := v_access || to_jsonb(v_id);
  end loop;

  if v_link is not null then
    if v_link !~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$' then raise exception 'shop_link_invalid: %', v_link; end if;
    if exists (select 1 from business where shop_slug = v_link)
       or exists (select 1 from shop_slug_history where old_slug = v_link) then
      raise exception 'shop_link_taken: %', v_link;
    end if;
    insert into shop_slug_history (old_slug, business_id, actor_membership_id) values (v_link, b, v_actor);
  end if;

  insert into old_platform_addition (old_business_id, business_id, plan_code, requested_by, made)
  values (v_old, b, v_code, v_by, jsonb_build_object('items', v_items, 'customers', v_customers, 'access', v_access, 'link', v_link))
  returning * into v_done;
  insert into audit_log (business_id, action, entity_type, entity_id, detail)
  values (b, 'business.added_from_old_platform', 'business', b,
          jsonb_build_object('addition_id', v_done.id, 'old_business_id', v_old, 'plan_code', v_code, 'requested_by', v_by,
                             'items', jsonb_array_length(v_items), 'customers', jsonb_array_length(v_customers),
                             'access', jsonb_array_length(v_access), 'link', v_link));
  return to_jsonb(v_done) || jsonb_build_object('existing', false);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Takes out what was added, all or nothing. p: old_business_id, reason,
-- requested_by.
-- ---------------------------------------------------------------------------
create or replace function undo_old_platform_addition(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_old uuid := (p->>'old_business_id')::uuid;
  v_by text := nullif(btrim(coalesce(p->>'requested_by', '')), '');
  v_why text := btrim(coalesce(p->>'reason', ''));
  a old_platform_addition%rowtype;
  v_items uuid[];
  v_customers uuid[];
  v_access uuid[];
  v_n int;
begin
  if v_by is null then raise exception 'requested_by is required'; end if;
  if length(v_why) < 10 then raise exception 'say why, in at least 10 characters'; end if;
  perform pg_advisory_xact_lock(hashtext('old_platform:' || v_old::text));
  select * into a from old_platform_addition where old_business_id = v_old and status = 'saved' for update;
  if not found then raise exception 'addition_not_found'; end if;
  v_items := array(select (x->>'id')::uuid from jsonb_array_elements(a.made->'items') x);
  v_customers := array(select (x->>'id')::uuid from jsonb_array_elements(a.made->'customers') x);
  v_access := array(select x::uuid from jsonb_array_elements_text(a.made->'access') x);

  -- A sale, a count, an order or an edit since then is somebody's work.
  if exists (select 1 from catalogue_item where id = any(v_items) and updated_at > a.created_at)
     or exists (select 1 from channel_listing where item_id = any(v_items) and (visible or channel <> 'shop'))
     or exists (select 1 from stock_movement where item_id = any(v_items))
     or exists (select 1 from customer where id = any(v_customers) and updated_at > a.created_at)
     -- This one would let go of the customer in silence, not refuse.
     or exists (select 1 from document_party_snapshot where customer_id = any(v_customers)) then
    raise exception 'used_since_it_was_added';
  end if;
  begin
    delete from discover_listing where item_id = any(v_items);
    delete from channel_listing where item_id = any(v_items);
    delete from catalogue_item where id = any(v_items) and business_id = a.business_id;
    get diagnostics v_n = row_count;
    if v_n <> cardinality(v_items) then raise exception 'used_since_it_was_added'; end if;
    delete from customer where id = any(v_customers) and business_id = a.business_id;
    get diagnostics v_n = row_count;
    if v_n <> cardinality(v_customers) then raise exception 'used_since_it_was_added'; end if;
    delete from entitlement where id = any(v_access) and business_id = a.business_id;
    delete from shop_slug_history where old_slug = a.made->>'link' and business_id = a.business_id;
  exception when foreign_key_violation then
    raise exception 'used_since_it_was_added: %', sqlerrm;
  end;

  update old_platform_addition set status = 'undone', undone_at = now(), undone_by = v_by, undo_reason = v_why where id = a.id;
  insert into audit_log (business_id, action, entity_type, entity_id, detail)
  values (a.business_id, 'business.old_platform_addition_undone', 'business', a.business_id,
          jsonb_build_object('addition_id', a.id, 'requested_by', v_by, 'reason', v_why));
  return jsonb_build_object('addition_id', a.id, 'status', 'undone', 'business_id', a.business_id);
end;
$fn$;

revoke all on function add_from_old_platform(jsonb) from public, anon, authenticated;
revoke all on function undo_old_platform_addition(jsonb) from public, anon, authenticated;
grant execute on function add_from_old_platform(jsonb) to service_role;
grant execute on function undo_old_platform_addition(jsonb) to service_role;
