-- 0209: the Shop pieces the Shop, Storefront & E-commerce Experience spec
-- v1.0 needs storage for (6.1, 7, 9.1, 11, 14, 16).
--
--   1. Appearance with a draft (6.1, SHX-08): logo, cover, one of a few
--      approved colours and a short public summary. Edits go to
--      shop_settings.storefront_draft; publish_storefront copies them to
--      the live columns, so the public Shop never shows half an edit.
--   2. Collections (6.1): named groups of the business's own products, in
--      order, one of them featured. They reference catalogue_item ids; no
--      product is copied.
--   3. Pausing the Shop (5.3, 11): the storefront stays up with a notice,
--      ordering stops. Checked by the order route before place_shop_order.
--   4. Changing the Shop address (7, SHX-07): change_shop_slug checks the
--      format, reserved words and that nobody else holds or held it, and
--      keeps the old address in shop_slug_history so links and QR codes
--      already shared still arrive.
--   5. Unanswered requests (9.1, SHX-28): a business may choose to cancel
--      orders nobody answered after N days (3 to 30). Off unless the owner
--      turns it on, and it only touches orders placed after they did, so
--      nothing older is cancelled retroactively. Only pending orders with no
--      money recorded against them; stock holds are released by
--      advance_shop_order as for any cancellation.
--   6. Shop visits (14): anonymous events per browser session (viewed the
--      Shop, viewed a product, started checkout, placed an order) so the
--      journey can be counted as nested session cohorts. No name, phone or
--      address is stored; the session key is a random id the browser makes.
--
-- Tables touched (checked against the migrations, 0001 to 0208):
--   shop_settings (new columns), business (shop_slug, updated_at),
--   business_membership, role, shop_order (status, placed_at), payment
--   (source_entity_type, source_entity_id, status), catalogue_item (id,
--   business_id), event_outbox, audit_log (insert)
--   shop_collection, shop_collection_item, shop_slug_history,
--   shop_visit_event (new)
-- Functions added: publish_storefront, save_shop_collection,
--   change_shop_slug, shop_order_housekeeping. advance_shop_order (0128) is
--   called, not redefined. Safe to run twice.

-- ---------------------------------------------------------------------------
-- 1, 3, 5: shop_settings columns
-- ---------------------------------------------------------------------------
alter table shop_settings add column if not exists logo_url text;
alter table shop_settings add column if not exists cover_url text;
alter table shop_settings add column if not exists accent text;
alter table shop_settings add column if not exists public_summary text;
alter table shop_settings add column if not exists storefront_draft jsonb;
alter table shop_settings add column if not exists published_at timestamptz;
alter table shop_settings add column if not exists paused boolean not null default false;
alter table shop_settings add column if not exists paused_note text;
alter table shop_settings add column if not exists unanswered_cancel_days int;
alter table shop_settings add column if not exists unanswered_cancel_from timestamptz;

alter table shop_settings drop constraint if exists shop_settings_accent_check;
alter table shop_settings add constraint shop_settings_accent_check
  check (accent is null or accent in ('teal', 'forest', 'navy', 'plum', 'clay', 'ink'));
alter table shop_settings drop constraint if exists shop_settings_summary_check;
alter table shop_settings add constraint shop_settings_summary_check
  check (public_summary is null or length(public_summary) <= 200);
alter table shop_settings drop constraint if exists shop_settings_paused_note_check;
alter table shop_settings add constraint shop_settings_paused_note_check
  check (paused_note is null or length(paused_note) <= 160);
alter table shop_settings drop constraint if exists shop_settings_cancel_days_check;
alter table shop_settings add constraint shop_settings_cancel_days_check
  check (unanswered_cancel_days is null or unanswered_cancel_days between 3 and 30);
alter table shop_settings drop constraint if exists shop_settings_draft_check;
alter table shop_settings add constraint shop_settings_draft_check
  check (storefront_draft is null or jsonb_typeof(storefront_draft) = 'object');

