-- 0207: every activity entry that says which membership acted also says
-- which person (Office, People & Operations spec v1.0, 3 and 13; OE49, OE50).
--
-- What was wrong. The database actions that write audit_log (setting a PIN,
-- adding or switching off a till, adding someone, changing a role, turning
-- a product on, a stock count, a stock transfer) record the acting
-- membership in actor_membership_id and leave actor_person_id empty. The
-- owner's activity log read only actor_person_id, so every one of them was
-- credited to "Ascend". On live on 12 Dec 2026, 60 entries across 8 actions
-- had a membership and no person; none had neither.
--
-- What this does. A BEFORE INSERT trigger fills actor_person_id from the
-- membership when the writer gave a membership and no person, and only when
-- that membership belongs to the same business as the entry. Nothing else
-- about the row changes. A writer that already gives a person keeps it.
--
-- What it does not do. Existing rows are not updated: audit_log is
-- append-only (0001 revokes update; 0072). The app names older entries from
-- their actor_membership_id instead (lib/team/activity.ts), which is the
-- membership recorded at the time, not a guess.
--
-- Safe to run twice. Tables touched: audit_log (one trigger added).

create or replace function audit_log_fill_actor_person()
returns trigger
language plpgsql
as $$
begin
  if new.actor_person_id is null and new.actor_membership_id is not null then
    select bm.person_id into new.actor_person_id
    from business_membership bm
    where bm.id = new.actor_membership_id
      and (new.business_id is null or bm.business_id = new.business_id);
  end if;
  return new;
end;
$$;

drop trigger if exists audit_log_fill_actor_person on audit_log;
create trigger audit_log_fill_actor_person
  before insert on audit_log
  for each row execute function audit_log_fill_actor_person();
