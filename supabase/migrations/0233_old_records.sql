-- 0233: records from the older AscendSME, kept as a read-only history.
--
-- Round 2 of the move (Collins, 22 December 2026). Old invoices, receipts,
-- proformas, Shop orders, bookings and expenses, with their own numbers and
-- dates. They are deliberately not documents, payments or orders here:
-- saving those records income, updates Money and can become Sustainability
-- Score evidence, and none of that can be taken back. Nothing in this table
-- is read by Money, reports or the score (SHOP-MIG-013).
--
--   1. old_record: one row per old record. deal joins an order, its invoice
--      and its receipt; repeat marks a second receipt for the same payment.
--   2. import_old_records(p): one call per business. Safe to run again: it
--      adds what is new and refreshes what nobody has answered.
--   3. undo_old_records(p): takes a business's history out, and refuses once
--      an unpaid invoice has been answered.
--   4. answer_old_invoice(p): an unpaid old invoice is still owed (a new
--      invoice is made here and linked) or not owed.
--   5. complete_data_deletion and merge_customers, as they stood after 0114
--      and 0067, now also cover this table.
--
-- Tables touched (checked against 0001 to 0232): business, customer,
--   document, business_membership, old_platform_import,
--   old_platform_addition, data_deletion_request, audit_log.
-- Safe to run twice.

create table if not exists old_record (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  kind text not null check (kind in ('invoice', 'receipt', 'proforma', 'order', 'booking', 'expense')),
  old_id uuid not null,
  number text,
  happened_on date not null,
  customer_id uuid references customer(id) on delete set null,
  party_name text,
  party_phone text,
  party_email text,
  lines jsonb not null default '[]'::jsonb check (jsonb_typeof(lines) = 'array'),
  -- Null when the old app held no amount (a booking).
  total numeric(14,2),
  -- The old app's own word for where it stood.
  state text not null,
  details jsonb not null default '{}'::jsonb,
  deal uuid not null,
  repeat boolean not null default false,
  photo text,
  answer text check (answer in ('owed', 'not_owed')),
  answered_at timestamptz,
  answered_by uuid references business_membership(id),
  document_id uuid references document(id) on delete set null,
  erased_at timestamptz,
  created_at timestamptz not null default now(),
  unique (kind, old_id),
  check (answer is null or kind = 'invoice')
);
create index if not exists old_record_business on old_record (business_id, happened_on desc);
create index if not exists old_record_customer on old_record (customer_id) where customer_id is not null;
create index if not exists old_record_deal on old_record (deal);
create index if not exists old_record_document on old_record (document_id) where document_id is not null;
alter table old_record enable row level security;
revoke all on old_record from public, anon, authenticated, service_role;
grant select on old_record to service_role;

create table if not exists old_record_import (
  id uuid primary key default gen_random_uuid(),
  old_business_id uuid not null,
  business_id uuid not null references business(id),
  status text not null default 'saved' check (status in ('saved', 'undone')),
  plan_code text not null,
  counts jsonb not null,
  requested_by text not null,
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  undone_by text,
  undo_reason text
);
create index if not exists old_record_import_business on old_record_import (business_id);
alter table old_record_import enable row level security;
revoke all on old_record_import from public, anon, authenticated, service_role;
grant select on old_record_import to service_role;

