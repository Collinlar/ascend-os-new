-- AscendSME Connected Platform. Migration 0214: Devices wave 1 (Ascend
-- Devices, POS Deployment & Hardware Management Experience spec v1.0).
--
-- Run on live on 15 Dec 2026 under the name 0212, then renumbered because
-- 0212 and 0213 were already taken on main (Customers, Services).
-- It is safe to run again.
--
-- Two small facts the Devices page could not show honestly before.
--
-- 1. Which selling experience a till was set up as: Mobile POS (a phone the
--    business already has), Smart POS (a dedicated selling terminal) or
--    Counter POS (a computer or tablet at a counter). device_mode only says
--    terminal or business_mobile, and the spec is clear that Smart POS must
--    not be guessed from "Android" or Counter from "Windows" (spec 3, 6.3).
--    The choice is made on the Connect device journey, rides on the pairing
--    code, and lands on the till when the code is spent. Old tills keep a
--    null ("not recorded") unless they were made as a phone, which is the one
--    case the existing data already proves.
--
-- 2. Whether a stopped till has heard that it was stopped. Revoking is done
--    on the server at once; the device only learns of it the next time it
--    calls in and is refused (spec 11.1: "server revoked" and "device
--    acknowledgement pending" are different states). revoke_reached_at is
--    stamped by the app the first time a stopped till's token is refused.
--
-- Nothing here rewrites register_device or authenticate_device, the two
-- functions every till depends on. Safe to run twice.

alter table device_registration
  add column if not exists deployment_mode text,
  add column if not exists revoke_reached_at timestamptz;

alter table device_pairing_code
  add column if not exists deployment_mode text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'device_registration_deployment_mode_check') then
    alter table device_registration
      add constraint device_registration_deployment_mode_check
      check (deployment_mode is null or deployment_mode in ('mobile', 'smart', 'counter'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'device_pairing_code_deployment_mode_check') then
    alter table device_pairing_code
      add constraint device_pairing_code_deployment_mode_check
      check (deployment_mode is null or deployment_mode in ('mobile', 'smart', 'counter'));
  end if;
end $$;

-- A phone made a till through "Sell from this phone" is Mobile POS by
-- definition. Nothing else is inferred.
update device_registration
set deployment_mode = 'mobile'
where mode = 'business_mobile'
  and deployment_mode is null;

-- When register_device spends a code it sets device_pairing_code.device_id.
-- That is the moment to carry the chosen experience across. A phone code
-- with no choice recorded is still Mobile POS.
create or replace function carry_deployment_mode()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.device_id is not null and old.device_id is null then
    update device_registration
    set deployment_mode = coalesce(
          new.deployment_mode,
          case when new.mode = 'business_mobile' then 'mobile' end
        )
    where id = new.device_id
      and deployment_mode is null;
  end if;
  return new;
end;
$$;

drop trigger if exists device_pairing_code_carry_mode on device_pairing_code;
create trigger device_pairing_code_carry_mode
  after update of device_id on device_pairing_code
  for each row execute function carry_deployment_mode();
