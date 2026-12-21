-- 0227: Ascend sends sign-in codes by hand until the WhatsApp provider is
-- connected (Collins, 21 Dec).
--
-- A code is still checked against code_hash. While no provider is set, the
-- app also keeps the plain code in relay_code so Ascend's team can send it
-- on WhatsApp from Control Center > Sign-in codes (or read it here, in the
-- table editor). The app clears relay_code once the code is used or has
-- expired; it is never filled when a provider delivers the code.
--
-- relayed_at and relayed_by say who on Ascend's team sent it, so two people
-- do not both send the same code.

alter table otp_challenge
  add column if not exists relay_code text,
  add column if not exists relayed_at timestamptz,
  add column if not exists relayed_by uuid references person(id) on delete set null;

comment on column otp_challenge.relay_code is
  'Plain code for Ascend to send by hand while no WhatsApp provider is set. Cleared when used or expired.';

-- The waiting list in Control Center reads only rows that still hold a code.
create index if not exists otp_relay_waiting_idx
  on otp_challenge (created_at desc)
  where relay_code is not null;
