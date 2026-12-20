-- ---------------------------------------------------------------------------
-- 0224  Barcodes Ascend makes, for products that came without one
-- (Collins, 20 December 2026)
--
-- Fruit, loose goods, things made in the shop: nothing on the pack to scan.
-- Ascend now makes the code. Each is an EAN-13 in the 20 range, which GS1
-- keeps for use inside a store and never gives to a manufacturer, so a made
-- code can never match a supplier's code on a pack that comes in later:
--
--   2 0 + the business's next number (10 digits) + the check digit
--
-- A code is unique in the business (catalogue_barcode_unique, 0035); a
-- number someone already typed by hand is skipped. A product that already
-- has a barcode is left alone.
--
-- Each product uses one barcode_codes unit, once (use_pack_unit, entity
-- item_barcode): making it again after the code was cleared is free. The
-- first few are free (free_barcode_codes, 0223; 5 to start), then a pack:
-- barcode_codes_100, Barcodes for 100 products, GHS 10 (Collins 20 Dec;
-- changed on the Prices page). Printing labels is free.
--
--   generate_barcodes(p): business_id, actor_membership_id, item_ids (1 to
--   500). Products in the order given; stops when units run out and says
--   so. Owners and managers (catalogue.manage).
--
-- Checked against 0001 to 0223: catalogue_item (barcode, active, kind,
-- updated_at), catalogue_barcode_unique (0035), require_permission (0081),
-- use_pack_unit (0156), ensure_free_pack and pack_capabilities (0223),
-- price_book_entry columns (0156's pack insert), audit_log. Safe to run
-- twice.
-- ---------------------------------------------------------------------------

create table if not exists barcode_sequence (
  business_id uuid primary key references business(id),
  next_number bigint not null default 1 check (next_number between 1 and 9999999999),
  updated_at timestamptz not null default now()
);
alter table barcode_sequence enable row level security;
revoke all on barcode_sequence from anon, authenticated;

-- The EAN-13 check digit for 12 digits.
create or replace function ean13_check_digit(p_twelve text)
returns int language sql immutable as $$
  select (10 - (sum(substr(p_twelve, i, 1)::int * case when i % 2 = 0 then 3 else 1 end) % 10)) % 10
    from generate_series(1, 12) i
$$;

create or replace function generate_barcodes(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_ids uuid[];
  v_id uuid;
  v_item catalogue_item%rowtype;
  v_next bigint;
  v_code text;
  v_use jsonb;
  v_made jsonb := '[]'::jsonb;
  v_skipped int := 0;
  v_out boolean := false;
begin
  perform require_permission(v_actor, v_business, array['catalogue.manage']);
  begin
    select array_agg(x::uuid) into v_ids from jsonb_array_elements_text(p->'item_ids') x;
  exception when others then
    raise exception 'bad_request';
  end;
  if v_ids is null or cardinality(v_ids) not between 1 and 500 then raise exception 'bad_request'; end if;

  perform ensure_free_pack(v_business, 'barcode_codes');
  insert into barcode_sequence (business_id) values (v_business) on conflict do nothing;
  select next_number into v_next from barcode_sequence where business_id = v_business for update;

  foreach v_id in array v_ids loop
    select * into v_item from catalogue_item where id = v_id and business_id = v_business for update;
    if not found or v_item.barcode is not null or not v_item.active then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    v_use := use_pack_unit(jsonb_build_object('business_id', v_business, 'capability', 'barcode_codes',
                                              'entity_type', 'item_barcode', 'entity_id', v_item.id));
    if not coalesce((v_use->>'used')::boolean, false) and not coalesce((v_use->>'duplicate')::boolean, false) then
      v_out := true;
      exit;
    end if;
    loop
      if v_next > 9999999999 then raise exception 'numbers_used_up'; end if;
      v_code := '20' || lpad(v_next::text, 10, '0');
      v_code := v_code || ean13_check_digit(v_code)::text;
      v_next := v_next + 1;
      exit when not exists (select 1 from catalogue_item where business_id = v_business and barcode = v_code);
    end loop;
    update catalogue_item set barcode = v_code, updated_at = now() where id = v_item.id;
    v_made := v_made || jsonb_build_array(jsonb_build_object('item_id', v_item.id, 'barcode', v_code));
  end loop;

  update barcode_sequence set next_number = v_next, updated_at = now() where business_id = v_business;

  if jsonb_array_length(v_made) > 0 then
    insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
    values (v_business, v_actor, 'barcodes.generated', 'business', v_business,
            jsonb_build_object('count', jsonb_array_length(v_made), 'first', v_made->0->>'barcode'));
  end if;

  return jsonb_build_object('made', v_made, 'skipped', v_skipped, 'out_of_units', v_out,
                            'left', units_left(v_business, 'barcode_codes'));
end;
$fn$;

insert into price_book_entry (country_code, sku, name, kind, amount, currency_code, duration_days, capacity,
                              section, blurb, offer_mode, product_set_key, sort, active,
                              terms, free_alternative, free_alternative_href, delivery)
values
  ('GH', 'barcode_codes_100', 'Barcodes for 100 products', 'capacity', 10, 'GHS', null, '{"barcode_codes": 100}',
   'packs', 'Codes for fruit, loose goods and things you make, ready to print', 'buy', null, 53, true,
   array['Each product uses one, once. Making it again later is free.',
         'Codes start with 20, kept for use inside a shop, so they never clash with a supplier''s code.',
         'Printing labels is free. Unused codes stay yours. They do not expire.'],
   'Type the code from the pack myself, free', '/products/barcodes', 'switches_on')
on conflict (country_code, sku) do nothing;

revoke all on function ean13_check_digit(text) from public, anon, authenticated;
revoke all on function generate_barcodes(jsonb) from public, anon, authenticated;
grant execute on function ean13_check_digit(text) to service_role;
grant execute on function generate_barcodes(jsonb) to service_role;
