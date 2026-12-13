-- ---------------------------------------------------------------------------
-- 0210  Customers: purchases that are purchases, notes, and follow-ups
--       (Customers, CRM & Customer Lifecycle Experience Specification v1.0,
--        E1 to E3)
--
-- 1. customer_relationships(business): one row per customer with the
--    figures the spec defines (section 6), read the same way everywhere.
--      purchases      distinct qualifying completed commercial transactions
--                     from the commerce core: earned (0087: a till sale
--                     completed, a Shop order fulfilled, a booking completed,
--                     an invoice issued), not cancelled, reversed or
--                     refunded, and not given back in full by credits,
--                     returns or refunds. One transaction is one purchase
--                     however many payments, receipts or invoices it has,
--                     because an invoice raised from an order joins the
--                     order's transaction (0083).
--      spent, owed    from commerce_customer_money() (0087), unchanged.
--      last activity  the latest of a sale, an order, a booking, an issued
--                     document or a confirmed payment, with its kind.
--                     Messages are not activity: a send says nothing about
--                     the customer, and a failed one even less.
--      marketing      opted_in only where a standing consent record says
--                     how they agreed; needs_checking where it says nothing
--                     about how (old button, or carried over from the flag).
--    The old business_customers() is left exactly as it was: Documents and
--    Services still read it.
--
-- 2. customer_directory(business, query, filter, limit, offset): the list,
--    searched, filtered and paged in the database (CU04, CU05). A phone
--    search matches 024..., 24... and +23324... alike.
--    customer_directory_summary(business): the four figures above it.
--
-- 3. customer_note: notes about a customer, kept with who wrote them and
--    when; editing keeps the earlier words in the event, removing hides the
--    note rather than deleting it. Never shown to customers.
--    save_customer_note(p).
--
-- 4. Follow-ups are ordinary tasks (Work Core, no second task ledger),
--    pointing at the customer: source_entity_type = 'customer'. Office's
--    board shows the same task. Two columns on task keep how a follow-up
--    ended: outcome and outcome_note.
--    create_followup(p), complete_followup(p).
--
-- Tables and columns read or written, checked against the live schema on
-- 13 Dec 2026: customer (id, business_id, display_name, phone_e164, email,
-- created_via, created_at, marketing_consent, marketing_opt_out_at),
-- consent_record (customer_id, purpose, withdrawn_at, granted_at, source,
-- evidence), commercial_transaction (id, business_id, customer_id, total,
-- status, earned_at), commerce_adjustment (transaction_id, kind, amount),
-- sale (customer_id, occurred_at, status), shop_order (customer_id,
-- placed_at), service_booking (customer_id, created_at), document
-- (customer_id, number, issued_at), payment (customer_id, status,
-- occurred_at), task (all columns), business_membership (id, business_id,
-- status), event_outbox.
--
-- Safe to run twice. Nothing existing is redefined.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 1. One row per customer
-- ---------------------------------------------------------------------------
create or replace function customer_relationships(p_business uuid)
returns table (
  id uuid,
  display_name text,
  phone_e164 text,
  email text,
  created_via text,
  created_at timestamptz,
  purchases int,
  first_purchase_at timestamptz,
  last_purchase_at timestamptz,
  spent numeric,
  owed numeric,
  last_activity_at timestamptz,
  last_activity_kind text,
  marketing text,
  open_followups int,
  overdue_followups int,
  next_followup_at timestamptz,
  next_followup_title text
)
language sql stable security definer
set search_path = public, pg_temp
as $fn$
  with bought as (
    select t.customer_id,
           count(*)::int as n,
           min(t.earned_at) as first_at,
           max(t.earned_at) as last_at
      from commercial_transaction t
     where t.business_id = p_business
       and t.customer_id is not null
       and t.earned_at is not null
       and t.status not in ('draft', 'cancelled', 'reversed', 'refunded')
       and t.total > coalesce((select sum(j.amount) from commerce_adjustment j
                                where j.transaction_id = t.id
                                  and j.kind in ('credit', 'return', 'refund', 'reversal')), 0)
     group by t.customer_id
  ),
  consent as (
    select distinct on (r.customer_id) r.customer_id, r.withdrawn_at, r.source, r.evidence
      from consent_record r
     where r.business_id = p_business and r.purpose = 'marketing' and r.customer_id is not null
     order by r.customer_id, (r.withdrawn_at is null) desc, r.granted_at desc
  ),
  work as (
    select k.source_entity_id as customer_id,
           count(*)::int as n,
           count(*) filter (where k.due_at < now())::int as overdue,
           min(k.due_at) as next_at,
           (array_agg(k.title order by k.due_at nulls last, k.created_at))[1] as next_title
      from task k
     where k.business_id = p_business
       and k.source_entity_type = 'customer'
       and k.status in ('open', 'in_progress', 'blocked')
     group by k.source_entity_id
  )
  select c.id, c.display_name, c.phone_e164, c.email, c.created_via, c.created_at,
         coalesce(b.n, 0), b.first_at, b.last_at,
         coalesce(m.spent, 0), coalesce(m.owed, 0),
         la.at, la.kind,
         case
           when c.marketing_opt_out_at is not null then 'opted_out'
           when cr.customer_id is null then case when c.marketing_consent then 'needs_checking' else 'not_opted_in' end
           when cr.withdrawn_at is not null then 'opted_out'
           when cr.source = 'shop_checkout' or coalesce(cr.evidence, '{}'::jsonb) ? 'method' then 'opted_in'
           else 'needs_checking'
         end,
         coalesce(w.n, 0), coalesce(w.overdue, 0), w.next_at, w.next_title
    from customer c
    left join bought b on b.customer_id = c.id
    left join commerce_customer_money(p_business) m on m.customer_id = c.id
    left join consent cr on cr.customer_id = c.id
    left join work w on w.customer_id = c.id
    left join lateral (
      select x.kind, x.at from (
        select 'sale'::text as kind, max(s.occurred_at) as at from sale s where s.customer_id = c.id and s.status <> 'held'
        union all
        select 'order', max(o.placed_at) from shop_order o where o.customer_id = c.id
        union all
        select 'booking', max(sb.created_at) from service_booking sb where sb.customer_id = c.id
        union all
        select 'document', max(d.issued_at) from document d where d.customer_id = c.id and d.number is not null
        union all
        select 'payment', max(p.occurred_at) from payment p where p.customer_id = c.id and p.status = 'confirmed'
      ) x
      where x.at is not null
      order by x.at desc
      limit 1
    ) la on true
   where c.business_id = p_business
