-- 0229: Ascend verifies who runs a business (Collins, 21 Dec 2026).
--
-- business.identity_verification (0001) feeds Trust (+40 when verified,
-- 0098), the readiness check "Is your business identity verified?" (0106),
-- and the verified mark on the storefront, shared documents and campaigns.
-- Until now nothing could set it. Collins's rule: verified means the owner's
-- Ghana Card (front, back, and a selfie holding it) and the business TIN,
-- checked by Ascend. Free, once. A Registrar-General certificate, when the
-- business has one, is checked as well and sets legal_registration_status.
--
--   verification_request            one row per time the owner sends it in.
--                                   Server only: Ghana Card numbers and photo
--                                   paths never reach a browser through
--                                   PostgREST (Ghana Data Protection Act).
--   storage bucket 'verification'   private; files under <business_id>/.
--   submit_business_verification    the owner (business.settings) sends it.
--   review_business_verification    a platform admin verifies, sends it back
--                                   with a reason, or takes a verification
--                                   away; then the score is worked out again.
--
-- Reads: business (0001), business_membership, person, audit_log (0001),
-- require_permission (0081), risk_admin_check, compute_readiness (0099).

create table if not exists verification_request (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id) on delete cascade,
  status text not null default 'submitted'
    check (status in ('submitted', 'verified', 'sent_back', 'revoked')),
  card_name text not null check (length(btrim(card_name)) between 2 and 120),
  ghana_card_number text not null check (ghana_card_number ~ '^GHA-[0-9]{9}-[0-9]$'),
  tin text not null check (tin ~ '^(GHA-[0-9]{9}-[0-9]|[CPGEQV][0-9]{10})$'),
  registration_number text check (registration_number is null or length(btrim(registration_number)) between 3 and 40),
  -- [{"role": "card_front"|"card_back"|"selfie"|"certificate", "path": "<business_id>/..."}]
  files jsonb not null default '[]'::jsonb,
  submitted_by uuid references business_membership(id) on delete set null,
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references person(id) on delete set null,
  reviewed_at timestamptz,
  registration_verified boolean,
  reason text
);

create index if not exists verification_request_business_idx on verification_request (business_id, submitted_at desc);
create unique index if not exists verification_request_one_waiting
  on verification_request (business_id) where status = 'submitted';

alter table verification_request enable row level security;
revoke all on verification_request from anon, authenticated;

do $do$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public)
    values ('verification', 'verification', false)
    on conflict (id) do nothing;
  end if;
end
$do$;

create or replace function submit_business_verification(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_business uuid := nullif(p->>'business_id', '')::uuid;
  v_card text := upper(btrim(coalesce(p->>'ghana_card_number', '')));
  v_name text := btrim(coalesce(p->>'card_name', ''));
  v_tin text := upper(btrim(coalesce(p->>'tin', '')));
  v_reg text := nullif(btrim(coalesce(p->>'registration_number', '')), '');
  v_files jsonb := coalesce(p->'files', '[]'::jsonb);
  v_biz business%rowtype;
  v_role text;
  v_id uuid;
begin
  perform require_permission(v_actor, v_business, array['business.settings']);
  select * into v_biz from business where id = v_business;
  if not found then raise exception 'business_not_found'; end if;
  if v_biz.identity_verification = 'verified' then raise exception 'already_verified'; end if;
  if exists (select 1 from verification_request where business_id = v_business and status = 'submitted') then
    raise exception 'already_waiting';
  end if;
  if v_card !~ '^GHA-[0-9]{9}-[0-9]$' then raise exception 'card_number_invalid'; end if;
  if v_tin = 'CARD' then v_tin := v_card; end if;
  if v_tin !~ '^(GHA-[0-9]{9}-[0-9]|[CPGEQV][0-9]{10})$' then raise exception 'tin_invalid'; end if;
  if length(v_name) < 2 then raise exception 'card_name_needed'; end if;
  if jsonb_typeof(v_files) <> 'array' then raise exception 'files_invalid'; end if;
  -- Every file sits in this business's own folder, once per role.
  if exists (select 1 from jsonb_array_elements(v_files) f
             where coalesce(f->>'role', '') not in ('card_front', 'card_back', 'selfie', 'certificate')
                or left(coalesce(f->>'path', ''), 37) <> v_business::text || '/') then
    raise exception 'files_invalid';
  end if;
  foreach v_role in array array['card_front', 'card_back', 'selfie'] loop
    if (select count(*) from jsonb_array_elements(v_files) f where f->>'role' = v_role) <> 1 then
      raise exception 'photo_missing: %', v_role;
    end if;
  end loop;
  if v_reg is not null and (select count(*) from jsonb_array_elements(v_files) f where f->>'role' = 'certificate') <> 1 then
    raise exception 'photo_missing: certificate';
  end if;

  insert into verification_request (business_id, card_name, ghana_card_number, tin, registration_number, files, submitted_by)
  values (v_business, v_name, v_card, v_tin, v_reg, v_files, v_actor)
  returning id into v_id;

  update business
     set identity_verification = 'documents_submitted',
         legal_registration_status = case when v_reg is not null and legal_registration_status <> 'verified'
                                          then 'documents_submitted' else legal_registration_status end
   where id = v_business;

  -- The card number stays out of the audit log; the request id leads to it.
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'verification.submitted', 'verification_request', v_id,
          jsonb_build_object('with_registration', v_reg is not null));

  return jsonb_build_object('request_id', v_id, 'status', 'submitted');