-- ---------------------------------------------------------------------------
-- p: old_business_id, business_id, business_name (as it is here), plan_code,
--    requested_by, records [{kind, old_id, number, on, customer_id, name,
--    phone, email, lines, total, state, details, deal, repeat, photo}]
-- ---------------------------------------------------------------------------
create or replace function import_old_records(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_old uuid := (p->>'old_business_id')::uuid;
  b uuid := (p->>'business_id')::uuid;
  v_by text := nullif(btrim(coalesce(p->>'requested_by', '')), '');
  v_code text := nullif(btrim(coalesce(p->>'plan_code', '')), '');
  v_sent int := jsonb_array_length(coalesce(p->'records', '[]'::jsonb));
  v_new int; v_changed int;
  v_counts jsonb;
  v_import uuid;
begin
  if v_old is null or b is null or v_by is null or v_code is null then
    raise exception 'old_business_id, business_id, plan_code and requested_by are required';
  end if;
  if v_sent = 0 then raise exception 'no_records'; end if;
  perform pg_advisory_xact_lock(hashtext('old_platform:' || v_old::text));

  -- Only into the business round 1 made or added to from that old one.
  if not exists (select 1 from old_platform_import where old_business_id = v_old and business_id = b and status = 'saved')
     and not exists (select 1 from old_platform_addition where old_business_id = v_old and business_id = b and status = 'saved') then
    raise exception 'business_was_not_moved';
  end if;
  if not exists (select 1 from business where id = b and name = p->>'business_name') then
    raise exception 'business_not_as_expected';
  end if;
  if exists (select 1 from jsonb_array_elements(p->'records') r
              where nullif(r->>'customer_id', '') is not null
                and not exists (select 1 from customer c where c.id = (r->>'customer_id')::uuid and c.business_id = b)) then
    raise exception 'customer_not_of_this_business';
  end if;
  if exists (select 1 from jsonb_array_elements(p->'records') r
               join old_record o on o.kind = r->>'kind' and o.old_id = (r->>'old_id')::uuid
              where o.business_id <> b) then
    raise exception 'record_belongs_to_another_business';
  end if;

  with saved as (
    insert into old_record (business_id, kind, old_id, number, happened_on, customer_id, party_name, party_phone,
                            party_email, lines, total, state, details, deal, repeat, photo)
    select b, r->>'kind', (r->>'old_id')::uuid, nullif(r->>'number', ''), (r->>'on')::date, nullif(r->>'customer_id', '')::uuid,
           nullif(r->>'name', ''), nullif(r->>'phone', ''), nullif(r->>'email', ''), coalesce(r->'lines', '[]'::jsonb),
           (r->>'total')::numeric, r->>'state', coalesce(r->'details', '{}'::jsonb), (r->>'deal')::uuid,
           coalesce((r->>'repeat')::boolean, false), nullif(r->>'photo', '')
      from jsonb_array_elements(p->'records') r
    on conflict (kind, old_id) do update
       set number = excluded.number, happened_on = excluded.happened_on,
           customer_id = coalesce(old_record.customer_id, excluded.customer_id),
           party_name = excluded.party_name, party_phone = excluded.party_phone, party_email = excluded.party_email,
           lines = excluded.lines, total = excluded.total, state = excluded.state, details = excluded.details,
           deal = excluded.deal, repeat = excluded.repeat, photo = excluded.photo
     -- What somebody has answered, or asked to have removed, stays as it is.
     where old_record.answer is null and old_record.erased_at is null
       and (old_record.number, old_record.happened_on, old_record.lines, old_record.total, old_record.state, old_record.details,
            old_record.deal, old_record.repeat, old_record.photo, old_record.party_name, old_record.party_phone, old_record.party_email)
           is distinct from
           (excluded.number, excluded.happened_on, excluded.lines, excluded.total, excluded.state, excluded.details,
            excluded.deal, excluded.repeat, excluded.photo, excluded.party_name, excluded.party_phone, excluded.party_email)
    returning (xmax = 0) as is_new
  )
  select count(*) filter (where is_new), count(*) filter (where not is_new) into v_new, v_changed from saved;

  -- Somebody whose details were removed before this ran stays removed.
  update old_record r
     set party_name = 'Removed at their request', party_phone = null, party_email = null, photo = null,
         details = r.details - 'address' - 'note' - 'reference', erased_at = now()
   where r.business_id = b and r.erased_at is null
     and r.party_phone in (select d.phone from data_deletion_request d where d.status = 'completed');

  v_counts := jsonb_build_object('sent', v_sent, 'new', v_new, 'changed', v_changed);
  insert into old_record_import (old_business_id, business_id, plan_code, counts, requested_by)
  values (v_old, b, v_code, v_counts, v_by) returning id into v_import;
  -- No business_id, as 0230 does: this is BVM's act, not the team's.
  insert into audit_log (action, entity_type, entity_id, detail)
  values ('business.old_records_brought_over', 'business', b,
          jsonb_build_object('import_id', v_import, 'plan_code', v_code, 'requested_by', v_by) || v_counts);
  return v_counts || jsonb_build_object('import_id', v_import, 'business_id', b);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- p: old_business_id, reason, requested_by.
-- ---------------------------------------------------------------------------
create or replace function undo_old_records(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_old uuid := (p->>'old_business_id')::uuid;
  v_by text := nullif(btrim(coalesce(p->>'requested_by', '')), '');
  v_why text := btrim(coalesce(p->>'reason', ''));
  b uuid;
  v_n int;
begin
  if v_by is null then raise exception 'requested_by is required'; end if;
  if length(v_why) < 10 then raise exception 'say why, in at least 10 characters'; end if;
  perform pg_advisory_xact_lock(hashtext('old_platform:' || v_old::text));
  select business_id into b from old_record_import where old_business_id = v_old and status = 'saved' limit 1;
  if not found then raise exception 'history_not_found'; end if;
  perform 1 from old_record where business_id = b for update;
  if exists (select 1 from old_record where business_id = b and answered_at is not null) then
    raise exception 'answered_since_it_was_brought_over';
  end if;
  delete from old_record where business_id = b;
  get diagnostics v_n = row_count;
  update old_record_import set status = 'undone', undone_at = now(), undone_by = v_by, undo_reason = v_why
   where old_business_id = v_old and status = 'saved';
  insert into audit_log (action, entity_type, entity_id, detail)
  values ('business.old_records_taken_out', 'business', b,
          jsonb_build_object('requested_by', v_by, 'reason', v_why, 'records', v_n));
  return jsonb_build_object('business_id', b, 'removed', v_n);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- p: business_id, record_id, actor_membership_id, answer (owed, not_owed,
--    reopen), document_id (with owed: the invoice made here for it).
-- ---------------------------------------------------------------------------
create or replace function answer_old_invoice(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  b uuid := (p->>'business_id')::uuid;
  v_actor uuid := (p->>'actor_membership_id')::uuid;
  v_answer text := p->>'answer';
  v_doc uuid := nullif(p->>'document_id', '')::uuid;
  r old_record%rowtype;
begin
  if not exists (select 1 from business_membership where id = v_actor and business_id = b and status = 'active') then
    raise exception 'not_a_member';
  end if;
  select * into r from old_record where id = (p->>'record_id')::uuid and business_id = b for update;
  if not found then raise exception 'old_record_not_found'; end if;
  if r.kind <> 'invoice' or r.state <> 'pending' or coalesce(r.total, 0) <= 0 then
    raise exception 'nothing_to_answer';
  end if;

  if v_answer = 'reopen' then
    -- An invoice that was sent must be cancelled first. A draft nobody was
    -- sent is cancelled with the answer it was made for.
    if exists (select 1 from document where id = r.document_id and number is not null and status <> 'cancelled') then
      raise exception 'has_an_invoice_here';
    end if;
    update document set status = 'cancelled' where id = r.document_id and business_id = b and number is null and status <> 'cancelled';
    update old_record set answer = null, answered_at = null, answered_by = null, document_id = null where id = r.id;
  elsif v_answer in ('owed', 'not_owed') then
    if r.answer is not null then raise exception 'already_answered'; end if;
    if (v_answer = 'owed') <> (v_doc is not null) then raise exception 'owed_needs_an_invoice'; end if;
    if v_doc is not null and not exists (select 1 from document where id = v_doc and business_id = b and type = 'invoice') then
      raise exception 'invoice_not_found';
    end if;
    update old_record set answer = v_answer, answered_at = now(), answered_by = v_actor, document_id = v_doc where id = r.id;
  else
    raise exception 'answer_unknown';
  end if;
  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (b, v_actor, 'documents.old_invoice.' || v_answer, 'old_record', r.id,
          jsonb_build_object('number', r.number, 'total', r.total, 'document_id', v_doc));
  return jsonb_build_object('record_id', r.id, 'answer', nullif(v_answer, 'reopen'));
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 5. The person behind a record: removed at their request, or two customers
--    who are one. Both as they were, with this table added.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_data_deletion(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_req data_deletion_request%rowtype;
  v_admin uuid := nullif(p->>'admin_person_id', '')::uuid;
  v_customers int; v_sessions int; v_messages int; v_orders int; v_bookings int; v_reports int; v_old_records int; v_old_photos jsonb;
begin
  if v_admin is null or not exists (select 1 from platform_admin where person_id = v_admin and role = 'admin' and revoked_at is null) then
    raise exception 'admin_only: only a BVM platform admin can complete a deletion';
  end if;
  select * into v_req from data_deletion_request where id = (p->>'request_id')::uuid;
  if not found then raise exception 'request_not_found'; end if;
  if v_req.status <> 'received' then
    return jsonb_build_object('request_id', v_req.id, 'already', v_req.status);
  end if;

  -- Orders and bookings stay with the business (its books); counted for BVM.
  select count(*) into v_orders from shop_order o join customer c on c.id = o.customer_id where c.phone_e164 = v_req.phone;
  select count(*) into v_bookings from service_booking b join customer c on c.id = b.customer_id where c.phone_e164 = v_req.phone;

  -- Records from the older Ascend (0233) keep the amounts and lose the person.
  -- Before the customer is cleared, because some are found only through them.
  select coalesce(jsonb_agg(r.photo) filter (where r.photo is not null), '[]'::jsonb), count(*)
    into v_old_photos, v_old_records
    from old_record r
   where r.party_phone = v_req.phone
      or r.customer_id in (select c.id from customer c where c.phone_e164 = v_req.phone);
  update old_record r
     set party_name = 'Removed at their request', party_phone = null, party_email = null, photo = null,
         details = r.details - 'address' - 'note' - 'reference', erased_at = now()
   where r.party_phone = v_req.phone
      or r.customer_id in (select c.id from customer c where c.phone_e164 = v_req.phone);

  update customer
     set phone_e164 = null, email = null, notes = null,
         marketing_consent = false, marketing_opt_out_at = coalesce(marketing_opt_out_at, now()), updated_at = now()
   where phone_e164 = v_req.phone;
  get diagnostics v_customers = row_count;
  delete from whatsapp_session where customer_phone = v_req.phone;
  get diagnostics v_sessions = row_count;
  update message set recipient = 'removed at their request' where recipient = v_req.phone;
  get diagnostics v_messages = row_count;
  -- A report they made about a business keeps its words, not their number (0114).
  update customer_report set reporter_phone_e164 = null where reporter_phone_e164 = v_req.phone;
  get diagnostics v_reports = row_count;

  update data_deletion_request
     set status = 'completed', completed_at = now(), completed_by = v_admin,
         outcome = jsonb_build_object(
           'customer_records_cleared', v_customers, 'whatsapp_windows_removed', v_sessions,
           'message_records_cleared', v_messages, 'customer_reports_cleared', v_reports,
           'old_records_cleared', v_old_records, 'old_photos_to_delete', v_old_photos,
           'kept_in_business_records', jsonb_build_object('shop_orders', v_orders, 'bookings', v_bookings),
           'note', nullif(btrim(coalesce(p->>'note', '')), ''))
   where id = v_req.id;
  insert into audit_log (action, entity_type, entity_id, detail)
  values ('data_deletion.completed', 'data_deletion_request', v_req.id,
          jsonb_build_object('completed_by', v_admin, 'customer_records_cleared', v_customers));
  return (select outcome || jsonb_build_object('request_id', id, 'status', status) from data_deletion_request where id = v_req.id);
end
$function$;

CREATE OR REPLACE FUNCTION public.merge_customers(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_keep uuid := (p->>'keep_id')::uuid;
  v_drop uuid := (p->>'drop_id')::uuid;
  v_keep_row customer%rowtype;
  v_drop_row customer%rowtype;
  v_consent boolean;
  v_opt_out timestamptz;
begin
  if v_keep = v_drop then
    raise exception 'cannot_merge_a_record_into_itself';
  end if;

  select * into v_keep_row from customer where id = v_keep;
  if not found then raise exception 'keep_customer_not_found'; end if;
  select * into v_drop_row from customer where id = v_drop;
  if not found then raise exception 'drop_customer_not_found'; end if;

  -- Merging across businesses would move one business's customer history
  -- into another's books.
  if v_keep_row.business_id <> v_drop_row.business_id then
    raise exception 'customers_belong_to_different_businesses';
  end if;

  update sale             set customer_id = v_keep where customer_id = v_drop;
  update shop_order       set customer_id = v_keep where customer_id = v_drop;
  update service_booking  set customer_id = v_keep where customer_id = v_drop;
  update document         set customer_id = v_keep where customer_id = v_drop;
  update payment          set customer_id = v_keep where customer_id = v_drop;
  update payment_intent   set customer_id = v_keep where customer_id = v_drop;
  update receivable       set customer_id = v_keep where customer_id = v_drop;
  update project          set customer_id = v_keep where customer_id = v_drop;
  update message          set customer_id = v_keep where customer_id = v_drop;
  update consent_record   set customer_id = v_keep where customer_id = v_drop;
  update old_record       set customer_id = v_keep where customer_id = v_drop;

  -- Withdrawal wins. Either side having opted out is enough to treat the
  -- person as opted out; the earlier date is the one that stands.
  v_opt_out := case
                 when v_keep_row.marketing_opt_out_at is null then v_drop_row.marketing_opt_out_at
                 when v_drop_row.marketing_opt_out_at is null then v_keep_row.marketing_opt_out_at
                 else least(v_keep_row.marketing_opt_out_at, v_drop_row.marketing_opt_out_at)
               end;

  v_consent := (v_keep_row.marketing_consent or v_drop_row.marketing_consent)
               and v_opt_out is null;

  -- Keep whatever the surviving record was missing. A duplicate usually
  -- exists because one channel knew something the other did not.
  update customer
     set email = coalesce(email, v_drop_row.email),
         organisation_name = coalesce(organisation_name, v_drop_row.organisation_name),
         phone_e164 = coalesce(phone_e164, v_drop_row.phone_e164),
         person_id = coalesce(person_id, v_drop_row.person_id),
         notes = case
                   when notes is null then v_drop_row.notes
                   when v_drop_row.notes is null then notes
                   else notes || E'\n' || v_drop_row.notes
                 end,
         marketing_consent = v_consent,
         marketing_opt_out_at = v_opt_out,
         updated_at = now()
   where id = v_keep;

  -- A standing grant must not outlive a withdrawal. Closed, not deleted.
  if not v_consent then
    update consent_record
       set withdrawn_at = now()
     where customer_id = v_keep
       and purpose = 'marketing'
       and withdrawn_at is null;
  end if;

  delete from customer where id = v_drop;

  return jsonb_build_object('kept', v_keep, 'merged', v_drop);
end;
$function$;

revoke all on function import_old_records(jsonb) from public, anon, authenticated;
revoke all on function undo_old_records(jsonb) from public, anon, authenticated;
revoke all on function answer_old_invoice(jsonb) from public, anon, authenticated;
revoke all on function complete_data_deletion(jsonb) from public, anon, authenticated;
revoke all on function merge_customers(jsonb) from public, anon, authenticated;
grant execute on function import_old_records(jsonb) to service_role;
grant execute on function undo_old_records(jsonb) to service_role;
grant execute on function answer_old_invoice(jsonb) to service_role;
grant execute on function complete_data_deletion(jsonb) to service_role;
grant execute on function merge_customers(jsonb) to service_role;
