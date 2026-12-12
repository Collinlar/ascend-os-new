-- 0206 (first written as 0205_short_campaigns; run on live 12 Dec under that name): 3- and 5-day campaigns (Growth, Promotions & Discover Experience
-- spec v1.0, section 7.1): a smaller first commitment, so a merchant can try
-- growth without a week's budget.
--
-- create_campaign accepted 7, 14 or 30 days. It now also accepts 3 and 5.
-- The table already allows 1 to 90 days (0147), and review_campaign ends a
-- campaign after its own length, so nothing else changes. The body is 0204's
-- (whole budget within the available Balance, under the Balance lock) with
-- only the days check widened. Campaigns already submitted or running are
-- not touched. Safe to run twice.

create or replace function create_campaign(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_listing discover_listing%rowtype;
  v_item_kind text;
  v_kind text := p->>'kind';
  v_daily numeric(14,2) := nullif(p->>'daily_budget', '')::numeric;
  v_days int := nullif(p->>'days', '')::int;
  v_radius int := coalesce(nullif(p->>'radius_km', '')::int, 5);
  v_places uuid[];
  v_interests text[];
  v_campaign uuid;
  v_pots jsonb;
begin
  perform require_permission(v_actor, v_business, array['campaigns.send']);
  if has_restriction(v_business, 'discover_listing') then raise exception 'restricted_discover'; end if;

  select * into v_listing from discover_listing where id = (p->>'listing_id')::uuid and business_id = v_business;
  if not found then raise exception 'listing_not_found'; end if;
  if v_listing.status <> 'eligible' then raise exception 'listing_not_eligible'; end if;
  select kind into v_item_kind from catalogue_item where id = v_listing.item_id;

  -- What it promotes has to match the kind of boost.
  if v_kind not in ('product', 'service', 'shop', 'location') then raise exception 'kind_invalid'; end if;
  if v_kind = 'product' and (v_listing.item_id is null or coalesce(v_item_kind, 'product') = 'service') then raise exception 'kind_mismatch'; end if;
  if v_kind = 'service' and (v_listing.item_id is null or v_item_kind <> 'service') then raise exception 'kind_mismatch'; end if;
  if v_kind in ('shop', 'location') and v_listing.item_id is not null then raise exception 'kind_mismatch'; end if;

  if v_daily is null or v_daily < 5 or v_daily > 1000 then raise exception 'daily_budget_invalid'; end if;
  if v_days is null or v_days not in (3, 5, 7, 14, 30) then raise exception 'days_invalid'; end if;
  if v_radius not in (3, 5, 10) then raise exception 'radius_invalid'; end if;

  -- The business's own open places, at least one.
  select array_agg(id) into v_places from location
   where business_id = v_business and active
     and id = any (coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p->'place_ids', '[]'::jsonb)) x), '{}'));
  if v_places is null or array_length(v_places, 1) = 0 then raise exception 'places_needed'; end if;
  if v_kind = 'location' and array_length(v_places, 1) <> 1 then raise exception 'location_boost_one_place'; end if;

  -- Words people search for: up to 8, short, without repeats.
  select array_agg(distinct w) into v_interests from (
    select lower(btrim(x)) as w from jsonb_array_elements_text(coalesce(p->'interests', '[]'::jsonb)) x
  ) t where w <> '' and length(w) <= 30;
  if coalesce(array_length(v_interests, 1), 0) > 8 then raise exception 'too_many_interests'; end if;

  -- The whole budget has to be available now, by the same figure Billing
  -- shows: what is spendable for promotion after what live and submitted
  -- campaigns may still spend (balance_pots, 0154). One spend at a time per
  -- business, so two taps or two devices cannot commit the same money.
  perform pg_advisory_xact_lock(hashtext('balance:' || v_business::text));
  v_pots := balance_pots(v_business);
  if (v_pots->>'available')::numeric < v_daily * v_days then
    raise exception 'insufficient_balance: %', v_pots->>'available';
  end if;

  insert into discover_campaign (
    business_id, listing_id, status, budget, cost_per_click, starts_at, ends_at, created_by,
    kind, daily_budget, days, place_ids, radius_km, interests, review_status, submitted_at
  ) values (
    v_business, v_listing.id, 'draft', v_daily * v_days, 0.10, current_date, null, v_actor,
    v_kind, v_daily, v_days, v_places, v_radius, coalesce(v_interests, '{}'), 'pending', now()
  ) returning id into v_campaign;

  insert into event_outbox (
    event_type, business_id, actor_membership_id, channel, product_set,
    entity_type, entity_id, amount, currency_code, payload, business_date
  ) values (
    'discover.promotion.submitted', v_business, v_actor, 'business_web', 'discover',
    'discover_campaign', v_campaign, v_daily * v_days, 'GHS',
    jsonb_build_object('listing_id', v_listing.id, 'kind', v_kind, 'daily_budget', v_daily, 'days', v_days),
    current_date
  );

  return jsonb_build_object('campaign_id', v_campaign, 'daily_budget', v_daily, 'days', v_days, 'most', v_daily * v_days);
end
$fn$;

revoke all on function create_campaign(jsonb) from public, anon, authenticated;
grant execute on function create_campaign(jsonb) to service_role;
