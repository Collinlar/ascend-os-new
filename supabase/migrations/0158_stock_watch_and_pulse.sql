-- ---------------------------------------------------------------------------
-- 0158  Stock Watch and Business Pulse (round 5, K6)
--
-- Business Intelligence v1.0: scheduled summaries a business can buy for
-- 30 days, delivered to an in-app inbox. Each summary carries its period,
-- when it was worked out, and what it could not see; unknown is never
-- shown as zero. Expiry warnings, stock levels, Today on Home and every
-- report stay free.
--
-- 1. Stock Watch (GHS 30, 30 days) and Business Pulse (GHS 45, 30 days):
--    product sets, capabilities and price book entries (approved prices).
--    Nothing renews by itself.
-- 2. report_snapshot: one summary per business, kind and week, with its
--    figures and coverage. Built by the relay from the same readers the
--    pages use (lib/reports/build.ts), never by a second formula.
-- 3. T11 (recorded expiry dates inside the window) and T16 (repeated report
--    visits) go live, unless Ascend paused them.
--
-- Reads: product_set, capability, product_set_capability, price_book_entry
-- (0005, 0149, 0154), offer_rule (0155).
-- ---------------------------------------------------------------------------

insert into product_set (key, name, description) values
  ('stock_watch', 'Stock Watch', 'Scheduled expiry, low-stock and slow-stock summaries.'),
  ('business_pulse', 'Business Pulse', 'Your owner summary each week, without opening each report.')
on conflict (key) do update set name = excluded.name, description = excluded.description;

insert into capability (key, name, owning_domain, class, description) values
  ('intelligence.stock_watch', 'Stock Watch summaries', 'intelligence', 'optional', 'A weekly stock summary in the report inbox'),
  ('intelligence.business_pulse', 'Business Pulse summaries', 'intelligence', 'optional', 'A weekly owner summary in the report inbox')
on conflict (key) do update set name = excluded.name, owning_domain = excluded.owning_domain,
  class = excluded.class, description = excluded.description;

insert into product_set_capability (product_set_key, capability_key, embedded) values
  ('stock_watch', 'intelligence.stock_watch', false),
  ('business_pulse', 'intelligence.business_pulse', false)
on conflict (product_set_key, capability_key) do update set embedded = excluded.embedded;

insert into price_book_entry (country_code, sku, name, kind, amount, currency_code, duration_days, capacity,
                              section, blurb, offer_mode, product_set_key, sort, active,
                              terms, free_alternative, free_alternative_href, delivery)
values
  ('GH', 'stock_watch_30d', 'Stock Watch, 30 days', 'duration_pass', 30, 'GHS', 30, null,
   'grow', 'A weekly summary of expiry dates, low stock and slow stock', 'buy', 'stock_watch', 72, true,
   array['Does not renew. Ends 30 days after it starts.',
         'Expired-stock warnings and your stock pages stay free without it.',
         'Products with no expiry date recorded are listed as unknown, never as safe.'],
   'View recorded expiry dates for free', '/inventory?tab=expiry', 'switches_on'),
  ('GH', 'business_pulse_30d', 'Business Pulse, 30 days', 'duration_pass', 45, 'GHS', 30, null,
   'grow', 'Your owner summary each week: sales, money, what is owed', 'buy', 'business_pulse', 73, true,
   array['Does not renew. Ends 30 days after it starts.',
         'Today on Home and every report stay free without it.',
         'Only what was recorded on Ascend is counted, and the summary says what it could not see.'],
   'Keep using Today on Home for free', '/dashboard', 'switches_on')
on conflict (country_code, sku) do update
  set name = excluded.name, kind = excluded.kind, amount = excluded.amount, duration_days = excluded.duration_days,
      section = excluded.section, blurb = excluded.blurb, offer_mode = excluded.offer_mode,
      product_set_key = excluded.product_set_key, sort = excluded.sort, active = excluded.active,
      terms = excluded.terms, free_alternative = excluded.free_alternative,
      free_alternative_href = excluded.free_alternative_href, delivery = excluded.delivery;

create table if not exists report_snapshot (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  kind text not null check (kind in ('stock_watch', 'business_pulse')),
  period_start date not null,
  period_end date not null,
  as_of timestamptz not null default now(),
  figures jsonb not null default '{}'::jsonb,
  coverage jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (business_id, kind, period_end)
);
create index if not exists report_snapshot_inbox on report_snapshot (business_id, created_at desc);
alter table report_snapshot enable row level security;

update offer_rule set status = 'live', note = 'Stock Watch can be delivered (K6)', updated_at = now()
 where id = 'T11' and status = 'waiting';
update offer_rule set status = 'live', note = 'Business Pulse can be delivered (K6)', updated_at = now()
 where id = 'T16' and status = 'waiting';