end;
$fn$;

create or replace function review_business_verification(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := nullif(p->>'admin_person_id', '')::uuid;
  v_req uuid := nullif(p->>'request_id', '')::uuid;
  v_decision text := coalesce(p->>'decision', '');
  v_reason text := nullif(btrim(coalesce(p->>'reason', '')), '');
  v_reg_ok boolean := coalesce((p->>'registration_verified')::boolean, false);
  v_r verification_request%rowtype;
  v_status text;
begin
  perform risk_admin_check(v_admin);
  select * into v_r from verification_request where id = v_req for update;
  if not found then raise exception 'request_not_found'; end if;

  if v_decision = 'verify' then
    if v_r.status <> 'submitted' then raise exception 'not_waiting'; end if;
    v_reg_ok := v_reg_ok and v_r.registration_number is not null;
    v_status := 'verified';
    update business
       set identity_verification = 'verified',
           legal_registration_status = case
             when v_reg_ok then 'verified'
             when legal_registration_status = 'documents_submitted' then 'unverified'
             else legal_registration_status end
     where id = v_r.business_id;
  elsif v_decision = 'send_back' then
    if v_r.status <> 'submitted' then raise exception 'not_waiting'; end if;
    if v_reason is null or length(v_reason) < 8 then raise exception 'reason_needed'; end if;
    v_status := 'sent_back';
    v_reg_ok := false;
    update business
       set identity_verification = 'unverified',
           legal_registration_status = case when legal_registration_status = 'documents_submitted'
                                            then 'unverified' else legal_registration_status end
     where id = v_r.business_id;
  elsif v_decision = 'revoke' then
    if v_r.status <> 'verified' then raise exception 'not_verified'; end if;
    if v_reason is null or length(v_reason) < 8 then raise exception 'reason_needed'; end if;
    v_status := 'revoked';
    v_reg_ok := false;
    update business
       set identity_verification = 'unverified',
           legal_registration_status = case when v_r.registration_verified then 'unverified'
                                            else legal_registration_status end
     where id = v_r.business_id;
  else
    raise exception 'decision_invalid';
  end if;

  update verification_request
     set status = v_status, reviewed_by = v_admin, reviewed_at = now(),
         registration_verified = case when v_status = 'verified' then v_reg_ok else registration_verified end,
         reason = coalesce(v_reason, reason)
   where id = v_req;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_r.business_id, v_admin, 'verification.' || v_status, 'verification_request', v_req,
          jsonb_build_object('registration_verified', v_reg_ok, 'reason', v_reason));

  -- Trust changes by 40 points either way, so the score is worked out now
  -- rather than at the relay's next pass. A failure here never undoes the
  -- decision; the relay catches up.
  begin
    perform compute_readiness(v_r.business_id);
  exception when others then
    null;
  end;

  return jsonb_build_object('request_id', v_req, 'status', v_status, 'registration_verified', v_reg_ok);
end;
$fn$;

revoke all on function submit_business_verification(jsonb) from public, anon, authenticated;
revoke all on function review_business_verification(jsonb) from public, anon, authenticated;
grant execute on function submit_business_verification(jsonb) to service_role;
grant execute on function review_business_verification(jsonb) to service_role;
