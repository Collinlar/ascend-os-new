-- AscendSME Connected Platform. Migration 0218: campaign drafts kept on the
-- server (Growth, Promotions & Discover Experience spec v1.0, sections 6.1,
-- 8.1 and 15.1; GRX-45).
--
-- Until now a half-made campaign lived in the browser tab's own storage, so
-- it was lost on a new phone, another browser, or a cleared tab. It now
-- lives here, under the business, so whoever may create campaigns for the
-- business finds it again on any device.
--
-- One draft per business, the same as before: Create campaign is one
-- guided form, and a second draft would only be a second place to forget.
-- A draft is not a campaign. It holds no Balance, is never reviewed and
-- never shows on Discover; the database checks everything again when the
-- campaign is submitted (create_campaign, 0206).
--
-- version guards against two devices overwriting each other: a save names
-- the version it started from, and a save from an older version is refused
-- with the current draft, so the form can show the newer one.
--
-- Written only by the server (service role). Additive: no existing table or
-- function changes. Safe to run twice.

create table if not exists campaign_draft (
  business_id uuid primary key references business(id) on delete cascade,
  -- What the merchant chose so far: goal, listing, places, search words,
  -- daily budget, days and step. Checked by the server before saving.
  payload jsonb not null,
  version int not null default 1,
  updated_by uuid references business_membership(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint campaign_draft_payload_object check (jsonb_typeof(payload) = 'object'),
  constraint campaign_draft_payload_small check (pg_column_size(payload) <= 8192)
);

alter table campaign_draft enable row level security;
revoke all on table campaign_draft from public, anon, authenticated;
grant select, insert, update, delete on table campaign_draft to service_role;

-- save_campaign_draft: write the draft if nobody has changed it since the
-- version the caller read. base_version 0 means "there was no draft".
--   ok:      {"saved": true, "version": n}
--   changed: {"saved": false, "version": n, "payload": {...}}  (the newer one)
create or replace function save_campaign_draft(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_member uuid := nullif(p->>'membership_id', '')::uuid;
  v_base int := coalesce((p->>'base_version')::int, 0);
  v_payload jsonb := p->'payload';
  v_row campaign_draft%rowtype;
begin
  if v_business is null then
    raise exception 'business_needed';
  end if;
  if v_payload is null or jsonb_typeof(v_payload) <> 'object' then
    raise exception 'payload_invalid';
  end if;

  select * into v_row from campaign_draft where business_id = v_business for update;

  if not found then
    -- No draft, or the one this device had was submitted or discarded
    -- elsewhere: start a fresh one rather than lose what was just chosen.
    insert into campaign_draft (business_id, payload, version, updated_by)
    values (v_business, v_payload, 1, v_member)
    on conflict (business_id) do nothing
    returning * into v_row;
    if found then
      return jsonb_build_object('saved', true, 'version', v_row.version);
    end if;
    -- Another save won the race between the read and the insert.
    select * into v_row from campaign_draft where business_id = v_business for update;
    return jsonb_build_object('saved', false, 'version', v_row.version, 'payload', v_row.payload);
  end if;

  if v_row.version <> v_base then
    return jsonb_build_object('saved', false, 'version', v_row.version, 'payload', v_row.payload);
  end if;

  update campaign_draft
  set payload = v_payload,
      version = v_row.version + 1,
      updated_by = v_member,
      updated_at = now()
  where business_id = v_business
  returning * into v_row;
  return jsonb_build_object('saved', true, 'version', v_row.version);
end;
$fn$;

revoke all on function save_campaign_draft(jsonb) from public, anon, authenticated;
grant execute on function save_campaign_draft(jsonb) to service_role;
