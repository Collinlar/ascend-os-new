-- ---------------------------------------------------------------------------
-- 0168  Paying partners, and complaints about them (round 7, F5)
--
-- GTM and Commercial Operations Strategy v2.0, sections 9, 12 and 13;
-- decisions 5 and 6 of the round 7 plan.
--
-- 1. commission_payout: one admin prepares a payout for a partner from
--    what is payable (0167), a different admin approves it, and Finance
--    pays by MoMo outside Ascend and records the reference. The same person
--    can never prepare and approve. One open payout per partner. A paused
--    partner is not paid while paused. A payout can be cancelled until it
--    is paid; its entries go back to payable.
--    What a payout takes: entries whose hold has passed, and take-backs
--    (refunds) whose original is already paid or is in this payout. A
--    take-back against something still on hold waits for it. If the total
--    is not above nothing, nothing is prepared and it carries forward.
-- 2. partner_complaint: the seven kinds in section 13, from the verify
--    page. Personal payment, unauthorised access and fraud are serious. A
--    serious complaint from someone signed in to a business pauses the
--    partner at once (which stops their setup access, 0166, and new
--    credits, 0165) and opens a review. From someone not signed in it goes
--    to the top of the list for Ascend to pause with one tap: otherwise
--    anyone could pause any partner. Three complaints a day per phone or
--    number. Ascend records the outcome; reactivating stays a separate,
--    deliberate step on the partner.
--
-- Reads: field_partner, field_partner_event (0164), commission_entry
-- (0167), business, business_membership, person (0001), risk_admin_check
-- (0111), audit_log (0001).
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 1. Payouts
-- ---------------------------------------------------------------------------
create table if not exists commission_payout (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  partner_id uuid not null references field_partner(id),
  amount numeric(14,2) not null check (amount > 0),
  entries int not null,
  pay_to text not null,
  status text not null default 'prepared',
  prepared_by uuid not null references person(id),
  prepared_at timestamptz not null default now(),
  approved_by uuid references person(id),
  approved_at timestamptz,
  paid_by uuid references person(id),
  paid_at timestamptz,
  momo_reference text,
  cancelled_by uuid references person(id),
  cancelled_at timestamptz,
  cancel_reason text,
  constraint commission_payout_status_check check (status in ('prepared', 'approved', 'paid', 'cancelled')),
  constraint commission_payout_pay_to_check check (pay_to ~ '^\+[1-9][0-9]{7,14}$'),
  constraint commission_payout_two_people check (approved_by is null or approved_by <> prepared_by),
  constraint commission_payout_reference_check check (momo_reference is null or char_length(momo_reference) between 4 and 60),
  constraint commission_payout_reason_check check (cancel_reason is null or char_length(cancel_reason) between 8 and 300)
);
create unique index if not exists commission_payout_one_open on commission_payout (partner_id) where status in ('prepared', 'approved');
create unique index if not exists commission_payout_momo_ref on commission_payout (momo_reference) where momo_reference is not null;
create index if not exists commission_payout_partner on commission_payout (partner_id, prepared_at desc);
alter table commission_payout enable row level security;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'commission_entry_payout_fk') then
    alter table commission_entry add constraint commission_entry_payout_fk foreign key (payout_id) references commission_payout(id);
  end if;
end $$;
create index if not exists commission_entry_payout on commission_entry (payout_id) where payout_id is not null;

-- 0167's guard, with one more allowed step: a cancelled payout lets its
-- approved entries go back to payable (status qualified, no payout).
create or replace function commission_entry_fixed()
returns trigger
language plpgsql
as $fn$
begin
  -- Only erase_history removes entries (test data, a data protection request).
  if tg_op = 'DELETE' then
    if coalesce(current_setting('ascend.history_erasure', true), '') = '' then
      raise exception 'commission_is_permanent';
    end if;
    return old;
  end if;
  if new.partner_id <> old.partner_id or new.business_id <> old.business_id or new.order_id <> old.order_id
     or new.rule_id is distinct from old.rule_id or new.component <> old.component or new.amount <> old.amount
     or new.order_amount <> old.order_amount or new.reversal_of is distinct from old.reversal_of
     or new.qualified_at <> old.qualified_at or new.hold_until <> old.hold_until then
    raise exception 'commission_is_permanent';
  end if;
  if old.status = 'paid' and (new.status <> 'paid' or new.payout_id is distinct from old.payout_id) then
    raise exception 'commission_steps_only_move_forward';
  end if;
  if old.status = 'approved' and new.status = 'qualified' and new.payout_id is not null then
    raise exception 'commission_steps_only_move_forward';
  end if;
  return new;
