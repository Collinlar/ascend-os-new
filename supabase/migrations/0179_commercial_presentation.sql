-- ---------------------------------------------------------------------------
-- 0179 Commercial presentation and capability coverage (Commercial
-- Simplification PRD v1.0, epic E1).
--
-- Commercial depth internally, commercial simplicity externally. Nothing
-- here changes a price, a grant or what anyone has bought. It adds:
--
-- 1. Presentation metadata on the price book and the offer rules: which
--    merchant-facing family an offer belongs to (growth, intelligence,
--    automation, contextual, managed), where it may be discovered, and the
--    merchant job it serves, so two offers for the same job never compete.
-- 2. capability_source(): the one rule for "is this covered". A business
--    holds a capability when any live product set it has includes it.
-- 3. A Decision Review capability. Complete Business Intelligence keeps
--    covering the review, as it always has.
-- 4. The Ascend Intelligence product set and its 30-day entry, seeded as
--    'coming' at the proposed GHS 60. It is NOT sold until the price and
--    scope are approved (decision D1); the scope is the rows in
--    product_set_capability, so it can change without a new migration.
-- 5. make_report_run (0171) checks capabilities instead of a fixed list of
--    passes, so a legacy Sales & Stock or Complete pass covers exactly what
--    it did, and Ascend Intelligence covers every released report.
--
-- Safe to run before or after the app deploy: the new columns are nullable
-- or defaulted, and the app reads them only when they are there. Safe to
-- run twice: reruns keep any presentation value or price set by hand.
--
-- Reads: price_book_entry (0005, 0149, 0154), offer_rule (0155),
-- product_set, capability, product_set_capability, entitlement (0005),
-- make_report_run (0171), report_run (0170), use_pack_unit (0156).
-- ---------------------------------------------------------------------------

