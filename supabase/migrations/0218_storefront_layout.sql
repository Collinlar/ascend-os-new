-- Keep layout changes in the same revision and transaction as other branding.
alter table shop_settings add column if not exists storefront_layout text not null default 'auto'
  check (storefront_layout in ('auto', 'visual', 'services'));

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
    storefront_layout = coalesce(v_draft->>'storefront_layout', storefront_layout),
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
