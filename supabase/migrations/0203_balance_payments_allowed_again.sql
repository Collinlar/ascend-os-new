-- ---------------------------------------------------------------------------
-- 0203  Paying from the Ascend Balance works again
--
-- 0195 (sponsored packages) rewrote ascend_order_paid_with_check to add
-- 'sponsor' but left out 'balance', which 0154 had added. Since then every
-- purchase paid from the Balance (pay_ascend_quote, funding 'balance')
-- fails when settle_ascend_order marks the order paid with 'balance':
-- 23514, check violation. Seen on the live database on 12 Dec 2026 with a
-- throwaway business; the Balance was not touched because the whole call
-- rolled back.
--
-- This puts 'balance' back beside every other method. Nothing else
-- changes: no function, no row. Safe to run twice.
--
-- Reads: ascend_order (0149), its paid_with values (0153, 0154, 0195).
-- ---------------------------------------------------------------------------

alter table ascend_order drop constraint if exists ascend_order_paid_with_check;
alter table ascend_order add constraint ascend_order_paid_with_check
  check (paid_with is null or paid_with in ('bank_transfer', 'momo', 'cash', 'card', 'momo_online', 'card_online', 'balance', 'sponsor'));