-- 0. Pre-flight: make_report_run must still be the 0171 definition (or this
--    migration's own, on a rerun). If someone changed it by hand, stop
--    before anything is touched.
do $pre$
declare
  v_def text := pg_get_functiondef('make_report_run(jsonb)'::regprocedure);
begin
  if position('e.product_set_key = any(v_passes)' in v_def) = 0
     and position('psc.capability_key = any(v_passes)' in v_def) = 0 then
    raise exception 'make_report_run is not the 0171 definition; stop and compare before running 0179';
  end if;
end;
$pre$;

-- 1. Presentation metadata ----------------------------------------------------

alter table price_book_entry
  add column if not exists presentation_family text,
  add column if not exists visibility_mode text,
  add column if not exists merchant_job_key text;

alter table price_book_entry drop constraint if exists price_book_entry_presentation_family_check;
alter table price_book_entry add constraint price_book_entry_presentation_family_check
  check (presentation_family is null or presentation_family in ('growth', 'intelligence', 'automation', 'contextual', 'managed'));
alter table price_book_entry drop constraint if exists price_book_entry_visibility_mode_check;
alter table price_book_entry add constraint price_book_entry_visibility_mode_check
  check (visibility_mode is null or visibility_mode in ('contextual', 'intentional_browse', 'managed_only', 'legacy_owned_only', 'disabled'));
alter table price_book_entry drop constraint if exists price_book_entry_merchant_job_key_check;
alter table price_book_entry add constraint price_book_entry_merchant_job_key_check
  check (merchant_job_key is null or merchant_job_key ~ '^[a-z_]{2,40}$');

alter table offer_rule
  add column if not exists presentation_family text,
  add column if not exists merchant_job_key text;

alter table offer_rule drop constraint if exists offer_rule_presentation_family_check;
alter table offer_rule add constraint offer_rule_presentation_family_check
  check (presentation_family is null or presentation_family in ('growth', 'intelligence', 'automation', 'contextual', 'managed'));
alter table offer_rule drop constraint if exists offer_rule_merchant_job_key_check;
alter table offer_rule add constraint offer_rule_merchant_job_key_check
  check (merchant_job_key is null or merchant_job_key ~ '^[a-z_]{2,40}$');

-- The price book, by SKU. A row already given a family (by hand, or by an
-- earlier run) is left alone.
update price_book_entry p
   set presentation_family = m.family, visibility_mode = m.visibility, merchant_job_key = m.job
  from (values
    -- Intelligence: one report or review, bought from inside the report.
    ('report_single',           'intelligence', 'contextual',   'understand_report'),
    ('review_single',           'intelligence', 'contextual',   'understand_report'),
    -- Intelligence passes. They keep selling until decision D2.
    ('reports_sales_stock_30d', 'intelligence', 'contextual',   'understand_business'),
    ('reports_all_30d',         'intelligence', 'contextual',   'understand_business'),
    ('stock_watch_30d',         'intelligence', 'contextual',   'watch_stock'),
    ('business_pulse_30d',      'intelligence', 'contextual',   'business_summary'),
    ('protect_30d',             'intelligence', 'contextual',   'watch_exceptions'),
    ('verified_reports_30d',    'contextual',   'contextual',   'get_ready'),
    ('enhanced_verification',   'contextual',   'contextual',   'get_ready'),
    -- Growth: campaigns and bringing customers back.
    ('customer_return_90d',     'growth',       'contextual',   'bring_back'),
    ('boost_product_7d',        'growth',       'contextual',   'reach_new'),
    ('boost_shop_30d',          'growth',       'contextual',   'reach_new'),
    -- Automation.
    ('crm_automation_6m',       'automation',   'contextual',   'follow_up_customers'),
    ('crm_automation_12m',      'automation',   'contextual',   'follow_up_customers'),
    -- Messaging capacity.
    ('sms_1000',                'contextual',   'contextual',   'send_messages'),
    ('whatsapp_500',            'contextual',   'contextual',   'send_messages'),
    -- Setup, at the point of need.
    ('smart_setup_10',          'contextual',   'contextual',   'add_products'),
    ('smart_setup_100',         'contextual',   'contextual',   'add_products'),
    ('catalogue_50',            'contextual',   'contextual',   'add_products'),
    ('catalogue_250',           'contextual',   'contextual',   'add_products'),
    ('setup_starter',           'contextual',   'contextual',   'get_started'),
    ('setup_multi',             'contextual',   'contextual',   'get_started'),
    ('setup_location',          'contextual',   'contextual',   'get_started'),
    ('setup_migration',         'contextual',   'contextual',   'move_records'),
    -- Documents, stock across places, the team.
    ('documents_plus_12m',      'contextual',   'contextual',   'branded_documents'),
    ('advanced_inventory_12m',  'contextual',   'contextual',   'multi_location_stock'),
    ('advanced_inventory_30d',  'contextual',   'contextual',   'multi_location_stock'),
    ('team_ops_5',              'contextual',   'contextual',   'run_team'),
    ('team_ops_15',             'contextual',   'contextual',   'run_team'),
    ('team_ops_30',             'contextual',   'contextual',   'run_team'),
    -- Devices.
    ('smart_pos',               'contextual',   'contextual',   'checkout_setup'),
    ('counter_register',        'contextual',   'contextual',   'checkout_setup'),
    ('printer_58mm',            'contextual',   'contextual',   'checkout_setup'),
    ('assurance_annual',        'contextual',   'contextual',   'checkout_setup'),
    -- Managed Business Solutions: sold by the commercial team only.
    ('bundle_grow_12m',         'managed',      'managed_only', null),
    ('bundle_run_12m',          'managed',      'managed_only', null)
  ) as m(sku, family, visibility, job)
 where p.sku = m.sku and p.presentation_family is null;

-- Bulk Setup packs (0172) and anything not named above: contextual, so it
-- is still found where it is needed. A SKU named later gets its own row.
update price_book_entry
   set merchant_job_key = 'add_products'
 where sku like 'bulk_setup%' and presentation_family is null;
update price_book_entry
   set presentation_family = 'contextual'
 where presentation_family is null;
update price_book_entry
   set visibility_mode = 'contextual'
 where visibility_mode is null;

alter table price_book_entry alter column visibility_mode set default 'contextual';
alter table price_book_entry alter column visibility_mode set not null;
alter table price_book_entry alter column presentation_family set default 'contextual';
alter table price_book_entry alter column presentation_family set not null;

-- The offer rules, by trigger. Kept when already set.
update offer_rule r
   set presentation_family = m.family, merchant_job_key = m.job, updated_at = now()
  from (values
    ('T01', 'contextual',   'add_products'),
    ('T02', 'contextual',   'move_records'),
    ('T03', 'contextual',   'get_started'),
    ('T04', 'growth',       'reach_new'),
    ('T05', 'contextual',   'accept_payments'),
    ('T06', 'contextual',   'checkout_setup'),
    ('T07', 'contextual',   'checkout_setup'),
    ('T08', 'contextual',   'get_started'),
    ('T09', 'growth',       'reach_new'),
    ('T10', 'growth',       'reach_new'),
    ('T11', 'intelligence', 'watch_stock'),
    ('T12', 'intelligence', 'watch_stock'),
    ('T13', 'automation',   'chase_invoices'),
    ('T14', 'automation',   'remind_bookings'),
    ('T15', 'growth',       'bring_back'),
    ('T16', 'intelligence', 'business_summary'),
    ('T17', 'contextual',   'repeat_assistant_task'),
    ('T18', 'automation',   'repeat_team_work'),
    ('T19', 'intelligence', 'watch_exceptions'),
    ('T20', 'contextual',   'checkout_setup'),
    ('T21', 'contextual',   'professional_help'),
    ('T22', 'contextual',   'get_ready'),
    ('T23', 'growth',       'plan_growth'),
    ('T24', 'contextual',   'add_products'),
    ('A01', 'contextual',   'branded_documents'),
    ('A02', 'contextual',   'multi_location_stock'),
    ('A03', 'contextual',   'run_team')
  ) as m(id, family, job)
 where r.id = m.id and r.presentation_family is null;

-- 2. The one coverage rule -----------------------------------------------------
-- The product set that covers a capability for a business right now, the
-- longest-running first; null when nothing does. "In force" is decided the
-- way business_entitlements (0069) decides it.

create or replace function capability_source(p_business uuid, p_capability text)
returns text
language sql stable security definer
set search_path = public, pg_temp
as $fn$
  select e.product_set_key
    from entitlement e
    join product_set_capability psc
      on psc.product_set_key = e.product_set_key and psc.capability_key = p_capability
   where e.business_id = p_business
     and e.status in ('active', 'grace') and e.starts_at <= now()
     and (e.expires_at is null or e.expires_at > now() or (e.grace_until is not null and e.grace_until > now()))
   order by e.expires_at desc nulls first
   limit 1
$fn$;

revoke all on function capability_source(uuid, text) from public, anon, authenticated;
grant execute on function capability_source(uuid, text) to service_role;

-- 3. The Decision Review is its own capability ----------------------------------

insert into capability (key, name, owning_domain, class, description) values
  ('intelligence.decision_review', 'Business Decision Review', 'intelligence', 'optional', 'Three priorities, each with its evidence and one action'),
  ('intelligence.reports_all', 'Every released advanced report', 'intelligence', 'optional', 'Every released advanced report for the life of the pass')
on conflict (key) do nothing;

-- Complete Business Intelligence has always covered the review.
insert into product_set_capability (product_set_key, capability_key, embedded) values
  ('reports_all', 'intelligence.decision_review', false)
on conflict (product_set_key, capability_key) do nothing;

-- 4. Ascend Intelligence ---------------------------------------------------------

insert into product_set (key, name, description) values
  ('intelligence', 'Ascend Intelligence', 'Advanced reports, stock monitoring and business summaries for 30 days.')
on conflict (key) do update set name = excluded.name, description = excluded.description;

-- The proposed standard scope (PRD 4.2). Protect My Business (human review
-- of exceptions) stays out. Change these rows, not the code, when D1 is
-- decided.
insert into product_set_capability (product_set_key, capability_key, embedded) values
  ('intelligence', 'intelligence.reports_sales_stock', false),
  ('intelligence', 'intelligence.reports_all', false),
  ('intelligence', 'intelligence.decision_review', false),
  ('intelligence', 'intelligence.stock_watch', false),
  ('intelligence', 'intelligence.business_pulse', false)
on conflict (product_set_key, capability_key) do nothing;

-- Seeded once and never overwritten, so a price or mode set by hand
-- survives a rerun. 'coming' means it is shown nowhere and cannot be bought.
insert into price_book_entry (country_code, sku, name, kind, amount, currency_code, duration_days, capacity,
                              section, blurb, offer_mode, product_set_key, sort, active,
                              terms, free_alternative, free_alternative_href, delivery,
                              presentation_family, visibility_mode, merchant_job_key)
values
  ('GH', 'intelligence_30d', 'Ascend Intelligence, 30 days', 'duration_pass', 60, 'GHS', 30, null,
   null, 'Know your business better: advanced reports, stock monitoring and weekly summaries', 'coming', 'intelligence', 70, true,
   array['Does not renew. Ends 30 days after it starts.',
         'Reports you get stay readable after it ends.',
         'Your records, basic reports and exports stay free.',
         'What each report can show depends on what your business has recorded.'],
   'Keep using your reports for free', '/reports', 'switches_on',
   'intelligence', 'intentional_browse', 'understand_business')
on conflict (country_code, sku) do nothing;

-- 5. Reports check capabilities ----------------------------------------------------
-- make_report_run as in 0171, with three counted changes: each report names
-- the capability it needs instead of a list of passes, and the pass lookup
-- accepts any product set that includes that capability. pass_key is still
-- the product set that paid, so earlier runs read as before.

create or replace function make_report_run(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_business uuid := (p->>'business_id')::uuid;
  v_actor uuid := nullif(p->>'actor_membership_id', '')::uuid;
  v_key text := p->>'report_key';
  v_place uuid := nullif(p->>'location_id', '')::uuid;
  v_today date := (now() at time zone 'Africa/Accra')::date;
  v_from date := (now() at time zone 'Africa/Accra')::date - 89;
  v_version int := 1;
  v_passes text[];
  v_unit text := 'report_run';
  v_pass text;
  v_run report_run%rowtype;
  v_id uuid := gen_random_uuid();
  v_used jsonb;
  v_q jsonb;
  v_figures jsonb;
  v_coverage jsonb;
begin
  perform require_permission(v_actor, v_business, array['reports.view']);
  if v_key in ('slow_stock', 'restock', 'tied_up', 'sales', 'products') then
    v_passes := array['intelligence.reports_sales_stock'];
  elsif v_key = 'owed' then
    v_passes := array['intelligence.reports_all'];
  elsif v_key = 'review' then
    v_passes := array['intelligence.decision_review'];
    v_unit := 'review_run';
  else
    raise exception 'report_not_available: %', coalesce(v_key, '');
  end if;
  if v_place is not null and not exists (select 1 from location where id = v_place and business_id = v_business) then
    raise exception 'that place is not part of this business';
  end if;

  perform pg_advisory_xact_lock(hashtext('report_run:' || v_business::text || ':' || v_key));

  select * into v_run from report_run
   where business_id = v_business and report_key = v_key and version = v_version
     and location_id is not distinct from v_place
     and period_start = v_from and period_end = v_today and made_on = v_today;
  if found then
    return jsonb_build_object('id', v_run.id, 'existing', true, 'paid_by', v_run.paid_by);
  end if;

  select e.product_set_key into v_pass
    from entitlement e
   where e.business_id = v_business
     and e.product_set_key in (select psc.product_set_key from product_set_capability psc
                                where psc.capability_key = any(v_passes))
     and e.status in ('active', 'grace') and e.starts_at <= now()
     and (e.expires_at is null or e.expires_at > now() or (e.grace_until is not null and e.grace_until > now()))
   order by e.expires_at desc nulls first
   limit 1;

  if v_pass is null then
    v_used := use_pack_unit(jsonb_build_object('business_id', v_business, 'capability', v_unit,
                                               'entity_type', 'report_run', 'entity_id', v_id));
    if not coalesce((v_used->>'used')::boolean, false) then
      raise exception 'not_covered';
    end if;
  end if;

  -- If working the figures out fails, the whole transaction goes back,
  -- the unit with it.
  v_q := jsonb_build_object('business_id', v_business, 'location_id', v_place, 'as_of', v_today);
  v_figures := case v_key
    when 'slow_stock' then slow_stock_figures(v_q)
    when 'restock' then restock_figures(v_q)
    when 'tied_up' then stock_efficiency_figures(v_q)
    when 'sales' then sales_performance_figures(v_q)
    when 'products' then product_performance_figures(v_q)
    when 'owed' then receivables_figures(v_q)
    when 'review' then decision_review_figures(v_q)
  end;
  v_coverage := report_coverage(v_q);

  insert into report_run (id, business_id, location_id, report_key, version, period_start, period_end, made_on,
                          figures, coverage, paid_by, pass_key, created_by)
  values (v_id, v_business, v_place, v_key, v_version, v_from, v_today, v_today,
          v_figures, v_coverage, case when v_pass is null then 'unit' else 'pass' end, v_pass, v_actor);

  insert into audit_log (business_id, actor_membership_id, action, entity_type, entity_id, detail)
  values (v_business, v_actor, 'report_run.made', 'report_run', v_id,
          jsonb_build_object('report', v_key, 'location_id', v_place, 'from', v_from, 'to', v_today,
                             'paid_by', case when v_pass is null then 'unit' else 'pass' end, 'pass', v_pass));

  return jsonb_build_object('id', v_id, 'existing', false, 'paid_by', case when v_pass is null then 'unit' else 'pass' end);
end;
$fn$;

revoke all on function make_report_run(jsonb) from public, anon, authenticated;
grant execute on function make_report_run(jsonb) to service_role;
