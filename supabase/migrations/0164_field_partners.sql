-- ---------------------------------------------------------------------------
-- 0164  Field partners and the verify page (round 7, F1)
--
-- GTM and Commercial Operations Strategy v2.0, sections 4, 12 and 21.
-- Field partners are a controlled activation network: Ascend creates each
-- one after training (no self-signup in the pilot, decision 2), checks their
-- identity, and a merchant can check them on the spot from their QR code.
--
-- 1. field_partner: the person (they sign in with WhatsApp like anyone),
--    an Agent ID (AG- and five characters, no 0, O, 1 or I), the name shown
--    to merchants, territory, photo (in the private reports bucket), the
--    identity check (who, when, which document; never the number or a scan,
--    decision 1), training, and status: inactive, active or paused, with
--    the reason. Only a partner with a checked identity, training and a
--    photo can be active.
-- 2. field_partner_event: the partner's own history (created, checked,
--    trained, status changes), so a partner's record is not written to the
--    business audit log with no business, which could never be erased.
-- 3. Functions for platform admins only: create, update, set status.
--    field_partner_public: what the public verify page may show.
--
-- Reads: person (0001), risk_admin_check (0111).
-- ---------------------------------------------------------------------------

create table if not exists field_partner (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null unique references person(id),
  agent_code text not null unique,
  display_name text not null,
  territory text not null,
  photo_path text,
  identity_document text,
  identity_checked_at timestamptz,
  identity_checked_by uuid references person(id),
  trained_at date,
  trained_by uuid references person(id),
  status text not null default 'inactive',
  status_reason text,
  status_changed_at timestamptz,
  status_changed_by uuid references person(id),
  created_by uuid references person(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint field_partner_code_check check (agent_code ~ '^AG-[A-HJ-NP-Z2-9]{5}$'),
  constraint field_partner_name_check check (char_length(btrim(display_name)) between 2 and 60),
  constraint field_partner_territory_check check (char_length(btrim(territory)) between 2 and 80),
  constraint field_partner_document_check check (identity_document is null or identity_document in ('ghana_card', 'passport', 'drivers_licence', 'voters_id')),
  constraint field_partner_status_check check (status in ('inactive', 'active', 'paused')),
  constraint field_partner_reason_check check (status_reason is null or char_length(status_reason) <= 300),
  constraint field_partner_photo_check check (photo_path is null or photo_path ~ '^partners/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$'),
  constraint field_partner_active_ready check (
    status <> 'active' or (identity_checked_at is not null and trained_at is not null and photo_path is not null))
);
alter table field_partner enable row level security;

create table if not exists field_partner_event (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references field_partner(id),
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  by_person uuid references person(id),
  at timestamptz not null default now()
);
create index if not exists field_partner_event_partner on field_partner_event (partner_id, at desc);
alter table field_partner_event enable row level security;

-- An Agent ID nobody has: AG- and five characters that are not easily
-- misread (no 0, O, 1 or I).
create or replace function field_partner_code()
returns text
language plpgsql volatile
set search_path = public, pg_temp
as $fn$
declare
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  i int;
begin
  loop
    v_code := 'AG-';
    for i in 1..5 loop
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from field_partner where agent_code = v_code);
  end loop;
  return v_code;
end;
$fn$;