-- ---------------------------------------------------------------------------
-- 1. publish_storefront
--
-- p: business_id, actor_membership_id, expected_published_at (optional: the
--    published_at the editor saw; a different one means somebody else
--    published since, and the call is refused rather than overwriting).
-- Copies storefront_draft {logo_url, cover_url, accent, public_summary} to
-- the live columns. A key missing from the draft keeps its live value; a
-- key present as null clears it.
-- ---------------------------------------------------------------------------
create or replace function publish_storefront(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_row shop_settings%rowtype;
  v_draft jsonb;
  v_now timestamptz := now();
begin
  if not exists (
    select 1 from business_membership
    where id = v_actor and business_id = v_business and status = 'active'
  ) then
    raise exception 'not_a_member';
  end if;

  select * into v_row from shop_settings where business_id = v_business for update;
  if not found or v_row.storefront_draft is null then
    raise exception 'nothing_to_publish';
  end if;
  if p ? 'expected_published_at'
     and v_row.published_at is distinct from nullif(p->>'expected_published_at', '')::timestamptz then
    raise exception 'stale_revision';
  end if;

  v_draft := v_row.storefront_draft;
  if v_draft ? 'accent' and v_draft->>'accent' is not null
     and v_draft->>'accent' not in ('teal', 'forest', 'navy', 'plum', 'clay', 'ink') then
    raise exception 'accent_invalid';
  end if;

  update shop_settings set
    logo_url = case when v_draft ? 'logo_url' then nullif(v_draft->>'logo_url', '') else logo_url end,
    cover_url = case when v_draft ? 'cover_url' then nullif(v_draft->>'cover_url', '') else cover_url end,
    accent = case when v_draft ? 'accent' then nullif(v_draft->>'accent', '') else accent end,
    public_summary = case when v_draft ? 'public_summary' then left(nullif(btrim(v_draft->>'public_summary'), ''), 200) else public_summary end,
    storefront_draft = null,
    published_at = v_now,
    updated_at = v_now
  where business_id = v_business;

  insert into event_outbox (event_type, business_id, channel, product_set, entity_type, entity_id, payload, actor_membership_id)
  values ('shop.storefront.published', v_business, 'business_web', 'shop', 'business', v_business,
          jsonb_build_object('draft', v_draft), v_actor);

  return jsonb_build_object('published_at', v_now);
end;
$$;

revoke all on function publish_storefront(jsonb) from public, anon, authenticated;
grant execute on function publish_storefront(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Collections
-- ---------------------------------------------------------------------------
create table if not exists shop_collection (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  name text not null check (length(btrim(name)) between 2 and 40),
  position int not null default 0,
  featured boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists shop_collection_name_once
  on shop_collection (business_id, lower(btrim(name))) where not archived;
create unique index if not exists shop_collection_one_featured
  on shop_collection (business_id) where featured and not archived;
alter table shop_collection enable row level security;

create table if not exists shop_collection_item (
  collection_id uuid not null references shop_collection(id) on delete cascade,
  item_id uuid not null references catalogue_item(id),
  position int not null default 0,
  primary key (collection_id, item_id)
);
create index if not exists shop_collection_item_item on shop_collection_item (item_id);
alter table shop_collection_item enable row level security;

-- p: business_id, actor_membership_id, collection_id (absent: a new one),
--    name, featured, archived, item_ids (in order; replaces the list).
-- Only this business's own products are kept; anything else is dropped and
-- counted in "ignored".
create or replace function save_shop_collection(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_id uuid := nullif(p->>'collection_id', '')::uuid;
  v_name text := btrim(coalesce(p->>'name', ''));
  v_featured boolean := coalesce((p->>'featured')::boolean, false);
  v_archived boolean := coalesce((p->>'archived')::boolean, false);
  v_ids uuid[];
  v_kept int := 0;
  v_sent int := 0;
begin
  if not exists (
    select 1 from business_membership
    where id = v_actor and business_id = v_business and status = 'active'
  ) then
    raise exception 'not_a_member';
  end if;
  if length(v_name) < 2 or length(v_name) > 40 then
    raise exception 'name_invalid';
  end if;

  if v_id is null then
    insert into shop_collection (business_id, name, position)
    values (v_business, v_name, coalesce((select max(position) + 1 from shop_collection where business_id = v_business), 0))
    returning id into v_id;
  else
    perform 1 from shop_collection where id = v_id and business_id = v_business for update;
    if not found then
      raise exception 'collection_not_found';
    end if;
  end if;

  -- One featured collection at a time: featuring this one unfeatures the rest.
  if v_featured and not v_archived then
    update shop_collection set featured = false, updated_at = now()
     where business_id = v_business and id <> v_id and featured;
  end if;
  update shop_collection
     set name = v_name, featured = v_featured and not v_archived, archived = v_archived, updated_at = now()
   where id = v_id;

  if p ? 'item_ids' then
    select array_agg(x::uuid) into v_ids from jsonb_array_elements_text(coalesce(p->'item_ids', '[]'::jsonb)) x;
    v_sent := coalesce(array_length(v_ids, 1), 0);
    if v_sent > 500 then
      raise exception 'too_many_items';
    end if;
    delete from shop_collection_item where collection_id = v_id;
    insert into shop_collection_item (collection_id, item_id, position)
    select v_id, ci.id, min(t.ord)
      from unnest(v_ids) with ordinality as t(item_id, ord)
      join catalogue_item ci on ci.id = t.item_id and ci.business_id = v_business
     group by ci.id;
    get diagnostics v_kept = row_count;
  end if;

  return jsonb_build_object('collection_id', v_id, 'items', v_kept, 'ignored', greatest(v_sent - v_kept, 0));
end;
$$;

revoke all on function save_shop_collection(jsonb) from public, anon, authenticated;
grant execute on function save_shop_collection(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Changing the Shop address
-- ---------------------------------------------------------------------------
create table if not exists shop_slug_history (
  old_slug text primary key,
  business_id uuid not null references business(id),
  changed_at timestamptz not null default now(),
  actor_membership_id uuid references business_membership(id)
);
create index if not exists shop_slug_history_business on shop_slug_history (business_id);
alter table shop_slug_history enable row level security;

-- p: business_id, actor_membership_id, slug. Owner or manager only.
-- Returns {slug, previous}. The same slug again is accepted and changes
-- nothing. A business may take back an address it used before.
create or replace function change_shop_slug(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_slug text := lower(btrim(coalesce(p->>'slug', '')));
  v_old text;
begin
  if not exists (
    select 1
      from business_membership bm
      join role r on r.id = bm.role_id
     where bm.id = v_actor and bm.business_id = v_business and bm.status = 'active'
       and r.key in ('owner', 'manager')
  ) then
    raise exception 'not_allowed';
  end if;

  if v_slug !~ '^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$' or v_slug ~ '--' then
    raise exception 'slug_format';
  end if;
  if v_slug in ('admin', 'api', 'app', 'ascend', 'ascendsme', 'bvm', 'shop', 'shops', 'store',
                'track', 'help', 'support', 'login', 'signin', 'signup', 'www', 'mail',
                'discover', 'billing', 'pay', 'payments', 'checkout', 'orders', 'official',
                'verified', 'test', 'null', 'undefined') then
    raise exception 'slug_reserved';
  end if;

  select shop_slug into v_old from business where id = v_business for update;
  if v_old = v_slug then
    return jsonb_build_object('slug', v_slug, 'previous', v_old, 'unchanged', true);
  end if;

  if exists (select 1 from business where shop_slug = v_slug and id <> v_business)
     or exists (select 1 from shop_slug_history where old_slug = v_slug and business_id <> v_business) then
    raise exception 'slug_taken';
  end if;

  -- Taking back an old address: it is current again, not history.
  delete from shop_slug_history where old_slug = v_slug and business_id = v_business;
  if v_old is not null then
    insert into shop_slug_history (old_slug, business_id, actor_membership_id)
    values (v_old, v_business, v_actor)
    on conflict (old_slug) do nothing;
  end if;
  update business set shop_slug = v_slug, updated_at = now() where id = v_business;

  insert into event_outbox (event_type, business_id, channel, product_set, entity_type, entity_id, payload, actor_membership_id)
  values ('shop.address.changed', v_business, 'business_web', 'shop', 'business', v_business,
          jsonb_build_object('from', v_old, 'to', v_slug), v_actor);

  return jsonb_build_object('slug', v_slug, 'previous', v_old);
end;
$$;

revoke all on function change_shop_slug(jsonb) from public, anon, authenticated;
grant execute on function change_shop_slug(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Unanswered requests: cancelled only where the business chose it, only
--    for orders placed after it chose it, only with no money recorded.
--    Run by the relay every five minutes.
-- ---------------------------------------------------------------------------
create or replace function shop_order_housekeeping(p_limit int default 50)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_order record;
  v_cancelled int := 0;
begin
  for v_order in
    select o.id, o.business_id
      from shop_order o
      join shop_settings s on s.business_id = o.business_id
     where o.status = 'pending'
       and s.unanswered_cancel_days is not null
       and s.unanswered_cancel_from is not null
       and o.placed_at >= s.unanswered_cancel_from
       and o.placed_at < now() - make_interval(days => s.unanswered_cancel_days)
       and not exists (
         select 1 from payment pay
          where pay.source_entity_type = 'shop_order'
            and pay.source_entity_id = o.id
            and pay.status in ('confirmed', 'pending', 'refunded')
       )
     order by o.placed_at
     limit greatest(1, least(p_limit, 200))
     for update of o skip locked
  loop
    perform advance_shop_order(jsonb_build_object(
      'order_id', v_order.id,
      'to_status', 'cancelled',
      'reason', 'Not answered in time; cancelled under the Shop''s own rule'
    ));
    insert into event_outbox (event_type, business_id, channel, product_set, entity_type, entity_id, payload)
    values ('shop.unanswered.cancelled', v_order.business_id, 'system', 'shop', 'shop_order', v_order.id,
            jsonb_build_object('reason', 'unanswered'));
    v_cancelled := v_cancelled + 1;
  end loop;
  return jsonb_build_object('cancelled', v_cancelled);
end;
$$;

revoke all on function shop_order_housekeeping(int) from public, anon, authenticated;
grant execute on function shop_order_housekeeping(int) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Shop visits
-- ---------------------------------------------------------------------------
create table if not exists shop_visit_event (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  session_key uuid not null,
  kind text not null check (kind in ('shop_view', 'product_view', 'checkout_start', 'order_placed')),
  -- The product viewed, or the order placed; null for the others.
  ref_id uuid,
  source text check (source is null or source in ('direct', 'whatsapp', 'qr', 'discover', 'other')),
  occurred_at timestamptz not null default now()
);
-- Once per session, per kind, per product: a refresh is not a second visit,
-- and a busy page cannot write without end.
create unique index if not exists shop_visit_event_once
  on shop_visit_event (business_id, session_key, kind, coalesce(ref_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists shop_visit_event_business_time on shop_visit_event (business_id, occurred_at);
alter table shop_visit_event enable row level security;
