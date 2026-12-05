-- ---------------------------------------------------------------------------
-- 0165  Which partner brought a business (round 7, F2)
--
-- GTM and Commercial Operations Strategy v2.0, sections 10 and 11; the
-- Revenue and Unit Economics Model's rule that one business is never
-- counted twice. A business is credited to the field partner who brought it
-- once, permanently; the partner's activation window is the business's
-- first 30 days, after which Merchant Success owns it (F6).
--
-- 1. business_attribution: one row per business, never changed by the app:
--    origin (field for now; digital and partner origins come with their
--    channels), the partner, how it was recorded (the partner's sign-up
--    link, or the owner entering the Agent ID), when, and the window end.
-- 2. attribute_business: by someone who manages the business's settings
--    (the owner), in its first 14 days, once; only an active partner; never
--    a partner crediting a business they are a member of. A second try, or
--    a different Agent ID, is refused: the first record stands.
--
-- Reads: business, business_membership (0001), field_partner (0164),
-- require_permission (0081), audit_log (0001).
-- ---------------------------------------------------------------------------

create table if not exists business_attribution (
  business_id uuid primary key references business(id),
  origin text not null,
  partner_id uuid references field_partner(id),
  recorded_via text not null,
  recorded_by uuid references business_membership(id),
  recorded_at timestamptz not null default now(),
  window_ends_at timestamptz not null,
  handed_off_at timestamptz,
  constraint business_attribution_origin_check check (origin in ('field', 'digital', 'partner')),
  constraint business_attribution_via_check check (recorded_via in ('signup_link', 'owner_entered')),
  constraint business_attribution_field_partner check (origin <> 'field' or partner_id is not null)
);
create index if not exists business_attribution_partner on business_attribution (partner_id, recorded_at desc);
alter table business_attribution enable row level security;

-- The record never changes once written, except the handoff time (F6).
create or replace function business_attribution_fixed()
returns trigger
language plpgsql
as $fn$
begin
  if new.business_id <> old.business_id or new.origin <> old.origin or new.partner_id is distinct from old.partner_id
     or new.recorded_via <> old.recorded_via or new.recorded_at <> old.recorded_at or new.window_ends_at <> old.window_ends_at then
    raise exception 'attribution_is_permanent';
  end if;
  return new;
end;
$fn$;
drop trigger if exists business_attribution_fixed on business_attribution;
create trigger business_attribution_fixed before update on business_attribution
  for each row execute function business_attribution_fixed();

create or replace function attribute_business(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_code text := upper(btrim(coalesce(p->>'agent_code', '')));
  v_via text := coalesce(nullif(p->>'via', ''), 'owner_entered');
  v_created timestamptz;
  v_partner field_partner%rowtype;
  v_row business_attribution%rowtype;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  if v_via not in ('signup_link', 'owner_entered') then
    raise exception 'via_unknown';
  end if;
  select * into v_row from business_attribution where business_id = v_business;
  if found then
    raise exception 'already_credited';
  end if;
  select created_at into v_created from business where id = v_business;
  if v_created < now() - interval '14 days' then
    raise exception 'too_late_to_credit';
  end if;
  select * into v_partner from field_partner where agent_code = v_code;
  if not found then
    raise exception 'agent_not_found';
  end if;
  if v_partner.status <> 'active' then
    raise exception 'agent_not_active';
  end if;
  if exists (select 1 from business_membership where business_id = v_business and person_id = v_partner.person_id) then
    raise exception 'agent_is_a_member';
  end if;

  insert into business_attribution (business_id, origin, partner_id, recorded_via, recorded_by, window_ends_at)
  values (v_business, 'field', v_partner.id, v_via, v_actor, v_created + interval '30 days')
  returning * into v_row;

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'business.attributed', 'business_attribution', v_business,
          jsonb_build_object('agent_code', v_partner.agent_code, 'via', v_via, 'window_ends_at', v_row.window_ends_at));
  return to_jsonb(v_row) || jsonb_build_object('agent_code', v_partner.agent_code, 'display_name', v_partner.display_name);
end;
$fn$;

revoke all on function attribute_business(jsonb) from public, anon, authenticated;
grant execute on function attribute_business(jsonb) to service_role;