$fn$;

revoke all on function customer_relationships(uuid) from public, anon, authenticated;
grant execute on function customer_relationships(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 2. The list, searched, filtered and paged
-- ---------------------------------------------------------------------------
create or replace function customer_directory(
  p_business uuid,
  p_query text default null,
  p_filter text default 'everyone',
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  id uuid,
  display_name text,
  phone_e164 text,
  email text,
  created_via text,
  created_at timestamptz,
  purchases int,
  last_purchase_at timestamptz,
  spent numeric,
  owed numeric,
  last_activity_at timestamptz,
  last_activity_kind text,
  marketing text,
  open_followups int,
  overdue_followups int,
  next_followup_at timestamptz,
  next_followup_title text,
  total_count bigint
)
language sql stable security definer
set search_path = public, pg_temp
as $fn$
  with q as (
    select nullif(btrim(coalesce(p_query, '')), '') as text,
           -- 024 555 0101, 24 555 0101 and +233 24 555 0101 are one number.
           nullif(regexp_replace(regexp_replace(coalesce(p_query, ''), '\D', '', 'g'), '^0', ''), '') as digits
  ),
  r as (
    select x.* from customer_relationships(p_business) x, q
     where (q.text is null
            or x.display_name ilike '%' || q.text || '%'
            or x.email ilike '%' || q.text || '%'
            or (length(q.digits) >= 3 and regexp_replace(coalesce(x.phone_e164, ''), '\D', '', 'g') like '%' || q.digits || '%'))
       and case coalesce(p_filter, 'everyone')
             when 'returning' then x.purchases >= 2
             when 'outstanding' then x.owed > 0.005
             when 'followups' then x.open_followups > 0
             when 'prospects' then x.purchases = 0
             when 'offers' then x.marketing = 'opted_in'
             else true
           end
  )
  select r.id, r.display_name, r.phone_e164, r.email, r.created_via, r.created_at,
         r.purchases, r.last_purchase_at, r.spent, r.owed,
         r.last_activity_at, r.last_activity_kind, r.marketing,
         r.open_followups, r.overdue_followups, r.next_followup_at, r.next_followup_title,
         count(*) over ()
    from r
   order by coalesce(r.last_activity_at, r.created_at) desc, r.display_name, r.id
   limit greatest(1, least(coalesce(p_limit, 50), 200))
  offset greatest(0, coalesce(p_offset, 0))
$fn$;

revoke all on function customer_directory(uuid, text, text, int, int) from public, anon, authenticated;
grant execute on function customer_directory(uuid, text, text, int, int) to service_role;

create or replace function customer_directory_summary(p_business uuid)
returns table (
  customers int,
  buyers int,
  returning_buyers int,
  owed numeric,
  owing_customers int,
  opted_in int,
  needs_checking int,
  open_followups int,
  overdue_followups int
)
language sql stable security definer
set search_path = public, pg_temp
as $fn$
  select count(*)::int,
         count(*) filter (where purchases >= 1)::int,
         count(*) filter (where purchases >= 2)::int,
         round(coalesce(sum(owed) filter (where owed > 0.005), 0), 2),
         count(*) filter (where owed > 0.005)::int,
         count(*) filter (where marketing = 'opted_in')::int,
         count(*) filter (where marketing = 'needs_checking')::int,
         coalesce(sum(open_followups), 0)::int,
         coalesce(sum(overdue_followups), 0)::int
    from customer_relationships(p_business)
$fn$;

revoke all on function customer_directory_summary(uuid) from public, anon, authenticated;
grant execute on function customer_directory_summary(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Notes
-- ---------------------------------------------------------------------------
create table if not exists customer_note (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  customer_id uuid not null references customer(id),
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_by uuid references business_membership(id),
  created_at timestamptz not null default now(),
  updated_by uuid references business_membership(id),
  updated_at timestamptz not null default now(),
  removed_by uuid references business_membership(id),
  removed_at timestamptz
);
create index if not exists customer_note_customer on customer_note (business_id, customer_id, created_at desc);
alter table customer_note enable row level security;

-- p: business_id, customer_id, actor_membership_id, body, and for an edit
--    or removal note_id and expected_updated_at; remove: true to remove.
-- Anyone on the team adds a note. Only its writer, an owner or a manager
-- changes or removes one.
create or replace function save_customer_note(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_body text := btrim(coalesce(p->>'body', ''));
  v_note customer_note%rowtype;
  v_customer uuid;
begin
  if not exists (select 1 from business_membership
                  where id = v_actor and business_id = v_business and status = 'active') then
    raise exception 'not_allowed';
  end if;

  if nullif(p->>'note_id', '') is null then
    select id into v_customer from customer
     where id = nullif(p->>'customer_id', '')::uuid and business_id = v_business;
    if v_customer is null then raise exception 'customer_not_found'; end if;
    if v_body = '' then raise exception 'note_empty'; end if;
    if length(v_body) > 2000 then raise exception 'note_too_long'; end if;
    insert into customer_note (business_id, customer_id, body, created_by, updated_by)
    values (v_business, v_customer, v_body, v_actor, v_actor)
    returning * into v_note;
    insert into event_outbox (event_type, business_id, actor_membership_id, channel, product_set,
                              entity_type, entity_id, payload, business_date)
    values ('customer.note.added', v_business, v_actor, 'business_web', 'customers',
            'customer_note', v_note.id, jsonb_build_object('customer_id', v_customer), current_date);
    return jsonb_build_object('note_id', v_note.id, 'updated_at', v_note.updated_at);
  end if;

  select * into v_note from customer_note
   where id = (p->>'note_id')::uuid and business_id = v_business
   for update;
  if not found or v_note.removed_at is not null then raise exception 'note_not_found'; end if;
  if v_note.created_by is distinct from v_actor and not office_runs_the_place(v_actor, v_business) then
    raise exception 'not_allowed';
  end if;
  if nullif(p->>'expected_updated_at', '') is not null
     and v_note.updated_at is distinct from (p->>'expected_updated_at')::timestamptz then
    raise exception 'note_changed';
  end if;

  if coalesce((p->>'remove')::boolean, false) then
    update customer_note set removed_at = now(), removed_by = v_actor where id = v_note.id;
    insert into event_outbox (event_type, business_id, actor_membership_id, channel, product_set,
                              entity_type, entity_id, payload, business_date)
    values ('customer.note.removed', v_business, v_actor, 'business_web', 'customers',
            'customer_note', v_note.id, jsonb_build_object('customer_id', v_note.customer_id), current_date);
    return jsonb_build_object('note_id', v_note.id, 'removed', true);
  end if;

  if v_body = '' then raise exception 'note_empty'; end if;
  if length(v_body) > 2000 then raise exception 'note_too_long'; end if;
  if v_body = v_note.body then
    return jsonb_build_object('note_id', v_note.id, 'unchanged', true, 'updated_at', v_note.updated_at);
  end if;
  -- The earlier words stay in the event, so an edit never loses what the
  -- note said before.
  insert into event_outbox (event_type, business_id, actor_membership_id, channel, product_set,
                            entity_type, entity_id, payload, business_date)
  values ('customer.note.edited', v_business, v_actor, 'business_web', 'customers',
          'customer_note', v_note.id,
          jsonb_build_object('customer_id', v_note.customer_id, 'before', v_note.body), current_date);
  update customer_note set body = v_body, updated_by = v_actor, updated_at = now()
   where id = v_note.id returning * into v_note;
  return jsonb_build_object('note_id', v_note.id, 'updated_at', v_note.updated_at);
end
$fn$;

revoke all on function save_customer_note(jsonb) from public, anon, authenticated;
grant execute on function save_customer_note(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Follow-ups: tasks that point at a customer
-- ---------------------------------------------------------------------------
alter table task add column if not exists outcome text;
alter table task add column if not exists outcome_note text;
do $$ begin
  alter table task add constraint task_outcome_known
    check (outcome is null or outcome in ('reached', 'no_response', 'next_step_agreed', 'resolved', 'not_needed'));
exception when duplicate_object then null; end $$;
create index if not exists task_customer_followups
  on task (business_id, source_entity_id, status) where source_entity_type = 'customer';

-- p: business_id, actor_membership_id, customer_id, title, detail, due_at,
--    assigned_membership_id ('' for nobody; default the actor).
-- Anyone on the team writes a follow-up for themselves or for anyone; only
-- an owner or a manager gives one to a named colleague (Office spec, 10).
-- The same follow-up sent twice (same customer, words and due time, still
-- open) is the one already there.
create or replace function create_followup(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_customer uuid;
  v_title text := btrim(coalesce(p->>'title', ''));
  v_due timestamptz := nullif(p->>'due_at', '')::timestamptz;
  v_assignee uuid;
  v_task uuid;
begin
  if not exists (select 1 from business_membership
                  where id = v_actor and business_id = v_business and status = 'active') then
    raise exception 'not_allowed';
  end if;
  select id into v_customer from customer
   where id = nullif(p->>'customer_id', '')::uuid and business_id = v_business;
  if v_customer is null then raise exception 'customer_not_found'; end if;
  if length(v_title) < 2 then raise exception 'followup_needs_a_reason'; end if;
  if length(v_title) > 200 then v_title := left(v_title, 200); end if;

  if p ? 'assigned_membership_id' then
    v_assignee := nullif(p->>'assigned_membership_id', '')::uuid;
  else
    v_assignee := v_actor;
  end if;
  if v_assignee is not null then
    if not exists (select 1 from business_membership
                    where id = v_assignee and business_id = v_business and status = 'active') then
      raise exception 'not_on_this_team';
    end if;
    if v_assignee <> v_actor and not office_runs_the_place(v_actor, v_business) then
      raise exception 'only_managers_assign';
    end if;
  end if;

  select id into v_task from task
   where business_id = v_business and source_entity_type = 'customer' and source_entity_id = v_customer
     and title = v_title and due_at is not distinct from v_due
     and status in ('open', 'in_progress', 'blocked');
  if v_task is not null then
    return jsonb_build_object('task_id', v_task, 'duplicate', true);
  end if;

  insert into task (business_id, title, detail, status, assigned_membership_id, due_at,
                    source_entity_type, source_entity_id, created_by)
  values (v_business, v_title, nullif(btrim(coalesce(p->>'detail', '')), ''), 'open', v_assignee, v_due,
          'customer', v_customer, v_actor)
  returning id into v_task;

  insert into event_outbox (event_type, business_id, actor_membership_id, channel, product_set,
                            entity_type, entity_id, payload, business_date)
  values ('customer.followup.created', v_business, v_actor, 'business_web', 'customers',
          'task', v_task, jsonb_build_object('customer_id', v_customer, 'due_at', v_due, 'assignee', v_assignee),
          current_date);

  return jsonb_build_object('task_id', v_task, 'duplicate', false);
end
$fn$;

revoke all on function create_followup(jsonb) from public, anon, authenticated;
grant execute on function create_followup(jsonb) to service_role;

-- p: business_id, actor_membership_id, task_id, outcome, outcome_note,
--    and optionally next_title, next_due_at for the next follow-up.
-- Completing a follow-up changes the task and nothing else: no invoice is
-- marked paid, no order accepted, no message sent (8.2, CU30).
create or replace function complete_followup(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_task task%rowtype;
  v_outcome text := nullif(p->>'outcome', '');
  v_next jsonb;
begin
  select * into v_task from task
   where id = nullif(p->>'task_id', '')::uuid and business_id = v_business
   for update;
  if not found or v_task.source_entity_type is distinct from 'customer' then
    raise exception 'task_not_found';
  end if;
  if not exists (select 1 from business_membership
                  where id = v_actor and business_id = v_business and status = 'active') then
    raise exception 'not_allowed';
  end if;
  if v_task.assigned_membership_id is not null and v_task.assigned_membership_id <> v_actor
     and not office_runs_the_place(v_actor, v_business) then
    raise exception 'someone_elses';
  end if;
  if v_outcome is null or v_outcome not in ('reached', 'no_response', 'next_step_agreed', 'resolved', 'not_needed') then
    raise exception 'outcome_needed';
  end if;
  if v_task.status = 'cancelled' then raise exception 'task_cancelled'; end if;
  if v_task.status = 'done' then
    return jsonb_build_object('task_id', v_task.id, 'unchanged', true);
  end if;

  update task
     set status = 'done', outcome = v_outcome,
         outcome_note = nullif(btrim(coalesce(p->>'outcome_note', '')), ''),
         updated_at = now()
   where id = v_task.id;

  -- The same event Office writes for a finished task, so the evidence
  -- ladder counts it once whichever screen finished it.
  insert into event_outbox (event_type, business_id, actor_membership_id, channel, product_set,
                            entity_type, entity_id, payload, business_date)
  values ('office.task.completed', v_business, v_actor, 'business_web', 'office',
          'task', v_task.id, jsonb_build_object('outcome', v_outcome, 'customer_id', v_task.source_entity_id),
          current_date);

  if length(btrim(coalesce(p->>'next_title', ''))) >= 2 then
    v_next := create_followup(jsonb_build_object(
      'business_id', v_business, 'actor_membership_id', v_actor,
      'customer_id', v_task.source_entity_id, 'title', p->>'next_title',
      'due_at', coalesce(p->>'next_due_at', ''),
      'assigned_membership_id', coalesce(v_task.assigned_membership_id::text, '')));
  end if;

  return jsonb_build_object('task_id', v_task.id, 'unchanged', false, 'next', v_next);
end
$fn$;

revoke all on function complete_followup(jsonb) from public, anon, authenticated;
grant execute on function complete_followup(jsonb) to service_role;
