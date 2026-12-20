-- 0221: Ascend gives a business setup units by hand (20 December 2026).
--
-- The Control Center can now see a business's Bulk Setup jobs and its
-- Smart Setup and Bulk Setup units, and give units: to put right a failed
-- import, to help a business over a first setup, or as agreed in a sale.
-- Units are worth money, so giving them is a platform admin's only, needs a
-- reason, and is written to the audit log in the same transaction.
--
-- A gift is a usage_pack with source 'support_grant' (0156): use_pack_unit
-- already spends it after sponsored and trial units and before bought
-- ones. Bulk Setup gifts last 90 days, like bought capacity; Smart Setup
-- gifts do not expire, like the trial. Nothing else changes.

create or replace function give_pack_units(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := (p->>'admin_person_id')::uuid;
  v_business uuid := nullif(p->>'business_id', '')::uuid;
  v_cap text := p->>'capability';
  v_units int := nullif(p->>'units', '')::int;
  v_reason text := nullif(btrim(coalesce(p->>'reason', '')), '');
  v_pack usage_pack%rowtype;
begin
  perform risk_admin_check(v_admin);
  if v_business is null or not exists (select 1 from business where id = v_business) then
    raise exception 'business_not_found';
  end if;
  if v_cap is null or v_cap not in ('smart_setup', 'bulk_setup') then
    raise exception 'capability_not_giftable';
  end if;
  if v_units is null or v_units < 1 or v_units > 5000 then
    raise exception 'units_out_of_range';
  end if;
  if v_reason is null or length(v_reason) < 8 then
    raise exception 'reason_needed';
  end if;

  insert into usage_pack (business_id, capability, units, source, name, expires_at)
  values (
    v_business, v_cap, v_units, 'support_grant',
    left('Given by Ascend: ' || v_reason, 200),
    case when v_cap = 'bulk_setup' then now() + interval '90 days' else null end
  )
  returning * into v_pack;

  insert into audit_log (business_id, actor_person_id, action, entity_type, entity_id, detail)
  values (v_business, v_admin, 'units.given', 'usage_pack', v_pack.id,
          jsonb_build_object('capability', v_cap, 'units', v_units, 'reason', v_reason, 'expires_at', v_pack.expires_at));

  return jsonb_build_object('pack_id', v_pack.id, 'units', v_units, 'expires_at', v_pack.expires_at,
                            'left', units_left(v_business, v_cap));
end;
$fn$;

revoke all on function give_pack_units(jsonb) from public, anon, authenticated;
grant execute on function give_pack_units(jsonb) to service_role;