-- 3. Create a partner from a WhatsApp number (the person is made if new).
create or replace function create_field_partner(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_phone text := btrim(coalesce(p->>'phone', ''));
  v_full text := btrim(coalesce(p->>'full_name', ''));
  v_person uuid;
  v_row field_partner%rowtype;
begin
  perform risk_admin_check(v_admin);
  if v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'phone_invalid';
  end if;
  if char_length(v_full) not between 2 and 80 then
    raise exception 'name_invalid';
  end if;
  select id into v_person from person where phone_e164 = v_phone;
  if v_person is null then
    insert into person (full_name, phone_e164, preferred_language) values (v_full, v_phone, 'en') returning id into v_person;
  end if;
  if exists (select 1 from field_partner where person_id = v_person) then
    raise exception 'already_a_partner';
  end if;
  insert into field_partner (person_id, agent_code, display_name, territory, created_by)
  values (v_person, field_partner_code(), btrim(coalesce(nullif(p->>'display_name', ''), v_full)), btrim(coalesce(p->>'territory', '')), v_admin)
  returning * into v_row;
  insert into field_partner_event (partner_id, action, detail, by_person)
  values (v_row.id, 'created', jsonb_build_object('agent_code', v_row.agent_code, 'territory', v_row.territory), v_admin);
  return to_jsonb(v_row);
end;
$fn$;

-- Details, the photo, the identity check and training. The identity check
-- records the document type, who checked and when: never the number.
create or replace function update_field_partner(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_row field_partner%rowtype;
  v_changes jsonb := '{}'::jsonb;
begin
  perform risk_admin_check(v_admin);
  select * into v_row from field_partner where id = (p->>'partner_id')::uuid for update;
  if not found then
    raise exception 'partner_not_found';
  end if;
  if p ? 'display_name' then
    update field_partner set display_name = btrim(p->>'display_name') where id = v_row.id;
    v_changes := v_changes || jsonb_build_object('display_name', btrim(p->>'display_name'));
  end if;
  if p ? 'territory' then
    update field_partner set territory = btrim(p->>'territory') where id = v_row.id;
    v_changes := v_changes || jsonb_build_object('territory', btrim(p->>'territory'));
  end if;
  if p ? 'photo_path' then
    if (p->>'photo_path') not like 'partners/' || v_row.id || '/%' then
      raise exception 'photo_path_invalid';
    end if;
    update field_partner set photo_path = p->>'photo_path' where id = v_row.id;
    v_changes := v_changes || jsonb_build_object('photo', true);
  end if;
  if p ? 'identity_document' then
    update field_partner
       set identity_document = p->>'identity_document', identity_checked_at = now(), identity_checked_by = v_admin
     where id = v_row.id;
    v_changes := v_changes || jsonb_build_object('identity_checked', p->>'identity_document');
  end if;
  if (p->>'trained')::boolean is true then
    update field_partner set trained_at = (now() at time zone 'Africa/Accra')::date, trained_by = v_admin where id = v_row.id;
    v_changes := v_changes || jsonb_build_object('trained', true);
  end if;
  update field_partner set updated_at = now() where id = v_row.id returning * into v_row;
  if v_changes <> '{}'::jsonb then
    insert into field_partner_event (partner_id, action, detail, by_person) values (v_row.id, 'updated', v_changes, v_admin);
  end if;
  return to_jsonb(v_row);
end;
$fn$;

-- Activate, pause or switch off. Pausing or switching off needs a reason;
-- activating needs the identity check, training and a photo.
create or replace function set_field_partner_status(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_status text := p->>'status';
  v_reason text := nullif(btrim(coalesce(p->>'reason', '')), '');
  v_row field_partner%rowtype;
begin
  perform risk_admin_check(v_admin);
  if v_status not in ('active', 'paused', 'inactive') then
    raise exception 'status_unknown';
  end if;
  select * into v_row from field_partner where id = (p->>'partner_id')::uuid for update;
  if not found then
    raise exception 'partner_not_found';
  end if;
  if v_status = 'active' then
    if v_row.identity_checked_at is null then raise exception 'needs_identity_check'; end if;
    if v_row.trained_at is null then raise exception 'needs_training'; end if;
    if v_row.photo_path is null then raise exception 'needs_photo'; end if;
  elsif v_reason is null or char_length(v_reason) < 5 then
    raise exception 'say_why';
  end if;
  update field_partner
     set status = v_status, status_reason = case when v_status = 'active' then null else v_reason end,
         status_changed_at = now(), status_changed_by = v_admin, updated_at = now()
   where id = v_row.id
  returning * into v_row;
  insert into field_partner_event (partner_id, action, detail, by_person)
  values (v_row.id, 'status', jsonb_build_object('status', v_status, 'reason', v_reason), v_admin);
  return to_jsonb(v_row);
end;
$fn$;

-- What a merchant may see on the verify page, and nothing more.
create or replace function field_partner_public(p_code text)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'agent_code', agent_code,
    'display_name', display_name,
    'territory', territory,
    'photo_path', photo_path,
    'status', status,
    'identity_checked', identity_checked_at is not null,
    'trained', trained_at is not null)
  from field_partner where agent_code = upper(btrim(p_code));
$$;

revoke all on function field_partner_code() from public, anon, authenticated;
revoke all on function create_field_partner(jsonb) from public, anon, authenticated;
revoke all on function update_field_partner(jsonb) from public, anon, authenticated;
revoke all on function set_field_partner_status(jsonb) from public, anon, authenticated;
revoke all on function field_partner_public(text) from public, anon, authenticated;
grant execute on function create_field_partner(jsonb) to service_role;
grant execute on function update_field_partner(jsonb) to service_role;
grant execute on function set_field_partner_status(jsonb) to service_role;
grant execute on function field_partner_public(text) to service_role;