end;
$fn$;

create or replace function commission_payout_reference()
returns text
language sql volatile
as $$
  select 'PO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
$$;

-- The entries a payout for this partner would take now.
create or replace function commission_payable_entries(p_partner uuid)
returns setof commission_entry
language sql stable security definer
set search_path = public, pg_temp
as $$
  with ready as (
    select e.* from commission_entry e
     where e.partner_id = p_partner and e.reversal_of is null and e.status = 'qualified'
       and e.payout_id is null and e.hold_until <= now()
  )
  select * from ready
  union all
  select r.* from commission_entry r
    join commission_entry o on o.id = r.reversal_of
   where r.partner_id = p_partner and r.status = 'qualified' and r.payout_id is null
     and (o.status = 'paid' or o.id in (select id from ready));
$$;

create or replace function prepare_commission_payout(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_partner field_partner%rowtype;
  v_pay_to text := nullif(regexp_replace(coalesce(p->>'pay_to', ''), '[\s-]', '', 'g'), '');
  v_total numeric;
  v_count int;
  v_row commission_payout%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_partner from field_partner where id = (p->>'partner_id')::uuid for update;
  if not found then
    raise exception 'partner_not_found';
  end if;
  if v_partner.status = 'paused' then
    raise exception 'partner_paused';
  end if;
  if exists (select 1 from commission_payout where partner_id = v_partner.id and status in ('prepared', 'approved')) then
    raise exception 'payout_already_open';
  end if;
  if v_pay_to is null then
    select phone_e164 into v_pay_to from person where id = v_partner.person_id;
  end if;
  if v_pay_to is null or v_pay_to !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'pay_to_invalid';
  end if;
  select coalesce(sum(amount), 0), count(*) into v_total, v_count from commission_payable_entries(v_partner.id);
  if v_total <= 0 then
    raise exception 'nothing_payable';
  end if;

  insert into commission_payout (reference, partner_id, amount, entries, pay_to, prepared_by)
  values (commission_payout_reference(), v_partner.id, v_total, v_count, v_pay_to, v_admin)
  returning * into v_row;
  update commission_entry set payout_id = v_row.id
   where id in (select id from commission_payable_entries(v_partner.id));
  insert into field_partner_event (partner_id, action, detail, by_person)
  values (v_partner.id, 'payout.prepared', jsonb_build_object('payout', v_row.reference, 'amount', v_total, 'entries', v_count), v_admin);
  return to_jsonb(v_row);
end;
$fn$;

create or replace function approve_commission_payout(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_row commission_payout%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_row from commission_payout where id = (p->>'payout_id')::uuid for update;
  if not found then
    raise exception 'payout_not_found';
  end if;
  if v_row.status <> 'prepared' then
    raise exception 'payout_not_prepared';
  end if;
  if v_row.prepared_by = v_admin then
    raise exception 'same_person';
  end if;
  if (select status from field_partner where id = v_row.partner_id) = 'paused' then
    raise exception 'partner_paused';
  end if;
  update commission_payout set status = 'approved', approved_by = v_admin, approved_at = now() where id = v_row.id returning * into v_row;
  update commission_entry set status = 'approved', approved_at = now() where payout_id = v_row.id;
  insert into field_partner_event (partner_id, action, detail, by_person)
  values (v_row.partner_id, 'payout.approved', jsonb_build_object('payout', v_row.reference, 'amount', v_row.amount), v_admin);
  return to_jsonb(v_row);
end;
$fn$;

create or replace function record_commission_paid(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_ref text := upper(btrim(coalesce(p->>'momo_reference', '')));
  v_row commission_payout%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_row from commission_payout where id = (p->>'payout_id')::uuid for update;
  if not found then
    raise exception 'payout_not_found';
  end if;
  if v_row.status <> 'approved' then
    raise exception 'payout_not_approved';
  end if;
  if char_length(v_ref) < 4 or char_length(v_ref) > 60 then
    raise exception 'reference_needed';
  end if;
  if exists (select 1 from commission_payout where momo_reference = v_ref) then
    raise exception 'reference_already_used';
  end if;
  update commission_payout set status = 'paid', paid_by = v_admin, paid_at = now(), momo_reference = v_ref where id = v_row.id returning * into v_row;
  update commission_entry set status = 'paid', paid_at = now() where payout_id = v_row.id;
  insert into field_partner_event (partner_id, action, detail, by_person)
  values (v_row.partner_id, 'payout.paid', jsonb_build_object('payout', v_row.reference, 'amount', v_row.amount, 'momo_reference', v_ref), v_admin);
  return to_jsonb(v_row);
end;
$fn$;

create or replace function cancel_commission_payout(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_reason text := btrim(coalesce(p->>'reason', ''));
  v_row commission_payout%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_row from commission_payout where id = (p->>'payout_id')::uuid for update;
  if not found then
    raise exception 'payout_not_found';
  end if;
  if v_row.status not in ('prepared', 'approved') then
    raise exception 'payout_not_open';
  end if;
  if char_length(v_reason) < 8 or char_length(v_reason) > 300 then
    raise exception 'say_why';
  end if;
  update commission_entry set status = 'qualified', approved_at = null, payout_id = null where payout_id = v_row.id;
  update commission_payout set status = 'cancelled', cancelled_by = v_admin, cancelled_at = now(), cancel_reason = v_reason
   where id = v_row.id returning * into v_row;
  insert into field_partner_event (partner_id, action, detail, by_person)
  values (v_row.partner_id, 'payout.cancelled', jsonb_build_object('payout', v_row.reference, 'reason', v_reason), v_admin);
  return to_jsonb(v_row);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 2. Complaints
-- ---------------------------------------------------------------------------
create table if not exists partner_complaint (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references field_partner(id),
  category text not null,
  serious boolean not null,
  detail text not null,
  business_id uuid references business(id),
  reporter_person_id uuid references person(id),
  reporter_phone_e164 text,
  reporter_key text,
  paused_partner boolean not null default false,
  status text not null default 'open',
  outcome_note text,
  decided_by uuid references person(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  constraint partner_complaint_category_check check (category in ('personal_payment', 'rude_conduct', 'misleading_pricing',
                                                                  'unauthorized_access', 'poor_setup', 'false_promises', 'fraud')),
  constraint partner_complaint_detail_check check (char_length(detail) between 10 and 1000),
  constraint partner_complaint_status_check check (status in ('open', 'upheld', 'not_upheld')),
  constraint partner_complaint_phone_check check (reporter_phone_e164 is null or reporter_phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  constraint partner_complaint_outcome_check check (outcome_note is null or char_length(outcome_note) between 8 and 600),
  constraint partner_complaint_reporter_check check (reporter_person_id is not null or reporter_key is not null)
);
create index if not exists partner_complaint_partner on partner_complaint (partner_id, created_at desc);
create index if not exists partner_complaint_open on partner_complaint (serious desc, created_at) where status = 'open';
create index if not exists partner_complaint_business on partner_complaint (business_id) where business_id is not null;
alter table partner_complaint enable row level security;

create or replace function report_field_partner(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_code text := upper(btrim(coalesce(p->>'agent_code', '')));
  v_category text := coalesce(p->>'category', '');
  v_detail text := btrim(coalesce(p->>'detail', ''));
  v_person uuid := nullif(p->>'reporter_person_id', '')::uuid;
  v_business uuid := nullif(p->>'business_id', '')::uuid;
  v_key text := nullif(btrim(coalesce(p->>'reporter_key', '')), '');
  v_phone text := nullif(btrim(coalesce(p->>'reporter_phone', '')), '');
  v_partner field_partner%rowtype;
  v_serious boolean;
  v_paused boolean := false;
  v_recent int;
  v_row partner_complaint%rowtype;
begin
  select * into v_partner from field_partner where agent_code = v_code for update;
  if not found then
    raise exception 'agent_not_found';
  end if;
  if v_category not in ('personal_payment', 'rude_conduct', 'misleading_pricing', 'unauthorized_access', 'poor_setup', 'false_promises', 'fraud') then
    raise exception 'category_unknown';
  end if;
  if char_length(v_detail) < 10 then
    raise exception 'say_what_happened';
  end if;
  v_detail := left(v_detail, 1000);
  if v_phone is not null and v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'phone_not_e164';
  end if;
  if v_person is null and (v_key is null or length(v_key) < 16) then
    raise exception 'reporter_key_needed';
  end if;
  -- A business is attached only when the reporter is a member of it.
  if v_business is not null and (v_person is null or not exists (
       select 1 from business_membership where business_id = v_business and person_id = v_person and status = 'active')) then
    v_business := null;
  end if;
  if v_person is not null and v_person = v_partner.person_id then
    raise exception 'cannot_report_yourself';
  end if;

  -- Three complaints a day per person, phone or number.
  perform pg_advisory_xact_lock(hashtext('partner_complaint:' || coalesce(v_person::text, v_key)));
  select count(*) into v_recent from partner_complaint
   where created_at >= now() - interval '24 hours'
     and ((v_person is not null and reporter_person_id = v_person)
          or (v_key is not null and reporter_key = v_key)
          or (v_phone is not null and reporter_phone_e164 = v_phone));
  if v_recent >= 3 then
    return jsonb_build_object('status', 'limited');
  end if;

  v_serious := v_category in ('personal_payment', 'unauthorized_access', 'fraud');
  -- Serious, from someone signed in to a business: pause at once.
  if v_serious and v_person is not null and v_business is not null and v_partner.status = 'active' then
    update field_partner
       set status = 'paused', status_reason = 'A serious complaint is being reviewed',
           status_changed_at = now(), status_changed_by = null, updated_at = now()
     where id = v_partner.id;
    v_paused := true;
  end if;

  insert into partner_complaint (partner_id, category, serious, detail, business_id, reporter_person_id,
                                 reporter_phone_e164, reporter_key, paused_partner)
  values (v_partner.id, v_category, v_serious, v_detail, v_business, v_person, v_phone,
          case when v_person is null then v_key else null end, v_paused)
  returning * into v_row;
  insert into field_partner_event (partner_id, action, detail)
  values (v_partner.id, 'complaint.received',
          jsonb_build_object('complaint', v_row.id, 'category', v_category, 'serious', v_serious, 'paused', v_paused));
  if v_business is not null then
    insert into audit_log (business_id, action, entity_type, entity_id, detail)
    values (v_business, 'partner_complaint.made', 'partner_complaint', v_row.id,
            jsonb_build_object('agent_code', v_partner.agent_code, 'category', v_category, 'paused', v_paused));
  end if;
  return jsonb_build_object('status', 'received', 'complaint_id', v_row.id, 'serious', v_serious, 'paused', v_paused);
end;
$fn$;

create or replace function decide_partner_complaint(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_outcome text := coalesce(p->>'outcome', '');
  v_note text := btrim(coalesce(p->>'note', ''));
  v_row partner_complaint%rowtype;
begin
  perform risk_admin_check(v_admin);
  select * into v_row from partner_complaint where id = (p->>'complaint_id')::uuid for update;
  if not found then
    raise exception 'complaint_not_found';
  end if;
  if v_row.status <> 'open' then
    raise exception 'already_decided';
  end if;
  if v_outcome not in ('upheld', 'not_upheld') then
    raise exception 'outcome_unknown';
  end if;
  if char_length(v_note) < 8 or char_length(v_note) > 600 then
    raise exception 'say_why';
  end if;
  update partner_complaint set status = v_outcome, outcome_note = v_note, decided_by = v_admin, decided_at = now()
   where id = v_row.id returning * into v_row;
  insert into field_partner_event (partner_id, action, detail, by_person)
  values (v_row.partner_id, 'complaint.decided', jsonb_build_object('complaint', v_row.id, 'outcome', v_outcome), v_admin);
  if v_row.business_id is not null then
    insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
    values (v_row.business_id, v_admin, 'partner_complaint.decided', 'partner_complaint', v_row.id, jsonb_build_object('outcome', v_outcome));
  end if;
  return to_jsonb(v_row);
end;
$fn$;

revoke all on function commission_payout_reference() from public, anon, authenticated;
revoke all on function commission_payable_entries(uuid) from public, anon, authenticated;
revoke all on function prepare_commission_payout(jsonb) from public, anon, authenticated;
revoke all on function approve_commission_payout(jsonb) from public, anon, authenticated;
revoke all on function record_commission_paid(jsonb) from public, anon, authenticated;
revoke all on function cancel_commission_payout(jsonb) from public, anon, authenticated;
revoke all on function report_field_partner(jsonb) from public, anon, authenticated;
revoke all on function decide_partner_complaint(jsonb) from public, anon, authenticated;
grant execute on function commission_payable_entries(uuid) to service_role;
grant execute on function prepare_commission_payout(jsonb) to service_role;
grant execute on function approve_commission_payout(jsonb) to service_role;
grant execute on function record_commission_paid(jsonb) to service_role;
grant execute on function cancel_commission_payout(jsonb) to service_role;
grant execute on function report_field_partner(jsonb) to service_role;
grant execute on function decide_partner_complaint(jsonb) to service_role;
