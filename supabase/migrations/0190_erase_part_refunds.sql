-- ---------------------------------------------------------------------------
-- 0190  Part refunds can be erased like the rest of history
--
-- 0189 made package_line_refund append-only but gave it no way out, so a
-- business with a part refund could never be deleted: not a throwaway test
-- business, and not a real one under a data protection request. Every other
-- append-only table (0072, 0167) allows a DELETE only inside erase_history,
-- which logs it. Now package_line_refund does too:
--
-- 1. Its trigger still refuses every UPDATE, and a DELETE unless
--    erase_history is running (ascend.history_erasure is set).
-- 2. erase_history (0167) takes package_line_refund as a table, by
--    business_id. Unchanged otherwise.
-- ---------------------------------------------------------------------------

create or replace function package_line_refund_fixed()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  -- Only erase_history removes refunds (test data, a data protection request).
  if tg_op = 'DELETE' and coalesce(current_setting('ascend.history_erasure', true), '') <> '' then
    return old;
  end if;
  raise exception 'package_line_refund is append-only';
end;
$fn$;

create or replace function erase_history(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_table text := p->>'table';
  v_business uuid := nullif(p->>'business_id', '')::uuid;
  v_reason text := nullif(btrim(coalesce(p->>'reason', '')), '');
  v_by text := nullif(btrim(coalesce(p->>'requested_by', '')), '');
  v_ids text[];
  v_count int;
  v_scope text;
begin
  if v_table is null or v_table not in (
    'stock_movement', 'ledger_entry', 'balance_entry', 'evidence_record',
    'score_result', 'audit_log', 'report_access_log',
    'transaction_line', 'commerce_adjustment', 'financial_event',
    'financial_period_change', 'risk_case_event',
    'stock_receipt', 'stock_receipt_line',
    'stock_count', 'stock_count_line',
    'stock_transfer', 'stock_transfer_line',
    'stock_order', 'stock_order_line',
    'stock_batch', 'stock_batch_movement',
    'commission_entry', 'package_line_refund'
  ) then
    raise exception 'erase_history: not a protected history table: %', coalesce(v_table, '(none)');
  end if;
  if v_business is null then
    raise exception 'erase_history: business_id is required';
  end if;
  if v_reason is null or length(v_reason) < 10 then
    raise exception 'erase_history: say why, in at least 10 characters';
  end if;
  if v_by is null then
    raise exception 'erase_history: requested_by is required';
  end if;

  if jsonb_typeof(p->'ids') = 'array' then
    select array_agg(x) into v_ids from jsonb_array_elements_text(p->'ids') x;
  end if;

  -- Lasts until this transaction ends, and only this function sets it.
  perform set_config('ascend.history_erasure', v_reason, true);

  -- report_access_log has no business_id; it belongs to a business through
  -- the share that was viewed.
  if v_table = 'report_access_log' then
    v_scope := 'share_id in (select id from public.report_share where business_id = $1)';
  -- A receipt line belongs to a business through its receipt (0125).
  elsif v_table = 'stock_receipt_line' then
    v_scope := 'receipt_id in (select id from public.stock_receipt where business_id = $1)';
  -- A count line belongs to a business through its count (0129).
  elsif v_table = 'stock_count_line' then
    v_scope := 'count_id in (select id from public.stock_count where business_id = $1)';
  -- A transfer line belongs to a business through its transfer (0131).
  elsif v_table = 'stock_transfer_line' then
    v_scope := 'transfer_id in (select id from public.stock_transfer where business_id = $1)';
  -- A batch movement belongs to a business through its batch (0137).
  elsif v_table = 'stock_batch_movement' then
    v_scope := 'batch_id in (select id from public.stock_batch where business_id = $1)';
  -- An order line belongs to a business through its order (0132).
  elsif v_table = 'stock_order_line' then
    v_scope := 'document_id in (select document_id from public.stock_order where business_id = $1)';
  else
    v_scope := 'business_id = $1';
  end if;

  if v_ids is null then
    execute format('delete from public.%I where %s', v_table, v_scope)
      using v_business;
  else
    execute format('delete from public.%I where %s and id::text = any($2)', v_table, v_scope)
      using v_business, v_ids;
  end if;
  get diagnostics v_count = row_count;

  perform set_config('ascend.history_erasure', '', true);

  insert into audit_log (business_id, action, entity_type, detail)
  values (
    null, 'history.erased', v_table,
    jsonb_build_object(
      'business_id', v_business,
      'table', v_table,
      'rows', v_count,
      'ids', coalesce(to_jsonb(v_ids), 'null'::jsonb),
      'reason', v_reason,
      'requested_by', v_by
    )
  );

  return jsonb_build_object('table', v_table, 'erased', v_count);
end;
$$;

revoke all on function erase_history(jsonb) from public, anon, authenticated;
grant execute on function erase_history(jsonb) to service_role;
