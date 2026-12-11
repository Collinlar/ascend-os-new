-- ---------------------------------------------------------------------------
-- 0202  Help with your products: what help, which place, which system
--
-- Products, Catalogue & Setup Experience spec v1.0, section 10. "Get help"
-- from Products asks for a quote through request_setup (0159), which knew
-- what the owner wanted ready but not what work they want from Ascend.
-- Three answers are added to setup_request, all optional, so every other
-- request (devices, another place, setup) is unchanged:
--
-- 1. help_scope: the human work asked for, any of mapping (matching a list
--    to Ascend), stocktaking, photography, training, migration (moving from
--    another system) and deployment (tills and devices). Asking for one is
--    not buying it: the quote says what is included.
-- 2. current_system: the app, till or spreadsheet used today, in the
--    owner's words (up to 80 characters).
-- 3. location_id: the place the help is for. Must be the business's own,
--    else location_not_found.
--
-- request_setup is 0159's unchanged except that it records the three
-- answers (and the first two in its audit line). Safe to run twice.
--
-- Reads: setup_request, request_setup (0159), location (0001).
-- ---------------------------------------------------------------------------

alter table setup_request
  add column if not exists help_scope text[] not null default '{}',
  add column if not exists current_system text,
  add column if not exists location_id uuid references location(id);

alter table setup_request drop constraint if exists setup_request_help_scope_check;
alter table setup_request add constraint setup_request_help_scope_check
  check (help_scope <@ array['mapping', 'stocktaking', 'photography', 'training', 'migration', 'deployment']::text[]);
alter table setup_request drop constraint if exists setup_request_current_system_check;
alter table setup_request add constraint setup_request_current_system_check
  check (current_system is null or char_length(current_system) <= 80);

create or replace function request_setup(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_sku text := nullif(p->>'sku', '');
  v_from text := nullif(p->>'from', '');
  v_entry price_book_entry%rowtype;
  v_req setup_request%rowtype;
  v_wants text[];
  v_live boolean;
  v_scope text[];
  v_location uuid := nullif(p->>'location_id', '')::uuid;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  if v_from is not null and not exists (select 1 from offer_rule where id = v_from) then
    v_from := null;
  end if;

  select pbe.* into v_entry
    from price_book_entry pbe join business b on b.id = v_business
   where pbe.sku = v_sku and pbe.country_code = b.country_code and pbe.active;
  if not found then
    raise exception 'not_in_the_price_book: %', v_sku;
  end if;
  if v_entry.offer_mode <> 'ask' then
    raise exception 'not_by_quote: %', v_entry.offer_mode;
  end if;

  select * into v_req from setup_request
   where business_id = v_business and price_book_entry_id = v_entry.id and status in ('new', 'quoted')
   for update;
  if found then
    if v_req.status = 'quoted' then
      select exists (select 1 from ascend_quote
                      where setup_request_id = v_req.id and status = 'open' and held_until > now())
        into v_live;
      if not v_live then
        update setup_request set status = 'new', asked_again_at = now(), updated_at = now()
         where id = v_req.id
        returning * into v_req;
        insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
        values (v_business, v_actor, 'setup_request.asked_again', 'setup_request', v_req.id,
                jsonb_build_object('reference', v_req.reference));
      end if;
    end if;
    return to_jsonb(v_req) || jsonb_build_object('existing', true);
  end if;

  select coalesce(array_agg(distinct w), '{}') into v_wants
    from jsonb_array_elements_text(coalesce(p->'wants', '[]'::jsonb)) w;
  if v_entry.section = 'setup' and cardinality(v_wants) = 0 then
    raise exception 'say_what_you_want_ready';
  end if;
  if cardinality(v_wants) = 0 then
    v_wants := case v_entry.section when 'devices' then array['device'] when 'bundle' then array['bundle'] else '{}' end;
  end if;

  -- What help, which place and which system (0202). The place must be
  -- one of this business's own.
  select coalesce(array_agg(distinct s), '{}') into v_scope
    from jsonb_array_elements_text(coalesce(p->'help_scope', '[]'::jsonb)) s;
  if v_location is not null and not exists (select 1 from location where id = v_location and business_id = v_business) then
    raise exception 'location_not_found';
  end if;

  insert into setup_request (business_id, reference, price_book_entry_id, sku, wants, product_count, records_now, places,
                             delivery_way, city, note, offer_rule_id, requested_by,
                             help_scope, current_system, location_id)
  values (v_business, setup_request_reference(), v_entry.id, v_entry.sku, v_wants,
          nullif(p->>'product_count', ''), nullif(p->>'records_now', ''),
          nullif(p->>'places', '')::int, nullif(p->>'delivery_way', ''),
          nullif(btrim(coalesce(p->>'city', '')), ''), nullif(btrim(coalesce(p->>'note', '')), ''),
          v_from, v_actor,
          v_scope, nullif(btrim(coalesce(p->>'current_system', '')), ''), v_location)
  returning * into v_req;

  if v_from is not null then
    insert into offer_event (business_id, rule_id, event, surface) values (v_business, v_from, 'selected', 'request');
  end if;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'setup_request.created', 'setup_request', v_req.id,
          jsonb_build_object('reference', v_req.reference, 'sku', v_sku, 'wants', v_wants, 'from', v_from,
                             'help_scope', v_scope, 'location_id', v_location));

  return to_jsonb(v_req) || jsonb_build_object('existing', false);
end;
$fn$;


revoke all on function request_setup(jsonb) from public, anon, authenticated;
grant execute on function request_setup(jsonb) to service_role;
