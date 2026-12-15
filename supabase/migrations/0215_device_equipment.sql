-- AscendSME Connected Platform. Migration 0215: Devices wave 2, printers and
-- scanners (Ascend Devices, POS Deployment & Hardware Management Experience
-- spec v1.0, sections 8.4 and 12.1).
--
-- Printers and scanners are set up on the till, where they are plugged in or
-- paired. The till reports what it was set up with and the last test, so the
-- device's page in Devices can show it. One row per till for its printer and
-- one for its scanner.
--
-- What this table is not: proof that a printer is connected right now. A
-- browser cannot see a printer, and a test that passed last week says only
-- that it worked last week. The page says so, and shows the test's time and
-- who confirmed it.
--
-- Written only by the server (service role) on a paired till's own token.
-- Additive: no existing table or function changes. Safe to run twice.

create table if not exists device_equipment (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references business(id),
  device_id uuid not null references device_registration(id),
  kind text not null check (kind in ('printer', 'scanner')),
  -- printer: none, system_print (the phone's or computer's own print
  -- option), built_in (a printer the Ascend app reaches directly).
  -- scanner: none, keyboard (a scanner that types the code, by USB or
  -- Bluetooth), camera.
  method text not null,
  label text check (label is null or length(label) <= 80),
  paper_width_mm int check (paper_width_mm is null or paper_width_mm in (58, 80)),
  print_after_sale boolean,
  last_test_at timestamptz,
  last_test_ok boolean,
  -- cashier_confirmed: the cashier said the test receipt came out right
  -- (the browser cannot tell). printer_reported: the printer answered.
  -- code_read: the till read a code from the scanner.
  last_test_source text check (last_test_source is null or last_test_source in ('cashier_confirmed', 'printer_reported', 'code_read')),
  last_test_detail text check (last_test_detail is null or length(last_test_detail) <= 120),
  reported_at timestamptz not null default now(),
  constraint device_equipment_one_each unique (device_id, kind),
  constraint device_equipment_method_known check (
    (kind = 'printer' and method in ('none', 'system_print', 'built_in'))
    or (kind = 'scanner' and method in ('none', 'keyboard', 'camera'))
  ),
  constraint device_equipment_test_whole check (
    (last_test_at is null) = (last_test_ok is null)
    and (last_test_at is null) = (last_test_source is null)
  )
);

create index if not exists device_equipment_business on device_equipment (business_id, device_id);

alter table device_equipment enable row level security;
